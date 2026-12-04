import { db } from "@utils/firebaseAdmin";
import type { LiveDraft } from "@features/games/live/gameLive";

/**
 * Live drafts (features/games/live/gameLive.ts), one document per account
 * and game, written and read only by that account:
 *
 *   gameLive/<game>/drafts/<userId>   { version, at, code }
 */
const draftOf = (game: string, userId: string) =>
    db.collection("gameLive").doc(game).collection("drafts").doc(userId);

/** Keep `code` as the account's newest draft of `game`; its version. */
export async function pushLiveDraft(
    game: string,
    userId: string,
    code: string
): Promise<LiveDraft> {
    const ref = draftOf(game, userId);
    return db.runTransaction(async (transaction) => {
        const before = await transaction.get(ref);
        const version = ((before.data()?.version as number) ?? 0) + 1;
        const draft = { version, at: Date.now(), code };
        transaction.set(ref, draft);
        return { version, at: draft.at };
    });
}

/** The account's newest draft of `game`: its code only when newer than `after`. */
export async function pullLiveDraft(
    game: string,
    userId: string,
    after: number
): Promise<LiveDraft | null> {
    const snapshot = await draftOf(game, userId).get();
    if (!snapshot.exists) return null;
    const { version, at, code } = snapshot.data() as Required<LiveDraft>;
    return version > after ? { version, at, code } : { version, at };
}
