// Exercise the actual Oncyber page, its frame and native controls. Keep review runs
// in separate directories so two captures can be inspected side by side.
import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const { values } = parseArgs({
    options: {
        base: { type: "string" },
        out: { type: "string" },
        baseline: { type: "string" },
        "p95-ms": { type: "string", default: "40" },
        headed: { type: "boolean" },
        help: { type: "boolean" },
    },
});
if (values.help || !values.base) {
    console.log(
        "node scripts/browser-eval.mjs --base http://localhost:3000 [--out DIR] [--baseline previous/report.json] [--p95-ms 40] [--headed]"
    );
    process.exit(values.help ? 0 : 2);
}
const route = new URL("/games/windward-fair?draft", values.base).href;
const maxMs = Number(values["p95-ms"]);
if (!Number.isFinite(maxMs) || maxMs <= 0)
    throw new Error("--p95-ms must be positive");
const directory = resolve(
    values.out ?? "playtest-" + new Date().toISOString().replace(/[:.]/g, "-")
);
await mkdir(directory, { recursive: true });
const report = {
    started: new Date().toISOString(),
    route,
    p95BudgetMs: maxMs,
    samples: [],
    failures: [],
};
const previous = values.baseline
    ? JSON.parse(await readFile(values.baseline, "utf8"))
    : null;
const profiles = {
    desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
    },
};
const pressedAction = { ribbon: "jump", bells: "strike", kites: "dash" };
function check(condition, message) {
    if (!condition) throw new Error(message);
}
function fail(where, error) {
    const message = error?.message ?? String(error);
    report.failures.push({ where, message });
    console.error(where + ": " + message);
}
function state(frame) {
    return frame.evaluate(() => window.__oncyberGame.inspect());
}
async function waitState(frame, facts, timeout = 25000) {
    await frame.waitForFunction(
        (expected) => {
            const info = window.__oncyberGame?.inspect?.();
            return (
                info &&
                Object.entries(expected).every(
                    ([key, value]) => info[key] === value
                )
            );
        },
        facts,
        { timeout }
    );
}
async function click(control, phone) {
    await (phone ? control.tap() : control.click());
}

async function walk(page, frame, phone) {
    if (!phone) {
        await frame.locator("#stage").focus();
        await page.keyboard.down("KeyW");
        try {
            await waitState(frame, { walked: true }, 4000);
        } finally {
            await page.keyboard.up("KeyW");
        }
        return;
    }
    const box = await frame.locator("[data-oncyber-stick-base]").boundingBox();
    check(box, "The native touch stick is missing");
    const client = await page.context().newCDPSession(page);
    const x = Math.round(box.x + box.width / 2),
        y = Math.round(box.y + box.height / 2);
    const touch = (type, points) =>
        client.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    try {
        await touch("touchStart", [{ x, y }]);
        await touch("touchMove", [{ x, y: y - 45 }]);
        await waitState(frame, { walked: true }, 5000);
    } finally {
        await touch("touchEnd", []);
        await client.detach();
    }
}

async function metrics(frame) {
    // Collect RAF timestamps without calling inspect() in the hot loop. A single
    // inspection before and after records the game work for this exact window.
    return frame.evaluate(async () => {
        const before = window.__oncyberGame.inspect();
        const times = [];
        await new Promise((resolve) => {
            const next = (now) => {
                times.push(now);
                if (times.length === 91) resolve();
                else requestAnimationFrame(next);
            };
            requestAnimationFrame(next);
        });
        const after = window.__oncyberGame.inspect();
        const deltas = times
            .slice(1)
            .map((t, i) => t - times[i])
            .sort((a, b) => a - b);
        const at = (q) =>
            Math.round(deltas[Math.ceil(deltas.length * q) - 1] * 10) / 10;
        return {
            frameCount: deltas.length,
            medianMs: at(0.5),
            p95Ms: at(0.95),
            worstMs: at(1),
            framesOver33Ms: deltas.filter((t) => t > 33.5).length,
            remainingBefore: before.remaining,
            remainingAfter: after.remaining,
            phase: after.phase,
            drawCalls: after.drawCalls,
            triangles: after.triangles,
        };
    });
}

async function capture(page, frame, profile, scene) {
    const result = await metrics(frame);
    const image = profile + "-" + scene + ".png";
    await page.screenshot({ path: resolve(directory, image) });
    const sample = { profile, scene, image, ...result };
    const prior = previous?.samples?.find(
        (s) => s.profile === profile && s.scene === scene
    );
    if (prior)
        sample.p95ChangeMs = Math.round((sample.p95Ms - prior.p95Ms) * 10) / 10;
    report.samples.push(sample);
    if (sample.p95Ms > maxMs)
        fail(
            profile + "/" + scene,
            "p95 " + sample.p95Ms + " ms exceeds " + maxMs + " ms"
        );
    check(
        sample.drawCalls > 0 && sample.triangles > 0,
        scene + " has no reported rendered geometry"
    );
    if (scene !== "lobby")
        check(
            sample.remainingAfter < sample.remainingBefore,
            scene + " clock stalled"
        );
    console.log(
        profile,
        scene,
        sample.medianMs + "/" + sample.p95Ms + " ms median/p95,",
        sample.drawCalls,
        "draws"
    );
}

async function playRound(page, frame, profile, game) {
    const phone = profile === "phone";
    await click(frame.locator('[data-choice="' + game + '"]'), phone);
    await click(frame.locator('[data-action="start"]'), phone);
    await waitState(frame, { game, phase: "playing" });
    // Observe every rendered frame across the real input, including brief action poses.
    const actionSeen = frame
        .waitForFunction(
            (action) => window.__oncyberGame?.inspect().action === action,
            pressedAction[game],
            { timeout: 5000 }
        )
        .then(
            () => true,
            () => false
        );
    if (phone) await frame.locator('[data-oncyber-action="jump"]').tap();
    else {
        await frame.locator("#stage").focus();
        await page.keyboard.press("Space");
    }
    check(
        await actionSeen,
        game +
            " did not enter its action pose after the native control was pressed"
    );
    await capture(page, frame, profile, game);
    await waitState(frame, { screen: "results" }, 150000);
    const final = await state(frame);
    check(
        Number.isFinite(final.score),
        game + " produced an invalid final score"
    );
    const rows = await frame.locator(".wf-ranking li").count();
    check(rows > 0, game + " results did not show a ranking");
    report.samples.at(-1).finalScore = final.score;
    await page.screenshot({
        path: resolve(directory, profile + "-" + game + "-results.png"),
    });
    await click(frame.locator('[data-action="lobby"]'), phone);
    await waitState(frame, { screen: "arrival", phase: "lobby" });
}

async function visit(browser, profile) {
    const context = await browser.newContext(profiles[profile]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (error) => fail(profile + "/browser", error));
    try {
        const response = await page.goto(route, {
            waitUntil: "domcontentloaded",
        });
        check(response?.ok(), "Native page returned " + response?.status());
        const handle = await page
            .locator('iframe[title*="Windward" i]')
            .elementHandle({ timeout: 30000 });
        const frame = await handle.contentFrame();
        check(frame, "Native game frame unavailable");
        await waitState(
            frame,
            {
                booted: true,
                hostPhase: "entered",
                screen: "arrival",
                phase: "lobby",
            },
            60000
        );
        await capture(page, frame, profile, "lobby");
        await walk(page, frame, profile === "phone");
        for (const game of Object.keys(pressedAction))
            await playRound(page, frame, profile, game);
    } catch (error) {
        fail(profile, error);
        await page
            .screenshot({ path: resolve(directory, profile + "-failure.png") })
            .catch(() => {});
    } finally {
        await context.close();
    }
}

let browser;
try {
    const { chromium } = createRequire(import.meta.url)("playwright");
    browser = await chromium.launch({
        headless: !values.headed,
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
            ? {
                  executablePath:
                      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
              }
            : {}),
    });
    report.browser = browser.version();
    for (const profile of Object.keys(profiles)) await visit(browser, profile);
} catch (error) {
    fail("launch", error);
} finally {
    await browser?.close();
}
report.passed = report.samples.length === 8 && !report.failures.length;
await writeFile(
    resolve(directory, "report.json"),
    JSON.stringify(report, null, 2) + "\n"
);
console.log("Report:", resolve(directory, "report.json"));
if (!report.passed) process.exitCode = 1;
