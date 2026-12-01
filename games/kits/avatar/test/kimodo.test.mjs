import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { kimodoClip, readNpz, CANONICAL_HIPS_CM } from "../src/kimodo.ts";

// Two motions from Kimodo's own examples (Apache-2.0, see fixtures/kimodo/README.md),
// cut short: a run and leap, and a two-handed pick-up.
const load = (name) =>
    readNpz(
        readFileSync(new URL(`./fixtures/kimodo/${name}.npz`, import.meta.url))
    );

test("reads Kimodo's .npz arrays", () => {
    const npz = load("run-leap");
    assert.deepEqual(npz.global_rot_mats.shape, [60, 30, 3, 3]);
    assert.deepEqual(npz.posed_joints.shape, [60, 30, 3]);
    assert.deepEqual(npz.foot_contacts.shape, [60, 4]);
});

test("a generated motion becomes a lobby clip that rebuilds the source within millimetres", () => {
    for (const name of ["run-leap", "pick-up"]) {
        const made = kimodoClip(load(name), { name: "X" });
        // Rebuilt from the tracks alone, every joint lands where Kimodo put it.
        assert.ok(made.fkError < 0.005, `${name} fk ${made.fkError}`);
        const bones = made.clip.tracks.map((t) => t.name);
        assert.equal(bones.length, 23);
        assert.ok(bones.includes("mixamorigLeftUpLeg.quaternion"));
        assert.ok(bones.includes("mixamorigHips.position"));
        for (const track of made.clip.tracks)
            assert.equal(
                track.values.length,
                track.times.length * (track.name.endsWith("position") ? 3 : 4)
            );
    }
});

test("standing hips sit at the lobby's canonical height; travel is taken out unless kept", () => {
    const run = kimodoClip(load("run-leap"), { name: "RUN" });
    const hips = run.clip.tracks.at(-1).values;
    assert.ok(Math.abs(hips[1] - CANONICAL_HIPS_CM) < 3, `hips ${hips[1]}`);
    // The run goes 3.4 m forward; in place, start and end are level.
    assert.ok(run.travel[2] > 3);
    assert.ok(Math.abs(hips.at(-1) - hips[2]) < 1e-3);
    const kept = kimodoClip(load("run-leap"), {
        name: "RUN",
        keepTravel: true,
    });
    const k = kept.clip.tracks.at(-1).values;
    assert.ok(Math.abs(k.at(-1) / CANONICAL_HIPS_CM - run.travel[2]) < 0.05);
});

test("foot contacts come from the model's labels", () => {
    const run = kimodoClip(load("run-leap"), { name: "RUN" });
    // Running, each foot is planted more than once and not all the time.
    assert.ok(run.contacts.left.length >= 2 && run.contacts.right.length >= 2);
    const pick = kimodoClip(load("pick-up"), { name: "PICK" });
    // Picking up in place, both feet stay down.
    assert.deepEqual(pick.contacts.left, [[0, 1]]);
    assert.deepEqual(pick.contacts.right, [[0, 1]]);
});
