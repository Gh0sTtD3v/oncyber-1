#!/usr/bin/env node
// The cloud play tester's worker: takes play tests the site queued, plays
// each game's published release with the same tester as games:check, and
// sends the report back, which settles the credits held for it.
//
//   ONCYBER_BASE_URL=https://oncyber.io PLAYTEST_WORKER_SECRET=... \
//     node scripts/games/playtest-worker.mjs [--once]
//
// Any machine with Node 22, Playwright and Chromium can run it: one run at
// a time, asking every 10 s when the queue is empty. A worker that stops
// mid-run leaves its job to the next one after 15 minutes. A machine with a
// GPU gives real frame times; without one, only freezes are judged.
// Docs: docs/games/playtest.md.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { playtest } from "./playtest.mjs";
import { site } from "./playtest-cloud.mjs";

const secret = process.env.PLAYTEST_WORKER_SECRET;
if (!secret) {
    console.error(
        "playtest-worker: set PLAYTEST_WORKER_SECRET (the site's own)"
    );
    process.exit(2);
}
const once = process.argv.includes("--once");
const playwright = createRequire(import.meta.url)("playwright");
const connection = site();
const worker = `${hostname()}-${process.pid}`.slice(0, 60);
const asWorker = { secret };

async function runJob(job) {
    // Each run writes into a fresh folder; playtest() empties it first.
    const outDir = mkdtempSync(join(tmpdir(), "playtest-"));
    console.log(
        `playtest-worker: ${job.id} · ${job.game} · ${job.profiles.join(
            ", "
        )} · ${job.seconds} s`
    );
    try {
        const report = await playtest({
            playwright,
            url: job.url,
            game: job.game,
            // Published games carry no play script to the site yet: the
            // tester plays on its own.
            script: {
                version: 1,
                steps: [],
                explore: Math.max(10, job.seconds - 15),
            },
            profiles: job.profiles,
            outDir,
            refDir: join(outDir, "no-references"),
            reviewShots: job.reviewShots,
            log: () => {},
        });
        const review = job.reviewShots
            ? {
                  game: job.game,
                  shots: report.reviewShots,
                  known: report.findings.map(
                      (f) => `${f.code} (${f.profile}): ${f.message}`
                  ),
              }
            : undefined;
        await connection.call(
            "finish",
            { secret, worker, job: job.id, ok: true, report, review },
            asWorker
        );
        console.log(
            `  ${report.status}: ${report.blocking} blocking, ${report.warnings} warning(s)`
        );
    } catch (error) {
        console.error(`  failed: ${error.message}`);
        await connection
            .call(
                "finish",
                {
                    secret,
                    worker,
                    job: job.id,
                    ok: false,
                    error: String(error.message).slice(0, 300),
                },
                asWorker
            )
            .catch(() => {});
    } finally {
        rmSync(outDir, { recursive: true, force: true });
    }
}

for (;;) {
    const job = await connection
        .call("claim", { secret, worker }, asWorker)
        .catch((e) => {
            console.error(`playtest-worker: ${e.message}`);
            return null;
        });
    if (job) await runJob(job);
    if (once) break;
    if (!job) await new Promise((done) => setTimeout(done, 10_000));
}
