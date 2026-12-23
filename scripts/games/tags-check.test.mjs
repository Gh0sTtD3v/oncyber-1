import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanTagsThroughWalls, tagThroughWallsIn } from "./tags-check.mjs";

test("a name tag with the depth test off is found", () => {
    assert.ok(
        tagThroughWallsIn(
            "const tag = new SpriteMaterial({ map, transparent: true, depthTest: false });"
        )
    );
    // Minified, as a build ships it.
    assert.ok(tagThroughWallsIn('t.name="name-tag";m=new Q({depthTest:!1})'));
    assert.ok(tagThroughWallsIn("createNameTag(n, { throughWalls: true })"));
});

test("depth test off away from any tag, or a tag that keeps it, passes", () => {
    assert.equal(
        tagThroughWallsIn("sky = new MeshBasicMaterial({ depthTest: false })"),
        null
    );
    assert.equal(
        tagThroughWallsIn("const tag = new SpriteMaterial({ map });"),
        null
    );
});

test("the scan reports the file, and a reason in game.json lets it pass", () => {
    const out = mkdtempSync(join(tmpdir(), "tags-"));
    writeFileSync(
        join(out, "game.js"),
        "const label = new SpriteMaterial({ depthTest: false });"
    );
    const findings = scanTagsThroughWalls(out);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].code, "TAGS_THROUGH_WALLS");
    assert.match(findings[0].message, /game\.js/);
    assert.deepEqual(
        scanTagsThroughWalls(out, {
            avatars: {
                tagsThroughWalls:
                    "Team-mates must find each other in the maze.",
            },
        }),
        []
    );
});
