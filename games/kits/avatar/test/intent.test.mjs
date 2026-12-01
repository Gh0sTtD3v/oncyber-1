import assert from "node:assert/strict";
import { test } from "node:test";
import {
    emptyIntent,
    encodeIntent,
    readIntent,
    sameIntent,
} from "../src/intent.ts";

test("an intent round-trips through its packet, rounded to centimetres", () => {
    const intent = emptyIntent();
    intent.look = [1.234567, 1.6, -2];
    intent.reach.left = [0.3, 1.1, 0.5];
    intent.foot.right = [0, 0.4, -1];
    intent.hold.right = "racket";
    intent.grip.right = 1;
    intent.crouch = 0.25;
    const back = readIntent(JSON.parse(JSON.stringify(encodeIntent(intent))));
    assert.deepEqual(back.look, [1.23, 1.6, -2]);
    assert.deepEqual(back.reach, { left: [0.3, 1.1, 0.5], right: null });
    assert.deepEqual(back.foot, { left: null, right: [0, 0.4, -1] });
    assert.deepEqual(back.hold, { left: "", right: "racket" });
    assert.equal(back.grip.right, 1);
    assert.equal(back.crouch, 0.25);
});

test("an idle intent is one short field", () => {
    assert.deepEqual(encodeIntent(emptyIntent()), { k: "avatar-intent" });
});

test("junk is not an intent, and bad fields are dropped", () => {
    for (const junk of [null, 1, "x", [], { k: "pose" }])
        assert.equal(readIntent(junk), null);
    const read = readIntent({
        k: "avatar-intent",
        l: [1, 2],
        r: [[1, 2, 1e9], "x"],
        h: ["a".repeat(65), 3],
        g: ["x", null],
        c: "deep",
    });
    assert.deepEqual(read, emptyIntent());
});

test("sameIntent ignores jitter under the slack", () => {
    const a = emptyIntent();
    const b = emptyIntent();
    a.look = [1, 1, 1];
    b.look = [1.02, 1, 1];
    assert.ok(sameIntent(a, b));
    b.look = [1.2, 1, 1];
    assert.ok(!sameIntent(a, b));
    b.look = null;
    assert.ok(!sameIntent(a, b));
});
