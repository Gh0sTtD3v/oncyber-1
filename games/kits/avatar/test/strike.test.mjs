import assert from "node:assert/strict";
import { test } from "node:test";
import { momentWithin, planStrike, SETTLE } from "../src/strike.ts";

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

test("aim turns the stroke's contact round the spine, where the trunk turns, not round the feet", () => {
    const ball = { x: -0.8, y: 1.0, z: 0.6 };
    const aim = 0.4;
    const pivot = { x: 0.1, y: 0, z: 0.25 };
    const f = planStrike({ natural, ball, contact: 0.6, aim, pivot }).at(0.6);
    const nx = natural.x - pivot.x,
        nz = natural.z - pivot.z;
    const x = pivot.x + nx * Math.cos(aim) + nz * Math.sin(aim),
        z = pivot.z - nx * Math.sin(aim) + nz * Math.cos(aim);
    assert.ok(Math.abs(x + f.offset.x - ball.x) < 1e-9);
    assert.ok(Math.abs(z + f.offset.z - ball.z) < 1e-9);
    // Not the same as about the feet.
    const feet = planStrike({ natural, ball, contact: 0.6, aim }).at(0.6);
    assert.ok(Math.abs(feet.offset.z - f.offset.z) > 0.02);
});

test("a softer shot draws the backswing and follow-through in toward contact, never contact itself", () => {
    // A swing from far behind (z -0.8) through contact to far across.
    const path = (u) =>
        u <= 0
            ? { x: -0.7, y: 1, z: 0.5 + 1.3 * u }
            : { x: -0.7 + 1.2 * u, y: 1.2, z: 0.5 };
    const plan = planStrike({
        natural,
        ball: natural,
        contact: 0.6,
        compact: 0.5,
        swing: { path, duration: 1.4 },
    });
    // Half way through the backswing (once eased in), half way in.
    assert.ok(
        Math.abs(plan.at(0.3).hand.z - 0.325) < 1e-9,
        `${plan.at(0.3).hand.z}`
    );
    // At contact, nothing.
    const c = plan.at(0.6).hand;
    assert.ok(Math.hypot(c.x, c.y, c.z) < 1e-9);
    // At the end of the follow-through, half way back.
    assert.ok(
        Math.abs(plan.at(1.4).hand.x + 0.6) < 1e-9,
        `${plan.at(1.4).hand.x}`
    );
    // Without it, the swing is its own.
    const full = planStrike({
        natural,
        ball: natural,
        contact: 0.6,
        swing: { path, duration: 1.4 },
    });
    assert.deepEqual(full.at(0).hand, { x: 0, y: 0, z: 0 });
});

test("let go before its end, the whole correction eases out together, never a snap", () => {
    const path = (u) => ({
        x: -0.7 + 0.8 * u,
        y: 1 + 0.6 * Math.abs(u),
        z: 0.5,
    });
    const plan = planStrike({
        natural,
        ball: { x: -0.9, y: 0.6, z: 0.6 },
        contact: 0.6,
        aim: 0.4,
        compact: 0.5,
        swing: { path, duration: 1.4 },
        ends: 0.85,
    });
    const size = (f) =>
        Math.hypot(f.hand.x, f.hand.y, f.hand.z) + f.crouch + Math.abs(f.turn);
    assert.ok(size(plan.at(0.85)) > 0.1, "still bent when let go");
    assert.ok(!plan.done(0.85));
    // Frame to frame, nothing jumps on the way out.
    let last = plan.at(0.85);
    for (let t = 0.85 + 1 / 60; t < 0.85 + SETTLE + 0.05; t += 1 / 60) {
        const f = plan.at(t);
        assert.ok(Math.abs(f.crouch - last.crouch) < 0.06, `crouch at ${t}`);
        assert.ok(Math.abs(f.turn - last.turn) < 0.06, `turn at ${t}`);
        assert.ok(
            Math.hypot(
                f.hand.x - last.hand.x,
                f.hand.y - last.hand.y,
                f.hand.z - last.hand.z
            ) < 0.04,
            `hand at ${t}`
        );
        last = f;
    }
    assert.ok(plan.done(0.85 + SETTLE));
    assert.ok(size(plan.at(0.85 + SETTLE)) < 1e-9);
});

test("the knees come up slower than they went down", () => {
    const plan = planStrike({
        natural,
        ball: { ...natural, y: 0.6 },
        contact: 0.6,
    });
    const full = plan.at(0.6).crouch;
    // A quarter second after contact, still more than half way down.
    assert.ok(plan.at(0.85).crouch > full * 0.5, `${plan.at(0.85).crouch}`);
    assert.ok(plan.at(1.4).crouch < 1e-9);
});

test("a contact moment between two frames: how far into the frame it fell", () => {
    assert.equal(momentWithin(1.0, 1.02, 1.01), 0.5);
    assert.equal(momentWithin(1.0, 1.02, 1.02), 1);
    assert.equal(momentWithin(1.0, 1.02, 1.0), null);
    assert.equal(momentWithin(1.02, 1.04, 1.01), null);
    assert.equal(momentWithin(1.0, 1.0, 1.0), null);
});

test("from the clip's first frame, nothing is bent yet: the trunk's turn and a softer shot's shorter swing ease in", () => {
    const path = (u) => ({
        x: -0.7 + 0.8 * u,
        y: 1 + 0.6 * Math.abs(u),
        z: 0.5,
    });
    const plan = planStrike({
        natural,
        ball: natural,
        contact: 0.6,
        aim: 0.5,
        compact: 0.6,
        swing: { path, duration: 1.4 },
    });
    const size = (f) =>
        Math.hypot(f.hand.x, f.hand.y, f.hand.z) + Math.abs(f.turn);
    assert.ok(size(plan.at(0)) < 1e-9, `${size(plan.at(0))}`);
    let last = plan.at(0);
    for (let t = 1 / 60; t < 0.6; t += 1 / 60) {
        const f = plan.at(t);
        assert.ok(
            Math.hypot(
                f.hand.x - last.hand.x,
                f.hand.y - last.hand.y,
                f.hand.z - last.hand.z
            ) < 0.04,
            `hand at ${t}`
        );
        assert.ok(Math.abs(f.turn - last.turn) < 0.04, `turn at ${t}`);
        last = f;
    }
});
