import { z } from "zod";
import { db } from "@utils/firebaseAdmin";
import { NoApi, proc } from "@utils/rpc/server";
import { gamesPreviewEnabled } from "@features/games/gamesPreview";
import { publishedSavedKeys } from "@features/games/publish/publishedGamesServer";
import {
    declaredSavedKeys,
    runSavedCall,
    type SavedDoc,
    type SavedQuotaDoc,
    type SavedTransaction,
} from "@features/games/saved/savedDataServer";

/**
 * Saved data for games (docs/games/saved-data.md). The rules live in
 * features/games/saved/savedDataServer.ts; these procedures give them a Firestore
 * transaction and the caller's account.
 *
 * Collections: `gameSaved` (one document per value) and `gameSavedQuota`
 * (one per account). Only the Admin SDK touches them.
 *
 * Games are hidden at launch, and so is what they save: where game pages do
 * not answer (`gamesPreviewEnabled`), neither procedure reads or writes, and
 * each answers as it does for a game that declared nothing.
 *
 * A catalogued game's keys are in savedData.declared.json. A game published
 * from outside the repository has its own on its record, held to what a
 * published game may keep (`publishedSaved`: each visitor's own values).
 */
const HIDDEN = { ok: false, reason: "undeclared" } as const;
const VALUES = "gameSaved";
const QUOTAS = "gameSavedQuota";

const call = z.object({
    game: z.string().max(63),
    party: z.string().max(80).optional(),
    key: z.string().max(32),
});

/**
 * The declarations a call is held to: the catalogue's, which no published
 * game can shadow, else the published game's own. `undefined` leaves
 * `runSavedCall` to the catalogue alone.
 */
async function declarationsFor(
    game: string
): Promise<Record<string, unknown> | undefined> {
    if (declaredSavedKeys(game)) return undefined;
    const published = await publishedSavedKeys(game);
    return published ? { [game]: published } : undefined;
}

function transaction(tx: FirebaseFirestore.Transaction): SavedTransaction {
    const value = (id: string) => db.collection(VALUES).doc(id);
    const quota = (userId: string) => db.collection(QUOTAS).doc(userId);
    return {
        async getValue(id) {
            const doc = await tx.get(value(id));
            if (!doc.exists) return null;
            const data = doc.data();
            return {
                ...data,
                expiresAt: data.expiresAt?.toDate?.() ?? undefined,
            } as SavedDoc;
        },
        setValue(id, doc) {
            if (doc) tx.set(value(id), doc);
            else tx.delete(value(id));
        },
        async getQuota(userId) {
            const doc = await tx.get(quota(userId));
            return doc.exists ? (doc.data() as SavedQuotaDoc) : null;
        },
        setQuota(userId, doc) {
            tx.set(quota(userId), doc);
        },
    };
}

/** Reads one declared key. Visitor keys need a session; shared keys don't. */
export const savedRead = proc({
    auth: false,
    schema: call,
    async handler({ game, party, key }) {
        if (!gamesPreviewEnabled()) return HIDDEN;
        const declared = await declarationsFor(game);
        return db.runTransaction(
            (tx) =>
                runSavedCall(
                    transaction(tx),
                    { game, party, request: { op: "get", key } },
                    this.userId,
                    undefined,
                    declared
                ),
            { readOnly: true }
        );
    },
});

/** Sets or removes one declared key, compare-and-set for shared scopes. */
export const savedWrite = proc({
    auth: true,
    schema: call.extend({
        op: z.enum(["set", "remove"]),
        stateVersion: z.number().int().optional(),
        // Checked for shape and size against the game's declaration.
        value: z.unknown().optional(),
        ifRevision: z.number().int().nonnegative().optional(),
    }),
    async handler({ game, party, ...request }) {
        if (!gamesPreviewEnabled()) return HIDDEN;
        const declared = await declarationsFor(game);
        return db.runTransaction((tx) =>
            runSavedCall(
                transaction(tx),
                { game, party, request },
                this.userId,
                undefined,
                declared
            )
        );
    },
});

export default NoApi;
