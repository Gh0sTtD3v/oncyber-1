import assert from "node:assert/strict";
import { test } from "node:test";
import {
    FIRST_VISIT,
    MAX_JOBS,
    OWN_VISIT,
    STAGE_PAGE,
    checkJobs,
    failedLines,
    firstOf,
    launchProblem,
    onlyStages,
    slots,
    stageLine,
} from "./stages.mjs";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const docs = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../docs/games"
);

test("every stage has a page of rules, and the page exists", () => {
    for (const name of [...FIRST_VISIT, ...OWN_VISIT]) {
        assert.ok(STAGE_PAGE[name], name);
        assert.ok(existsSync(join(docs, `${STAGE_PAGE[name]}.md`)), name);
    }
    assert.deepEqual(
        Object.keys(STAGE_PAGE).sort(),
        [...FIRST_VISIT, ...OWN_VISIT].sort()
    );
});

test("--only names stages; the first visit's run together under any of their names", () => {
    assert.deepEqual(onlyStages("party"), { stages: new Set(["party"]) });
    assert.deepEqual(onlyStages(" keys , safe-area "), {
        stages: new Set(["keys", "safe-area"]),
    });
    assert.deepEqual(onlyStages("boot,sound,party"), {
        stages: new Set(["first", "party"]),
    });
    assert.deepEqual(onlyStages("first"), { stages: new Set(["first"]) });
    // What is read from the files runs every time, so it is never the only one.
    assert.deepEqual(onlyStages("static"), { stages: new Set() });
});

test("--only with a wrong name, or none, lists the names", () => {
    const wrong = onlyStages("party,phone,walk");
    assert.match(wrong.error, /\(not: phone, walk\)/);
    assert.match(
        wrong.error,
        /Stages: first \(boot, scenario, .*departure\), static, gameplay, locomotion, /
    );
    assert.match(onlyStages(undefined).error, /takes stage names/);
    assert.match(onlyStages("").error, /takes stage names/);
    // The next flag is not a stage.
    assert.match(onlyStages("--video").error, /takes stage names/);
});

test("the queue runs as many at once as it has places, the longest waiting job first", async () => {
    const side = slots(2);
    const order = [];
    let running = 0;
    let most = 0;
    const gates = {};
    const job = (name, seconds) =>
        side(async () => {
            order.push(name);
            most = Math.max(most, ++running);
            await new Promise((open) => (gates[name] = open));
            running--;
            return name;
        }, seconds);
    const all = [
        job("a", 1),
        job("b", 1),
        job("short", 2),
        job("long", 30),
        job("middle", 10),
    ];
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(order, ["a", "b"]);
    const release = async (name) => {
        gates[name]();
        await new Promise((r) => setTimeout(r, 5));
    };
    await release("a");
    assert.deepEqual(order, ["a", "b", "long"]);
    await release("b");
    await release("long");
    await release("middle");
    await release("short");
    assert.deepEqual(order, ["a", "b", "long", "middle", "short"]);
    assert.deepEqual(await Promise.all(all), [
        "a",
        "b",
        "short",
        "long",
        "middle",
    ]);
    assert.equal(most, 2);
});

test("a job that throws frees its place", async () => {
    const side = slots(1);
    await assert.rejects(
        side(async () => {
            throw new Error("stage broke");
        }),
        /stage broke/
    );
    assert.equal(await side(async () => "next"), "next");
});

test("stages at once: a core is left over, a window is one at a time, the environment says otherwise", () => {
    assert.equal(checkJobs({ cores: 8 }), MAX_JOBS);
    assert.equal(checkJobs({ cores: 3 }), 2);
    assert.equal(checkJobs({ cores: 1 }), 1);
    assert.equal(checkJobs({ cores: 8, headed: true }), 1);
    assert.equal(checkJobs({ cores: 8, env: { GAMES_CHECK_JOBS: "5" } }), 5);
    assert.equal(checkJobs({ cores: 8, env: { GAMES_CHECK_JOBS: "1" } }), 1);
    // Not a number, or none: the default.
    assert.equal(checkJobs({ cores: 8, env: { GAMES_CHECK_JOBS: "x" } }), 3);
    assert.equal(checkJobs({ cores: 8, env: { GAMES_CHECK_JOBS: "0" } }), 3);
});

test("a stage's line says when it ended, its name and how it went", () => {
    assert.equal(
        stageLine(17.4, "boot", "passed", "466 ms, webgl2"),
        "  [ 17 s] boot        passed · 466 ms, webgl2"
    );
    assert.equal(stageLine(3, "safe-area"), "  [  3 s] safe-area   done");
    assert.equal(
        firstOf([
            { code: "KEY_RAW", message: "reads event.key" },
            { code: "OTHER", message: "x" },
        ]),
        "KEY_RAW: reads event.key (+1 more)"
    );
    assert.equal(firstOf([]), "");
    assert.equal(firstOf(undefined), "");
});

test("a failed run names the failed stages, their rules and how to run them alone", () => {
    const ended = new Map([
        ["static", "passed"],
        ["keys", "failed"],
        ["party", "failed"],
        ["sound", "failed"],
        ["saved", "skipped"],
    ]);
    const lines = failedLines(ended, {
        pageOf: (stage) => `npx oncyber docs ${STAGE_PAGE[stage]}`,
        again: "npx oncyber check",
    });
    assert.deepEqual(lines, [
        "  failed: keys, party, sound. The rules: `npx oncyber docs keys-focus`, `npx oncyber docs party`, `npx oncyber docs sound`.",
        "  After a fix, `npx oncyber check --only keys,party,sound` runs those stages alone, in seconds. A publish still needs the whole check.",
    ]);
    // The command it names is one --only takes.
    assert.deepEqual(
        onlyStages("keys,party,sound").stages,
        new Set(["keys", "party", "first"])
    );
    assert.match(
        failedLines(new Map([["keys", "failed"]]), {
            pageOf: (stage) => `docs/games/${STAGE_PAGE[stage]}.md`,
            again: "pnpm games:check ace",
        })[1],
        /`pnpm games:check ace --only keys` runs that stage alone/
    );
    assert.deepEqual(
        failedLines(new Map([["keys", "passed"]]), {
            pageOf: String,
            again: "x",
        }),
        []
    );
});

test("a browser that will not start is said in words, with the command to run", () => {
    // Playwright's own message, as it arrives: a banner in a stack trace.
    const missing = new Error(
        "browserType.launch: Executable doesn't exist at /root/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell\n" +
            "Looks like Playwright was just installed or updated.\n" +
            "    npx playwright install"
    );
    assert.match(launchProblem(missing), /npx playwright install chromium/);
    assert.match(launchProblem(missing), /not downloaded yet/);
    // Asked for an installed Chrome that is not there: say that, not "download".
    const channel = new Error(
        "browserType.launch: Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome\nRun \"npx playwright install chrome\""
    );
    assert.match(
        launchProblem(channel, { channel: "chrome" }),
        /PW_CHANNEL=chrome asks for an installed chrome/
    );
    assert.match(
        launchProblem(
            new Error(
                "error while loading shared libraries: libnss3.so: cannot open shared object file"
            )
        ),
        /install-deps chromium/
    );
    // Anything else is not explained away: it is thrown as it is.
    assert.equal(launchProblem(new Error("Target closed")), null);
});
