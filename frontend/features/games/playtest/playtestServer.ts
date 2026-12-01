/**
 * The play tester on the site: the AI reviewer, and play tests in
 * Oncyber's cloud, both paid in credits (features/credits/).
 *
 *   playtestJobs/{jobId}   { userId, game, url, profiles, seconds, review,
 *                            status: queued | running | done | failed,
 *                            quote, holdId, attempts, createdAt, claimedAt?,
 *                            finishedAt?, report?, error? }
 *
 * A cloud run: `queue` holds the quote and writes a job; a worker
 * (scripts/games/playtest-worker.mjs, any machine with a browser and the
 * worker secret) claims it, plays the game's current release and sends
 * `finish`, which captures the hold, or releases it when the run could not
 * happen. Docs: docs/games/playtest.md.
 */
import { createHash, timingSafeEqual } from "crypto";
import { db } from "@utils/firebaseAdmin";
import { isSiteAdmin } from "@utils/siteAdmins";
import { publishedGame } from "@features/games/publish/publishedGamesServer";
import {
    publishedGameLive,
    registeredGameFrame,
} from "@features/games/publish/publishedGames";
import {
    captureHold,
    holdCredits,
    releaseHold,
} from "@features/credits/creditsServer";
import { quote } from "./pricing";
import {
    askReviewer,
    ReviewFinding,
    ReviewInput,
    reviewInputProblem,
} from "./review";

export const PLAYTEST_FEATURE = "playtest";
const jobs = () => db.collection("playtestJobs");
/** A claimed job with no answer after this long goes back to the queue. */
export const CLAIM_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 2;

type Env = Record<string, string | undefined>;

function refuse(message: string): never {
    throw new Error(message);
}

/** The AI reviewer, paid for by `userId`. */
export async function paidReview(
    userId: string,
    input: ReviewInput,
    ref: string,
    { fetcher = fetch, env = process.env as Env } = {}
): Promise<{ findings: ReviewFinding[]; credits: number }> {
    const problem = reviewInputProblem(input);
    if (problem) refuse(problem);
    if (!env.OPENROUTER_API_KEY) refuse("No AI model is set up here.");
    const price = quote({
        cloud: false,
        profiles: 1,
        seconds: 0,
        reviewShots: input.shots.length,
    }).review;
    const holdId = await holdCredits({
        userId,
        amount: price,
        feature: PLAYTEST_FEATURE,
        ref,
    });
    try {
        const answer = await askReviewer(input, fetcher, env);
        await captureHold(holdId, price);
        return { findings: answer.findings, credits: price };
    } catch (error) {
        await releaseHold(holdId).catch(() => null);
        throw error;
    }
}

export interface QueueInput {
    game: string;
    profiles: Array<"desktop" | "phone">;
    seconds: number;
    reviewShots: number;
}

/** Queues a cloud run of a game this account published. */
export async function queueRun(
    userId: string,
    input: QueueInput,
    origin: string
) {
    const record = await publishedGame(input.game);
    if (!record || !publishedGameLive(record))
        refuse("No published game with that id.");
    if (record.owner !== userId && !isSiteAdmin(userId))
        refuse("Only the game's owner can play test it here.");
    const price = quote({
        cloud: true,
        profiles: input.profiles.length,
        seconds: input.seconds,
        reviewShots: input.reviewShots,
    });
    const ref = jobs().doc();
    const holdId = await holdCredits({
        userId,
        amount: price.credits,
        feature: PLAYTEST_FEATURE,
        ref: ref.id,
    });
    await ref.set({
        userId,
        game: input.game,
        release: record.current,
        url: new URL(registeredGameFrame(record).src, origin).toString(),
        profiles: input.profiles,
        seconds: input.seconds,
        reviewShots: price.shots,
        status: "queued",
        quote: price,
        holdId,
        attempts: 0,
        createdAt: Date.now(),
    });
    return { job: ref.id, credits: price.credits, quote: price };
}

/** A job as its owner sees it. */
export async function readJob(userId: string, jobId: string) {
    const doc = await jobs().doc(jobId).get();
    const job = doc.exists ? (doc.data() as any) : null;
    if (!job || (job.userId !== userId && !isSiteAdmin(userId)))
        refuse("No such play test.");
    const { holdId, ...shown } = job;
    return { id: jobId, ...shown };
}

/** True when `secret` is this deployment's worker secret. */
export function isWorker(secret: unknown, env: Env = process.env) {
    const expected = env.PLAYTEST_WORKER_SECRET;
    if (!expected || expected.length < 24 || typeof secret !== "string")
        return false;
    const a = createHash("sha256").update(secret).digest();
    const b = createHash("sha256").update(expected).digest();
    return timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
}

/** Which job a worker should take: the oldest queued, or one a worker dropped. */
export function pickJob(list: Array<{ id: string; data: any }>, now: number) {
    return (
        list
            .filter(
                ({ data }) =>
                    (data.status === "queued" ||
                        (data.status === "running" &&
                            now - (data.claimedAt ?? 0) > CLAIM_TIMEOUT_MS)) &&
                    (data.attempts ?? 0) < MAX_ATTEMPTS
            )
            .sort((a, b) => a.data.createdAt - b.data.createdAt)[0] ?? null
    );
}

/** A worker takes the next job. Null when there is none. */
export async function claimJob(worker: string, now = Date.now()) {
    const [queued, running] = await Promise.all([
        jobs().where("status", "==", "queued").limit(20).get(),
        jobs().where("status", "==", "running").limit(20).get(),
    ]);
    const list = [...queued.docs, ...running.docs].map((d: any) => ({
        id: d.id,
        data: d.data(),
    }));
    // Dropped twice: give the credits back and stop trying.
    for (const stale of list.filter(
        ({ data }) =>
            data.status === "running" &&
            now - (data.claimedAt ?? 0) > CLAIM_TIMEOUT_MS &&
            (data.attempts ?? 0) >= MAX_ATTEMPTS
    ))
        await finishJob(stale.id, {
            ok: false,
            error: "No worker finished this play test.",
        }).catch(() => null);
    const pick = pickJob(list, now);
    if (!pick) return null;
    const ref = jobs().doc(pick.id);
    const taken = await db.runTransaction(async (t) => {
        const doc = await t.get(ref);
        const data = doc.data() as any;
        if (!pickJob([{ id: pick.id, data }], now)) return false;
        t.update(ref, {
            status: "running",
            claimedAt: now,
            worker: worker.slice(0, 60),
            attempts: (data.attempts ?? 0) + 1,
        });
        return true;
    });
    if (!taken) return null;
    const { game, release, url, profiles, seconds, reviewShots } = pick.data;
    return { id: pick.id, game, release, url, profiles, seconds, reviewShots };
}

/** Keeps a report small enough to store: numbers and findings, no pictures. */
export function storedReport(report: any) {
    const findings = Array.isArray(report?.findings)
        ? report.findings.slice(0, 60)
        : [];
    const profiles: Record<string, unknown> = {};
    for (const [id, p] of Object.entries<any>(report?.profiles ?? {}))
        if (id === "desktop" || id === "phone")
            profiles[id] = {
                frames: p.frames,
                software: Boolean(p.software),
                renderer: String(p.renderer ?? "").slice(0, 120),
                bootMs: p.bootMs,
                shots: (p.shots ?? [])
                    .map((s: any) => String(s.name).slice(0, 40))
                    .slice(0, 20),
            };
    const clean = (f: any) => ({
        code: String(f.code).slice(0, 40),
        severity: f.severity === "blocking" ? "blocking" : "warning",
        profile: String(f.profile ?? "").slice(0, 10),
        message: String(f.message).slice(0, 300),
    });
    return {
        status: report?.status === "passed" ? "passed" : "failed",
        findings: findings.map(clean),
        profiles,
    };
}

/**
 * A worker's answer. A run that happened is paid (the review only when it
 * ran); one that could not happen gives every credit back.
 */
export async function finishJob(
    jobId: string,
    answer: { ok: boolean; report?: any; error?: string; review?: ReviewInput },
    { fetcher = fetch, env = process.env as Env } = {}
) {
    const ref = jobs().doc(jobId);
    const doc = await ref.get();
    const job = doc.exists ? (doc.data() as any) : null;
    if (!job) refuse("No such job.");
    if (job.status === "done" || job.status === "failed")
        return { status: job.status };
    if (!answer.ok) {
        await releaseHold(job.holdId).catch(() => null);
        await ref.set(
            {
                status: "failed",
                error: String(answer.error ?? "failed").slice(0, 300),
                finishedAt: Date.now(),
            },
            { merge: true }
        );
        return { status: "failed" };
    }
    const report = storedReport(answer.report);
    let reviewed = false;
    if (
        job.reviewShots &&
        answer.review &&
        !reviewInputProblem(answer.review) &&
        env.OPENROUTER_API_KEY
    ) {
        try {
            const { findings } = await askReviewer(
                {
                    ...answer.review,
                    shots: answer.review.shots.slice(0, job.reviewShots),
                },
                fetcher,
                env
            );
            report.findings.push(
                ...findings.map((f) => ({
                    code: "AI_REVIEW",
                    severity: "warning",
                    profile: f.profile,
                    message: `${f.shot ? `${f.shot}: ` : ""}${f.message}`,
                }))
            );
            reviewed = true;
        } catch {
            // The run stands; the review is not charged.
        }
    }
    await captureHold(
        job.holdId,
        job.quote.cloud + (reviewed ? job.quote.review : 0)
    );
    await ref.set(
        {
            status: "done",
            report,
            finishedAt: Date.now(),
            charged: job.quote.cloud + (reviewed ? job.quote.review : 0),
        },
        { merge: true }
    );
    return { status: "done" };
}
