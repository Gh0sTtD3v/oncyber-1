/**
 * The page's half of matchmaking (docs/games/matchmaking.md): a game asks
 * to gather players for itself or for one part of it, the game's room
 * (multiplayer/src/rooms/cyber/events/MatchTablesHandler.ts) runs the
 * countdown and the match, and this passes both ways between the room and
 * the game's frame. It works in any game room, public or a party's.
 *
 * From the game: `table` ({ op: "join" | "leave" | "start" | "end" |
 * "sync" | "display", ... }) and `table-data` ({ data, to? }).
 * To the game: `table` ({ state }), `table-data` ({ from, data }) and
 * `table-limit` ({ dropped }).
 *
 * The room checks everything. The page drops only what could never pass
 * (a packet too large, a flood), and answers for the room while there is
 * none: `{ activity, offline: true }`, so a game plays on alone at once.
 */
import {
    MATCH_BURST,
    MATCH_RATE,
    readMatchSend,
    type MatchRoom,
} from "./gameMatch";

/** The room's own limit on requests (MatchTablesHandler.ts). */
export const TABLE_OP_RATE = 5;
export const TABLE_OP_BURST = 10;
/** Activities the page keeps in step for one game. */
const WATCHED_MAX = 16;
const TABLE_OPS = ["join", "leave", "start", "end", "sync", "display"];
const ACTIVITY = /^[a-z0-9][a-z0-9-]{0,31}$/;
const RESULT_BYTES = 1000;

/**
 * The activity a `table` message from the frame asks about, or null. The
 * page keeps these from the moment the frame can speak (GamePage.tsx).
 */
export function tableActivity(message: unknown): string | null {
    const request = readTableRequest(message);
    if (request?.op === "display") return null;
    const activity = request?.activity;
    return typeof activity === "string" ? activity : null;
}

/** A `table` message from the frame as the room takes it, or null. */
export function readTableRequest(message: any): Record<string, unknown> | null {
    const op = message?.op;
    if (!TABLE_OPS.includes(op)) return null;
    const out: Record<string, unknown> = { op };
    if (op === "join" || op === "sync" || op === "display") {
        const activity =
            op === "display" ? message.activity : message.activity ?? "";
        if (
            typeof activity !== "string" ||
            (activity !== "" && !ACTIVITY.test(activity))
        )
            return null;
        out.activity = activity;
    }
    if (op === "display") {
        if (
            typeof message.table !== "string" ||
            !/^t[1-9][0-9]{0,30}$/.test(message.table) ||
            typeof message.value !== "string" ||
            !/^[ -~]{1,256}$/.test(message.value)
        )
            return null;
        out.table = message.table;
        out.value = message.value;
    }
    if (op === "join") {
        for (const key of ["min", "max", "countdown"])
            if (Number.isFinite(message[key])) out[key] = message[key];
        if (message.parallel === true) out.parallel = true;
        if (message.open === true) out.open = true;
    }
    if (op === "end" && message.result !== undefined) {
        try {
            if (JSON.stringify(message.result).length <= RESULT_BYTES)
                out.result = message.result;
        } catch {
            // A result that isn't JSON is no result.
        }
    }
    return out;
}

class Budget {
    private tokens: number;
    private last = 0;
    constructor(private rate: number, private burst: number) {
        this.tokens = burst;
    }
    take(now: number) {
        this.tokens = Math.min(
            this.burst,
            this.tokens + ((now - this.last) / 1000) * this.rate
        );
        this.last = now;
        if (this.tokens < 1) return false;
        this.tokens -= 1;
        return true;
    }
}

export class TablesBridge {
    private room: MatchRoom | null = null;
    private ops = new Budget(TABLE_OP_RATE, TABLE_OP_BURST);
    private packets = new Budget(MATCH_RATE, MATCH_BURST);
    // What the game has asked about: told again when the room changes.
    private watched = new Set<string>();
    private dropped = 0;
    private toldAt = 0;

    constructor(
        /** `table`, `table-data` and `table-limit`, to the game's frame. */
        private post: (kind: string, data: object) => void,
        private now: () => number = () => Date.now()
    ) {}

    /** Call with the room each time it connects, and null when it drops. */
    attach(room: MatchRoom | null) {
        this.room = room;
        if (!room) {
            for (const activity of this.watched) this.offline(activity);
            return;
        }
        room.onMessage("game-table", (message) => {
            if (this.room !== room || typeof message?.activity !== "string")
                return;
            this.post("table", { state: message });
        });
        room.onMessage("game-table-data", (message) => {
            if (this.room !== room || !Array.isArray(message)) return;
            const [from, data] = message;
            if (typeof from === "string" && Array.isArray(data))
                this.post("table-data", { from, data });
        });
        room.onMessage("game-table-limit", (message) => {
            if (this.room === room)
                this.post("table-limit", {
                    dropped: Number(message?.dropped) || 1,
                });
        });
        // A new connection: the room says where each activity stands now
        // (a seat held through a drop comes back with it).
        for (const activity of this.watched)
            this.forward({ op: "sync", activity });
    }

    /**
     * What the game asked about before this bridge was there to hear it
     * (a game can load ahead of its room): the room is asked where each
     * stands as soon as it connects, so that first question is answered.
     */
    watch(activities: Iterable<string>) {
        for (const activity of activities) {
            if (this.watched.size >= WATCHED_MAX) return;
            if (this.watched.has(activity)) continue;
            this.watched.add(activity);
            if (this.room) this.forward({ op: "sync", activity });
        }
    }

    /** A `table` message from the game's frame. True when it was sent on. */
    request(message: unknown) {
        const request = readTableRequest(message);
        if (!request) return false;
        const activity = request.activity;
        if (
            request.op !== "display" &&
            typeof activity === "string" &&
            this.watched.size < WATCHED_MAX
        )
            this.watched.add(activity);
        if (!this.room) {
            if (request.op !== "display" && typeof activity === "string")
                this.offline(activity);
            return false;
        }
        if (!this.ops.take(this.now())) return false;
        return this.forward(request);
    }

    /** A `table-data` message from the frame. True when it was sent on. */
    data(message: unknown) {
        const now = this.now();
        const allowed = this.packets.take(now);
        const packet = readMatchSend(message);
        if (!this.room || !packet || !allowed) {
            // Offline packets are simply lost; only a live refusal is news.
            if (this.room) this.refuse(now);
            return false;
        }
        try {
            this.room.send("game-table-data", packet);
            return true;
        } catch {
            return false;
        }
    }

    private forward(request: Record<string, unknown>) {
        try {
            this.room?.send("game-table", request);
            return !!this.room;
        } catch {
            return false;
        }
    }

    private offline(activity: string) {
        this.post("table", { state: { activity, offline: true } });
    }

    private refuse(now: number) {
        this.dropped += 1;
        if (now - this.toldAt < 1000) return;
        this.post("table-limit", { dropped: this.dropped });
        this.dropped = 0;
        this.toldAt = now;
    }
}
