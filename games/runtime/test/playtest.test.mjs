import assert from "node:assert/strict";
import test from "node:test";
import {
    PROFILES,
    contrastRatio,
    flickerEvents,
    frameStats,
    nextMove,
    parseColor,
    perfFindings,
    random,
    referenceFindings,
    screenFindings,
    scriptFromBot,
    tapFindings,
    textFindings,
    validateScript,
    verdict,
} from "../src/playtest.ts";

const { desktop, phone } = PROFILES;
const frame = (at, over = {}) => ({
    at,
    luma: 0.3,
    spread: 0.2,
    diffPrev: 0.01,
    diffNext: 0.01,
    diffSkip: 0.01,
    ...over,
});

test("frame statistics: rate, slow frames and freezes", () => {
    const times = [];
    for (let t = 0; t <= 1000; t += 16) times.push(t);
    times.push(2600); // a 1.6 s gap
    for (let t = 2616; t <= 3000; t += 16) times.push(t);
    const stats = frameStats(times);
    assert.equal(stats.freezes.length, 1);
    assert.equal(stats.freezes[0].at, 1);
    assert.ok(stats.medianMs >= 15 && stats.medianMs <= 17);
    const findings = perfFindings(
        { stats, longTasks: [], software: false },
        desktop
    );
    assert.deepEqual(
        findings.map((f) => f.code),
        ["FREEZE"]
    );
    assert.equal(findings[0].severity, "blocking");
});

test("without a GPU only long freezes count and slow frames are not judged", () => {
    const times = [];
    for (let t = 0; t <= 5000; t += 120) times.push(t);
    times.push(6600); // 1.5 s: slow, but not a freeze without a GPU
    const findings = perfFindings(
        { stats: frameStats(times), longTasks: [400], software: true },
        phone
    );
    assert.deepEqual(findings, []);
    const real = perfFindings(
        { stats: frameStats(times), longTasks: [400], software: false },
        phone
    );
    assert.deepEqual(real.map((f) => f.code).sort(), [
        "FREEZE",
        "HITCH",
        "LONG_TASKS",
        "SLOW_FRAMES",
    ]);
});

test("no frames at all blocks", () => {
    const [f] = perfFindings(
        { stats: frameStats([]), longTasks: [], software: false },
        desktop
    );
    assert.equal(f.code, "NO_FRAMES");
    assert.equal(verdict([f]).status, "failed");
});

test("flicker is a single frame unlike both neighbours; a cut is not", () => {
    const flash = [
        frame(0),
        frame(0.1, { diffPrev: 0.3, diffNext: 0.3, diffSkip: 0.01 }),
        frame(0.2),
        frame(0.3, { diffPrev: 0.25, diffNext: 0.25, diffSkip: 0.02 }),
        frame(0.4),
    ];
    assert.equal(flickerEvents(flash).length, 2);
    const cut = [
        frame(0),
        frame(0.1, { diffPrev: 0.3, diffNext: 0.01, diffSkip: 0.3 }),
        frame(0.2),
    ];
    assert.equal(flickerEvents(cut).length, 0);
    const found = screenFindings(
        { frames: flash, inputFrom: 0, inputTo: 0 },
        desktop
    );
    assert.deepEqual(
        found.map((f) => f.code),
        ["FLICKER"]
    );
});

test("a flat screen and input that changes nothing", () => {
    const flat = Array.from({ length: 10 }, (_, i) =>
        frame(i, { spread: 0, diffPrev: 0, diffNext: 0, diffSkip: 0 })
    );
    const codes = screenFindings(
        { frames: flat, inputFrom: 1, inputTo: 8 },
        phone
    ).map((f) => f.code);
    assert.deepEqual(codes, ["BLANK_SCREEN", "INPUT_NO_EFFECT"]);
});

test("contrast follows WCAG", () => {
    assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
    assert.equal(contrastRatio([10, 10, 10], [10, 10, 10]), 1);
    assert.deepEqual(parseColor("rgba(1, 2, 3, 0.5)"), {
        rgb: [1, 2, 3],
        alpha: 0.5,
    });
    assert.equal(parseColor("transparent"), null);
});

test("text: too small, too faint, large text needs less", () => {
    const base = { bold: false, color: [255, 255, 255], background: [0, 0, 0] };
    const codes = textFindings(
        [
            { ...base, text: "tiny", px: 9 },
            { ...base, text: "faint", px: 14, color: [90, 90, 90] },
            { ...base, text: "big", px: 30, color: [110, 110, 110] },
            { ...base, text: "unknown", px: 14, background: null },
        ],
        phone
    ).map((f) => `${f.code}:${f.message.split('"')[1]}`);
    assert.deepEqual(codes, ["TEXT_SMALL:tiny", "TEXT_LOW_CONTRAST:faint"]);
});

test("controls: small on a phone, covered, off screen, each once", () => {
    const viewport = { width: 412, height: 839 };
    const box = (x, y, w, h) => ({ x, y, width: w, height: h });
    const found = tapFindings(
        [
            { label: "Go", box: box(10, 10, 40, 40), hit: true },
            { label: "Go", box: box(10, 12, 40, 40), hit: true },
            { label: "Menu", box: box(100, 100, 60, 60), hit: false },
            { label: "Edge", box: box(380, 100, 60, 60), hit: true },
            { label: "Away", box: box(-500, 100, 60, 60), hit: false },
        ],
        phone,
        viewport
    ).map((f) => `${f.code}:${f.message.split('"')[1]}`);
    assert.deepEqual(found, [
        "TAP_SMALL:Go",
        "TAP_COVERED:Menu",
        "TAP_OFFSCREEN:Edge",
    ]);
    // 40 px is fine for a pointer.
    assert.deepEqual(
        tapFindings(
            [{ label: "Go", box: box(10, 10, 40, 40), hit: true }],
            desktop,
            { width: 1280, height: 720 }
        ),
        []
    );
});

test("references: over the tolerance blocks; missing ones are skipped", () => {
    const found = referenceFindings([
        { shot: "title", profile: "phone", changed: 0.2, tolerance: 0.05 },
        { shot: "end", profile: "phone", changed: 0.01, tolerance: 0.05 },
        { shot: "new", profile: "phone", changed: null, tolerance: 0.05 },
    ]);
    assert.equal(found.length, 1);
    assert.equal(found[0].code, "REFERENCE_MISMATCH");
    assert.equal(found[0].severity, "blocking");
});

test("play scripts are checked", () => {
    assert.deepEqual(
        validateScript({
            version: 1,
            steps: [
                { wait: 500 },
                { key: "Space" },
                { hold: "KeyW", ms: 800 },
                { tap: [0.5, 0.9], only: "phone" },
                {
                    drag: [
                        [0.1, 0.8],
                        [0.2, 0.7],
                    ],
                },
                { press: "Start" },
                { shot: "title" },
            ],
        }),
        []
    );
    const errors = validateScript({
        version: 1,
        steps: [{ hold: "KeyW" }, { tap: [2, 0] }, { shot: "Bad Name" }, {}],
    });
    assert.equal(errors.length, 4);
    assert.deepEqual(validateScript({}), ['"version" must be 1']);
});

test("a bot becomes a play script through game.json's keys", () => {
    const script = scriptFromBot(
        {
            arrival: [
                { hold: "up", ms: 1000 },
                { press: "confirm", key: "KeyJ" },
                { until: { screen: "match" } },
            ],
            play: [
                {
                    repeat: [{ hold: "left", ms: 500 }, { wait: 250 }],
                    until: { screen: "results" },
                    timeoutMs: 3000,
                },
            ],
        },
        { up: { keyboard: ["KeyW"] }, left: { keyboard: ["KeyA"] } }
    );
    assert.deepEqual(script.steps.slice(0, 4), [
        { hold: "KeyW", ms: 1000 },
        { key: "KeyJ" },
        { wait: 1500 },
        { shot: "arrived" },
    ]);
    assert.equal(script.steps.filter((s) => s.hold === "KeyA").length, 4);
    assert.deepEqual(script.steps.at(-1), { shot: "played" });
    assert.deepEqual(validateScript(script), []);
});

test("exploring is the same for the same seed and leaves the way out for last", () => {
    const run = (seed) => {
        const next = random(seed);
        const tried = new Set();
        return Array.from({ length: 40 }, () => {
            const move = nextMove(next, desktop, ["Lobby", "Start"], tried);
            if (move.press) tried.add(move.press);
            return move;
        });
    };
    assert.deepEqual(run(3), run(3));
    const presses = run(3)
        .filter((m) => m.press)
        .map((m) => m.press);
    assert.equal(presses[0], "Start");
    const phoneMoves = Array.from({ length: 30 }, (_, i) =>
        nextMove(random(i), phone, [], new Set())
    );
    assert.ok(phoneMoves.every((m) => m.tap || m.drag));
});
