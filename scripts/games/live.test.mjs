import assert from "node:assert/strict";
import test from "node:test";
import { devPortOf, followStep } from "./live.mjs";

test("reads a game's dev port from its dev script", () => {
    assert.equal(devPortOf("vite --host 127.0.0.1 --port 14742"), 14742);
    assert.equal(devPortOf("vite --port=5173"), 5173);
    assert.equal(devPortOf("vite"), null);
    assert.equal(devPortOf(undefined), null);
});

test("follows origin only by fast-forward, never over local work", () => {
    const at = { head: "a", remote: "b", ancestor: true, dirty: false };
    assert.deepEqual(followStep(at), { act: "merge" });
    assert.deepEqual(followStep({ ...at, remote: "a" }), { act: "wait" });
    assert.deepEqual(followStep({ ...at, remote: "" }), { act: "wait" });
    assert.equal(followStep({ ...at, ancestor: false }).act, "hold");
    assert.equal(followStep({ ...at, dirty: true }).act, "hold");
});
