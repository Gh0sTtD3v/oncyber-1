import { createHmac, timingSafeEqual } from "crypto";

/**
 * The address a live page hands its game's frame for one draft
 * (docs/games/live.md): `/api/games/live/<game>/<token>.js`. The frame is
 * sandboxed and sends no cookie, so the address itself is the permission:
 * it names the account, the game and the draft's version, lasts
 * `LIVE_TOKEN_MS`, and is signed with the site's session secret.
 */
export const LIVE_TOKEN_MS = 15 * 60 * 1000;

export interface LiveTicket {
    game: string;
    user: string;
    version: number;
    /** Expiry, ms since the epoch. */
    expires: number;
}

const encode = (text: string) => Buffer.from(text).toString("base64url");
const sign = (body: string, secret: string) =>
    createHmac("sha256", secret)
        .update(`gameLive:${body}`)
        .digest()
        .toString("base64url");

export function liveToken(ticket: LiveTicket, secret: string): string {
    if (!secret) throw new Error("No session secret to sign with");
    const body = encode(
        JSON.stringify([
            ticket.game,
            ticket.user,
            ticket.version,
            ticket.expires,
        ])
    );
    return `${body}.${sign(body, secret)}`;
}

/** The ticket a token carries, or null if it is not one this site signed, or has expired. */
export function readLiveToken(
    token: unknown,
    secret: string,
    now = Date.now()
): LiveTicket | null {
    if (!secret || typeof token !== "string" || token.length > 1024)
        return null;
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra !== undefined) return null;
    const expected = new Uint8Array(Buffer.from(sign(body, secret)));
    const given = new Uint8Array(Buffer.from(signature));
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
        return null;
    try {
        const [game, user, version, expires] = JSON.parse(
            Buffer.from(body, "base64url").toString()
        );
        if (
            typeof game !== "string" ||
            typeof user !== "string" ||
            !Number.isInteger(version) ||
            typeof expires !== "number" ||
            expires < now
        )
            return null;
        return { game, user, version, expires };
    } catch {
        return null;
    }
}

/** The frame's address for a draft. */
export const liveDraftUrl = (game: string, token: string) =>
    `/api/games/live/${game}/${token}.js`;
