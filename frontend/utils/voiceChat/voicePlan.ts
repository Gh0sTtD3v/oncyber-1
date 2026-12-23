/**
 * The browser's side of the room's voice plan (multiplayer/src/voice/plan.ts):
 * reads the `voice-plan` message and turns it into volume and left/right.
 * Plan: docs/voice-crowded-worlds.md
 */

export type VoicePlanMode = "near" | "area" | "murmur" | "stage";

export interface VoicePlanPeer {
    id: string;
    /** We hear them. */
    hear: boolean;
    /** They hear us: our microphone goes to them. */
    send: boolean;
    mode: VoicePlanMode;
}

export interface VoicePlan {
    /** Hearing circle, metres. */
    radius: number;
    /** Lowest volume of a heard voice while few people are around. */
    floor: number;
    /** Room units in a metre. */
    unitsPerMeter: number;
    area: { id: string; mode: string; count: number } | null;
    peers: Map<string, VoicePlanPeer>;
}

const PEER_HEAR = 1,
    PEER_SEND = 2,
    PEER_AREA = 4,
    PEER_MURMUR = 8,
    PEER_STAGE = 16;
/** A room never connects one browser to more than this. */
export const VOICE_PLAN_PEERS_MAX = 256;

const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

export function readVoicePlan(message: any): VoicePlan | null {
    if (!message || typeof message !== "object" || !Array.isArray(message.p))
        return null;
    const radius = finite(message.r) && message.r >= 0 ? message.r : 0;
    const unitsPerMeter =
        finite(message.u) && message.u > 0 && message.u < 1000 ? message.u : 1;
    const floor =
        finite(message.f) && message.f >= 0 && message.f <= 1 ? message.f : 0;
    const peers = new Map<string, VoicePlanPeer>();
    for (const entry of message.p.slice(0, VOICE_PLAN_PEERS_MAX)) {
        if (!Array.isArray(entry)) continue;
        const [id, bits] = entry;
        if (typeof id !== "string" || !id || !finite(bits)) continue;
        peers.set(id, {
            id,
            hear: !!(bits & PEER_HEAR),
            send: !!(bits & PEER_SEND),
            mode:
                bits & PEER_AREA
                    ? "area"
                    : bits & PEER_MURMUR
                    ? "murmur"
                    : bits & PEER_STAGE
                    ? "stage"
                    : "near",
        });
    }
    const a = message.a;
    const area =
        Array.isArray(a) && typeof a[0] === "string" && typeof a[1] === "string"
            ? {
                  id: a[0].slice(0, 64),
                  mode: a[1],
                  count: finite(a[2]) ? a[2] : 0,
              }
            : null;
    return { radius, floor, unitsPerMeter, area, peers };
}

/** Full volume this close, metres. */
export const VOICE_NEAR = 3;
/** Volume at the edge of the hearing circle... */
export const VOICE_EDGE = 0.15;
/** ...falling to silence this far past it, metres. */
export const VOICE_TAIL = 4;
/** Voices outside your group area. */
export const VOICE_MURMUR = 0.2;

/**
 * How loud a peer is: full within 3 m, a gentle fade to 15% at the edge of
 * the hearing circle, silent 4 m past it; never below the plan's floor while
 * heard. Area and stage voices are full whatever the distance.
 */
export function planVolume(
    plan: VoicePlan | null,
    id: string,
    meters: number
): number {
    const peer = plan?.peers.get(id);
    if (!plan || !peer?.hear) return 0;
    if (peer.mode === "area" || peer.mode === "stage") return 1;
    const d = meters >= 0 ? meters : Infinity;
    const edge = Math.max(VOICE_NEAR + 1, plan.radius);
    let volume: number;
    if (d <= VOICE_NEAR) volume = 1;
    else if (d <= edge)
        // a curve that stays loud longer than a line, then settles at the edge
        volume =
            VOICE_EDGE +
            (1 - VOICE_EDGE) *
                (1 - (d - VOICE_NEAR) / (edge - VOICE_NEAR)) ** 2;
    else volume = Math.max(0, VOICE_EDGE * (1 - (d - edge) / VOICE_TAIL));
    volume = Math.max(volume, plan.floor);
    return peer.mode === "murmur" ? volume * VOICE_MURMUR : volume;
}

/** Most of a voice that goes to one ear, so nobody vanishes into one side. */
export const VOICE_PAN_MAX = 0.6;

/**
 * Left (-) or right (+) for a voice at `speaker`, heard from `listener`
 * facing heading `h` (radians about y; 0 looks down -z, as a three.js
 * camera does).
 */
export function planPan(
    listener: { x: number; z: number; h: number },
    speaker: { x: number; z: number }
): number {
    const dx = speaker.x - listener.x,
        dz = speaker.z - listener.z;
    const length = Math.hypot(dx, dz);
    if (!(length > 0.01)) return 0;
    const right = Math.cos(listener.h) * dx - Math.sin(listener.h) * dz;
    return Math.max(-1, Math.min(1, right / length)) * VOICE_PAN_MAX;
}

/** Phones keep distance-only volume: panned voice on a loudspeaker risks echo. */
export function isPhone() {
    if (typeof navigator === "undefined") return false;
    return (
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
        (typeof matchMedia === "function" &&
            matchMedia("(pointer: coarse)").matches &&
            !matchMedia("(pointer: fine)").matches)
    );
}

/** Left/right on desktop unless turned off (`?voicepan=0` or the setting). */
export function wantsPan() {
    if (isPhone()) return false;
    try {
        if (/[?&]voicepan=0\b/.test(globalThis.location?.search || ""))
            return false;
        return globalThis.localStorage?.getItem("oncyber.voicePan") !== "0";
    } catch {
        return true;
    }
}
