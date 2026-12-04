// Screenshot a dev page headless: node tools/shot.mjs <url> <out.png> [w] [h] [waitMs]
// Uses the pre-installed Chromium with a software GL. WebGPU canvases are not
// captured by screenshots there, so dev pages are opened with ?renderer=webgl
// (added if missing). The page sets window.__ready = true when drawn.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(
    "/opt/node22/lib/node_modules/playwright"
);
const [url, out, w = "1280", h = "720", wait = "60000"] = process.argv.slice(2);
const u = new URL(url);
if (!u.searchParams.has("renderer")) u.searchParams.set("renderer", "webgl");
const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
    ],
});
const page = await browser.newPage({
    viewport: { width: +w, height: +h },
    deviceScaleFactor: 1,
});
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(u.toString());
try {
    await page.waitForFunction(() => window.__ready === true, null, {
        timeout: +wait,
    });
} catch {
    logs.push("[shot] timed out waiting for window.__ready");
}
const facts = await page
    .evaluate(() => window.__facts ?? null)
    .catch(() => null);
await page.screenshot({ path: out });
await browser.close();
for (const l of logs.slice(-40)) console.log(l);
if (facts) console.log("facts", JSON.stringify(facts));
console.log("wrote", out);
