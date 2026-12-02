// The play tester's calls to the site (docs/games/playtest.md): the AI
// reviewer and runs in Oncyber's cloud, both paid in credits. Signs in the
// way the `oncyber` command does: ONCYBER_SESSION_TOKEN, or the login it
// saved in ~/.oncyber/credentials.json for ONCYBER_BASE_URL.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const DEFAULT_BASE_URL = "https://oncyber.io";

export function site(env = process.env) {
    const base = new URL(env.ONCYBER_BASE_URL || DEFAULT_BASE_URL).origin;
    let token = env.ONCYBER_SESSION_TOKEN || null;
    const saved = join(homedir(), ".oncyber", "credentials.json");
    if (!token && existsSync(saved)) {
        try {
            const login = JSON.parse(readFileSync(saved, "utf8"));
            if ((login.baseUrl ?? DEFAULT_BASE_URL) === base)
                token = login.token;
        } catch {
            // An unreadable login counts as none.
        }
    }
    return {
        base,
        token,
        /** A procedure of the playtest service; `secret` calls as the worker. */
        async call(method, input, { secret } = {}) {
            if (!token && !secret)
                throw new Error(
                    `not signed in to ${base}: run \`oncyber login\`, or set ONCYBER_SESSION_TOKEN`
                );
            const response = await fetch(`${base}/api/_v2/playtest`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    type: "method",
                    method,
                    params: [input ?? {}],
                    ...(secret ? {} : { token }),
                }),
            }).catch((e) => {
                throw new Error(
                    `cannot reach ${base}: ${e.cause?.message ?? e.message}`
                );
            });
            const data = await response.json().catch(() => null);
            if (data?.type === "Success") return data.value;
            throw new Error(
                typeof data?.error === "string"
                    ? data.error
                    : `the site answered ${response.status}`
            );
        },
    };
}

async function confirm(question) {
    if (!process.stdin.isTTY) return false;
    const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    const answer = await rl.question(`${question} [y/N] `);
    rl.close();
    return /^y(es)?$/i.test(answer.trim());
}

/**
 * Sends a finished run's screenshots to the AI reviewer and adds what it
 * saw to the report (warnings only), rewriting report.json and report.html.
 */
export async function aiReview(
    report,
    { outDir, log = console.log, connection = site() }
) {
    const shots = report.reviewShots ?? [];
    if (!shots.length) throw new Error("no screenshots to review");
    const known = report.findings.map(
        (f) => `${f.code} (${f.profile}): ${f.message}`
    );
    log(`  AI review: ${shots.length} screenshots…`);
    const answer = await connection.call("reviewShots", {
        game: report.game,
        shots,
        known,
    });
    const { runtimeModule } = await import("./process.mjs");
    const rules = await runtimeModule("playtest");
    for (const f of answer.findings)
        report.findings.push({
            ...rules.finding(
                "AI_REVIEW",
                `${f.shot ? `${f.shot}: ` : ""}${f.message}`,
                { profile: f.profile }
            ),
            fix: rules.RULES.AI_REVIEW.fix,
        });
    report.warnings = report.findings.filter(
        (f) => f.severity !== "blocking"
    ).length;
    report.review = {
        shots: shots.length,
        findings: answer.findings.length,
        credits: answer.credits,
    };
    const { reportHtml } = await import("./playtest.mjs");
    writeFileSync(
        join(outDir, "report.json"),
        JSON.stringify(report, null, 2) + "\n"
    );
    writeFileSync(join(outDir, "report.html"), reportHtml(report));
    log(
        `  AI review: ${answer.findings.length} finding(s), ${answer.credits} credits`
    );
    return report;
}

/** Queues a cloud run of a published game, waits for it and prints the report. */
export async function cloudRun({
    game,
    profiles = ["desktop", "phone"],
    seconds = 60,
    reviewShots = 0,
    yes = false,
    log = console.log,
    connection = site(),
}) {
    const price = await connection.call("quote", {
        cloud: true,
        profiles: profiles.length,
        seconds,
        reviewShots,
    });
    log(
        `playtest: a cloud run of ${game} costs ${price.credits} credits ($${(
            price.credits / 100
        ).toFixed(2)}); ${price.available} available`
    );
    if (price.credits > price.available) throw new Error("not enough credits");
    if (!yes && !(await confirm("Spend them?"))) throw new Error("not started");
    const { job } = await connection.call("queue", {
        game,
        profiles,
        seconds,
        reviewShots,
    });
    log(`playtest: queued (${job}); waiting for a cloud browser…`);
    const deadline = Date.now() + 30 * 60 * 1000;
    let last = "";
    while (Date.now() < deadline) {
        const state = await connection.call("job", { job });
        if (state.status !== last) log(`  ${(last = state.status)}`);
        if (state.status === "done" || state.status === "failed") {
            if (state.error) log(`  ${state.error}`);
            for (const f of state.report?.findings ?? [])
                log(
                    `  ${f.severity === "blocking" ? "" : "warning "}${
                        f.code
                    } (${f.profile}): ${f.message}`
                );
            if (state.report)
                log(
                    `playtest: ${state.report.status} · charged ${
                        state.charged ?? 0
                    } credits`
                );
            return state;
        }
        await new Promise((done) => setTimeout(done, 5000));
    }
    throw new Error(
        `still waiting after 30 minutes; ask again with the job id ${job}`
    );
}
