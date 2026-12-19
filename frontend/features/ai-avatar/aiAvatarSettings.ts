/**
 * An avatar's AI settings, stored on its artwork data as `ai` and set in
 * Studio. Shared by the browser and the server (no three.js here): the
 * server reads them from the saved space, never from the request.
 */
export interface AiAvatarSettings {
    /** Visitors can talk to it. */
    enabled: boolean;
    /** What it calls itself; the avatar's own name when empty. */
    name: string;
    /** Who it is and how it speaks, written by the space's editors. */
    persona: string;
    /** Signed-out visitors may talk too (each message costs money). */
    allowGuests: boolean;
    /** It may walk visitors to artworks and present them. */
    guide: boolean;
    /**
     * Its voice: the bot's ID in the AI console. Public; the project secret
     * that goes with it is kept on the server (utils/ai/avatarVoiceSecrets).
     * Empty when it has no voice.
     */
    botId: string;
}

export const AI_AVATAR_LIMITS = {
    name: 40,
    persona: 1200,
    /** One visitor message. */
    message: 500,
    /** Earlier messages sent along for context (both sides). */
    history: 12,
} as const;

export const DEFAULT_AI_AVATAR: AiAvatarSettings = {
    enabled: false,
    name: "",
    persona: "",
    allowGuests: false,
    guide: true,
    botId: "",
};

/** What a console bot ID may look like ("bot_a1b2c3d4e5f6g7h8"). */
export const BOT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

/** A bot ID as typed, or "" when it can't be one. */
export function normalizeBotId(value: unknown): string {
    const id = typeof value === "string" ? value.trim() : "";
    return BOT_ID_PATTERN.test(id) ? id : "";
}

function text(value: unknown, max: number) {
    return typeof value === "string"
        ? value.replace(/\r\n?/g, "\n").trim().slice(0, max)
        : "";
}

/** Stored settings tidied, with defaults for what is missing. */
export function normalizeAiAvatar(raw: unknown): AiAvatarSettings {
    if (raw == null || typeof raw !== "object") return { ...DEFAULT_AI_AVATAR };
    const it = raw as Record<string, unknown>;
    return {
        enabled: it.enabled === true,
        // One line: it is shown as a label.
        name: text(it.name, AI_AVATAR_LIMITS.name).replace(/\s+/g, " "),
        persona: text(it.persona, AI_AVATAR_LIMITS.persona),
        allowGuests: it.allowGuests === true,
        guide: it.guide !== false,
        botId: normalizeBotId(it.botId),
    };
}

/** True when the artwork data describes an avatar visitors can talk to. */
export function isAiAvatar(data: any): boolean {
    return normalizeAiAvatar(data?.ai).enabled;
}

/** True when the avatar talks out loud (it has a console bot). */
export function hasAiVoice(data: any): boolean {
    const ai = normalizeAiAvatar(data?.ai);
    return ai.enabled && !!ai.botId;
}

/** The name it goes by: its own, then the artwork's, then "Guide". */
export function aiAvatarName(data: any): string {
    const own = normalizeAiAvatar(data?.ai).name;
    if (own) return own;
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    // Uploaded avatars keep their file name ("sunshine.vrm").
    return name.replace(/\.(vrm|glb|gltf)$/i, "").slice(0, 40) || "Guide";
}
