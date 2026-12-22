/**
 * An AI bot: a character made in the AI bots dashboard (/ai-bots) by its
 * owner, who also sets the OpenAI key it talks with. Any AI avatar in a
 * space the owner edits can speak as it. Shared by the browser and the
 * server.
 */

/** The voices a session can speak with. */
export const AI_VOICES = [
    "marin",
    "cedar",
    "alloy",
    "ash",
    "ballad",
    "coral",
    "echo",
    "sage",
    "shimmer",
    "verse",
] as const;
export type AiVoice = (typeof AI_VOICES)[number];

export const AI_BOT_LIMITS = {
    name: 40,
    instructions: 4000,
    spellings: 10,
    /** Bots per account. */
    bots: 50,
} as const;

/** "bot_" and 16 lower-case letters or digits. */
export const BOT_ID_PATTERN = /^bot_[a-z0-9]{16}$/;

export function isBotId(value: unknown): value is string {
    return typeof value === "string" && BOT_ID_PATTERN.test(value);
}

/** What its owner sets. */
export interface AiBotFields {
    name: string;
    instructions: string;
    voice: AiVoice;
    /** It answers only when addressed by name (or a spelling). */
    nameGated: boolean;
    /** Other ways its name gets written or heard ("Romi", "Romee"). */
    altSpellings: string[];
}

export interface AiBot extends AiBotFields {
    id: string;
    createdAt: number;
    updatedAt: number;
}

export const DEFAULT_BOT_FIELDS: AiBotFields = {
    name: "",
    instructions: "",
    voice: "marin",
    nameGated: false,
    altSpellings: [],
};

function text(value: unknown, max: number): string {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

const oneLine = (value: unknown, max: number) =>
    text(value, max).replace(/\s+/g, " ");

/** Spellings as typed (a list, or one comma-separated line), tidied. */
export function normalizeSpellings(value: unknown): string[] {
    const list = Array.isArray(value)
        ? value
        : typeof value === "string"
        ? value.split(",")
        : [];
    const clean = list
        .map((v) => oneLine(v, AI_BOT_LIMITS.name))
        .filter(Boolean);
    return Array.from(new Set(clean)).slice(0, AI_BOT_LIMITS.spellings);
}

/** Stored or typed fields tidied, with defaults for what is missing. */
export function normalizeBotFields(raw: unknown): AiBotFields {
    const it = (raw && typeof raw === "object" ? raw : {}) as Record<
        string,
        unknown
    >;
    return {
        name: oneLine(it.name, AI_BOT_LIMITS.name),
        instructions: text(it.instructions, AI_BOT_LIMITS.instructions),
        voice: (AI_VOICES as readonly unknown[]).includes(it.voice)
            ? (it.voice as AiVoice)
            : "marin",
        nameGated: it.nameGated === true,
        altSpellings: normalizeSpellings(it.altSpellings),
    };
}

/** What to call a bot in lists: its name, else "Untitled bot". */
export function botLabel(bot: { name?: string }): string {
    return bot?.name?.trim() || "Untitled bot";
}
