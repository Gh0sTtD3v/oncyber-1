import assert from "node:assert/strict";
import test from "node:test";
import { safeAreaHarness } from "./safe-area.mjs";

test("the safe area reserves the dock with More, with Credits inside the menu", () => {
    const page = safeAreaHarness("walk");
    assert.match(page, /data-game-overlay="dock".*&middot;&middot;&middot;/);
    assert.doesNotMatch(page, /data-game-overlay="credits"/);
});
