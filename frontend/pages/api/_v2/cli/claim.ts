import { z } from "zod";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { proc, NoApi } from "@utils/rpc/server";
import { db } from "@utils/firebaseAdmin";
import { codeLife } from "./authorize";

/**
 * A sign-in by link, finished without carrying the code back. A terminal
 * the browser cannot reach (a coding agent in the cloud) printed a link
 * naming a challenge, the SHA-256 of a secret it kept (authorize.ts). Once
 * the person approves on the page, the code made for that challenge is
 * waiting here: the terminal asks with the secret itself and gets the
 * session. Nobody else can: the secret never left the terminal.
 *
 * `pending` while the person has not approved yet; the terminal asks again.
 * The approval waits a day for it (`APPROVAL_TTL_MS`), so the terminal need
 * not be asking at the moment of the click.
 */
export const claim = proc({
    auth: false,
    cors: true,

    schema: z.object({
        verifier: z.string().min(43).max(128),
    }),

    async handler({ verifier }) {
        const challenge = crypto
            .createHash("sha256")
            .update(verifier)
            .digest()
            .toString("base64url");
        const found = await db
            .collection("cliAuthCodes")
            .where("challenge", "==", challenge)
            .limit(5)
            .get();
        const now = Date.now();
        const fresh = found.docs.filter((doc) => {
            const data = doc.data();
            return !data.used && now - data.createdAt <= codeLife(data);
        });
        // Approved from two accounts: someone else saw the link and got
        // there first. Signing the terminal into either could put the
        // person's work in a stranger's account, so neither is taken.
        if (new Set(fresh.map((doc) => doc.data().userId)).size > 1)
            throw new Error(
                "This sign-in link was approved by more than one account. " +
                    "Start again with a new link and keep it to yourself."
            );
        const waiting = fresh[0];
        if (!waiting) return { pending: true as const };
        return db.runTransaction(async (transaction) => {
            const doc = await transaction.get(waiting.ref);
            const data = doc.data();
            if (!doc.exists || data.used) return { pending: true as const };
            transaction.update(waiting.ref, { used: true });
            const token = jwt.sign(
                { user: data.userId },
                process.env.SECRET_JWT_KEY,
                { expiresIn: "30d" }
            );
            return { pending: false as const, token, userId: data.userId };
        });
    },
});

/**
 * Not found, All apis are accessible from index file
 */
export default NoApi;
