import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE } from "../lib/paths.mjs";

const repo = join(PACKAGE, "../..");
// A CLI release does not raise the minimum for an existing game.
test("the portable contract stays available from oncyber 0.3.0", () => {
    for (const file of [
        "games/llms.txt",
        "games/cli/README.md",
        "docs/games/start.md",
        "frontend/content/docs/three-experiences.md",
        "frontend/content/docs/build-a-game.md",
    ]) {
        const text = readFileSync(join(repo, file), "utf8");
        assert.match(text, /oncyber 0\.3\.0\b/, file);
        for (const [, named] of text.matchAll(
            /oncyber (\d+\.\d+\.\d+) or newer/g
        ))
            assert.equal(named, "0.3.0", file);
    }
});
