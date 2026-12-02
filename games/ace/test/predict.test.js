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
