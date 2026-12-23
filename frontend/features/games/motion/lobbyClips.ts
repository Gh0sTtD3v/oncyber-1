/**
 * The lobby's own animation clips, as a game gets them.
 *
 * Oncyber's walk, run, jump, wave and emotes are Oncyber's own files, and
 * games made with Oncyber's kits may play them. A game does not carry a
 * copy: its page hands the clips over when it asks (useGameMotion.ts), from
 * the very files the lobby loads, so a visitor's browser fetches them once
 * for the lobby and every game, and every game moves as the lobby does the
 * day the lobby's motion changes.
 *
 * Pure: no fetch and no three.js. The avatar kit's own copy for a page
 * with no site behind it (the check's, games/kits/avatar/motion) is built
 * from these same rules by games/kits/avatar/scripts/sync-motion.mjs.
 */

/** The sets a page hands over. */
export const MOTION_SETS = ["locomotion", "emotes"] as const;
export type MotionSet = (typeof MOTION_SETS)[number];

/** The lobby's files, by address on the site: the ones the lobby itself loads. */
export const LOBBY_MOTION_FILES = {
    packs: [
        "/lobby/locomotion/core.0e2fa3a1be67.lcp",
        "/lobby/locomotion/air.2dccf421740f.lcp",
    ],
    native: "/lobby/native-avatar-motion.json",
    emotes: "/lobby/native-avatar-emotes.json",
} as const;

/** The avatar kit's name for each locomotion clip, and the lobby's. */
export const KIT_LOCOMOTION = {
    IDLE: "IDLE",
    IDLE_CC0: "IDLE_CC0",
    IDLE_ONCYBER: "IDLE_ONCYBER",
    WALK: "WALK",
    RUN: "RUN",
    SPRINT: "SPRINT",
    JUMP: "JUMP_IDLE",
    // The second jump, in the air, as the lobby does it.
    DOUBLE_JUMP: "JUMP_DOUBLE",
    FALL: "FALLING",
    JUMP_WALKING: "JUMP_WALKING",
    JUMP_RUNNING: "JUMP_RUNNING",
    JUMP_SPRINTING: "JUMP_SPRINTING",
    DROP_IDLE: "DROP_IDLE",
    DROP_WALKING: "DROP_WALKING",
    DROP_RUNNING: "DROP_RUNNING",
    DROP_SPRINTING: "DROP_SPRINTING",
    DROP_WALKING_ROLL: "DROP_WALKING_ROLL",
    DROP_RUNNING_ROLL: "DROP_RUNNING_ROLL",
    DROP_SPRINTING_ROLL: "DROP_SPRINTING_ROLL",
} as const;

export interface LobbyClip {
    name: string;
    duration: number;
    tracks: Array<{ name: string; times: number[]; values: number[] }>;
    [key: string]: unknown;
}
export type LobbyClips = Record<string, LobbyClip>;

/**
 * The kit's locomotion set from the lobby's decoded packs and its native
 * file (the wave): each clip under the name the kit plays it by.
 */
export function kitLocomotion(
    packed: LobbyClips,
    native: LobbyClips
): LobbyClips {
    const clips: LobbyClips = {};
    for (const [name, source] of Object.entries(KIT_LOCOMOTION)) {
        const clip = packed[source];
        if (!clip) throw new Error(`The lobby has no ${source} clip`);
        clips[name] = { ...clip, name, uuid: `kit-${name}` };
    }
    if (!native.WAVING) throw new Error("The lobby has no WAVING clip");
    clips.WAVING = native.WAVING;
    return clips;
}
