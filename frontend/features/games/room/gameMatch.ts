/**
 * The page's half of a party's roster and real-time match channel. The
 * party's room (multiplayer/src/rooms/cyber/events/MatchChannelHandler.ts)
 * sends the roster and relays match packets; this passes both between the
 * room and the game's frame, and keeps the frame inside the channel's
 * limits before the server has to.
 *
 * To the game: `match` ({ from, data }) and `match-limit`. The roster is
 * not a message of its own: the page puts it in the trip (`trip.roster`,
 * gameContract.ts), so a game hears one party message.
 * From the game: `match` ({ data, to? }).
 *
 * Physics the room steps (multiplayer/src/physics/serverPhysics.ts,
 * docs/games/physics.md): from the game `physics` ({ op, ... }), sent on as
 * the room's "game-physics"; to the game `physics-state` ({ message }), what
 * the room says back. The room checks everything; the page only drops what
 * could never pass (a scene too long, a flood of pushes).
 */

// The channel's limits, the same numbers as the server's
// (multiplayer/src/rooms/cyber/match/limits.ts) and the runtime's
// (games/runtime/src/match.ts, which sends at MATCH_SEND_RATE, two under the
// rate). games/runtime/test/parity.test.mjs fails when one of them moves alone.
export const MATCH_RATE = 32;
export const MATCH_BURST = 16;
export const MATCH_MAX_BYTES = 1200;
const ROSTER_MAX = 32;
/** The room's limits for physics (multiplayer/src/physics/serverPhysics.ts). */
export const PHYSICS_INPUT_RATE = 40;
export const PHYSICS_INPUT_BURST = 20;
export const PHYSICS_SCENE_BYTES = 512 * 1024;
const PHYSICS_OPS = ["scene", "push", "move", "stop"];

/** A `physics` message from the frame as the room takes it, or null. */
export function readPhysicsSend(message: any): Record<string, unknown> | null {
    const op = message?.op;
    if (!PHYSICS_OPS.includes(op)) return null;
    const out: Record<string, unknown> = { op };
    for (const key of ["scene", "id", "impulse", "at", "position", "rotation"])
        if (message[key] !== undefined) out[key] = message[key];
    let text = "";
    try {
        text = JSON.stringify(out);
    } catch {
        return null;
    }
    const most = op === "scene" ? PHYSICS_SCENE_BYTES : 600;
    return text.length <= most ? out : null;
}

export type MatchRoom = {
    onMessage(type: string, handler: (message: any) => void): unknown;
    send(type: string, message: unknown): void;
};
export type PageRosterMember = {
    id: string;
    session: string;
    name: string;
    pfp: string;
    avatarUrl: string;
    seat: "player" | "spectator";
    state: "here" | "away";
    order: number;
};
export type PageRoster = {
    self: string;
    host: string;
    online: boolean;
    members: PageRosterMember[];
};

const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.slice(0, max) : "";

/** The room's roster as the game gets it; malformed entries drop out. */
export function readRoomRoster(value: any, online = true): PageRoster | null {
    if (!value || !Array.isArray(value.members)) return null;
    const members: PageRosterMember[] = [];
    for (const entry of value.members.slice(0, ROSTER_MAX)) {
        const id = text(entry?.id, 64);
        if (!id || members.some((m) => m.id === id)) continue;
        members.push({
            id,
            session: text(entry?.session, 64),
            name: text(entry?.name, 24).trim() || "Player",
            pfp: text(entry?.pfp, 2048),
            avatarUrl: text(entry?.avatarUrl, 2048),
            seat: entry?.seat === "spectator" ? "spectator" : "player",
            state: entry?.state === "away" ? "away" : "here",
            order: Number.isFinite(entry?.order) ? entry.order : members.length,
        });
    }
    return {
        self: text(value.self, 64),
        host: text(value.host, 64),
        online,
        members,
    };
}

/** A game's outgoing packet, or null when it isn't one or is too large. */
export function readMatchSend(
    message: any
): { data: unknown[]; to?: string } | null {
    const data = message?.data;
    if (!Array.isArray(data)) return null;
    try {
        if (JSON.stringify(data).length > MATCH_MAX_BYTES) return null;
    } catch {
        return null;
    }
    const to = text(message?.to, 64);
    return to ? { data, to } : { data };
}

/**
 * A key only this tab knows, kept for the tab's lifetime so a reload or a
 * dropped connection returns to the same seat. Never sent to the game.
 */
export function matchSeatKey(
    storage: Pick<Storage, "getItem" | "setItem"> | null = safeSessionStorage()
): string {
    const name = "oncyber:game-seat";
    try {
        const saved = storage?.getItem(name);
        if (saved && /^[A-Za-z0-9_-]{16,80}$/.test(saved)) return saved;
    } catch {
        // Storage blocked: a key for this page load only.
    }
    const bytes = new Uint8Array(18);
    globalThis.crypto.getRandomValues(bytes);
    const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
        ""
    );
    try {
        storage?.setItem(name, key);
    } catch {
        // As above.
    }
    return key;
}
function safeSessionStorage() {
    try {
        return globalThis.sessionStorage ?? null;
    } catch {
        return null;
    }
}

export class MatchBridge {
    private room: MatchRoom | null = null;
    private roster: PageRoster | null = null;
    private tokens = MATCH_BURST;
    private last = 0;
    private dropped = 0;
    private toldAt = 0;
    private physicsTokens = PHYSICS_INPUT_BURST;
    private physicsLast = 0;
    // The room can join before the game finishes loading its physics engine.
    // Keep one scene and the newest matching bodies, never a packet queue.
    private scene: {
        version: number;
        scene: unknown;
        tick: number;
        handles: unknown;
        state: unknown;
    } | null = null;
    private nextSync = 0;

    constructor(
        /**
         * `roster` ({ roster }) goes into the page's trip; `match` and
         * `match-limit` go to the game's frame.
         */
        private post: (kind: string, data: object) => void,
        private now: () => number = () => Date.now()
    ) {}

    /** Call with the room each time it connects, and null when it drops. */
    attach(room: MatchRoom | null) {
        if (this.room !== room) {
            if (this.scene)
                this.post("physics-state", {
                    message: { op: "stop", why: "disconnected" },
                });
            this.scene = null;
            this.nextSync = 0;
        }
        this.room = room;
        if (!room) {
            // The game keeps its last roster, marked offline, so it can
            // carry on alone until the page is back in the room.
            if (this.roster) {
                this.roster = { ...this.roster, online: false };
                this.post("roster", { roster: this.roster });
            }
            return;
        }
        room.onMessage("game-roster", (message) => {
            if (this.room !== room) return;
            const roster = readRoomRoster(message);
            if (!roster) return;
            this.roster = roster;
            this.post("roster", { roster });
        });
        room.onMessage("game-match", (message) => {
            if (this.room !== room || !Array.isArray(message)) return;
            const [from, data] = message;
            if (typeof from === "string" && Array.isArray(data))
                this.post("match", { from, data });
        });
        room.onMessage("game-physics-state", (message) => {
            if (this.room !== room || typeof message?.op !== "string") return;
            if (message.op === "scene")
                this.scene = { ...message, contacts: [] };
            else if (message.op === "stop") this.scene = null;
            else if (
                message.op === "state" &&
                this.scene &&
                this.scene.version === message.version &&
                message.tick > this.scene.tick
            ) {
                this.scene.tick = message.tick;
                this.scene.handles = message.handles;
                this.scene.state = message.state;
            }
            this.post("physics-state", { message });
        });
        room.onMessage("game-match-limit", (message) => {
            if (this.room === room)
                this.post("match-limit", {
                    dropped: Number(message?.dropped) || 1,
                });
        });
    }

    /** A `match` message from the game's frame. True when it was sent on. */
    send(message: unknown) {
        const now = this.now();
        this.tokens = Math.min(
            MATCH_BURST,
            this.tokens + ((now - this.last) / 1000) * MATCH_RATE
        );
        this.last = now;
        const packet = readMatchSend(message);
        if (!this.room || !packet || this.tokens < 1) {
            // Offline packets are simply lost; only a live refusal is news.
            if (this.room) this.refuse(now);
            return false;
        }
        this.tokens -= 1;
        try {
            this.room.send("game-match", packet);
            return true;
        } catch {
            return false;
        }
    }

    /** A `physics` message from the game's frame. True when it was sent on. */
    physics(message: unknown) {
        const now = this.now();
        // Local catch-up only. Never forward a request to rebuild the world.
        if (
            message &&
            typeof message === "object" &&
            "op" in message &&
            message.op === "sync"
        ) {
            if (!this.room || !this.scene || now < this.nextSync) return false;
            this.nextSync = now + 500;
            this.post("physics-state", { message: { ...this.scene } });
            return true;
        }
        this.physicsTokens = Math.min(
            PHYSICS_INPUT_BURST,
            this.physicsTokens +
                ((now - this.physicsLast) / 1000) * PHYSICS_INPUT_RATE
        );
        this.physicsLast = now;
        const packet = readPhysicsSend(message);
        if (!this.room || !packet) return false;
        // A scene or a stop is never dropped for the rate; pushes may be.
        const paced = packet.op === "push" || packet.op === "move";
        if (paced && this.physicsTokens < 1) return false;
        if (paced) this.physicsTokens -= 1;
        try {
            this.room.send("game-physics", packet);
            return true;
        } catch {
            return false;
        }
    }

    private refuse(now: number) {
        this.dropped += 1;
        if (now - this.toldAt < 1000) return;
        this.post("match-limit", { dropped: this.dropped });
        this.dropped = 0;
        this.toldAt = now;
    }
}
