// The same pile stepped in Node and in a real browser (Chromium) gives the
// same bodies, bit for bit: what lets the multiplayer server and every
// visitor's browser agree. The page loads tumble's own modules and wasm and
// this kit's world.ts (its types stripped, as Node strips them here).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import * as tumble from "tumble.js";
import { browserForTests } from "../../../../scripts/games/test/browser.mjs";
import { buildScene, createPhysicsWorld } from "../src/world.ts";
import { PILE, PILE_HASH_AFTER_240 } from "./pile.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const kit = join(here, "..");
const engine = join(kit, "node_modules/tumble.js/dist");
const { chromium, skip } = browserForTests();
await tumble.init();

const TYPES = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".wasm": "application/wasm",
    ".html": "text/html",
};

const PAGE = `<!doctype html><script type="module">
import * as tumble from "/engine/index.js";
import { createPhysicsWorld, buildScene } from "/world.js";
import { PILE } from "/pile.mjs";
await tumble.init({ wasm: "/engine/tumble.wasm" });
const world = createPhysicsWorld(tumble);
buildScene(world, PILE);
const hashes = [];
for (let i = 1; i <= 240; i++) { world.step(); if (i % 60 === 0) hashes.push(world.hash()); }
window.result = { hashes, state: Array.from(new Uint32Array(world.snapshot().state.buffer)) };
</script>`;

function serve() {
    const server = createServer(async (request, response) => {
        const path = new URL(request.url, "http://x").pathname;
        try {
            let body;
            if (path === "/") body = PAGE;
            else if (path === "/world.js")
                body = stripTypeScriptTypes(
                    await readFile(join(kit, "src/world.ts"), "utf8")
                );
            else if (path === "/pile.mjs")
                body = await readFile(join(here, "pile.mjs"));
            else if (path.startsWith("/engine/")) {
                const file = normalize(
                    join(engine, path.slice("/engine/".length))
                );
                if (!file.startsWith(engine)) throw new Error("outside");
                body = await readFile(file);
            } else throw new Error("none");
            response.writeHead(200, {
                "content-type": TYPES[extname(path)] ?? "text/html",
            });
            response.end(body);
        } catch {
            response.writeHead(404);
            response.end();
        }
    });
    return new Promise((resolve) =>
        server.listen(0, "127.0.0.1", () => resolve(server))
    );
}

test("Chromium steps the pile to the same bits as Node", { skip }, async () => {
    const world = createPhysicsWorld(tumble);
    buildScene(world, PILE);
    const hashes = [];
    for (let i = 1; i <= 240; i++) {
        world.step();
        if (i % 60 === 0) hashes.push(world.hash());
    }
    const state = Array.from(new Uint32Array(world.snapshot().state.buffer));
    world.dispose();
    assert.equal(hashes.at(-1), PILE_HASH_AFTER_240);

    const server = await serve();
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page
            .waitForFunction(() => window.result || null, null, {
                timeout: 30000,
            })
            .catch(() => {});
        const result = await page.evaluate(() => window.result);
        assert.deepEqual(errors, []);
        assert.deepEqual(result.hashes, hashes);
        assert.deepEqual(result.state, state);
    } finally {
        await browser.close();
        server.close();
    }
});
