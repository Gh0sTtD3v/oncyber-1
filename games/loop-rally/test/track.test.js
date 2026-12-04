// The track generator: closed, deterministic, with sound frames and the
// loops and boost pads it promises.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FLAG_LOOP, generateTrack } from "../src/track.js";

test("the same seed builds the same track", () => {
    const a = generateTrack({ seed: 42 });
    const b = generateTrack({ seed: 42 });
    assert.equal(a.length, b.length);
    assert.deepEqual(
        Array.from(a.data.p.slice(0, 300)),
        Array.from(b.data.p.slice(0, 300)),
    );
});

for (const seed of [1, 7, 42, 1234, 9001]) {
    test(`track ${seed}: closed, framed, looped, boosted`, () => {
        const t = generateTrack({ seed });
        assert.ok(t.length > 700 && t.length < 2000, `length ${t.length}`);
        // Closed: the last sample sits one step from the first.
        const last = t.frame(t.length - t.step).pos;
        assert.ok(last.distanceTo(t.frame(0).pos) < t.step * 1.5);
        // Frames are orthonormal everywhere.
        for (let s = 0; s < t.length; s += 7.3) {
            const f = t.frame(s);
            assert.ok(Math.abs(f.tangent.dot(f.up)) < 1e-3);
            assert.ok(Math.abs(f.right.length() - 1) < 1e-3);
        }
        // Two loops, each about one circle long, starting level.
        assert.equal(t.loops.length, 2);
        for (const l of t.loops) {
            assert.ok(l.exit - l.enter > 65 && l.exit - l.enter < 85);
            assert.ok(t.frame(l.enter - 2).up.y > 0.97);
            const top = t.frame((l.enter + l.exit) / 2);
            assert.ok(top.up.y < -0.9, "upside down at the top of a loop");
            assert.ok(top.flag & FLAG_LOOP);
        }
        // Outside loops, no curve tighter than 15 m.
        for (let i = 0; i < t.count; i++)
            if (!(t.data.flag[i] & FLAG_LOOP))
                assert.ok(
                    Math.abs(t.data.kg[i]) < 1 / 15,
                    `kg ${t.data.kg[i]} at ${i * t.step}`,
                );
        // A boost pad before each loop.
        for (const l of t.loops)
            assert.ok(
                t.boosts.some(
                    (b) =>
                        t.delta(b, l.enter) > 30 && t.delta(b, l.enter) < 110,
                ),
            );
        // The start is level.
        assert.ok(t.frame(0).up.y > 0.95);
    });
}

test("nearest finds the distance and offsets of a point", () => {
    const t = generateTrack({ seed: 3 });
    const f = t.frame(300);
    const p = f.pos
        .clone()
        .addScaledVector(f.right, 2)
        .addScaledVector(f.up, 1);
    const n = t.nearest(p, 290, 30);
    assert.ok(Math.abs(n.s - 300) < 0.6);
    assert.ok(Math.abs(n.lateral - 2) < 0.1);
    assert.ok(Math.abs(n.height - 1) < 0.1);
});
