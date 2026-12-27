/**
 * An avatar's AI settings, stored on its artwork data as `ai` and set in
 * Studio: which bot it speaks as and how it behaves in the space. Who the
 * bot is (name, instructions, voice, knowledge) and the OpenAI key it uses
 * are set by the bot's owner in the AI bots dashboard. Shared by the
 * browser and the server (no three.js here): the server reads them from the
 * saved space, never from the request.
 */
import { isBotId } from "./aiBot";

export interface AiAvatarSettings {
    /** Visitors can talk to it. */
    enabled: boolean;
    /** Signed-out visitors may talk too (each conversation costs the owner). */
    allowGuests: boolean;
    /** The bot it speaks as ("bot_…"), or "" when none is chosen. */
    botId: string;
    /**
     * How far it hears visitors (m, along the floor). Farther away they
     * don't reach the model at all: no transcription, no reply, no cost.
     */
    hearingRange: number;
    /** It hears everyone in the space, wherever they are (no range). */
    global: boolean;
    /**
     * Single player: each visitor talks to it on their own. Only they hear
     * it, and what is said stays in their own chat. Every visitor runs a
     * conversation of their own (each one costs the owner), only while they
     * are within its hearing range.
     */
    private: boolean;
    /** Walking pace (m/s for a person-sized avatar; bigger ones go faster). */
    walkSpeed: number;
    /**
     * How fast its legs move for that pace, as a multiple of the matched
     * rate: up if its feet slide forward, down if they slide back.
     */
    stride: number;
}

/** Hearing range limits and default (m). */
export const HEARING_RANGE = { min: 1, max: 30, default: 5 } as const;
/** Walk speed limits and default (m/s). */
export const WALK_SPEED = { min: 0.5, max: 3, default: 1.4 } as const;
/** Stride limits and default (a multiple of the matched animation rate). */
export const STRIDE = { min: 0.5, max: 2, default: 1 } as const;

export const DEFAULT_AI_AVATAR: AiAvatarSettings = {
    enabled: false,
    allowGuests: false,
    botId: "",
    hearingRange: HEARING_RANGE.default,
    global: false,
    private: false,
    walkSpeed: WALK_SPEED.default,
    stride: STRIDE.default,
};

/** A number clamped to limits, rounded to 0.1; the default when unusable. */
function inRange(
    value: unknown,
    limits: { min: number; max: number; default: number }
): number {
    const n = typeof value === "string" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) return limits.default;
    const clamped = Math.min(limits.max, Math.max(limits.min, n));
    return Math.round(clamped * 10) / 10;
}

/** A hearing range as stored or typed, clamped; the default when unusable. */
export function normalizeHearingRange(value: unknown): number {
    const n = typeof value === "string" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n))
        return HEARING_RANGE.default;
    const clamped = Math.min(HEARING_RANGE.max, Math.max(HEARING_RANGE.min, n));
    return Math.round(clamped * 10) / 10;
}

/** Stored settings tidied, with defaults for what is missing. */
export function normalizeAiAvatar(raw: unknown): AiAvatarSettings {
    if (raw == null || typeof raw !== "object") return { ...DEFAULT_AI_AVATAR };
    const it = raw as Record<string, unknown>;
    return {
        enabled: it.enabled === true,
        allowGuests: it.allowGuests === true,
        botId: isBotId(it.botId) ? it.botId : "",
        hearingRange: normalizeHearingRange(it.hearingRange),
        global: it.global === true,
        private: it.private === true,
        walkSpeed: inRange(it.walkSpeed, WALK_SPEED),
        stride: inRange(it.stride, STRIDE),
    };
}

/** True when the artwork data describes an avatar visitors can talk to. */
export function isAiAvatar(data: any): boolean {
    return normalizeAiAvatar(data?.ai).enabled;
}

/** True when the avatar talks out loud: AI on, with a bot chosen. */
export function hasAiVoice(data: any): boolean {
    const ai = normalizeAiAvatar(data?.ai);
    return ai.enabled && !!ai.botId;
}

/**
 * What to call it until its bot's name is known (the bot's name replaces it
 * once a voice session starts): the avatar's own, or "Guide".
 */
export function aiAvatarName(data: any): string {
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    // Uploaded avatars keep their file name ("sunshine.vrm").
    return name.replace(/\.(vrm|glb|gltf)$/i, "").slice(0, 40) || "Guide";
}
