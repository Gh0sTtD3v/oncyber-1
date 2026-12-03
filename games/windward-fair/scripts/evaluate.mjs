#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { evaluateScene } from "./metrics-scene.mjs";
import { evaluatePlay } from "./metrics-play.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
    options: {
        out: { type: "string", default: resolve(here, "../.check/quality") },
        baseline: {
            type: "string",
            default: resolve(here, "metrics-baseline.json"),
        },
        "write-baseline": { type: "boolean", default: false },
        help: { type: "boolean", short: "h" },
    },
});
if (args.help) {
    console.log(
        "node games/windward-fair/scripts/evaluate.mjs [--out DIRECTORY] [--baseline FILE] [--write-baseline]"
    );
    console.log(
        "Passing --write-baseline replaces the selected reference only if every absolute budget and gameplay check passes."
    );
    process.exit(0);
}

const checks = [];
const check = (pass, label) => checks.push({ label, pass: Boolean(pass) });
const traces = { ribbon: [], bells: [], kites: [] };
const gameplay = evaluatePlay(check, (game, snap) => traces[game].push(snap));
const scenes = {};
for (const id of ["lobby", "ribbon", "bells", "kites"])
    scenes[id] = evaluateScene(id, traces[id], check);

const measurement = { version: 1, scenes: {}, gameplay: {} };
for (const [id, scene] of Object.entries(scenes)) {
    measurement.scenes[id] = {
        ...scene.capacity,
        geometryBytes: scene.resources.geometryAndInstanceBytes,
    };
}
for (const [id, play] of Object.entries(gameplay)) {
    measurement.gameplay[id] = {
        practicedScore: play.practicedScore,
        practicedSeconds: play.practicedSeconds,
    };
}

const diffs = [];
const baselinePath = resolve(args.baseline);
if (!args["write-baseline"]) {
    const ref = JSON.parse(await readFile(baselinePath, "utf8"));
    if (ref.version !== measurement.version)
        throw Error("Incompatible quality baseline: " + baselinePath);
    for (const [id, current] of Object.entries(measurement.scenes)) {
        const previous = ref.scenes[id];
        for (const [metric, headroom] of [
            ["drawCalls", 2],
            ["triangles", Math.max(4000, previous.triangles * 0.14)],
            ["geometryBytes", Math.max(131072, previous.geometryBytes * 0.15)],
        ]) {
            const delta = current[metric] - previous[metric];
            diffs.push({
                id,
                metric,
                previous: previous[metric],
                current: current[metric],
                delta,
            });
            check(
                delta <= headroom,
                id +
                    " " +
                    metric +
                    " within growth allowance relative to reference"
            );
        }
    }
    for (const [id, current] of Object.entries(measurement.gameplay)) {
        const previous = ref.gameplay[id];
        const metric = id === "ribbon" ? "practicedSeconds" : "practicedScore";
        const delta = current[metric] - previous[metric];
        diffs.push({
            id,
            metric,
            previous: previous[metric],
            current: current[metric],
            delta,
        });
        check(
            id === "ribbon"
                ? delta <= 1.25
                : delta >= -Math.max(2, previous[metric] * 0.15),
            id + " practiced play remains effective relative to reference"
        );
    }
}
const passed = checks.every((c) => c.pass);
const report = {
    version: measurement.version,
    generatedAt: new Date().toISOString(),
    passed,
    scope: {
        stages: "Procedural scenery plus six built-in mascots, including pooled effect capacity. Single color pass without frustum culling.",
        gameplay:
            "Full room rounds, four seeds, one beginner, one experienced bot and a mixed six-player room replayed twice with matching trajectory fingerprints.",
        timing: "Local Node CPU wall time to build geometry and update animation/matrices. GPU time, browser frame pacing, host overhead, VRM complexity and transport latency need the native browser eval.",
        runtime: process.version,
        platform: process.platform,
        arch: process.arch,
    },
    scenes,
    gameplay,
    checks,
    diffs,
};
const out = resolve(args.out);
await mkdir(out, { recursive: true });
const file = join(out, "quality-report.json");
await writeFile(file, JSON.stringify(report, null, 2) + "\n");
if (args["write-baseline"] && passed) {
    await mkdir(dirname(baselinePath), { recursive: true });
    await writeFile(baselinePath, JSON.stringify(measurement, null, 2) + "\n");
}
for (const [id, scene] of Object.entries(scenes)) {
    console.log(
        id.padEnd(7),
        scene.capacity.drawCalls + " draws",
        scene.capacity.triangles + " triangles",
        scene.cpuUpdateP95Ms + " ms CPU update p95",
        "disposed " + scene.resources.disposed + "/" + scene.resources.tracked
    );
}
for (const [id, v] of Object.entries(gameplay)) {
    const scores =
        id === "ribbon"
            ? [v.beginnerSeconds, v.practicedSeconds, "s"]
            : [v.beginnerScore, v.practicedScore, "pts"];
    console.log(
        id.padEnd(7),
        "beginner " + scores[0] + ", practiced " + scores[1] + " " + scores[2]
    );
}
for (const c of checks.filter((c) => !c.pass)) console.error("FAIL", c.label);
console.log(
    checks.filter((c) => c.pass).length +
        "/" +
        checks.length +
        " checks passed. " +
        file
);
if (!passed) process.exitCode = 1;
