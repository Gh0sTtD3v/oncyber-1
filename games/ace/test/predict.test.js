import test from "node:test";
import assert from "node:assert/strict";
import {
    createEngine,
    startMatch,
    update,
    EMPTY_INPUT,
} from "../src/engine.js";
import {
    applySnapshot,
    createPredictor,
    measureRtt,
    predictSelf,
    reconcile,
    seatRival,
    snapshot,
} from "../src/versus.js";

function rally() {
    const host = createEngine({ seed: 7 });
    startMatch(host);
    seatRival(host);
    const view = createEngine({ seed: 7 });
    applySnapshot(view, snapshot(host), true);
    view.phase = "rally";
    return view;
}

test("the guest's own athlete moves from their stick at once", () => {
    const view = rally();
    const pred = createPredictor();
    const x0 = view.athletes[0].x;
    const input = { ...EMPTY_INPUT, move: { x: 1, z: 0 } };
    for (let i = 0; i < 12; i++)
        predictSelf(pred, view, input, 1 / 60, i * 16.7);
    assert.ok(view.athletes[0].x - x0 > 0.5, "moved right within 0.2 s");
});

test("the authority's word pulls the prediction back, a bit at a time", () => {
    const view = rally();
    const pred = createPredictor();
    measureRtt(pred, 0, 200);
    assert.equal(pred.rtt, 200);
    const still = { ...EMPTY_INPUT, move: { x: 0, z: 0 } };
    for (let i = 0; i <= 30; i++)
        predictSelf(pred, view, still, 1 / 60, i * 16.7);
    const before = view.athletes[0].x;
    view.athletes[0].tx = before + 1; // the authority has us 1 m right
    reconcile(pred, view, 500);
    assert.ok(pred.x > before && pred.x < before + 0.5);
});

test("the ball is carried forward by half a round trip", () => {
    const view = rally();
    view.ball.held = false;
    view.ball.p.y = 2;
    view.ball.v.z = -20;
    const z0 = view.ball.p.z;
    const pred = createPredictor();
    measureRtt(pred, 0, 200);
    reconcile(pred, view, 1000);
    assert.ok(Math.abs(view.ball.p.z - (z0 - 2)) < 0.3, `z ${view.ball.p.z}`);
});

test("a press fills the guest's charge at once, until the swing shows", () => {
    const view = rally();
    const pred = createPredictor();
    const press = { ...EMPTY_INPUT, move: { x: 0, z: 0 }, press: "flat" };
    const hold = { ...EMPTY_INPUT, move: { x: 0, z: 0 } };
    predictSelf(pred, view, press, 1 / 60, 0);
    for (let i = 1; i <= 20; i++) predictSelf(pred, view, hold, 1 / 60, i * 20);
    const a = view.athletes[0];
    assert.equal(a.pending?.shot, "flat");
    assert.ok(a.charge > 0.2, `charge ${a.charge}`);
    a.swing = { kind: "hit", shot: "flat", t: 0.05, grade: 0, stretch: false };
    a.pending = null;
    predictSelf(pred, view, hold, 1 / 60, 420);
    assert.equal(a.pending, null);
});

test("a corrected ball glides toward its place, a struck one jumps", () => {
    const view = rally();
    view.ball.held = false;
    Object.assign(view.ball.p, { x: 0, y: 1, z: 0 });
    Object.assign(view.ball.v, { x: 0, y: 0, z: -10 });
    const pred = createPredictor();
    reconcile(pred, view, 0, { x: 0, y: 1, z: 0.5, vz: -10 });
    assert.ok(
        view.ball.p.z > 0.2 && view.ball.p.z < 0.4,
        `glide ${view.ball.p.z}`
    );
    Object.assign(view.ball.p, { x: 0, y: 1, z: 0 });
    reconcile(pred, view, 0, { x: 0, y: 1, z: 0.5, vz: 10 });
    assert.equal(view.ball.p.z, 0);
});
