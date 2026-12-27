/**
 * The rules voiced avatars follow in a room, kept free of browser APIs so
 * every visitor reaches the same answer from the same inputs.
 */

/** Room commands (sent to everyone, the sender included). */
export const VOICE_HOST_COMMAND = "AI_VOICE_HOST";
export const VOICE_ANIMATION_COMMAND = "AI_VOICE_ANIMATION";
export const VOICE_CAPTION_COMMAND = "AI_VOICE_CAPTION";
/** What a voiced avatar heard, for the chat transcript. */
export const VOICE_HEARD_COMMAND = "AI_VOICE_HEARD";
/** Where a voiced avatar walks (every visitor walks their own copy). */
export const VOICE_MOVE_COMMAND = "AI_VOICE_MOVE";
/** A visitor asks the room's host to carry out what a message reply asked for. */
export const VOICE_DIRECT_ACTIONS_COMMAND = "AI_DIRECT_ACTIONS";

/** A visitor able to run the voices says so this often… */
export const HOST_HEARTBEAT_MS = 10_000;
/** …and is forgotten after this long without a word. */
export const HOST_EXPIRY_MS = 25_000;

/** A spoken line, whole (a room command carries up to 8 KB). */
export const CAPTION_MAX = 2000;
export const NAME_MAX = 40;

/** Avatar names as sent to the room: strings only, short, one line. */
export function beatNames(value: unknown): Record<string, string> {
    const names: Record<string, string> = {};
    if (!value || typeof value !== "object" || Array.isArray(value))
        return names;
    Object.entries(value as Record<string, unknown>)
        .slice(0, 50)
        .forEach(([id, name]) => {
            if (typeof name !== "string") return;
            const clean = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
            if (clean) names[id] = clean;
        });
    return names;
}

/** Animations the model may ask for, and the avatar clip each plays. */
export const VOICE_ANIMATIONS: Record<string, string> = {
    idle: "avatar:idle",
    walk: "avatar:walk",
    wave: "avatar:wave",
    dance: "avatar:dance",
    sit: "avatar:sit",
    cheer: "avatar:cheer",
    point: "avatar:point",
};

export interface HostBeat {
    sessionId: string;
    /** Avatars whose voice is connected on that visitor. */
    live: string[];
    /** Of those, the ones that answer only when named. */
    gated: string[];
    /** Their names from the dashboard, by avatar. */
    names: Record<string, string>;
    at: number;
}

/**
 * Who runs the room's AI voices. Of the visitors who recently said they can
 * (their mic is on), one already running voices keeps the job, so
 * conversations aren't cut when someone else turns their mic on; otherwise
 * the smallest session id. Everyone computes the same answer, so no one has
 * to be told; when that visitor leaves, the next one takes over.
 */
export function pickVoiceHost(
    beats: Iterable<HostBeat>,
    now: number
): string | null {
    let live: string | null = null;
    let any: string | null = null;
    for (const beat of beats) {
        if (now - beat.at > HOST_EXPIRY_MS) continue;
        if (any === null || beat.sessionId < any) any = beat.sessionId;
        if (beat.live.length && (live === null || beat.sessionId < live))
            live = beat.sessionId;
    }
    return live ?? any;
}

function words(text: string) {
    return text
        .toLowerCase()
        .replace(/[.,!?;:()[\]{}"'`“”‘’]/g, " ")
        .split(/\s+/)
        .filter(Boolean);
}

/**
 * Whether a sentence speaks to this character: it is named before any of
 * the others. "Romy and Maya, what do you think?" wakes Romy only, so two
 * characters don't answer over each other.
 */
export function isAddressed(
    transcript: string,
    own: string[],
    others: string[]
): boolean {
    if (!transcript) return false;
    for (const word of words(transcript)) {
        if (own.includes(word)) return true;
        if (others.includes(word)) return false;
    }
    return false;
}

/** A clip name the avatar can play, or null. */
export function voiceAnimation(name: unknown): string | null {
    return typeof name === "string" &&
        Object.prototype.hasOwnProperty.call(VOICE_ANIMATIONS, name)
        ? VOICE_ANIMATIONS[name]
        : null;
}

/** A caption as sent to the room. */
export function captionText(text: unknown): string {
    return typeof text === "string"
        ? text.replace(/\s+/g, " ").trim().slice(0, CAPTION_MAX)
        : "";
}
