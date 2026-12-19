/**
 * The AI console that owns voiced avatars: each bot's instructions,
 * knowledge, voice and spending cap live there. This server asks it for a
 * short-lived voice session token with the avatar's project secret, so the
 * secret never reaches a browser, and passes usage reports on.
 *
 * The console's address is the server-only `AI_CONSOLE_URL`.
 *
 * Server only.
 */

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
    /** The other characters in the project, same form. */
    otherTriggers: string[];
}

export type ConsoleRefusal =
    /** No console configured, or it failed. */
    | "unavailable"
    /** The owner's monthly cap is used up. */
    | "limit"
    /** The project secret was refused. */
    | "secret"
    /** The bot is unknown to the project. */
    | "bot";

export type ConsoleResult<T> =
    | { ok: true; value: T }
    | { ok: false; reason: ConsoleRefusal };

const TIMEOUT_MS = 10_000;
const DEFAULT_MODEL = "gpt-realtime";
const MAX_TRIGGERS = 20;

type Fetch = typeof fetch;

/** The console's base URL: https only, except on this machine. */
export function consoleUrl(raw = process.env.AI_CONSOLE_URL): string | null {
    if (!raw) return null;
    try {
        const url = new URL(raw);
        const local = ["localhost", "127.0.0.1", "[::1]"].includes(
            url.hostname
        );
        if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
            return null;
        return url.toString().replace(/\/+$/, "");
    } catch {
        return null;
    }
}

/** Names as the name gate compares them: lower case, no spaces. */
export function triggerWords(names: unknown): string[] {
    if (!Array.isArray(names)) return [];
    const words = names
        .filter((n): n is string => typeof n === "string")
        .map((n) => n.replace(/\s+/g, "").toLowerCase().slice(0, 40))
        .filter(Boolean);
    return Array.from(new Set(words)).slice(0, MAX_TRIGGERS);
}

function text(value: unknown, max: number) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function post(
    path: string,
    secret: string,
    body: unknown,
    fetchImpl: Fetch
) {
    const base = consoleUrl();
    if (!base) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchImpl(`${base}${path}`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${secret}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        const json = await response.json().catch(() => null);
        return { status: response.status, ok: response.ok, json };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export async function requestVoiceSession(
    { secret, botId }: { secret: string; botId: string },
    fetchImpl: Fetch = fetch
): Promise<ConsoleResult<VoiceSession>> {
    const res = await post("/realtime/session", secret, { botId }, fetchImpl);
    if (!res) return { ok: false, reason: "unavailable" };
    if (!res.ok) {
        if (res.json?.error?.code === "SPEND_LIMIT_EXCEEDED")
            return { ok: false, reason: "limit" };
        if (res.status === 401 || res.status === 403)
            return { ok: false, reason: "secret" };
        if (res.status === 404) return { ok: false, reason: "bot" };
        return { ok: false, reason: "unavailable" };
    }
    const body = res.json ?? {};
    const token = text(body.value, 4096);
    if (!token) return { ok: false, reason: "unavailable" };
    const name = text(body.name, 40);
    const model = text(body.model, 64);
    const triggers = triggerWords([name, ...(body.altSpellings || [])]);
    return {
        ok: true,
        value: {
            token,
            model: /^[A-Za-z0-9._-]+$/.test(model) ? model : DEFAULT_MODEL,
            name,
            nameGated: body.nameGated === true,
            triggers,
            // A sibling sharing one of its own words would silence it.
            otherTriggers: triggerWords(body.otherNames).filter(
                (word) => !triggers.includes(word)
            ),
        },
    };
}

/** Pass a response's token count on; failures are only logged. */
export async function reportVoiceUsage(
    {
        secret,
        botId,
        tokens,
    }: { secret: string; botId: string; tokens: number },
    fetchImpl: Fetch = fetch
): Promise<boolean> {
    const res = await post(
        "/realtime/usage",
        secret,
        { botId, tokens },
        fetchImpl
    );
    if (!res?.ok) console.warn("[ai-console] usage report failed", res?.status);
    return !!res?.ok;
}
