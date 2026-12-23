import { db } from "@utils/firebaseAdmin";
import type { LiveDraft, LiveStatus } from "@features/games/live/gameLive";

/**
 * Live drafts (features/games/live/gameLive.ts), one document per account
 * and game, written and read only by that account:
 *
 *   gameLive/<game>/drafts/<userId>
 *       { version, at, code, note?, files?, status? }
 *
 * `status` is what the account's open page said about the swap of that
 * version; a new push clears it.
 */
const draftOf = (game: string, userId: string) =>
    db.collection("gameLive").doc(game).collection("drafts").doc(userId);

/** Keep `code` as the account's newest draft of `game`; its version. */
export async function pushLiveDraft(
    game: string,
    userId: string,
    code: string,
    about: { note?: string; files?: string[] } = {}
): Promise<LiveDraft> {
    const ref = draftOf(game, userId);
    return db.runTransaction(async (transaction) => {
        const before = await transaction.get(ref);
        const version = ((before.data()?.version as number) ?? 0) + 1;
        const draft = {
            version,
            at: Date.now(),
            code,
            ...(about.note ? { note: about.note } : {}),
            ...(about.files?.length ? { files: about.files } : {}),
        };
        transaction.set(ref, draft);
        return { version, at: draft.at };
    });
}

/**
 * The account's newest draft of `game`: always its version, note, files
 * and status; its code only when newer than `after`.
 */
export async function pullLiveDraft(
    game: string,
    userId: string,
    after: number
): Promise<LiveDraft | null> {
    const snapshot = await draftOf(game, userId).get();
    if (!snapshot.exists) return null;
    const { version, at, code, note, files, status } =
        snapshot.data() as LiveDraft;
    return {
        version,
        at,
        ...(note ? { note } : {}),
        ...(files?.length ? { files } : {}),
        ...(status ? { status } : {}),
        ...(version > after ? { code } : {}),
    };
}

/**
 * Keep what the open page said about the swap of a version. Only for the
 * newest draft: a report about an older one is dropped. True when kept.
 */
export async function reportLiveStatus(
    game: string,
    userId: string,
    status: LiveStatus
): Promise<boolean> {
    const ref = draftOf(game, userId);
    return db.runTransaction(async (transaction) => {
        const draft = await transaction.get(ref);
        if (!draft.exists || draft.data()?.version !== status.version)
            return false;
        transaction.update(ref, { status });
        return true;
    });
}
