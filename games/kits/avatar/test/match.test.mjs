import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { parseBvh, bvhWorld } from "../match/bvh.ts";
import { BONES, build, mirror, pack, retarget } from "../match/build.ts";
import { MotionMatcher, readDatabase } from "../src/match.ts";
import { synthetic } from "./match-fixture.mjs";

test("reads the joint tree and frames", () => {
    const bvh = parseBvh(synthetic());
    assert.equal(bvh.joints[0].name, "Hips");
    assert.ok(bvh.joints.some((j) => j.name === "LeftToe"));
    assert.equal(bvh.rotations.length, 1 + 60 + 120);
    const world = bvhWorld(bvh, 0);
    const toe = bvh.joints.findIndex((j) => j.name === "LeftAnkle");
    assert.ok(Math.abs(world.positions[toe].y - 5) < 1e-6);
});

test("retargets: the T-pose is the rest, facing +z, in hip heights", () => {
    const bvh = parseBvh(synthetic());
    const take = retarget(bvh);
    assert.equal(take.fps, 30);
    for (const q of take.rotations[0])
        assert.ok(Math.abs(q.w) > 0.9999, "rest is identity");
    assert.ok(Math.abs(take.hips[0].y - 1) < 1e-6, "hips at one hip height");
    // The file walks toward -z, which is its front: after turning, +z.
    const last = take.hips[take.hips.length - 1];
    assert.ok(last.z > 2 && Math.abs(last.x) < 1e-6, `walked ${last.z}`);
    // The left foot ends on +x, the VRM's left.
    assert.ok(take.feet[0][0].x > 0);
    // The arms come down: the left upper arm turns about z.
    const arm = take.rotations[30][BONES.indexOf("leftUpperArm")];
    assert.ok(Math.abs(arm.z) > 0.4, "arm lowered");
});

test("mirrors left and right", () => {
    const take = retarget(parseBvh(synthetic()));
    const m = mirror(take);
    const f = 60;
    const l = take.rotations[f][BONES.indexOf("leftUpperLeg")];
    const r = m.rotations[f][BONES.indexOf("rightUpperLeg")];
    assert.ok(Math.abs(l.x - r.x) < 1e-9 && Math.abs(l.y + r.y) < 1e-9);
    assert.ok(Math.abs(take.feet[f][0].x + m.feet[f][1].x) < 1e-9);
    // Twice is the same take.
    const back = mirror(m);
    assert.ok(back.rotations[f][3].angleTo(take.rotations[f][3]) < 1e-9);
});

function database() {
    const take = retarget(parseBvh(synthetic()), 1);
    const db = build([
        { name: "walk", take },
        { name: "walk~", take: mirror(take) },
    ]);
    return readDatabase(pack(db));
}

test("packs and reads the database back", () => {
    const db = database();
    assert.equal(db.bones.length, BONES.length);
    assert.equal(db.ranges.length, 2);
    assert.equal(db.rotations.length, db.frames * BONES.length * 4);
    assert.ok(db.raw.every(Number.isFinite));
    // Standing frames plant both feet; walking ones lift them sometimes.
    assert.equal(db.contacts[0] + db.contacts[1], 2);
});

test("stands when asked nothing, walks when asked forward", () => {
    const db = database();
    const m = new MotionMatcher(db, { hipHeight: 0.9 });
    m.place(0, 0, 0);
    for (let i = 0; i < 60; i++) m.update(1 / 60, { x: 0, z: 0 });
    assert.ok(m.position.length() < 0.05, `drifted ${m.position.length()}`);
    for (let i = 0; i < 60; i++) m.update(1 / 60, { x: 0, z: 1.2 });
    assert.ok(m.position.z > 0.5, `walked ${m.position.z}`);
    assert.ok(m.pose.every((q) => Number.isFinite(q.w)));
    assert.ok(m.searches > 5);
});
