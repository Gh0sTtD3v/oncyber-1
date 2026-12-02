import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { isSiteAdmin } from "@utils/siteAdmins";
import { addCredits, creditAccount } from "@features/credits/creditsServer";
import { RAILS } from "@features/credits/ledger";
import {
    MAX_REVIEW_SHOTS,
    PRICES,
    quote as priceOf,
} from "@features/games/playtest/pricing";
import {
    claimJob,
    finishJob,
    isWorker,
    paidReview,
    queueRun,
    readJob,
} from "@features/games/playtest/playtestServer";

const { siteOrigin } = require("@utils/siteOrigin");

const profiles = z
    .array(z.enum(["desktop", "phone"]))
    .min(1)
    .max(2);
const shot = z.object({
    name: z.string().max(60),
    profile: z.enum(["desktop", "phone"]),
    image: z.string().max(400_000),
});
const review = z.object({
    game: z.string().max(80),
    shots: z.array(shot).min(1).max(MAX_REVIEW_SHOTS),
    known: z.array(z.string().max(300)).max(40).default([]),
});

/** What a run would cost, and what this account can spend. */
export const quote = proc({
    auth: true,
    schema: z.object({
        cloud: z.boolean(),
        profiles: z.number().int().min(1).max(2),
        seconds: z.number().min(0).max(600),
        reviewShots: z.number().int().min(0).max(MAX_REVIEW_SHOTS),
    }),
    async handler(input) {
        const account = await creditAccount(this.userId);
        return {
            ...priceOf(input),
            available: account.available,
            prices: PRICES,
        };
    },
});

/** This account's credits. */
export const balance = proc({
    auth: true,
    schema: z.object({}).optional(),
    async handler() {
        return creditAccount(this.userId);
    },
});

/** The AI reviewer on screenshots from a play test run anywhere. */
export const reviewShots = proc({
    auth: true,
    schema: review,
    async handler(input) {
        return paidReview(this.userId, input as any, `review-${Date.now()}`);
    },
});

/** A play test in Oncyber's cloud, of a game this account published. */
export const queue = proc({
    auth: true,
    schema: z.object({
        game: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/),
        profiles: profiles.default(["desktop", "phone"]),
        seconds: z.number().int().min(10).max(300).default(60),
        reviewShots: z.number().int().min(0).max(MAX_REVIEW_SHOTS).default(0),
    }),
    async handler(input) {
        return queueRun(this.userId, input as any, siteOrigin());
    },
});

/** A cloud play test's state and, when done, its report. */
export const job = proc({
    auth: true,
    schema: z.object({ job: z.string().min(1).max(64) }),
    async handler({ job }) {
        return readJob(this.userId, job);
    },
});

/** Site admins give credits (the grant rail). Idempotent per reference. */
export const grant = proc({
    auth: true,
    schema: z.object({
        userId: z.string().min(1).max(120),
        amount: z.number().int().min(1).max(100_000),
        ref: z.string().min(1).max(120),
    }),
    async handler({ userId, amount, ref }) {
        if (!isSiteAdmin(this.userId))
            throw new Error("Only site admins give credits.");
        return addCredits({
            userId: userId.toLowerCase(),
            amount,
            rail: RAILS[0],
            ref,
            by: this.userId,
        });
    },
});

// The worker's two calls: no account, the deployment's worker secret.
const worker = z.object({
    secret: z.string().max(200),
    worker: z.string().max(60).default("worker"),
});

export const claim = proc({
    auth: false,
    schema: worker,
    async handler({ secret, worker }) {
        if (!isWorker(secret)) throw new Error("Unauthorized");
        return claimJob(worker);
    },
});

export const finish = proc({
    auth: false,
    schema: worker.extend({
        job: z.string().min(1).max(64),
        ok: z.boolean(),
        error: z.string().max(300).optional(),
        report: z.any().optional(),
        review: review.optional(),
    }),
    async handler({ secret, job, ok, error, report, review }) {
        if (!isWorker(secret)) throw new Error("Unauthorized");
        return finishJob(job, { ok, error, report, review: review as any });
    },
});

export default NoApi;
