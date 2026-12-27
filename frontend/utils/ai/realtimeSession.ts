/**
 * Starts an AI bot's voice session with OpenAI, on its owner's own OpenAI
 * key: builds its instructions (with its knowledge) here and asks OpenAI for
 * a short-lived token the visitor's browser connects with. The key never
 * leaves the server; the session's setup comes from the saved bot, never
 * from the request.
 *
 * Server only.
 */
import type { AiBotFields } from "@features/ai-avatar/aiBot";
import { knowledgeForPrompt } from "@features/ai-avatar/knowledge";

const OPENAI_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const TIMEOUT_MS = 15_000;
const MAX_TRIGGERS = 20;

export function realtimeModel(raw = process.env.AI_REALTIME_MODEL): string {
    return raw && /^[A-Za-z0-9._-]{1,64}$/.test(raw) ? raw : "gpt-realtime";
}

/** What a browser needs to open a voice session for one avatar. */
export interface VoiceSession {
    /** Ephemeral model token: one session, valid for about a minute. */
    token: string;
    model: string;
    name: string;
    /** It answers only when addressed by name. */
    nameGated: boolean;
    /** Its name and spellings, lower case without spaces. */
    triggers: string[];
    /** The other characters in the space, same form. */
    otherTriggers: string[];
}

export type SessionRefusal =
    /** The bot's owner has no OpenAI key. */
    | "no-key"
    /** OpenAI refused the key. */
    | "key"
    /** The OpenAI account's spending limit is reached. */
    | "limit"
    /** OpenAI's rate limit. */
    | "busy"
    | "unavailable";

export type SessionResult =
    | { ok: true; value: VoiceSession }
    | { ok: false; reason: SessionRefusal };

/** Names as the name gate compares them: lower case, no spaces. */
export function triggerWords(names: unknown): string[] {
    if (!Array.isArray(names)) return [];
    const words = names
        .filter((n): n is string => typeof n === "string")
        .map((n) => n.replace(/\s+/g, "").toLowerCase().slice(0, 40))
        .filter(Boolean);
    return Array.from(new Set(words)).slice(0, MAX_TRIGGERS);
}

/**
 * What every character is told about walking (the `move` tool its page
 * offers), so it uses it without each bot's instructions having to say so.
 */
export const WALKING_INSTRUCTIONS =
    "You can walk around this space with the move tool: to the visitor " +
    "talking to you, to an artwork by its title, around nearby, or back to " +
    "your own spot. Use it when someone asks you to come along, to show " +
    "them something or to take them to an artwork, and walk to an artwork " +
    "before you talk about it. If a walk fails, say so briefly.";

/**
 * Its instructions, the name gate, walking, the space's artworks and its
 * knowledge, in that order.
 */
export function buildInstructions(
    character: Pick<
        AiBotFields,
        "name" | "instructions" | "nameGated" | "altSpellings"
    >,
    knowledge: string,
    artworks = ""
): string {
    const parts = [
        character.instructions ||
            "You are a friendly interactive AI character in a 3D space.",
    ];
    if (character.name) parts.push(`Your name is ${character.name}.`);
    if (character.nameGated && character.name) {
        const names = [character.name, ...character.altSpellings].join(", ");
        parts.push(
            `Only respond when addressed by one of these names: ${names}. ` +
                "Otherwise stay silent."
        );
    }
    parts.push(WALKING_INSTRUCTIONS);
    if (artworks) parts.push(artworks);
    if (knowledge)
        parts.push(
            `Use the following knowledge when answering:\n\n${knowledge}`
        );
    return parts.join("\n\n");
}

export function buildSessionConfig(
    character: AiBotFields,
    knowledge: string,
    model = realtimeModel(),
    artworks = ""
) {
    return {
        session: {
            type: "realtime",
            model,
            instructions: buildInstructions(character, knowledge, artworks),
            output_modalities: ["audio"],
            audio: {
                input: {
                    transcription: { model: "gpt-4o-mini-transcribe" },
                    turn_detection: {
                        type: "server_vad",
                        // Name gated: the browser decides after checking the
                        // transcript for its name.
                        create_response: !character.nameGated,
                        interrupt_response: !character.nameGated,
                    },
                },
                output: { voice: character.voice },
            },
        },
    };
}

export async function startVoiceSession(
    {
        apiKey,
        exhibitId,
        character,
        knowledgeFiles,
        otherNames,
        artworks = "",
    }: {
        apiKey: string | null;
        exhibitId: string;
        character: AiBotFields;
        knowledgeFiles: Array<{ name: string; text: string }>;
        /** The other characters' names and spellings in this space. */
        otherNames: string[];
        /** The space's artworks section (artworksPromptOf). */
        artworks?: string;
    },
    fetchImpl: typeof fetch = fetch
): Promise<SessionResult> {
    if (!apiKey) return { ok: false, reason: "no-key" };
    const model = realtimeModel();
    let response: Response;
    try {
        response = await fetchImpl(`${OPENAI_URL}/realtime/client_secrets`, {
            method: "POST",
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                // Lets OpenAI attribute abuse to a space without anything else.
                "OpenAI-Safety-Identifier": `space:${exhibitId}`,
            },
            body: JSON.stringify(
                buildSessionConfig(
                    character,
                    knowledgeForPrompt(knowledgeFiles),
                    model,
                    artworks
                )
            ),
        });
    } catch (error) {
        console.warn(
            "[ai-voice] OpenAI unreachable:",
            (error as Error)?.message ?? error
        );
        return { ok: false, reason: "unavailable" };
    }
    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
        const code = String(payload?.error?.code ?? "");
        // Why, for whoever runs the server; never the key.
        console.warn(
            `[ai-voice] OpenAI answered ${response.status}`,
            code,
            payload?.error?.message ?? ""
        );
        if (response.status === 401 || response.status === 403)
            return { ok: false, reason: "key" };
        if (response.status === 429)
            return {
                ok: false,
                reason: /spend_limit|quota/i.test(code) ? "limit" : "busy",
            };
        return { ok: false, reason: "unavailable" };
    }
    const token = payload?.value ?? payload?.client_secret?.value;
    if (typeof token !== "string" || !token) {
        console.warn("[ai-voice] OpenAI returned no session token");
        return { ok: false, reason: "unavailable" };
    }
    const triggers = triggerWords([character.name, ...character.altSpellings]);
    return {
        ok: true,
        value: {
            token,
            model,
            name: character.name,
            nameGated: character.nameGated && triggers.length > 0,
            triggers,
            // A sibling sharing one of its own words would silence it.
            otherTriggers: triggerWords(otherNames).filter(
                (word) => !triggers.includes(word)
            ),
        },
    };
}
