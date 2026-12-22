/**
 * Secrets kept on the server for AI characters (a space's OpenAI key):
 * encrypted with AES-256-GCM under a key derived from SECRET_JWT_KEY, so a
 * leaked document alone doesn't leak them. Rotating SECRET_JWT_KEY means
 * entering them again.
 *
 * Server only.
 */
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
} from "crypto";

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

/** What editors see of a stored secret: its start and last four. */
export function secretHint(secret: string) {
    const start = secret.startsWith("sk-proj-")
        ? "sk-proj-"
        : secret.startsWith("sk-")
        ? "sk-"
        : "";
    return `${start}…${secret.slice(-4)}`;
}
