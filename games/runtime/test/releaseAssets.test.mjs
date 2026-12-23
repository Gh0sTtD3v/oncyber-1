import test from "node:test";
import assert from "node:assert/strict";
import { releaseAsset } from "../src/releaseAssets.ts";

test("only public files from the current release reach the parent, via a private port", async (t) => {
    assert.equal(await releaseAsset("helpers/a.vrm"), null);
    const base =
        "https://example.test/api/games/releases/garden/0123456789abcdef/";
    const calls = [];
    globalThis.location = new URL(base + "index.html");
    globalThis.document = { baseURI: location.href };
    globalThis.window = {
        parent: {
            postMessage(message, origin, [p]) {
                calls.push([message, origin]);
                p.postMessage(true);
                const bytes = new Uint8Array([13, 42]).buffer;
                p.postMessage(bytes, [bytes]);
                p.close();
            },
        },
    };
    t.after(() => {
        delete globalThis.window;
        delete globalThis.location;
        delete globalThis.document;
    });
    const result = await releaseAsset("./assets/path-A3.ktx2");
    assert.deepEqual([...new Uint8Array(result)], [13, 42]);
    assert.deepEqual(calls, [
        [
            { type: "oncyber:game:release-asset", path: "assets/path-A3.ktx2" },
            "https://example.test",
        ],
    ]);
    for (const path of [
        "https://cdn.example.test/helpers/avatar.vrm",
        "../helpers/a.vrm",
        "helpers/a.vrm?token=123",
        "assets/index.js",
        "/api/private",
    ]) {
        assert.equal(await releaseAsset(path), null);
    }
    assert.equal(calls.length, 1);
    window.parent.postMessage = (_, __, [p]) => p.close();
    assert.equal(await releaseAsset("helpers/a.vrm"), null);
    const c = new AbortController();
    const pending = releaseAsset("helpers/a.vrm", c.signal);
    c.abort();
    assert.equal(await pending, null);
});
