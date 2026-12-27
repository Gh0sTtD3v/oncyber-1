/**
 * An AI bot's typed reply in a direct message, on its owner's own OpenAI
 * key: the same instructions, knowledge, artworks and tools (walk, play an
 * animation) as its voice, told it is texting one visitor. Tool calls are
 * checked here and answered, the reply is asked for again, and the page
 * carries out the actions. The key never leaves the server.
 *
 * Server only.
 */
import type { AiBotFields } from "@features/ai-avatar/aiBot";
import { knowledgeForPrompt } from "@features/ai-avatar/knowledge";
import {
    animationTool,
    checkToolCall,
    moveTool,
    type AvatarAction,
} from "@features/ai-avatar/avatarTools";
import { WALKING_INSTRUCTIONS, type SessionRefusal } from "./realtimeSession";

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
    | { ok: true; text: string; actions: AvatarAction[] }
    | { ok: false; reason: SessionRefusal };

/** What every bot is told about direct messages. */
export const TEXT_INSTRUCTIONS =
    "A visitor is messaging you privately by text in the space's chat. " +
    "Reply in plain text, briefly: a few sentences at most, no markdown. " +
    "When you use a tool, also say in a few words what you are doing.";

/** Rounds of tool calls before the reply must be text. */
const TOOL_ROUNDS = 2;

/**
 * Its instructions, its name, texting, walking, the space's artworks and
 * its knowledge, in that order.
 */
export function buildTextInstructions(
    character: Pick<AiBotFields, "name" | "instructions">,
    knowledge: string,
    artworks = ""
): string {
    const parts = [
        character.instructions ||
            "You are a friendly interactive AI character in a 3D space.",
    ];
    if (character.name) parts.push(`Your name is ${character.name}.`);
    parts.push(TEXT_INSTRUCTIONS);
    parts.push(WALKING_INSTRUCTIONS);
    if (artworks) parts.push(artworks);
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

/** The function calls in an OpenAI Responses answer. */
export function functionCalls(payload: any): any[] {
    const output = Array.isArray(payload?.output) ? payload.output : [];
    return output.filter(
        (item: any) =>
            item?.type === "function_call" && typeof item.call_id === "string"
    );
}

export async function textReply(
    {
        apiKey,
        exhibitId,
        character,
        knowledgeFiles,
        history,
        artworks = "",
        artworkTitles = [],
    }: {
        apiKey: string | null;
        exhibitId: string;
        character: Pick<AiBotFields, "name" | "instructions">;
        knowledgeFiles: Array<{ name: string; text: string }>;
        history: DirectTurn[];
        /** The space's artworks section (artworksPromptOf). */
        artworks?: string;
        /** The artworks it may walk to (artworkTitlesOf). */
        artworkTitles?: string[];
    },
    fetchImpl: typeof fetch = fetch
): Promise<TextReplyResult> {
    if (!apiKey) return { ok: false, reason: "no-key" };
    const instructions = buildTextInstructions(
        character,
        knowledgeForPrompt(knowledgeFiles),
        artworks
    );
    const tools = [animationTool(), moveTool(artworkTitles)];
    const input: any[] = history.map((turn) => ({
        role: turn.from === "visitor" ? "user" : "assistant",
        content: turn.text,
    }));
    const actions: AvatarAction[] = [];

    for (let round = 0; ; round++) {
        const last = round >= TOOL_ROUNDS;
        let response: Response;
        try {
            response = await fetchImpl(`${OPENAI_URL}/responses`, {
                method: "POST",
                signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    "Content-Type": "application/json",
                    // Lets OpenAI attribute abuse to a space and nothing else.
                    "OpenAI-Safety-Identifier": `space:${exhibitId}`,
                },
                body: JSON.stringify({
                    model: textModel(),
                    instructions,
                    input,
                    tools,
                    // The last round must answer in words.
                    tool_choice: last ? "none" : "auto",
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
        const calls = last ? [] : functionCalls(payload);
        if (!calls.length) {
            const text = replyText(payload).trim().slice(0, MAX_REPLY_CHARS);
            if (!text && !actions.length) {
                console.warn("[ai-text] OpenAI returned no text");
                return { ok: false, reason: "unavailable" };
            }
            return { ok: true, text, actions };
        }
        // Answer each call; the page carries out what was accepted.
        input.push(...(payload.output as any[]));
        for (const call of calls) {
            let args: any = {};
            try {
                args = JSON.parse(call.arguments || "{}");
            } catch {
                args = null;
            }
            const checked = checkToolCall(call.name, args, artworkTitles);
            if ("action" in checked) actions.push(checked.action);
            input.push({
                type: "function_call_output",
                call_id: call.call_id,
                output: JSON.stringify(
                    "action" in checked
                        ? { success: true }
                        : { success: false, error: checked.error }
                ),
            });
        }
    }
}
