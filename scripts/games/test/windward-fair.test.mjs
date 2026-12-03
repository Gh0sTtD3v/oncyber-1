// Render the committed game in a real browser in the repository's Games checks.
// The full device eval drives the Next.js route and records frame-time evidence.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { browserForTests } from "./browser.mjs";

const { chromium, skip } = browserForTests();
const root = fileURLToPath(
    new URL(
        "../../../frontend/public/game-builds/windward-fair/",
        import.meta.url
    )
);
const types = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".wasm": "application/wasm",
};

test(
    "Windward Fair renders its plaza and all three playable arenas in WebGL",
    { skip, timeout: 180000 },
    async (t) => {
        const server = createServer(async (req, res) => {
            try {
                const path = resolve(
                    root,
                    "." + new URL(req.url, "http://localhost").pathname
                );
                if (!path.startsWith(resolve(root) + sep))
                    return res.writeHead(404).end();
                const body = await readFile(path);
                res.writeHead(200, {
                    "Content-Type":
                        types[extname(path)] || "application/octet-stream",
                }).end(body);
            } catch {
                res.writeHead(404).end();
            }
        });
        await new Promise((resolve, reject) =>
            server.on("error", reject).listen(0, "127.0.0.1", resolve)
        );
        t.after(
            () =>
                new Promise((resolve) => {
                    server.close(resolve);
                    server.closeAllConnections();
                })
        );
        const browser = await chromium.launch({
            args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        });
        t.after(() => browser.close());
        const page = await browser.newPage({
            viewport: { width: 800, height: 480 },
            deviceScaleFactor: 1,
        });
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        for (const game of ["ribbon", "bells", "kites"]) {
            await page.goto(
                "http://127.0.0.1:" +
                    server.address().port +
                    "/index.html?check=process"
            );
            const wait = (key, value) =>
                page.waitForFunction(
                    ([k, v]) => window.__oncyberGame?.inspect?.()[k] === v,
                    [key, value],
                    { timeout: 45000 }
                );
            await wait("screen", "arrival");
            await page.locator('[data-choice="' + game + '"]').click();
            await page.locator('[data-action="start"]').click();
            await wait("phase", "playing");
            const frame = await page.evaluate(() =>
                window.__oncyberGame.inspect()
            );
            assert.equal(frame.game, game);
            assert.ok(
                frame.drawCalls > 0 && frame.triangles > 1000,
                game + " did not render its scene"
            );
            await page.locator("#stage").focus();
            await page.keyboard.press("Space");
            assert.deepEqual(errors, [], game);
        }
    }
);
