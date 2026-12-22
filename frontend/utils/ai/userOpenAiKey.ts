/**
 * An account's OpenAI API key: what its AI bots' conversations are billed
 * to. Its owner sends it once from the AI bots dashboard; it is stored here,
 * encrypted, and never sent back to any browser, only a hint ("sk-…a1b2").
 *
 * Storage: `aiUserKeys/{userId}` = `{ sealed, hint, updatedAt }`, read and
 * written only here with the Admin SDK. Firestore security rules must not
 * let clients read this collection.
 *
 * Server only.
 */
import { db } from "@utils/firebaseAdmin";
import { openSecret, sealSecret, secretHint } from "./sealedSecrets";

export const USER_KEYS_COLLECTION = "aiUserKeys";

const OPENAI_URL = process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
const CHECK_TIMEOUT_MS = 10_000;

/** OpenAI keys: "sk-…" (project keys "sk-proj-…"). */
const KEY_PATTERN = /^sk-[A-Za-z0-9_\-]{20,300}$/;

export function looksLikeOpenAiKey(value: unknown): value is string {
    return typeof value === "string" && KEY_PATTERN.test(value);
}

export type KeyCheck = "ok" | "refused" | "unreachable";

/** Asks OpenAI whether the key works, with one cheap read. */
export async function checkOpenAiKey(
    key: string,
    fetchImpl: typeof fetch = fetch
): Promise<KeyCheck> {
    try {
        const response = await fetchImpl(`${OPENAI_URL}/models`, {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        });
        if (response.ok) return "ok";
        if (response.status === 401 || response.status === 403)
            return "refused";
        return "unreachable";
    } catch {
        return "unreachable";
    }
}

// Account ids are wallet addresses in mixed case: one document per account.
const ref = (userId: string) =>
    db.collection(USER_KEYS_COLLECTION).doc(userId.toLowerCase());

export async function getUserOpenAiKey(userId: string): Promise<string | null> {
    const doc = await ref(userId).get();
    return openSecret(doc.get("sealed"));
}

export async function userOpenAiKeyHint(
    userId: string
): Promise<string | null> {
    const doc = await ref(userId).get();
    const hint = doc.get("hint");
    return typeof hint === "string" ? hint : null;
}

export async function setUserOpenAiKey(
    userId: string,
    key: string
): Promise<string> {
    const hint = secretHint(key);
    await ref(userId).set({
        sealed: sealSecret(key),
        hint,
        updatedAt: Date.now(),
    });
    return hint;
}

export async function clearUserOpenAiKey(userId: string) {
    await ref(userId).delete();
}
