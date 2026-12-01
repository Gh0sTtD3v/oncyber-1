import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ownLoadingIn, scanOwnLoading } from "./loading-check.mjs";

test("a loading screen of the game's own is found, the engine's words are not", () => {
    for (const own of [
        '<div id="loader">',
        '<div class="hud loading-screen">',
        'e.className="spinner big"',
        "<progress max=1>",
        'role="progressbar"',
        "<p>Loading…</p>",
        "<span> Loading... </span>",
    ])
        assert.ok(ownLoadingIn(own), own);
    for (const fine of [
        "new LoadingManager()",
        'loading.progress(0.4, "Filling the pond…")',
        "class GLTFLoader{}",
        'label:"Loading the court"',
        '<div class="hud score">',
    ])
        assert.equal(ownLoadingIn(fine), null, fine);
});

test("a build with its own loader fails unless the game's person asked for it", () => {
    const out = mkdtempSync(join(tmpdir(), "own-loading-"));
    writeFileSync(join(out, "index.html"), '<div id="splash">Hi</div>');
    writeFileSync(join(out, "game.js"), "new LoadingManager()");
    const findings = scanOwnLoading(out, {});
    assert.equal(findings.length, 1);
    assert.equal(findings[0].code, "LOADING_OWN_SCREEN");
    assert.match(findings[0].message, /^index\.html/);
    assert.deepEqual(
        scanOwnLoading(out, {
            loading: { ownScreen: "Our studio's intro film plays here." },
        }),
        []
    );
    assert.equal(
        scanOwnLoading(out, { loading: { ownScreen: "y" } }).length,
        1
    );
});
