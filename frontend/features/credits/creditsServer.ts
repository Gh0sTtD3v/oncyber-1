/**
 * Credits in Firestore: the rules of ledger.ts, each run in one transaction
 * so that requests made at once can't spend the same credits twice.
 *
 *   credits/{userId}         { balance, held, updatedAt }
 *   creditArrivals/{id}      one per payment: { userId, amount, rail, ref, by, createdAt }
 *                            (id = arrivalId(rail, ref), so a payment counts once)
 *   creditHolds/{holdId}     { userId, amount, feature, ref, status, cost?, createdAt, settledAt? }
 *
 * Docs: docs/credits.md.
 */
import { db } from "@utils/firebaseAdmin";
import {
    CreditAccount,
    CreditHold,
    CreditsError,
    Rail,
    applyArrival,
    applyCapture,
    applyHold,
    applyRelease,
    arrivalId,
    available,
    readAccount,
} from "./ledger";

const accounts = () => db.collection("credits");
const arrivals = () => db.collection("creditArrivals");
const holds = () => db.collection("creditHolds");

/** Credits a new account starts with, once (CREDITS_WELCOME, default 0). */
export function welcomeCredits(
    env: Record<string, string | undefined> = process.env
) {
    const n = Number(env.CREDITS_WELCOME);
    return Number.isInteger(n) && n > 0 && n <= 100_000 ? n : 0;
}

export async function creditAccount(userId: string) {
    if (welcomeCredits())
        await addCredits({
            userId,
            amount: welcomeCredits(),
            rail: "grant",
            ref: `welcome-${userId}`,
            by: "welcome",
        }).catch(() => null);
    const doc = await accounts().doc(userId).get();
    const account = readAccount(doc.exists ? doc.data() : null);
    return { ...account, available: available(account) };
}

/**
 * Credits arriving on a rail. Idempotent: the same rail and reference is
 * counted once, and asking again answers what was counted then.
 */
export async function addCredits(input: {
    userId: string;
    amount: number;
    rail: Rail;
    ref: string;
    /** Who or what added them: an admin's account, "welcome", a payment webhook. */
    by: string;
}): Promise<{ added: boolean; account: CreditAccount }> {
    const id = arrivalId(input.rail, input.ref);
    const accountRef = accounts().doc(input.userId);
    const arrivalRef = arrivals().doc(id);
    return db.runTransaction(async (t) => {
        const [arrival, doc] = [
            await t.get(arrivalRef),
            await t.get(accountRef),
        ];
        const account = readAccount(doc.exists ? doc.data() : null);
        if (arrival.exists) return { added: false, account };
        const next = applyArrival(account, input.amount);
        t.set(arrivalRef, {
            userId: input.userId,
            amount: input.amount,
            rail: input.rail,
            ref: String(input.ref).slice(0, 200),
            by: String(input.by).slice(0, 120),
            createdAt: Date.now(),
        });
        t.set(accountRef, { ...next, updatedAt: Date.now() }, { merge: true });
        return { added: true, account: next };
    });
}

/** Sets credits aside for a piece of work. Throws NOT_ENOUGH_CREDITS. */
export async function holdCredits(input: {
    userId: string;
    amount: number;
    feature: string;
    ref: string;
}): Promise<string> {
    const accountRef = accounts().doc(input.userId);
    const holdRef = holds().doc();
    await db.runTransaction(async (t) => {
        const doc = await t.get(accountRef);
        const next = applyHold(
            readAccount(doc.exists ? doc.data() : null),
            input.amount
        );
        t.set(accountRef, { ...next, updatedAt: Date.now() }, { merge: true });
        const hold: CreditHold = { ...input, status: "open" };
        t.set(holdRef, { ...hold, createdAt: Date.now() });
    });
    return holdRef.id;
}

async function settle(
    holdId: string,
    how: (
        account: CreditAccount,
        hold: CreditHold
    ) => { account: CreditAccount; hold: CreditHold },
    cost: number
) {
    const holdRef = holds().doc(holdId);
    return db.runTransaction(async (t) => {
        const holdDoc = await t.get(holdRef);
        if (!holdDoc.exists) throw new CreditsError("no such hold", "NO_HOLD");
        const hold = holdDoc.data() as CreditHold;
        const accountRef = accounts().doc(hold.userId);
        const doc = await t.get(accountRef);
        const result = how(readAccount(doc.exists ? doc.data() : null), hold);
        t.set(
            accountRef,
            { ...result.account, updatedAt: Date.now() },
            { merge: true }
        );
        t.set(
            holdRef,
            { status: result.hold.status, cost, settledAt: Date.now() },
            { merge: true }
        );
        return result.account;
    });
}

/** Spends what the work cost (at most what was held) and frees the rest. */
export const captureHold = (holdId: string, cost: number) =>
    settle(holdId, (account, hold) => applyCapture(account, hold, cost), cost);

/** The work did not happen: the credits go back. */
export const releaseHold = (holdId: string) => settle(holdId, applyRelease, 0);
