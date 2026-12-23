/**
 * The townsfolk's answers: one short line from the model, in character
 * (features/cafeTerrace/townsfolk.ts). Signed-in visitors only, a few dozen
 * lines a day each, paid from the deployment's own OpenRouter key and
 * written to the same usage ledger as world scripts. Anyone else, or a
 * deployment with no key, hears the townsperson's own written lines.
 */
import { db } from "@utils/firebaseAdmin";
import { personaBrief, type Persona } from "@features/cafeTerrace/townsfolk";

import { parkBrief, parkWorker } from "@features/games/townsfolk/parkCast";
import { readGestureTag } from "@features/games/townsfolk/gestures";

export const TOWNSFOLK_FEATURE = "townsfolk";
const DEFAULT_MODEL = "anthropic/claude-haiku-4.5";
const DEFAULT_DAILY_LIMIT = 60;
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

type Env = Record<string, string | undefined>;

export type Turn = { from: "visitor" | "townsperson"; text: string };

const dayKey = (now = new Date()) =>
    now.toISOString().slice(0, 10).replace(/-/g, "");

export function dailyLimit(env: Env = process.env) {
    const setting = env.TOWNSFOLK_DAILY_LIMIT?.trim();
    if (!setting) return DEFAULT_DAILY_LIMIT;
    const value = Number(setting);
    return Number.isSafeInteger(value) && value >= 0
        ? value
        : DEFAULT_DAILY_LIMIT;
}

export const townsfolkModel = (env: Env = process.env) =>
    env.TOWNSFOLK_MODEL || DEFAULT_MODEL;

/** Counts one line against today's, before the model is asked. */
export async function reserveLine(
    userId: string,
    limit = dailyLimit()
): Promise<boolean> {
    const ref = db
        .collection("aiUsageDaily")
        .doc(`${userId}_${TOWNSFOLK_FEATURE}_${dayKey()}`);
    return db.runTransaction(async (transaction) => {
        const usage = await transaction.get(ref);
        const used = usage.exists ? Number(usage.data()?.requests) || 0 : 0;
        if (used >= limit) return false;
        transaction.set(
            ref,
            {
                userId,
                feature: TOWNSFOLK_FEATURE,
                day: dayKey(),
                requests: used + 1,
            },
            { merge: true }
        );
        return true;
    });
}

/** The conversation as the model reads it: the last few turns, trimmed. */
export function townsfolkMessages(
    persona: Persona,
    turns: Turn[],
    activity?: string
) {
    const attendant = parkWorker(persona.cast);
    const recent = turns
        .filter((turn) => turn.text?.trim())
        .slice(attendant ? -15 : -10)
        .map((turn) => ({
            role: turn.from === "visitor" ? "user" : "assistant",
            content: turn.text.trim().slice(0, 400),
        }));
    return [
        {
            role: "system",
            content: attendant
                ? parkBrief(persona, activity)
                : personaBrief(persona),
        },
        ...recent,
    ];
}

/** One spoken line, cleaned: no quotes round it, no stage directions. */
export function cleanLine(text: string) {
    return text
        .replace(/\*[^*]{0,80}\*/g, "")
        .replace(/\([^)]{0,80}\)/g, "")
        .replace(/^\s*["“]|["”]\s*$/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 400);
}

export async function askTownsperson(
    persona: Persona,
    turns: Turn[],
    fetcher: typeof fetch = fetch,
    env: Env = process.env,
    activity?: string
) {
    const model = townsfolkModel(env);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 15_000);
    try {
        const response = await fetcher(OPENROUTER_URL, {
            method: "POST",
            signal: stop.signal,
            headers: {
                Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
                "Content-Type": "application/json",
                "X-Title": "Oncyber townsfolk",
            },
            body: JSON.stringify({
                model,
                temperature: 0.8,
                max_tokens: 160,
                usage: { include: true },
                messages: townsfolkMessages(persona, turns, activity),
            }),
        });
        const body = await response.json().catch((): any => null);
        // A park worker's reply opens with a gesture tag (gestures.ts).
        const { text: said, gesture } = readGestureTag(
            String(body?.choices?.[0]?.message?.content || "")
        );
        const text = cleanLine(said);
        const usage = {
            model:
                typeof body?.model === "string"
                    ? body.model.slice(0, 80)
                    : model,
            promptTokens: Number(body?.usage?.prompt_tokens) || 0,
            completionTokens: Number(body?.usage?.completion_tokens) || 0,
            costUsd: Number.isFinite(Number(body?.usage?.cost))
                ? Number(body.usage.cost)
                : null,
        };
        return {
            text: response.ok ? text : "",
            gesture: response.ok && text ? gesture : undefined,
            usage,
        };
    } finally {
        clearTimeout(timer);
    }
}

export async function recordLine(
    userId: string,
    usage: Awaited<ReturnType<typeof askTownsperson>>["usage"],
    ok: boolean
) {
    await db
        .collection("aiUsage")
        .add({
            ...usage,
            userId,
            feature: TOWNSFOLK_FEATURE,
            ok,
            createdAt: Date.now(),
        })
        .catch((error) => console.error("aiUsage", error));
}
