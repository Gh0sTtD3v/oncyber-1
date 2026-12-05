import assert from "node:assert/strict";
import { test } from "node:test";
import {
    COLOURS,
    CUTS,
    FAR,
    NEAR,
    createOrbit,
    next,
    orbitView,
    stepOrbit,
} from "../src/lab.js";

test("the orbit keeps its distance between near and far", () => {
    const orbit = createOrbit();
    for (let i = 0; i < 600; i++) stepOrbit(orbit, 1 / 60, { zoom: 1 });
    assert.equal(orbit.distance, NEAR);
    for (let i = 0; i < 1200; i++) stepOrbit(orbit, 1 / 60, { zoom: -1 });
    assert.equal(orbit.distance, FAR);
});

test("it turns on its own only when left alone", () => {
    const orbit = createOrbit();
    const yaw = orbit.yaw;
    stepOrbit(orbit, 1, {});
    assert.ok(Math.abs(orbit.yaw - yaw) < 1e-9);
    for (let i = 0; i < 10; i++) stepOrbit(orbit, 1, {});
    assert.ok(Math.abs(orbit.yaw - yaw) > 0.1);
    const before = orbit.yaw;
    stepOrbit(orbit, 1, { turn: 0.0001 });
    assert.equal(orbit.idle, 0);
    assert.ok(Math.abs(orbit.yaw - before) < 0.01);
});

test("the camera stands at its distance, looking at the head close up", () => {
    const orbit = createOrbit({ yaw: 0, pitch: 0, distance: 0.6 });
    const view = orbitView(orbit, [0, 1.6, 0], -1);
    assert.deepEqual(view.target, [0, 1.6, 0]);
    assert.ok(Math.abs(view.position[2] + 0.6) < 1e-9);
    const far = orbitView(
        createOrbit({ yaw: 0, pitch: 0, distance: 6 }),
        [0, 1.6, 0]
    );
    assert.ok(far.target[1] < 1);
});

test("every cut and colour has an id and a label, and they cycle", () => {
    for (const list of [CUTS, COLOURS])
        for (const item of list) assert.ok(item.id && item.label);
    assert.equal(next(CUTS, CUTS.length - 1), 0);
});

test("held, it stays put and does not idle", () => {
    const orbit = createOrbit();
    const yaw = orbit.yaw;
    for (let i = 0; i < 10; i++) stepOrbit(orbit, 1, { hold: true, turn: 1 });
    assert.equal(orbit.yaw, yaw);
    assert.equal(orbit.idle, 0);
});
