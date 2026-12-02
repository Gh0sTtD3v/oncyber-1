#!/usr/bin/env node
// Rank made moves against the library's version of the same move.
//
//   npm run rank -- library/forehand.npz made/forehand_*.npz
//   npm run rank -- --json library/forehand.npz made/*.npz > ranks.json
//
// Each made move is checked on its own (feet sliding, joints under the
// floor, shaking) and held up to the library's move: how close its pose is
// once both are lined up in time, and how it differs, in words. The best
// comes first. Use it to compare generation settings as you go: make the
// same move several ways, rank them, keep the settings that come closest.

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { checkKimodo, readNpz } from "../src/kimodo.ts";
import { compareMoves, trackFromKimodo } from "../src/compare.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length < 2) {
    console.error(
        "usage: npm run rank -- [--json] <library.npz> <made.npz> [more.npz ...]"
    );
    process.exit(1);
}
const load = (file) => readNpz(readFileSync(file));
const library = trackFromKimodo(load(files[0]));

const rows = files.slice(1).map((file) => {
    const npz = load(file);
    const check = checkKimodo(npz);
    const c = compareMoves(trackFromKimodo(npz), library);
    return {
        file: basename(file),
        score: c.score,
        poseCm: c.poseCm,
        timing: c.timing,
        mirrored: c.mirrored,
        worst: c.worst.joint,
        fit: check.ok,
        problems: check.problems,
        differences: c.differences,
    };
});
// A move that fails its own check ranks after every one that passes.
rows.sort((a, b) => Number(b.fit) - Number(a.fit) || b.score - a.score);

if (json) console.log(JSON.stringify({ library: files[0], rows }, null, 2));
else {
    console.log(`Against ${basename(files[0])}:\n`);
    for (const r of rows) {
        console.log(
            `${r.score.toFixed(2)}  ${r.file}  pose off ${r.poseCm.toFixed(
                0
            )} cm, ${r.timing.toFixed(2)}× as long${
                r.mirrored ? ", mirrored" : ""
            }${r.fit ? "" : "  (fails its own check)"}`
        );
        for (const p of r.problems) console.log(`      ! ${p}`);
        for (const d of r.differences.slice(0, 4)) console.log(`      - ${d}`);
    }
}
