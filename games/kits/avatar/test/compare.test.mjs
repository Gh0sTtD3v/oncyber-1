import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readNpz } from "../src/kimodo.ts";
import { compareMoves, trackFromKimodo, TRACK_JOINTS } from "../src/compare.ts";

const load = (name) =>
    trackFromKimodo(
        readNpz(
            readFileSync(
                new URL(`./fixtures/kimodo/${name}.npz`, import.meta.url)
            )
        )
    );

const map = (t, fn) => {
    const joints = {};
    for (const joint of TRACK_JOINTS)
        joints[joint] = new Float32Array(t.frames * 3);
    for (let f = 0; f < t.frames; f++)
        for (const joint of TRACK_JOINTS) {
            const a = t.joints[joint];
            const p = fn(joint, [a[f * 3], a[f * 3 + 1], a[f * 3 + 2]], f);
            joints[joint].set(p, f * 3);
        }
    return { ...t, joints };
};

test("a move held up to itself is the same move", () => {
    const pick = load("pick-up");
    const c = compareMoves(pick, pick);
    assert.ok(c.pose < 1e-6, `pose ${c.pose}`);
    assert.ok(c.score > 0.999);
    assert.equal(c.mirrored, false);
    assert.deepEqual(c.differences, []);
});

test("the same move, played slower, elsewhere and turned, still matches; its timing is said", () => {
    const pick = load("pick-up");
    // Twice as long: every frame held for two.
    const slow = { ...pick, frames: pick.frames * 2 - 1, joints: {} };
    for (const joint of TRACK_JOINTS) {
        const a = pick.joints[joint];
        const out = new Float32Array(slow.frames * 3);
        for (let f = 0; f < slow.frames; f++)
            for (let c = 0; c < 3; c++) {
                const i = Math.floor(f / 2),
                    u = (f % 2) / 2;
                out[f * 3 + c] =
                    a[i * 3 + c] * (1 - u) +
                    a[Math.min(pick.frames - 1, i + 1) * 3 + c] * u;
            }
        slow.joints[joint] = out;
    }
    // Somewhere else, facing another way, and a smaller person.
    const turn = 1.1;
    const moved = map(slow, (_, [x, y, z]) => [
        0.9 * (x * Math.cos(turn) + z * Math.sin(turn)) + 3,
        0.9 * y,
        0.9 * (-x * Math.sin(turn) + z * Math.cos(turn)) - 2,
    ]);
    const c = compareMoves(moved, pick);
    assert.ok(c.pose < 0.02, `pose ${c.pose}`);
    assert.ok(Math.abs(c.timing - 2) < 0.05, `timing ${c.timing}`);
    assert.match(c.differences.join("; "), /2\.0× as long/);
});

test("a left-handed copy is found mirrored, not different", () => {
    const pick = load("pick-up");
    // Mirrored across the start's facing: x flips, left and right swap.
    const swap = (j) =>
        j.startsWith("left")
            ? j.replace("left", "right")
            : j.replace("right", "left");
    const flipped = map(pick, (joint, _p, f) => {
        const a = pick.joints[swap(joint)];
        return [-a[f * 3], a[f * 3 + 1], a[f * 3 + 2]];
    });
    const c = compareMoves(flipped, pick);
    assert.equal(c.mirrored, true);
    assert.ok(c.pose < 0.02, `pose ${c.pose}`);
});

test("a different move scores low and says how it differs", () => {
    const c = compareMoves(load("run-leap"), load("pick-up"));
    assert.ok(c.score < 0.3, `score ${c.score}`);
    const words = c.differences.join("; ");
    // A run travels and bends its knees where the (cut short) pick-up
    // stands still.
    assert.match(words, /further from its start/);
    assert.match(words, /left knee bends \d+° more/);
});

test("stiff legs are named: the knees bend less than the library's", () => {
    const pick = load("pick-up");
    // The same move with the legs held straight under the hips.
    const stiff = map(pick, (joint, p, f) => {
        const side = joint.startsWith("left") ? "left" : "right";
        if (!/Knee|Foot/.test(joint)) return p;
        const hip = pick.joints[`${side}Hip`];
        const k = joint.endsWith("Knee") ? 0.5 : 1;
        return [hip[f * 3], hip[f * 3 + 1] * (1 - k), hip[f * 3 + 2]];
    });
    const c = compareMoves(stiff, pick);
    assert.match(c.differences.join("; "), /knee bends \d+° less/);
});
