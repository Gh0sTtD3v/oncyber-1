import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { shelfHint } from "./credits.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("an uncredited font from the kit's shelf is told its own fix", () => {
    const hint = shelfHint("assets/Fredoka-latin-Ab12Cd34.woff2");
    assert.match(hint, /^\. This one is Fredoka from the UI kit's shelf: /);
    // Both paths it names are there to copy from.
    const [, credit, licence, to] =
        /paste (\S+) into `credits` and copy (\S+) to (\S+)$/.exec(hint);
    assert.ok(existsSync(join(repo, credit)), credit);
    assert.ok(existsSync(join(repo, licence)), licence);
    // And the credit it points to names the place the licence is copied to.
    const { licenseFile } = JSON.parse(
        readFileSync(join(repo, credit), "utf8")
    );
    assert.equal(to, `public/${licenseFile}`);
});

test("a face of two files is found by either", () => {
    for (const file of [
        "assets/ChakraPetch-500-latin-Ab12Cd34.woff2",
        "assets/ChakraPetch-700-latin-Zz99Yy88.woff2",
    ])
        assert.match(shelfHint(file), /This one is Chakra Petch/);
});

test("any other file gets no hint", () => {
    for (const file of [
        "assets/MyOwnFace-Ab12Cd34.woff2",
        "assets/music-Ab12Cd34.mp3",
        // Not where a build puts a bundled font.
        "fonts/Fredoka-latin.woff2",
        "assets/deep/Fredoka-latin-Ab12Cd34.woff2",
        "",
    ])
        assert.equal(shelfHint(file), "", file);
    assert.equal(shelfHint("assets/Fredoka-latin-Ab12Cd34.woff2", []), "");
});
