import assert from "node:assert/strict";
import { test } from "node:test";
import { planStrike } from "../src/strike.ts";

const natural = { x: -0.7, y: 1.0, z: 0.5 };

test("the stroke as played is left alone where the ball is where it meets it", () => {
    const plan = planStrike({ natural, ball: natural, contact: 0.6 });
    assert.equal(plan.miss, 0);
    const f = plan.at(0.6);
    assert.equal(f.weight, 1);
    assert.deepEqual(f.offset, { x: 0, y: 0, z: 0 });
    assert.equal(f.crouch, 0);
});

test("the correction is nothing at the swing's start, whole at contact, gone after the follow-through", () => {
    const plan = planStrike({
        natural,
        ball: { ...natural, y: 1.2 },
        contact: 0.6,
    });
    assert.equal(plan.at(0).weight, 0);
    assert.equal(plan.at(0.6).weight, 1);
    assert.ok(plan.at(0.4).weight > 0 && plan.at(0.4).weight < 1);
    assert.equal(plan.at(1.2).weight, 0);
    // No jump anywhere: small steps change it a little.
    for (let t = 0; t < 1.3; t += 1 / 60)
        assert.ok(
            Math.abs(plan.at(t + 1 / 60).weight - plan.at(t).weight) < 0.12
        );
});

test("a low ball is taken with the knees, the rest with the arm", () => {
    const plan = planStrike({
        natural,
        ball: { ...natural, y: 0.6 },
        contact: 0.6,
    });
    const f = plan.at(0.6);
    assert.ok(f.crouch > 0.5, `crouch ${f.crouch}`);
    // The knees took most of the 40 cm; the hand drops the rest.
    assert.ok(f.offset.y < 0 && f.offset.y > -0.2, `hand ${f.offset.y}`);
});

test("a ball out of reach is missed by how far, and says where to stand", () => {
    const plan = planStrike({
        natural,
        ball: { x: -1.5, y: 1.0, z: 0.5 },
        contact: 0.6,
    });
    assert.ok(Math.abs(plan.miss - 0.4) < 1e-9, `miss ${plan.miss}`);
    // A step of all but the hand's own 15 cm, toward the ball.
    assert.ok(Math.abs(plan.stance.x + 0.65) < 1e-9, `${plan.stance.x}`);
    assert.equal(plan.stance.z, 0);
    // Close to the swing's own contact, no step.
    const near = planStrike({
        natural,
        ball: { ...natural, x: -0.8 },
        contact: 0.6,
    });
    assert.deepEqual(near.stance, { x: 0, y: 0, z: 0 });
    const f = plan.at(0.6);
    assert.ok(
        Math.abs(Math.hypot(f.offset.x, f.offset.y, f.offset.z) - 0.4) < 1e-9
    );
});

test("aim turns the trunk, earlier than the hand and held through the finish", () => {
    const plan = planStrike({ natural, ball: natural, contact: 0.6, aim: 0.4 });
    assert.ok(Math.abs(plan.at(0.6).turn - 0.4) < 1e-9);
    assert.ok(plan.at(0.75).turn > 0.35);
    assert.ok(plan.at(0.3).turn > plan.at(0.3).weight * 0.4 - 1e-9);
    assert.equal(
        planStrike({ natural, ball: natural, contact: 0.6, aim: 3 }).at(0.6)
            .turn,
        0.6
    );
});

test("with aim, the turned stroke plus the hand's correction lands on the ball", () => {
    const ball = { x: -0.8, y: 1.0, z: 0.6 };
    const aim = 0.4;
    const plan = planStrike({ natural, ball, contact: 0.6, aim });
    const f = plan.at(0.6);
    // The trunk's turn carries the natural contact round the feet.
    const x = natural.x * Math.cos(aim) + natural.z * Math.sin(aim),
        z = -natural.x * Math.sin(aim) + natural.z * Math.cos(aim);
    assert.ok(Math.abs(x + f.offset.x - ball.x) < 1e-9);
    assert.ok(Math.abs(z + f.offset.z - ball.z) < 1e-9);
});
