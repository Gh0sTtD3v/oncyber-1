import { z } from "zod";
import crypto from "crypto";
import { proc, NoApi } from "@utils/rpc/server";
import { db } from "@utils/firebaseAdmin";
import { CHALLENGE } from "@features/cli-auth/request";

/**
 * Wrangler-style CLI authorization: a local CLI process can't hold your
 * session cookie, so it opens a browser to a consent page instead. That
 * page (already authenticated, normal cookie session) calls this to mint a
 * short-lived, single-use code; the browser then redirects to the CLI's own
 * localhost callback carrying that code. The CLI exchanges it for a real
 * token via `exchange.ts` — a separate call, since the CLI process itself
 * is never authenticated the way this one is.
 *
 * No scoped permissions, deliberately (per the "no need for permissions,
 * just direct connect" call) — the exchanged token is a normal 30-day
 * session token for the account that authorized it, identical in shape and
 * privilege to what a browser sign-in mints (see `accounts/authenticate`).
 * Every CLI operation still goes through the exact same per-exhibit
 * editor/owner checks as a browser session would (`get.ts`, `update.ts`,
 * `snapshot.ts`) — least-privilege by reusing existing authorization, not by
 * a new scoping system.
 *
 * A terminal the browser cannot be redirected to (a coding agent in the
 * cloud, a machine reached over SSH) has the person carry the code over by
 * hand. Such a code passes through places a redirect on localhost never
 * does (a chat, a clipboard), so it is bound to that terminal: the terminal
 * makes a secret, sends only its SHA-256 here as `challenge`, and
 * `exchange` takes the code only together with the secret. Seen by anyone
 * else, the code is worth nothing.
 */

const CODE_TTL_MS = 5 * 60 * 1000;

/**
 * An approval made for one terminal (a code with a challenge) waits as
 * long as the link that asked for it. The person may click Authorize on
 * their phone while the terminal is not asking: an agent's run ended, a
 * laptop slept. It is worth nothing without the terminal's secret, so
 * waiting costs nothing; five minutes lost the approval and had the
 * person click twice.
 */
const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

/** How long a stored code can still be taken. */
const codeLife = (data: { challenge?: string }) =>
    data?.challenge ? APPROVAL_TTL_MS : CODE_TTL_MS;

export const authorize = proc({
    auth: true,
    cors: true,

    schema: z.object({
        challenge: z.string().regex(CHALLENGE).optional(),
    }),

    async handler({ challenge }) {
        // One account per link: a link someone else already approved is
        // refused, so a stranger who saw it can't race the person to it.
        if (challenge) {
            const earlier = await db
                .collection("cliAuthCodes")
                .where("challenge", "==", challenge)
                .limit(5)
                .get();
            if (earlier.docs.some((doc) => doc.data().userId !== this.userId))
                throw new Error(
                    "This sign-in link was already approved by another " +
                        "account. Ask your agent for a new link."
                );
        }
        const code = crypto.randomBytes(24).toString("base64url");

        await db
            .collection("cliAuthCodes")
            .doc(code)
            .set({
                userId: this.userId,
                createdAt: Date.now(),
                used: false,
                ...(challenge ? { challenge } : {}),
            });

        return { code };
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;

export { CODE_TTL_MS, APPROVAL_TTL_MS, codeLife };
