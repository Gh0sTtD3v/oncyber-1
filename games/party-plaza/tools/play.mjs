// Open the whole game headless, wait until it is booted, let it run, then
// screenshot and print inspect(): node tools/play.mjs <url> <out.png> [runMs] [w] [h]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(
    "/opt/node22/lib/node_modules/playwright"
);
const [url, out, run = "6000", w = "1280", h = "720"] = process.argv.slice(2);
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
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(u.toString());
const read = () =>
    page.evaluate(() => {
        const r = globalThis.__oncyberGame?.inspect;
        return r ? r() : null;
    });
const start = Date.now();
let facts = null;
while (Date.now() - start < 90000) {
    facts = await read().catch(() => null);
    if (facts?.booted) break;
    await new Promise((r) => setTimeout(r, 500));
}
await new Promise((r) => setTimeout(r, +run));
facts = await read().catch(() => null);
await page.screenshot({ path: out });
await browser.close();
for (const l of logs
    .filter((l) => !/GL Driver|GL_INVALID|AudioContext|\[vite\]/.test(l))
    .slice(-40))
    console.log(l);
console.log("facts", JSON.stringify(facts));
console.log("wrote", out);
