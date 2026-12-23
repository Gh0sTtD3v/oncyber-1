import type { Room } from "colyseus.js";
import { requestSeat, takeSeat } from "@utils/arena/join";
import { RoomVoice, type VoiceState } from "../../frame/roomVoice";
import {
    planPan,
    planVolume,
    type VoicePlan,
} from "@utils/voiceChat/voicePlan";
import {
    isPagePacket,
    voiceVolume,
    type GameSocial,
    type SocialRoom,
    type VoicePlace,
} from "../social/gameSocial";
import {
    KICK_COMMAND,
    MUTE_MIC,
    VOICE_STATE_COMMAND,
    commandForVisitor,
    readRoomCommand,
    roomCommand,
    type RoomCommand,
} from "./gameModeration";

export type RoomIdentity = {
    userId: string;
    name: string;
    pfp: string;
    avatarUrl: string;
    token?: string;
    /**
     * A signed-in account's session token, read by the room only to name a
     * moderator. Not sent as `token`, which would put the account's other
     * window out of the room.
     */
    proof?: string;
    /** Party rooms: lets this page take its seat back after a drop. */
    matchKey?: string;
};

/** Mirrors the game's pose message: active entity position, heading, mode*8+anim. */
export type GamePose = {
    x: number;
    y: number;
    z: number;
    h: number;
    a: number;
};

export type GamePeer = GamePose & {
    id: string;
    name: string;
    pfp: string;
    vrm: string;
    /** True when the room reported a new pose since the previous sample. */
    fresh: boolean;
    /** Wrapping server receipt time, absent on older rooms. */
    moveMs?: number;
    /** Their voice is audible right now (the game's talking indicator). */
    talking: boolean;
};

export type { VoiceState };

export type GameRoomState = {
    status: "connecting" | "connected" | "error";
    players: number;
    /** Stable until a member joins, leaves or changes profile. */
    contacts: { id: string; name: string; avatar: string; mod?: boolean }[];
    voiceState: VoiceState;
    voiceError: string;
    /** The room's server counts this visitor as a moderator here. */
    moderator: boolean;
    /** A moderator removed this visitor: the room is closed for good. */
    removed: boolean;
    /** The voice area the visitor is in (a bench, a match), from the room's plan. */
    voiceArea?: { id: string; mode: string; count: number } | null;
    /** Who the visitor hears now (their microphones reach them), from the plan. */
    voiceHeard?: string[];
};

/** The people whose voices reach this visitor, in the plan's order. */
export function heardIn(plan: VoicePlan) {
    const ids: string[] = [];
    for (const peer of plan.peers.values()) if (peer.hear) ids.push(peer.id);
    return ids;
}

/** How an area reads to a visitor: "chess-bench" is "Chess bench"; a match is "your match". */
export function voiceAreaName(id: string) {
    if (id.startsWith("table:")) return "your match";
    const words = id
        .replace(/[_.:-]+/g, " ")
        .trim()
        .toLowerCase();
    return words ? words[0].toUpperCase() + words.slice(1) : "";
}

/**
 * The avatar kit renders the first 32 even if a game requests a larger
 * list. Keep that subset local and give existing models half a metre of
 * leeway at the cutoff, so passing neighbours don't churn VRMs.
 */
export function nearest<T extends { id: string }>(
    peers: T[],
    limit: number,
    distances: Map<string, number>,
    visible?: ReadonlySet<string>
): T[] {
    const n = Math.max(
        1,
        Math.min(MAX_PAGE_PEERS, Math.floor(limit) || PAGE_PEERS)
    );
    if (peers.length <= Math.min(n, PAGE_PEERS)) return peers;
    const far = (p: T) =>
        (distances.get(p.id) ?? Infinity) - (visible?.has(p.id) ? 0.5 : 0);
    return peers
        .slice()
        .sort((a, b) => far(a) - far(b))
        .slice(0, n);
}

const finite = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
const decode = (value: unknown) => {
    if (typeof value !== "string") return "";
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

/** Relay for game packets: the room rebroadcasts `chat-channel` to everyone. */
export type GameRelayHandler = (from: string, data: unknown) => void;
// The room drops chat-channel messages past 15 per 3 s per sender.
const RELAY_INTERVAL = 220;
/** Others a game hears about unless its game.json asks for more (`page.peers`). */
export const PAGE_PEERS = 32;
/** The most a game may ask for. */
export const MAX_PAGE_PEERS = 200;
// A dropped connection is retried at these delays, then every 8 s.
const RECONNECT_DELAYS = [500, 1000, 2000, 4000, 8000];
// The room closed this session because the same page joined again.
const REPLACED = 4001;
// As in LobbyConnection, the legacy cyber room drops the older tab
// without a status when another tab takes the seat. A network loss
// (1006) still retries, including when the game was between frames.
export function reconnectAfterLeave(code?: number) {
    return code !== REPLACED && code !== 1005;
}

/**
 * One shared native `cyber` room per game. The crowd lobby room can't host
 * games: it clamps players to ±200 m at walking speed, while game worlds can
 * be kilometres wide and players drive and fly.
 */
export class GameRoom implements SocialRoom {
    /** The page's chat and voice layer: chat on this room goes to it. */
    social: GameSocial | null = null;
    private voiceGain: ((id: string) => number | null) | null = null;
    private voicePlace: ((id: string) => VoicePlace | null) | null = null;
    /** The room's voice plan changed: who you hear, the area you are in. */
    onVoicePlan: ((plan: VoicePlan) => void) | null = null;
    /** Voice in the room the page is in now (./roomVoice). */
    private voice: RoomVoice | null = null;
    private room: Room | null = null;
    private held: {
        track: MediaStreamTrack;
        roomId: string;
        expires: number;
        timer: ReturnType<typeof setTimeout>;
    } | null = null;
    private relayHandler: GameRelayHandler | null = null;
    private relayAt = 0;
    private closed = false;
    private attempts = 0;
    /** This visit has held a seat at least once. */
    private joined = false;
    private retry: ReturnType<typeof setTimeout> | null = null;
    /** Told each time the room connects (and null when it is lost). */
    onRoom: ((room: Room | null) => void) | null = null;
    onPatch: (() => void) | null = null;
    // A seat is available before the game has placed its visitor.
    private pose: GamePose | null = null;
    private arrivals: GamePeer[] = [];
    get arrived() {
        return this.arrivals;
    }
    private last = new Map<string, string>();
    private distances = new Map<string, number>();
    private positions = new Map<string, { x: number; z: number }>();
    private visible = new Set<string>();
    state: GameRoomState = {
        status: "connecting",
        players: 0,
        contacts: [],
        voiceState: "off",
        voiceError: "",
        moderator: false,
        removed: false,
    };
    /**
     * A moderator's command the room does not act on itself (for example
     * "take everyone to another world"). Only a moderator's reach this.
     */
    onCommand: ((from: string, command: RoomCommand) => void) | null = null;

    constructor(
        private identity: RoomIdentity,
        private onChange: (state: GameRoomState) => void,
        private label: string,
        /** Others sent to the game at most, nearest first. */
        private peerLimit = PAGE_PEERS
    ) {}

    private update(next: Partial<GameRoomState>) {
        this.state = { ...this.state, ...next };
        if (!this.closed) this.onChange(this.state);
    }

    private voiceIn(room: Room) {
        const voice: RoomVoice = new RoomVoice(room, {
            // Where the game placed this player, else their room pose.
            volume: (id) => {
                const plan = voice.plan;
                if (!plan)
                    return (
                        this.voiceGain?.(id) ??
                        voiceVolume(this.distances.get(id) ?? Infinity)
                    );
                const placed = this.voicePlace?.(id);
                return planVolume(
                    plan,
                    id,
                    placed?.meters ??
                        (this.distances.get(id) ?? Infinity) /
                            plan.unitsPerMeter
                );
            },
            pan: (id) => {
                const placed = this.voicePlace?.(id);
                if (placed) return placed.pan;
                const at = this.positions.get(id);
                return at && this.pose
                    ? planPan(
                          { x: this.pose.x, z: this.pose.z, h: this.pose.h },
                          at
                      )
                    : 0;
            },
            onChange: (voiceState, voiceError) =>
                this.update({ voiceState, voiceError }),
            onPlan: (plan) => {
                const area = plan.area;
                const before = this.state.voiceArea;
                if (
                    (area?.id ?? null) !== (before?.id ?? null) ||
                    (area?.count ?? 0) !== (before?.count ?? 0)
                )
                    this.update({ voiceArea: area });
                const heard = heardIn(plan);
                if (heard.join() !== (this.state.voiceHeard ?? []).join())
                    this.update({ voiceHeard: heard });
                this.onVoicePlan?.(plan);
            },
        });
        return voice;
    }

    async connect() {
        try {
            const { reservation } = await requestSeat(
                {
                    label: this.label,
                    currentSpace: this.label,
                    userId: this.identity.userId,
                    username: encodeURIComponent(this.identity.name),
                    avatar: this.identity.pfp,
                    VRM: this.identity.avatarUrl,
                    token: this.identity.token || "",
                    ...(this.identity.proof
                        ? { proof: this.identity.proof }
                        : {}),
                    matchKey: this.identity.matchKey,
                    position: {
                        x: String(this.pose?.x ?? 0),
                        y: String(this.pose?.y ?? 0),
                        z: String(this.pose?.z ?? 0),
                    },
                    rotationY: String(this.pose?.h ?? 0),
                },
                { unavailable: "The game room is unavailable." }
            );
            const room = await takeSeat(reservation);
            if (this.closed) {
                void Promise.resolve(room.leave(true)).catch(() => {});
                return;
            }
            this.room = room;
            room.onStateChange?.(() => {
                if (!this.closed && this.room === room) this.onPatch?.();
            });
            room.onMessage("chat-channel", (message: any) => {
                if (room !== this.room) return;
                const command = readRoomCommand(message?.data);
                if (command) return this.command(message?.from, command);
                // Chat and room commands are the page's, never the game's.
                if (
                    this.social
                        ? this.social.receive(
                              message?.from,
                              message?.data,
                              message?.server_ts
                          )
                        : isPagePacket(message?.data)
                )
                    return;
                if (
                    this.relayHandler &&
                    typeof message?.from === "string" &&
                    message.from !== room.sessionId
                )
                    this.relayHandler(message.from, message.data);
            });
            room.onMessage("chat-peer", (message: any) => {
                if (room !== this.room) return;
                const command = readRoomCommand(message?.data);
                if (command) {
                    if (message?.to === room.sessionId)
                        this.command(message?.from, command);
                    return;
                }
                this.social?.receiveDirect(
                    message?.from,
                    message?.to,
                    message?.data,
                    message?.server_ts
                );
            });
            room.onLeave((code) => {
                if (this.room === room) this.lost(reconnectAfterLeave(code));
            });
            if (this.held && this.held.roomId !== room.id) this.cancelResume();
            this.voice = this.voiceIn(room);
            this.attempts = 0;
            this.joined = true;
            this.onRoom?.(room);
            this.sendPose();
            this.update({ status: "connected" });
            void this.listen()
                .then(() => {
                    if (this.closed || this.room !== room || !this.held) return;
                    if (
                        Date.now() >= this.held.expires ||
                        this.held.track.readyState !== "live" ||
                        this.held.track.muted
                    )
                        return this.cancelResume();
                    const { track, timer } = this.held;
                    this.held = null;
                    clearTimeout(timer);
                    this.voice.restoreInput(track);
                })
                .catch((error) => {
                    if (this.room === room) this.cancelResume();
                    console.warn("[game room] voice:", error);
                });
        } catch (error) {
            console.warn("[game room] room:", error);
            // Keep trying, on a first join too: a room server that is
            // still waking, or one refused request, must not leave the
            // visitor offline for the whole visit. After the quick
            // retries the page says so, and the room goes on asking.
            this.lost(true);
            if (!this.joined && this.attempts > RECONNECT_DELAYS.length)
                this.update({ status: "error" });
        }
    }

    private cancelResume() {
        if (!this.held) return;
        clearTimeout(this.held.timer);
        this.held.track.stop();
        this.held = null;
        if (!this.closed) this.update({ voiceState: "off", voiceError: "" });
    }

    /** The connection dropped: tear down voice and join again shortly. */
    private lost(rejoin: boolean) {
        if (this.closed) return;
        if (!rejoin) this.cancelResume();
        else if (!this.held && this.room?.id) {
            const track = this.voice?.holdInput();
            if (track)
                this.held = {
                    track,
                    roomId: this.room.id,
                    expires: Date.now() + 15_000,
                    timer: setTimeout(() => this.cancelResume(), 15_000),
                };
        }
        this.room = null;
        this.onRoom?.(null);
        this.voice?.close();
        this.voice = null;
        this.last.clear();
        this.arrivals = [];
        this.distances.clear();
        this.visible.clear();
        this.update({
            players: 0,
            contacts: [],
            status: rejoin ? "connecting" : "error",
            voiceState: this.held ? "connecting" : "off",
            voiceError: this.held ? "Reconnecting voice…" : "",
        });
        if (!rejoin) return;
        const delay =
            RECONNECT_DELAYS[
                Math.min(this.attempts, RECONNECT_DELAYS.length - 1)
            ];
        this.attempts += 1;
        this.retry = setTimeout(() => {
            this.retry = null;
            if (!this.closed) void this.connect();
        }, delay);
    }

    /** This client's id in the room, as other players see it. */
    get sessionId() {
        return this.room?.sessionId || "";
    }

    /** The server's word on who moderates: clients can't set this flag. */
    private moderates(id: string) {
        return (
            !!id &&
            (this.room?.state as any)?.players?.get?.(id)?.isAdmin === true
        );
    }

    /** Read the current session, even if it was outside the render budget.
     * Neither the command payload nor a display name can choose coordinates. */
    parkDestination(id: string, group = false) {
        const players = (this.room?.state as any)?.players;
        if (!id || id === this.sessionId || this.state.status !== "connected")
            return null;
        const p = players?.get?.(id);
        if (!p || (group && !this.moderates(id))) return null;
        const { positionX: x, positionY: y, positionZ: z, animation: a } = p;
        if (
            ![x, y, z, a].every(Number.isFinite) ||
            !Number.isInteger(a) ||
            a < 0 ||
            a > 31
        )
            return null;
        let slot = 0;
        if (group) {
            // Stable spread around the host, independent of roster order.
            if (!players.get(this.sessionId)) return null;
            players.forEach((_: unknown, other: string) => {
                if (other !== id && other < this.sessionId) slot++;
            });
        }
        return { target: { x, y, z, a }, slot };
    }

    /** A room command arrived. Anyone's but a moderator's is dropped. */
    private command(from: unknown, command: RoomCommand) {
        const room = this.room;
        if (!room || typeof from !== "string" || !this.moderates(from)) return;
        const asked = commandForVisitor(command, {
            sessionId: room.sessionId,
            userId: this.identity.userId,
            moderator: this.moderates(room.sessionId),
        });
        if (asked === "removed") {
            this.update({
                removed: true,
                status: "error",
                players: 0,
                contacts: [],
            });
            this.onRoom?.(null);
            void this.close();
        } else if (asked === "muted") {
            if (this.state.voiceState === "live") void this.toggleVoice();
        } else if (from !== room.sessionId) this.onCommand?.(from, command);
    }

    /** Moderators: remove someone from the room. False when not sent. */
    remove(sessionId: string) {
        if (!this.moderates(this.sessionId) || this.moderates(sessionId))
            return false;
        return this.sendChat(roomCommand(KICK_COMMAND, { sessionId }));
    }

    /** Moderators: turn someone's microphone off. They can turn it on again. */
    mute(sessionId: string) {
        if (!this.moderates(this.sessionId) || this.moderates(sessionId))
            return false;
        return this.sendDirect(
            sessionId,
            roomCommand(VOICE_STATE_COMMAND, { sessionId, action: MUTE_MIC })
        );
    }

    /** Moderators: a command for everyone in the room. */
    broadcast(packet: object) {
        return this.moderates(this.sessionId) && this.sendChat(packet);
    }

    onRelay(handler: GameRelayHandler | null) {
        this.relayHandler = handler;
    }

    /** Broadcast a game packet to everyone else in the room (rate limited). */
    relay(data: unknown) {
        const now = Date.now();
        // A game can't send chat in the visitor's name (gameSocial.ts).
        if (isPagePacket(data)) return false;
        if (!this.room || now - this.relayAt < RELAY_INTERVAL) return false;
        this.relayAt = now;
        try {
            this.room.send("chat-channel", data);
            return true;
        } catch {
            return false;
        }
    }

    /**
     * The visitor changed avatar during the visit (useGameAvatar.tsx): the
     * room is told, so everyone else's game hears the new one in `peers`,
     * and a reconnect joins with it.
     */
    setAvatar(avatarUrl: string) {
        if (typeof avatarUrl !== "string" || !avatarUrl) return;
        this.identity = { ...this.identity, avatarUrl };
        try {
            this.room?.send("VRM", avatarUrl);
        } catch {
            // Socket closing; the next room joins with the new avatar.
        }
    }

    setPose(pose: GamePose) {
        const last = this.pose;
        // The room holds the last pose. connect() resends it unconditionally.
        if (
            last &&
            last.x === pose.x &&
            last.y === pose.y &&
            last.z === pose.z &&
            last.h === pose.h &&
            last.a === pose.a
        )
            return;
        this.pose = pose;
        this.sendPose();
    }

    private sendPose() {
        if (!this.pose) return;
        const { x, y, z, h, a } = this.pose;
        try {
            this.room?.send("move", [x, y, z, h, a, true]);
        } catch {
            // Socket closing; the next room owns poses.
        }
    }

    /** Everyone else in the room, ready for the game's peer renderer. */
    samplePeers(): GamePeer[] {
        const room = this.room;
        const players = (room?.state as any)?.players;
        if (!room || !players?.forEach) {
            this.arrivals = [];
            this.visible.clear();
            return this.arrivals;
        }
        const peers: GamePeer[] = [];
        const mods = new Set<string>();
        const seen = new Set<string>();
        let unplaced = false;
        players.forEach((player: any, id: string) => {
            if (player.isAdmin === true) mods.add(id);
            if (id === room.sessionId) return;
            const pose = {
                x: finite(player.positionX),
                y: finite(player.positionY),
                z: finite(player.positionZ),
                h: finite(player.rotation),
                a: Math.max(
                    0,
                    Math.min(31, Math.round(finite(player.animation)))
                ),
            };
            // CyberPlayerState starts at -1. Only a move establishes a
            // renderable pose, even when it happens to be the origin.
            const placed = player.animation !== -1;
            const key = `${pose.x},${pose.y},${pose.z},${pose.h},${pose.a}`;
            const fresh = placed && this.last.get(id) !== key;
            if (placed) {
                seen.add(id);
                this.last.set(id, key);
                this.positions.set(id, { x: pose.x, z: pose.z });
                this.distances.set(
                    id,
                    Math.hypot(
                        pose.x - (this.pose?.x ?? 0),
                        pose.y - (this.pose?.y ?? 0),
                        pose.z - (this.pose?.z ?? 0)
                    )
                );
            } else unplaced = true;
            peers.push({
                id,
                ...pose,
                ...(Number.isInteger(player.moveMs) &&
                player.moveMs >= 0 &&
                player.moveMs <= 65535
                    ? { moveMs: player.moveMs }
                    : {}),
                name: decode(player.username) || "Visitor",
                pfp: typeof player.avatar === "string" ? player.avatar : "",
                vrm: typeof player.VRM === "string" ? player.VRM : "",
                fresh,
                talking: this.voice?.talking.talking(id) ?? false,
            });
        });
        for (const id of Array.from(this.last.keys()))
            if (!seen.has(id)) {
                this.last.delete(id);
                this.distances.delete(id);
                this.positions.delete(id);
            }
        // Reuse the existing room sample, before the game limits it to
        // nearby avatars. Movement alone must not re-render the chat.
        const { contacts } = this.state;
        const moderator = mods.has(room.sessionId);
        if (
            peers.length + 1 !== this.state.players ||
            moderator !== this.state.moderator ||
            peers.some(
                (peer, i) =>
                    peer.id !== contacts[i]?.id ||
                    peer.name !== contacts[i].name ||
                    peer.pfp !== contacts[i].avatar ||
                    mods.has(peer.id) !== !!contacts[i].mod
            )
        )
            this.update({
                moderator,
                players: peers.length + 1,
                contacts: peers.map(({ id, name, pfp }) => ({
                    id,
                    name,
                    avatar: pfp,
                    ...(mods.has(id) ? { mod: true } : {}),
                })),
            });
        this.voice?.updateVolumes();
        // Keep party membership independent of a game's first frame.
        this.arrivals = peers;
        const nearby = nearest(
            unplaced ? peers.filter((p) => seen.has(p.id)) : peers,
            this.peerLimit,
            this.distances,
            this.visible
        );
        this.visible.clear();
        for (let i = 0; i < nearby.length && i < PAGE_PEERS; i++)
            this.visible.add(nearby[i].id);
        return nearby;
    }

    // What the page's chat and voice layer needs (SocialRoom).
    sendChat(packet: object) {
        try {
            this.room?.send("chat-channel", packet);
            return !!this.room;
        } catch {
            return false;
        }
    }
    sendDirect(to: string, packet: object) {
        const room = this.room;
        if (
            !room ||
            !to ||
            to === room.sessionId ||
            !(room.state as any)?.players?.get?.(to)
        )
            return false;
        try {
            room.send("chat-peer", { to, data: packet });
            return true;
        } catch {
            return false;
        }
    }
    peerName(id: string) {
        return decode((this.room?.state as any)?.players?.get?.(id)?.username);
    }
    voiceState() {
        return this.state.voiceState;
    }
    goLive = async () => {
        if (this.state.voiceState !== "live") await this.toggleVoice();
    };
    voiceLevels() {
        return this.voice?.levels.levels() ?? [];
    }
    setVoiceGain(gain: ((id: string) => number | null) | null) {
        this.voiceGain = gain;
        this.voice?.updateVolumes();
    }
    /** Where the game placed each voice, for the voice plan's volume and pan. */
    setVoicePlace(place: ((id: string) => VoicePlace | null) | null) {
        this.voicePlace = place;
        this.voice?.updateVolumes();
    }
    /** The room's voice plan, or null in a room without one. */
    voicePlan() {
        return this.voice?.plan ?? null;
    }
    /** Join (or leave, with null) a voice group: a crew, a table. */
    joinVoiceArea(id: string | null, mode: "group" | "private" = "group") {
        try {
            this.room?.send("voice-area", id ? { id, mode } : null);
        } catch {}
    }
    /** The voice areas the game marks (multiplayer/src/voice/plan.ts). */
    setVoiceAreas(areas: unknown[]) {
        try {
            this.room?.send("voice-areas", areas);
        } catch {}
    }

    /** Join the voice mesh without a microphone, so you hear people nearby. */
    listen = () => this.voice?.listen() ?? Promise.resolve();
    /** Microphone on, or muted when it is on. */
    toggleVoice = async () => {
        if (this.held) return this.cancelResume();
        return this.voice?.toggle();
    };

    async close() {
        this.closed = true;
        this.cancelResume();
        if (this.retry) clearTimeout(this.retry);
        this.voice?.close();
        this.voice = null;
        const room = this.room;
        this.room = null;
        if (room)
            await Promise.race([
                Promise.resolve(room.leave(true)).catch(() => {}),
                new Promise((resolve) => setTimeout(resolve, 2000)),
            ]);
    }
}
