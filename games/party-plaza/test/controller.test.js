import { test } from "node:test";
import assert from "node:assert/strict";
import { createBody, stepBody, WALK, cameraWish } from "../src/controller.js";

const flat = () => 0;
test("walks at walking pace and jumps about 1.3 m", () => {
    const b = createBody();
    for (let i = 0; i < 60; i++)
        stepBody(b, { moveX: 0, moveZ: 1 }, 1 / 60, { ground: flat });
    assert.ok(Math.abs(b.speed - WALK) < 0.05);
    let top = 0;
    stepBody(b, { jumpPressed: true }, 1 / 60, { ground: flat });
    for (let i = 0; i < 90; i++) {
        stepBody(b, {}, 1 / 60, { ground: flat });
        top = Math.max(top, b.y);
    }
    assert.ok(top > 1.1 && top < 1.5, `top ${top}`);
    assert.ok(b.grounded);
});
test("falls through a hole", () => {
    const b = createBody();
    for (let i = 0; i < 60; i++)
        stepBody(b, {}, 1 / 60, { ground: () => null });
    assert.ok(b.y < -2);
});
test("walks up a stage, blocked by a wall", () => {
    const b = createBody(0, 0);
    const stage = (x, z) => (z > 1 ? 0.45 : 0);
    for (let i = 0; i < 60; i++)
        stepBody(b, { moveZ: 1 }, 1 / 60, { ground: stage });
    assert.ok(b.z > 2 && Math.abs(b.y - 0.45) < 1e-6);
    const c = createBody(0, 0);
    const wall = (x, z) => (z > 1 ? 3 : 0);
    for (let i = 0; i < 60; i++)
        stepBody(c, { moveZ: 1 }, 1 / 60, { ground: wall });
    assert.ok(c.z < 1.01);
});
test("slides round a collider", () => {
    const b = createBody(0.4, -3);
    for (let i = 0; i < 120; i++)
        stepBody(b, { moveZ: 1 }, 1 / 60, {
            ground: flat,
            colliders: [{ x: 0, z: 0, r: 1 }],
        });
    assert.ok(b.z > 2, "got past");
});
test("camera wish: forward is away from the camera", () => {
    const w = cameraWish(0, 1, 0); // camera at +z looking -z
    assert.ok(Math.abs(w.x) < 1e-9 && Math.abs(w.z + 1) < 1e-9);
});
