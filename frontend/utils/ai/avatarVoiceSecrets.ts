/**
 * AI avatar project secrets: the console credential each voiced avatar uses.
 * Studio sends a secret once; it is stored here and never sent back to any
 * browser, only a short hint ("psk_…a1b2") so editors can tell it is set.
 *
 * Storage: `aiAvatarSecrets/{exhibitId}` = `{ avatars: { [avatarId]:
 * { secret, hint, updatedAt } } }`, read and written only here with the
 * Admin SDK. Firestore security rules must not let clients read this
 * collection. The secret is also encrypted (AES-256-GCM, key derived from
 * SECRET_JWT_KEY), so a leaked document alone does not leak it; rotating
 * SECRET_JWT_KEY means entering the secrets again.
 *
 * Copies of a space (duplicate, template) don't carry the secrets over.
 *
 * Server only.
 */
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
} from "crypto";
import { firestore } from "firebase-admin";
import { db } from "@utils/firebaseAdmin";

export const VOICE_SECRETS_COLLECTION = "aiAvatarSecrets";

/** Console project secrets start with psk_. */
const SECRET_PATTERN = /^psk_[A-Za-z0-9_\-.]{8,256}$/;

export function isProjectSecret(value: unknown): value is string {
    return typeof value === "string" && SECRET_PATTERN.test(value);
}

/** What editors see of a stored secret. */
export function secretHint(secret: string) {
    return `psk_…${secret.slice(-4)}`;
}

/** A plain byte view (Node's Buffer type doesn't satisfy the crypto types). */
const bytes = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.length);

function key() {
    const base = process.env.SECRET_JWT_KEY;
    if (!base) throw new Error("SECRET_JWT_KEY is not set");
    return bytes(
        createHash("sha256").update(`ai-avatar-secrets\n${base}`).digest()
    );
}

/** `iv.tag.body`, each base64. */
export function sealSecret(secret: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), bytes(iv));
    const body =
        cipher.update(secret, "utf8", "base64") + cipher.final("base64");
    return [
        iv.toString("base64"),
        cipher.getAuthTag().toString("base64"),
        body,
    ].join(".");
}

/** The secret, or null when it can't be opened (e.g. the key changed). */
export function openSecret(sealed: unknown): string | null {
    if (typeof sealed !== "string") return null;
    const [iv, tag, body] = sealed.split(".");
    if (!iv || !tag || !body) return null;
    try {
        const decipher = createDecipheriv(
            "aes-256-gcm",
            key(),
            bytes(Buffer.from(iv, "base64"))
        );
        decipher.setAuthTag(bytes(Buffer.from(tag, "base64")));
        return decipher.update(body, "base64", "utf8") + decipher.final("utf8");
    } catch {
        return null;
    }
}

const ref = (exhibitId: string) =>
    db.collection(VOICE_SECRETS_COLLECTION).doc(exhibitId);

const field = (avatarId: string) =>
    new firestore.FieldPath("avatars", avatarId);

export async function getAvatarVoiceSecret(
    exhibitId: string,
    avatarId: string
): Promise<string | null> {
    const doc = await ref(exhibitId).get();
    return openSecret(doc.get(field(avatarId))?.secret);
}

export async function avatarVoiceSecretHint(
    exhibitId: string,
    avatarId: string
): Promise<string | null> {
    const doc = await ref(exhibitId).get();
    const hint = doc.get(field(avatarId))?.hint;
    return typeof hint === "string" ? hint : null;
}

export async function setAvatarVoiceSecret(
    exhibitId: string,
    avatarId: string,
    secret: string
): Promise<string> {
    const hint = secretHint(secret);
    await ref(exhibitId).set(
        {
            avatars: {
                [avatarId]: {
                    secret: sealSecret(secret),
                    hint,
                    updatedAt: Date.now(),
                },
            },
        },
        { merge: true }
    );
    return hint;
}

export async function clearAvatarVoiceSecret(
    exhibitId: string,
    avatarId: string
) {
    const doc = ref(exhibitId);
    if (!(await doc.get()).exists) return;
    await doc.update(field(avatarId), firestore.FieldValue.delete());
}
