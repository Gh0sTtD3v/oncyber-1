/**
 * An AI bot's typed reply in a direct message, on its owner's own OpenAI
 * key: the same instructions and knowledge as its voice, told it is
 * texting one visitor. The key never leaves the server.
 *
 * Server only.
 */
import type { AiBotFields } from "@features/ai-avatar/aiBot";
import { knowledgeForPrompt } from "@features/ai-avatar/knowledge";
import type { SessionRefusal } from "./realtimeSession";

const OPENAI_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const TIMEOUT_MS = 30_000;
/** Longest reply kept; the chat shows it whole. */
export const MAX_REPLY_CHARS = 1200;

export function textModel(raw = process.env.AI_TEXT_MODEL): string {
    return raw && /^[A-Za-z0-9._-]{1,64}$/.test(raw) ? raw : "gpt-4.1-mini";
}

/** One message of the conversation so far, oldest first. */
export interface DirectTurn {
    from: "visitor" | "bot";
    text: string;
}

export type TextReplyResult =
    | { ok: true; text: string }
    | { ok: false; reason: SessionRefusal };

/** What every bot is told about direct messages. */
export const TEXT_INSTRUCTIONS =
    "A visitor is messaging you privately by text in the space's chat. " +
    "Reply in plain text, briefly: a few sentences at most, no markdown. " +
    "You can't walk or move while texting.";

/** Its instructions, its name, texting, and its knowledge, in that order. */
export function buildTextInstructions(
    character: Pick<AiBotFields, "name" | "instructions">,
    knowledge: string
): string {
    const parts = [
        character.instructions ||
            "You are a friendly interactive AI character in a 3D space.",
    ];
    if (character.name) parts.push(`Your name is ${character.name}.`);
    parts.push(TEXT_INSTRUCTIONS);
    if (knowledge)
        parts.push(
            `Use the following knowledge when answering:\n\n${knowledge}`
        );
    return parts.join("\n\n");
}

/** The reply's text from an OpenAI Responses answer. */
export function replyText(payload: any): string {
    if (typeof payload?.output_text === "string") return payload.output_text;
    const output = Array.isArray(payload?.output) ? payload.output : [];
    return output
        .flatMap((item: any) =>
            Array.isArray(item?.content) ? item.content : []
        )
        .filter(
            (part: any) =>
                part?.type === "output_text" && typeof part.text === "string"
        )
        .map((part: any) => part.text)
        .join("");
}

/** Why OpenAI refused, in the reasons the visitor's page knows. */
export function openAiRefusal(status: number, code: string): SessionRefusal {
    if (status === 401 || status === 403) return "key";
    if (status === 429)
        return /spend_limit|quota/i.test(code) ? "limit" : "busy";
    return "unavailable";
}

export async function textReply(
    {
        apiKey,
        exhibitId,
        character,
        knowledgeFiles,
        history,
    }: {
        apiKey: string | null;
        exhibitId: string;
        character: Pick<AiBotFields, "name" | "instructions">;
        knowledgeFiles: Array<{ name: string; text: string }>;
        history: DirectTurn[];
    },
    fetchImpl: typeof fetch = fetch
): Promise<TextReplyResult> {
    if (!apiKey) return { ok: false, reason: "no-key" };
    let response: Response;
    try {
        response = await fetchImpl(`${OPENAI_URL}/responses`, {
            method: "POST",
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                // Lets OpenAI attribute abuse to a space without anything else.
                "OpenAI-Safety-Identifier": `space:${exhibitId}`,
            },
            body: JSON.stringify({
                model: textModel(),
                instructions: buildTextInstructions(
                    character,
                    knowledgeForPrompt(knowledgeFiles)
                ),
                input: history.map((turn) => ({
                    role: turn.from === "visitor" ? "user" : "assistant",
                    content: turn.text,
                })),
                max_output_tokens: 500,
                store: false,
            }),
        });
    } catch (error) {
        console.warn(
            "[ai-text] OpenAI unreachable:",
            (error as Error)?.message ?? error
        );
        return { ok: false, reason: "unavailable" };
    }
    const payload: any = await response.json().catch(() => null);
    if (!response.ok) {
        const code = String(payload?.error?.code ?? "");
        // Why, for whoever runs the server; never the key.
        console.warn(
            `[ai-text] OpenAI answered ${response.status}`,
            code,
            payload?.error?.message ?? ""
        );
        return { ok: false, reason: openAiRefusal(response.status, code) };
    }
    const text = replyText(payload).trim().slice(0, MAX_REPLY_CHARS);
    if (!text) {
        console.warn("[ai-text] OpenAI returned no text");
        return { ok: false, reason: "unavailable" };
    }
    return { ok: true, text };
}
