/**
 * Credits: what paid features on Oncyber are spent in. One credit is one
 * US cent. The rules here are pure; creditsServer.ts runs them in Firestore
 * transactions. Docs: docs/credits.md.
 *
 * Credits come in on a rail (a grant from Oncyber, a card, USDC later) and
 * are spent the same way whichever rail brought them. Every arrival is an
 * entry keyed by its rail and the rail's own reference (a payment id, a
 * transaction hash), so the same payment can never be credited twice.
 *
 * Spending is two steps: hold the price before the work starts, then
 * capture what the work actually cost (never more than was held) or
 * release the hold when it failed.
 */

/** One credit, in US dollars. */
export const CREDIT_USD = 0.01;

/** How credits arrive. Add a rail here before the site accepts it. */
export const RAILS = ["grant", "card", "usdc"] as const;
export type Rail = (typeof RAILS)[number];

export interface CreditAccount {
    /** Credits owned, including those on hold. */
    balance: number;
    /** Credits set aside for work that has not finished. */
    held: number;
}

export interface CreditHold {
    userId: string;
    amount: number;
    /** What it pays for: "playtest", "world-script", ... */
    feature: string;
    /** The thing it pays for: a job id, a request id. */
    ref: string;
    status: "open" | "captured" | "released";
}

export class CreditsError extends Error {
    constructor(message: string, readonly code: string) {
        super(message);
    }
}

export const EMPTY_ACCOUNT: CreditAccount = { balance: 0, held: 0 };

/** A stored account, read defensively. */
export function readAccount(value: unknown): CreditAccount {
    const v = (value || {}) as Record<string, unknown>;
    const n = (x: unknown) =>
        typeof x === "number" && Number.isFinite(x) && x > 0
            ? Math.floor(x)
            : 0;
    return { balance: n(v.balance), held: n(v.held) };
}

/** Credits that can be spent now. */
export const available = (account: CreditAccount) =>
    Math.max(0, account.balance - account.held);

const whole = (amount: number, what: string) => {
    if (!Number.isInteger(amount) || amount < 0 || amount > 10_000_000)
        throw new CreditsError(
            `${what} must be a whole number of credits`,
            "BAD_AMOUNT"
        );
    return amount;
};

/** The id of an arrival: one per payment, whatever the rail. */
export function arrivalId(rail: Rail, ref: string) {
    if (!RAILS.includes(rail))
        throw new CreditsError(`unknown rail ${rail}`, "BAD_RAIL");
    const clean = String(ref || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9:_.-]/g, "-")
        .slice(0, 200);
    if (!clean)
        throw new CreditsError("an arrival needs a reference", "BAD_REF");
    return `${rail}:${clean}`;
}

export function applyArrival(
    account: CreditAccount,
    amount: number
): CreditAccount {
    return {
        ...account,
        balance: account.balance + whole(amount, "an arrival"),
    };
}

export function applyHold(
    account: CreditAccount,
    amount: number
): CreditAccount {
    whole(amount, "a hold");
    if (available(account) < amount)
        throw new CreditsError(
            `This needs ${amount} credits; ${available(
                account
            )} are available.`,
            "NOT_ENOUGH_CREDITS"
        );
    return { ...account, held: account.held + amount };
}

/** Spend `cost` of an open hold and free the rest. */
export function applyCapture(
    account: CreditAccount,
    hold: CreditHold,
    cost: number
): { account: CreditAccount; hold: CreditHold } {
    if (hold.status !== "open")
        throw new CreditsError("this hold is already settled", "HOLD_SETTLED");
    const spent = Math.min(whole(cost, "a capture"), hold.amount);
    return {
        account: {
            balance: Math.max(0, account.balance - spent),
            held: Math.max(0, account.held - hold.amount),
        },
        hold: { ...hold, status: "captured" },
    };
}

export function applyRelease(
    account: CreditAccount,
    hold: CreditHold
): { account: CreditAccount; hold: CreditHold } {
    if (hold.status !== "open")
        throw new CreditsError("this hold is already settled", "HOLD_SETTLED");
    return {
        account: { ...account, held: Math.max(0, account.held - hold.amount) },
        hold: { ...hold, status: "released" },
    };
}

/**
 * USDC has 6 decimals: an amount in its smallest unit to whole credits,
 * rounded down.
 */
export function usdcToCredits(units: bigint | number) {
    const cents = BigInt(units) / BigInt(10_000);
    return Number(cents);
}
