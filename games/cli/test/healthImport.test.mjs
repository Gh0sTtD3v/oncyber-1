import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../lib/cli.mjs";
import { healthLines, needsWork } from "../lib/health.mjs";
import { readExport } from "../lib/healthImport.mjs";

const row = {
    game: "park",
    release: "r1",
    windows: 1,
    late_pct: 0,
    intervals: 425,
    lateIntervals: 0,
    measuredWindows: 1,
    medianWindowP95Ms: 65,
    drops: 0,
    windowsWithDrops: 0,
    recoveries: 0,
    recoveryMaxMs: null,
    gameEnvironment: "dev",
};

function fixture(t, content) {
    const dir = mkdtempSync(join(tmpdir(), "game-health-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "report.csv");
    writeFileSync(file, content);
    return file;
}

test("health --from reads an aggregate CSV without login or network and reports only this game", async (t) => {
    const text = [
        Object.keys(row),
        Object.values(row),
        Object.values({ ...row, game: "other" }),
    ]
        .map((cells) => cells.map((v) => '"' + (v ?? "") + '"').join(","))
        .join("\r\n");
    const path = fixture(t, "\ufeff" + text);
    const output = [];
    t.mock.method(console, "log", (line) => output.push(line));
    const calls = t.mock.method(globalThis, "fetch", () => {
        throw new Error("No network");
    });
    assert.equal(
        await main(["health", "park", "--from", path, "--json"], { env: {} }),
        0
    );
    const report = JSON.parse(output[0]);
    assert.equal(report.current, null);
    assert.equal(report.releases.length, 1);
    assert.equal(report.releases[0].multiplayer.medianWindowP95Ms, 65);
    assert.equal(calls.mock.callCount(), 0);
    const human = healthLines(report).join("\n");
    assert.match(human, /0\/425/);
    assert.doesNotMatch(human, /on show|undefined|0 visits|other/);
});

test("HogQL JSON uses the server's findings and checks every release, recomputing the rate", async (t) => {
    const slow = {
        ...row,
        release: "r2",
        windows: 25,
        measuredWindows: 20,
        intervals: 1000,
        lateIntervals: 51,
        drops: 6,
        windowsWithDrops: 5,
    };
    const path = fixture(
        t,
        JSON.stringify({
            columns: Object.keys(row),
            results: [Object.values(row), Object.values(slow)],
        })
    );
    const report = await readExport(path, "park");
    assert.deepEqual(
        report.releases[1].findings.map((f) => f.code),
        ["FIELD_MP_DELIVERY", "FIELD_MP_DROPS"]
    );
    assert.equal(needsWork(report), true);
    t.mock.method(console, "log", () => {});
    assert.equal(
        await main(["health", "park", "--from", path], { env: {} }),
        1
    );
});

test("rejects duplicate, malformed, cross-environment and missing data without echoing input", async (t) => {
    for (const rows of [
        [row, row],
        [{ ...row, gameEnvironment: "check" }],
        [{ ...row, lateIntervals: 430 }],
        [{ ...row, release: "untrusted\ninput" }],
        [{ ...row, measuredWindows: "" }],
        [],
    ]) {
        await assert.rejects(
            readExport(fixture(t, JSON.stringify(rows)), "park"),
            /Expected the dev/
        );
    }
    await assert.rejects(
        readExport(fixture(t, JSON.stringify([row])), "missing"),
        /no rows/
    );
});
