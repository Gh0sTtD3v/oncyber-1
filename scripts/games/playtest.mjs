#!/usr/bin/env node
// The play tester: plays a game in a real browser on a phone-sized and a
// desktop-sized screen and flags what a visitor would notice: flicker,
// unreadable text, controls you can't tap, freezes, frames over budget, and
// named moments that no longer look like their reference pictures.
//
//   node scripts/games/playtest.mjs <id>                a game in this repository
//   node scripts/games/playtest.mjs --dir <build>       any web build (index.html)
//   node scripts/games/playtest.mjs --url <address>     a game already served
//
// Options:
//   --profiles desktop,phone   screens to test (default: both)
//   --explore <seconds>        the tester's own play after the script (default 15)
//   --seed <n>                 same seed, same choices
//   --script <file>            a play script (default: <game>/playtest.json,
//                              else the game's bot.json, else only exploring)
//   --references <dir>         reference pictures (default <game>/playtest/)
//   --update-references        save this run's named shots as the references
//   --record                   open a browser, play, and save what you did
//                              as the play script (desktop)
//   --ai [--ai-shots n]        ask Oncyber's AI reviewer to look at n (6)
//                              screenshots too (spends credits; needs a login)
//   --cloud [--seconds s]      play the game's published release in Oncyber's
//                              cloud instead (spends credits; asks first
//                              unless --yes)
//   --out <dir>                where the report goes (default: beside the
//                              game's check.json, or ./.oncyber)
//   --headed                   show the browser
//
// It looks at the game only from outside: frames on screen, the page's
// animation callbacks, its elements and the input a visitor sends. So it
// works on any engine's web build. Rules: games/runtime/src/playtest.ts.
// Docs: docs/games/playtest.md. Writes <game>/.check/playtest/report.json and
// report.html with the screenshots. Exits 1 when a blocking finding is seen.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { runtimeModule } from "./process.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Watches every frame of the page from before it loads. */
export const PROBE = `(() => {
    if (window.__playtest) return;
    const p = (window.__playtest = { raf: [], long: [], errors: [], origin: performance.timeOrigin });
    const raf = window.requestAnimationFrame && window.requestAnimationFrame.bind(window);
    if (raf) {
        let last = -1;
        window.requestAnimationFrame = function (callback) {
            return raf(function (t) {
                if (t !== last) {
                    last = t;
                    if (p.raf.length < 40000) p.raf.push(performance.now());
                }
                return callback(t);
            });
        };
    }
    try {
        new PerformanceObserver((list) => {
            for (const e of list.getEntries()) if (p.long.length < 2000) p.long.push([e.startTime, e.duration]);
        }).observe({ type: "longtask", buffered: true });
    } catch {}
    addEventListener("error", (e) => p.errors.length < 50 && p.errors.push(String(e.message || e.error || "error").slice(0, 300)));
    addEventListener("unhandledrejection", (e) => p.errors.length < 50 && p.errors.push(String((e.reason && e.reason.message) || e.reason).slice(0, 300)));
})();`;

/** Reads text and controls in one frame. Runs in the page. */
function auditFrame() {
    const out = {
        viewport: { width: innerWidth, height: innerHeight },
        texts: [],
        targets: [],
    };
    const color = (css) => {
        const m =
            /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(
                css || ""
            );
        if (!m) return null;
        let a = m[4] === undefined ? 1 : parseFloat(m[4]);
        if (m[4] && m[4].endsWith("%")) a /= 100;
        return { rgb: [+m[1], +m[2], +m[3]], a };
    };
    const opacity = (el) => {
        let o = 1;
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
            const s = getComputedStyle(e);
            if (s.visibility === "hidden" || s.display === "none") return 0;
            o *= parseFloat(s.opacity);
        }
        return o;
    };
    // What the element's own backgrounds paint behind it; null when they
    // leave something see-through (a canvas, a picture), so the screen is asked.
    const backing = (el) => {
        const layers = [];
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
            const s = getComputedStyle(e);
            if (s.backgroundImage && s.backgroundImage !== "none") return null;
            const c = color(s.backgroundColor);
            if (c && c.a > 0) {
                layers.push(c);
                if (c.a >= 0.99) break;
            }
            if (e === document.documentElement && (!c || c.a < 0.99))
                return null;
        }
        if (!layers.length || layers[layers.length - 1].a < 0.99) return null;
        let rgb = layers[layers.length - 1].rgb;
        for (let i = layers.length - 2; i >= 0; i--)
            rgb = rgb.map(
                (v, k) => layers[i].rgb[k] * layers[i].a + v * (1 - layers[i].a)
            );
        return rgb;
    };
    const walker = document.createTreeWalker(
        document.body || document.documentElement,
        NodeFilter.SHOW_TEXT
    );
    const range = document.createRange();
    for (
        let node = walker.nextNode();
        node && out.texts.length < 300;
        node = walker.nextNode()
    ) {
        const text = node.textContent.trim();
        const el = node.parentElement;
        if (
            !text ||
            !el ||
            /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)
        )
            continue;
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (
            r.width < 1 ||
            r.height < 1 ||
            r.bottom < 0 ||
            r.right < 0 ||
            r.top > innerHeight ||
            r.left > innerWidth
        )
            continue;
        const o = opacity(el);
        if (o < 0.1) continue;
        const s = getComputedStyle(el);
        const c = color(s.color);
        if (!c) continue;
        out.texts.push({
            text: text.slice(0, 80),
            px: parseFloat(s.fontSize),
            bold: parseInt(s.fontWeight, 10) >= 600,
            color: c.rgb,
            alpha: c.a * o,
            background: backing(el),
            box: { x: r.left, y: r.top, width: r.width, height: r.height },
        });
    }
    const CONTROLS =
        'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [onclick]';
    const seen = new Set();
    const candidates = [...document.querySelectorAll(CONTROLS)];
    const all = document.querySelectorAll("body *");
    for (let i = 0; i < all.length && i < 3000; i++) {
        const el = all[i];
        if (
            getComputedStyle(el).cursor === "pointer" &&
            !(
                el.parentElement &&
                getComputedStyle(el.parentElement).cursor === "pointer"
            )
        )
            candidates.push(el);
    }
    for (const el of candidates) {
        if (seen.has(el) || out.targets.length >= 120) continue;
        seen.add(el);
        if (
            el.disabled ||
            el.closest("[inert]") ||
            el.getAttribute("aria-hidden") === "true"
        )
            continue;
        if (el.parentElement && seen.has(el.parentElement.closest(CONTROLS)))
            continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || opacity(el) < 0.1) continue;
        const cx = r.left + r.width / 2,
            cy = r.top + r.height / 2;
        const at =
            cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight
                ? document.elementFromPoint(cx, cy)
                : null;
        const label = (
            el.getAttribute("aria-label") ||
            el.innerText ||
            el.title ||
            el.value ||
            ""
        )
            .trim()
            .replace(/\s+/g, " ")
            .slice(0, 60);
        out.targets.push({
            label: label || el.tagName.toLowerCase(),
            box: { x: r.left, y: r.top, width: r.width, height: r.height },
            hit: Boolean(at && (el === at || el.contains(at))),
        });
    }
    return out;
}

/**
 * A blank page that compares pictures: frames for flicker and stillness,
 * named shots against their references, and what is behind text.
 */
async function createLab(browser) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent("<!doctype html><title>lab</title>");
    return {
        close: () => context.close(),
        /** Small grey pictures of each frame, as bytes. */
        async greys(urls, size = 64) {
            const out = [];
            for (let i = 0; i < urls.length; i += 40) {
                const chunk = await page.evaluate(
                    async ({ urls, size }) => {
                        const canvas = document.createElement("canvas");
                        canvas.width = canvas.height = size;
                        const ctx = canvas.getContext("2d", {
                            willReadFrequently: true,
                        });
                        const result = [];
                        for (const url of urls) {
                            const img = new Image();
                            img.src = url;
                            await img.decode().catch(() => {});
                            ctx.drawImage(img, 0, 0, size, size);
                            const d = ctx.getImageData(0, 0, size, size).data;
                            let s = "";
                            for (let k = 0; k < d.length; k += 4)
                                s += String.fromCharCode(
                                    Math.round(
                                        0.2126 * d[k] +
                                            0.7152 * d[k + 1] +
                                            0.0722 * d[k + 2]
                                    )
                                );
                            result.push(btoa(s));
                        }
                        return result;
                    },
                    { urls: urls.slice(i, i + 40), size }
                );
                out.push(...chunk.map((b) => Buffer.from(b, "base64")));
            }
            return out;
        },
        /** Share of pixels that differ, and a picture of where. */
        async compare(currentUrl, referenceUrl) {
            return page.evaluate(
                async ({ currentUrl, referenceUrl }) => {
                    const load = async (src) => {
                        const img = new Image();
                        img.src = src;
                        await img.decode();
                        return img;
                    };
                    const [a, b] = await Promise.all([
                        load(currentUrl),
                        load(referenceUrl),
                    ]);
                    const width = 240,
                        height = Math.max(
                            1,
                            Math.round((240 * a.height) / a.width)
                        );
                    const read = (img) => {
                        const c = document.createElement("canvas");
                        c.width = width;
                        c.height = height;
                        const x = c.getContext("2d");
                        x.drawImage(img, 0, 0, width, height);
                        return { c, x, d: x.getImageData(0, 0, width, height) };
                    };
                    const A = read(a),
                        B = read(b);
                    const diff = A.x.createImageData(width, height);
                    let changed = 0;
                    for (let i = 0; i < A.d.data.length; i += 4) {
                        const delta = Math.max(
                            Math.abs(A.d.data[i] - B.d.data[i]),
                            Math.abs(A.d.data[i + 1] - B.d.data[i + 1]),
                            Math.abs(A.d.data[i + 2] - B.d.data[i + 2])
                        );
                        const g =
                            (A.d.data[i] + A.d.data[i + 1] + A.d.data[i + 2]) /
                            12;
                        if (delta > 48) changed++;
                        diff.data[i] = delta > 48 ? 255 : g;
                        diff.data[i + 1] = delta > 48 ? 40 : g;
                        diff.data[i + 2] = delta > 48 ? 40 : g;
                        diff.data[i + 3] = 255;
                    }
                    A.x.putImageData(diff, 0, 0);
                    return {
                        changed: changed / (width * height),
                        diff: A.c.toDataURL("image/png"),
                    };
                },
                { currentUrl, referenceUrl }
            );
        },
        /** The colour around each box on a screenshot (page CSS px). */
        async around(shotUrl, boxes, scale) {
            return page.evaluate(
                async ({ shotUrl, boxes, scale }) => {
                    const img = new Image();
                    img.src = shotUrl;
                    await img.decode();
                    const c = document.createElement("canvas");
                    c.width = img.width;
                    c.height = img.height;
                    const x = c.getContext("2d", { willReadFrequently: true });
                    x.drawImage(img, 0, 0);
                    return boxes.map((b) => {
                        const px = [];
                        const pad = 3;
                        const left = Math.round((b.x - pad) * scale),
                            right = Math.round((b.x + b.width + pad) * scale);
                        const top = Math.round((b.y - pad) * scale),
                            bottom = Math.round((b.y + b.height + pad) * scale);
                        const at = (X, Y) => {
                            if (X < 0 || Y < 0 || X >= c.width || Y >= c.height)
                                return;
                            const d = x.getImageData(X, Y, 1, 1).data;
                            px.push([d[0], d[1], d[2]]);
                        };
                        for (let k = 0; k <= 12; k++) {
                            const X = Math.round(
                                left + ((right - left) * k) / 12
                            );
                            const Y = Math.round(
                                top + ((bottom - top) * k) / 12
                            );
                            at(X, top);
                            at(X, bottom);
                            at(left, Y);
                            at(right, Y);
                        }
                        if (!px.length) return null;
                        const median = (i) =>
                            px.map((p) => p[i]).sort((m, n) => m - n)[
                                px.length >> 1
                            ];
                        return [median(0), median(1), median(2)];
                    });
                },
                { shotUrl, boxes, scale }
            );
        },
        /** A smaller JPEG of a screenshot, for the AI reviewer. */
        async shrink(url, width = 640) {
            return page.evaluate(
                async ({ url, width }) => {
                    const img = new Image();
                    img.src = url;
                    await img.decode();
                    const w = Math.min(width, img.width),
                        h = Math.round((w * img.height) / img.width);
                    const c = document.createElement("canvas");
                    c.width = w;
                    c.height = h;
                    c.getContext("2d").drawImage(img, 0, 0, w, h);
                    return c.toDataURL("image/jpeg", 0.72);
                },
                { url, width }
            );
        },
    };
}

/** Frame-by-frame comparisons of what the screen showed. */
export function compareFrames(greys, times) {
    const diff = (a, b) => {
        if (!a || !b) return 0;
        let s = 0;
        for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
        return s / a.length / 255;
    };
    return greys.map((g, i) => {
        let sum = 0;
        for (const v of g) sum += v;
        const mean = sum / g.length;
        let variance = 0;
        for (const v of g) variance += (v - mean) ** 2;
        return {
            at: Math.round(times[i] * 100) / 100,
            luma: mean / 255,
            spread: Math.sqrt(variance / g.length) / 255,
            diffPrev: diff(greys[i - 1], g),
            diffNext: diff(g, greys[i + 1]),
            diffSkip: diff(greys[i - 1], greys[i + 1]),
        };
    });
}

const TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".json": "application/json",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".glb": "model/gltf-binary",
    ".vrm": "model/gltf-binary",
    ".data": "application/octet-stream",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
};

/** Serves a build folder on a loopback port. */
export function serveFolder(dir) {
    const base = resolve(dir);
    const server = createServer((req, res) => {
        const url = new URL(req.url, "http://localhost");
        let path = resolve(base, `.${decodeURIComponent(url.pathname)}`);
        if (path !== base && !path.startsWith(base + sep)) {
            res.writeHead(404);
            return res.end();
        }
        if (existsSync(path) && statSync(path).isDirectory())
            path = join(path, "index.html");
        if (!existsSync(path)) {
            res.writeHead(404);
            return res.end();
        }
        // Some engines' web exports ship pre-compressed files.
        const ext = extname(path);
        const inner =
            ext === ".gz" || ext === ".br"
                ? extname(path.slice(0, -ext.length))
                : ext;
        res.writeHead(200, {
            "content-type": TYPES[inner] ?? "application/octet-stream",
            ...(ext === ".gz"
                ? { "content-encoding": "gzip" }
                : ext === ".br"
                ? { "content-encoding": "br" }
                : {}),
            // Builds that use threads need these.
            "cross-origin-opener-policy": "same-origin",
            "cross-origin-embedder-policy": "require-corp",
            "cross-origin-resource-policy": "cross-origin",
        });
        res.end(readFileSync(path));
    });
    return new Promise((done) =>
        server.listen(0, "127.0.0.1", () =>
            done({ server, url: `http://127.0.0.1:${server.address().port}/` })
        )
    );
}

/** Touches through the browser's own input pipeline. */
function touchDriver(cdp) {
    const send = (type, points) =>
        cdp.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: points.map(([x, y]) => ({
                x: Math.round(x),
                y: Math.round(y),
                id: 1,
                radiusX: 8,
                radiusY: 8,
                force: 1,
            })),
        });
    return {
        async swipe(from, to, ms, wait) {
            await send("touchStart", [from]);
            const steps = Math.max(2, Math.round(ms / 50));
            for (let i = 1; i <= steps; i++) {
                await send("touchMove", [
                    [
                        from[0] + ((to[0] - from[0]) * i) / steps,
                        from[1] + ((to[1] - from[1]) * i) / steps,
                    ],
                ]);
                await wait(ms / steps);
            }
            await send("touchEnd", []);
        },
    };
}

/** Is the browser drawing without a GPU? Then frame times are not a visitor's. */
async function rendererOf(page) {
    return page
        .evaluate(() => {
            const gl = document.createElement("canvas").getContext("webgl");
            if (!gl) return "none";
            const info = gl.getExtension("WEBGL_debug_renderer_info");
            return String(
                info
                    ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
                    : gl.getParameter(gl.RENDERER)
            );
        })
        .catch(() => "unknown");
}

const isSoftware = (renderer) =>
    /swiftshader|llvmpipe|software|none/i.test(renderer);

/**
 * Plays one screen. Returns what it measured, its findings and its shots.
 */
async function playProfile({
    browser,
    playwright,
    rules,
    lab,
    url,
    profile,
    script,
    seed,
    outDir,
    refDir,
    update,
    headed,
    log,
}) {
    const phone = profile.id === "phone";
    const context = await browser.newContext(
        phone
            ? { ...playwright.devices["Pixel 7"] }
            : { viewport: { width: profile.width, height: profile.height } }
    );
    await context.addInitScript(PROBE);
    const page = await context.newPage();
    const viewport = page.viewportSize();
    const scale = phone ? playwright.devices["Pixel 7"].deviceScaleFactor : 1;
    const findings = [];
    const pageErrors = [];
    page.on("pageerror", (e) =>
        pageErrors.push(String(e.message).slice(0, 300))
    );
    const cdp = await context.newCDPSession(page);
    const touch = touchDriver(cdp);
    const wait = (ms) => page.waitForTimeout(Math.max(0, ms));
    const startedAt = Date.now();
    let inputFrom = null,
        inputTo = null;
    const seconds = () => (Date.now() - startedAt) / 1000;

    await page
        .goto(url, { waitUntil: "load", timeout: 120000 })
        .catch((e) =>
            findings.push(
                rules.finding(
                    "NO_FRAMES",
                    `the page did not load: ${String(e.message).slice(0, 200)}`,
                    { profile: profile.id }
                )
            )
        );
    const startUrl = page.url();
    // Up to 30 s (more without a GPU) for the game to start drawing.
    const bootDeadline =
        Date.now() + (Number(process.env.PLAYTEST_BOOT_S) || 45) * 1000;
    const frameCounts = async () =>
        Promise.all(
            page
                .frames()
                .map((f) =>
                    f
                        .evaluate(() =>
                            window.__playtest ? window.__playtest.raf.length : 0
                        )
                        .catch(() => 0)
                )
        );
    while (Date.now() < bootDeadline) {
        const counts = await frameCounts();
        if (Math.max(0, ...counts) > 20) break;
        await wait(250);
    }
    const bootMs = Date.now() - startedAt;
    await wait(1000);

    // Every composited frame, small, for flicker and stillness.
    const captured = [];
    cdp.on("Page.screencastFrame", (frame) => {
        if (captured.length < 900)
            captured.push({
                data: frame.data,
                at: frame.metadata.timestamp * 1000,
            });
        cdp.send("Page.screencastFrameAck", {
            sessionId: frame.sessionId,
        }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: 60,
        maxWidth: 256,
        maxHeight: 256,
        everyNthFrame: 1,
    });
    const playFrom = Date.now();

    const frameOffset = async (frame) => {
        if (frame === page.mainFrame()) return { x: 0, y: 0 };
        const el = await frame.frameElement().catch(() => null);
        const box = el && (await el.boundingBox().catch(() => null));
        return box ? { x: box.x, y: box.y } : { x: 0, y: 0 };
    };
    // Text and controls in every frame, in page coordinates.
    const audits = [];
    async function audit(moment) {
        const texts = [],
            targets = [];
        for (const frame of page.frames()) {
            const found = await frame.evaluate(auditFrame).catch(() => null);
            if (!found) continue;
            const at = await frameOffset(frame);
            const move = (b) => ({ ...b, x: b.x + at.x, y: b.y + at.y });
            texts.push(...found.texts.map((t) => ({ ...t, box: move(t.box) })));
            targets.push(
                ...found.targets.map((t) => ({
                    ...t,
                    box: move(t.box),
                    frameViewport: found.viewport,
                }))
            );
        }
        audits.push({ moment, texts, targets });
        return { texts, targets };
    }
    const shots = [];
    async function shot(name, tolerance) {
        const path = join(outDir, `${profile.id}-${name}.png`);
        const bytes = await page.screenshot({ path }).catch(() => null);
        if (!bytes) return;
        const at = seconds();
        const { texts } = await audit(name);
        shots.push({ name, path, at, tolerance, texts, bytes });
    }
    const controlsNow = async () => {
        const list = [];
        for (const frame of page.frames()) {
            const found = await frame.evaluate(auditFrame).catch(() => null);
            if (!found) continue;
            const at = await frameOffset(frame);
            for (const t of found.targets)
                if (t.hit && t.box.width > 0)
                    list.push({
                        label: t.label,
                        x: at.x + t.box.x + t.box.width / 2,
                        y: at.y + t.box.y + t.box.height / 2,
                    });
        }
        return list;
    };
    const point = ([fx, fy]) => [fx * viewport.width, fy * viewport.height];
    const tried = new Set();
    const next = rules.random(seed + (phone ? 7919 : 0));
    let left = 0;

    async function step(s) {
        if (s.only && s.only !== profile.id) return;
        if ("shot" in s)
            return shot(s.shot, s.tolerance ?? script.tolerance ?? 0.05);
        if ("wait" in s) return wait(s.wait);
        if ("explore" in s) return explore(s.explore);
        inputFrom ??= seconds();
        if ("key" in s) await page.keyboard.press(s.key).catch(() => {});
        else if ("hold" in s) {
            await page.keyboard.down(s.hold).catch(() => {});
            await wait(s.ms);
            await page.keyboard.up(s.hold).catch(() => {});
        } else if ("click" in s || "tap" in s) {
            const [x, y] = point(s.click ?? s.tap);
            if (phone) await page.touchscreen.tap(x, y).catch(() => {});
            else await page.mouse.click(x, y).catch(() => {});
        } else if ("drag" in s) {
            const [a, b] = [point(s.drag[0]), point(s.drag[1])];
            const ms = s.ms ?? 400;
            if (phone) await touch.swipe(a, b, ms, wait).catch(() => {});
            else {
                await page.mouse.move(a[0], a[1]);
                await page.mouse.down();
                await page.mouse.move(b[0], b[1], {
                    steps: Math.max(2, Math.round(ms / 40)),
                });
                await page.mouse.up();
            }
        } else if ("press" in s) {
            const control =
                (await controlsNow()).find((c) => c.label === s.press) ??
                (await controlsNow()).find((c) =>
                    c.label.toLowerCase().includes(s.press.toLowerCase())
                );
            tried.add(s.press);
            if (control) {
                if (phone)
                    await page.touchscreen
                        .tap(control.x, control.y)
                        .catch(() => {});
                else
                    await page.mouse
                        .click(control.x, control.y)
                        .catch(() => {});
            } else log(`  ${profile.id}: no control "${s.press}" on screen`);
        }
        inputTo = seconds();
        await wait(150);
        // Did that take the visitor away from the game?
        if (page.url() !== startUrl && left < 3) {
            left++;
            findings.push(
                rules.finding(
                    "LEFT_GAME",
                    `after ${JSON.stringify(s).slice(
                        0,
                        80
                    )} the page went to ${page.url().slice(0, 120)}`,
                    { profile: profile.id, at: seconds() }
                )
            );
            await page.goto(startUrl, { waitUntil: "load" }).catch(() => {});
            await wait(2000);
        }
    }
    async function explore(secondsToPlay) {
        const until = Date.now() + secondsToPlay * 1000;
        let nextShot = Date.now() + (secondsToPlay * 1000) / 3,
            k = 0;
        while (Date.now() < until) {
            const controls = (await controlsNow()).map((c) => c.label);
            await step(rules.nextMove(next, profile, controls, tried));
            if (Date.now() >= nextShot && k < 2) {
                await shot(`explore-${++k}`);
                nextShot += (secondsToPlay * 1000) / 3;
            }
        }
    }

    // Give the page focus where a visitor would: in the middle.
    if (!phone)
        await page.mouse
            .click(viewport.width / 2, viewport.height / 2)
            .catch(() => {});
    await shot("start", script.tolerance ?? 0.05);
    for (const s of script.steps) await step(s);
    if (script.explore) await explore(script.explore);
    await shot("end");
    await cdp.send("Page.stopScreencast").catch(() => {});

    // The game's frame: whichever drew the most.
    let probe = null;
    for (const frame of page.frames()) {
        const p = await frame
            .evaluate(
                () =>
                    window.__playtest &&
                    JSON.parse(JSON.stringify(window.__playtest))
            )
            .catch(() => null);
        if (p && (!probe || p.raf.length > probe.raf.length)) probe = p;
    }
    const allErrors = [...pageErrors];
    for (const frame of page.frames()) {
        const errs = await frame
            .evaluate(() => (window.__playtest ? window.__playtest.errors : []))
            .catch(() => []);
        allErrors.push(...errs);
    }
    const renderer = await rendererOf(page);
    const software = isSoftware(renderer);
    await context.close();

    // Frames, from when play began.
    const rel = (t) => probe.origin + t - playFrom;
    const times = probe ? probe.raf.map(rel).filter((t) => t >= 0) : [];
    const stats = rules.frameStats(times);
    const longTasks = probe
        ? probe.long.filter(([start]) => rel(start) >= 0).map(([, d]) => d)
        : [];
    findings.push(
        ...rules.perfFindings({ stats, longTasks, software }, profile)
    );

    const greys = await lab.greys(
        captured.map((c) => `data:image/jpeg;base64,${c.data}`)
    );
    const screen = compareFrames(
        greys,
        captured.map((c) => (c.at - playFrom) / 1000)
    );
    findings.push(
        ...rules.screenFindings(
            {
                frames: screen,
                inputFrom: inputFrom ?? 0,
                inputTo: inputTo ?? 0,
            },
            profile
        )
    );

    // Text: its own colour over what is behind it.
    const texts = [];
    for (const s of shots) {
        const unknown = s.texts.filter((t) => !t.background);
        const behind = unknown.length
            ? await lab.around(
                  `data:image/png;base64,${s.bytes.toString("base64")}`,
                  unknown.map((t) => t.box),
                  scale
              )
            : [];
        unknown.forEach((t, i) => (t.background = behind[i]));
        for (const t of s.texts) {
            if (!t.background) continue;
            texts.push({
                ...t,
                color: rules.blend(t.color, Math.min(1, t.alpha), t.background),
            });
        }
    }
    findings.push(...rules.textFindings(texts, profile));
    findings.push(
        ...rules.tapFindings(
            audits.flatMap((a) => a.targets),
            profile,
            viewport
        )
    );

    const unique = [...new Set(allErrors)];
    if (unique.length)
        findings.push(
            rules.finding(
                "PAGE_ERROR",
                `${unique.length} error(s); first: ${unique[0]}`,
                { profile: profile.id }
            )
        );

    // Named shots against their references.
    const references = [];
    for (const s of shots.filter((s) => s.tolerance !== undefined)) {
        const ref = join(refDir, `${profile.id}-${s.name}.png`);
        if (update) {
            mkdirSync(refDir, { recursive: true });
            writeFileSync(ref, s.bytes);
            continue;
        }
        if (!existsSync(ref)) continue;
        const { changed, diff } = await lab.compare(
            `data:image/png;base64,${s.bytes.toString("base64")}`,
            `data:image/png;base64,${readFileSync(ref).toString("base64")}`
        );
        const diffPath = join(outDir, `${profile.id}-${s.name}.diff.png`);
        writeFileSync(diffPath, Buffer.from(diff.split(",")[1], "base64"));
        references.push({
            shot: s.name,
            profile: profile.id,
            changed: Math.round(changed * 1000) / 1000,
            tolerance: s.tolerance,
            diff: diffPath,
        });
    }
    findings.push(...rules.referenceFindings(references));

    return {
        profile: profile.id,
        viewport,
        bootMs,
        renderer,
        software,
        frames: stats,
        longTasks: {
            count: longTasks.length,
            over200: longTasks.filter((d) => d > 200).length,
        },
        screen: {
            captured: screen.length,
            flicker: rules.flickerEvents(screen),
        },
        input: { from: inputFrom, to: inputTo, tried: [...tried] },
        shots: shots.map((s) => ({
            name: s.name,
            file: s.path,
            at: Math.round(s.at * 10) / 10,
        })),
        references,
        findings,
    };
}

/** Opens a browser, plays what you play, and returns it as a play script. */
async function record({ playwright, url, log }) {
    const browser = await playwright.chromium.launch({
        headless: false,
        channel: process.env.PW_CHANNEL || undefined,
    });
    const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
    });
    const events = [];
    let start = null;
    await context.exposeBinding("__playtestRecord", (_src, e) => {
        start ??= e.t;
        events.push({ ...e, t: e.t - start });
    });
    await context.addInitScript(() => {
        const send = (e) => window.__playtestRecord({ ...e, t: Date.now() });
        const pt = (e) => [
            Math.round((e.clientX / innerWidth) * 1000) / 1000,
            Math.round((e.clientY / innerHeight) * 1000) / 1000,
        ];
        addEventListener(
            "keydown",
            (e) => !e.repeat && send({ kind: "down", code: e.code }),
            true
        );
        addEventListener(
            "keyup",
            (e) => send({ kind: "up", code: e.code }),
            true
        );
        addEventListener(
            "pointerdown",
            (e) => window === top && send({ kind: "pdown", at: pt(e) }),
            true
        );
        addEventListener(
            "pointerup",
            (e) => window === top && send({ kind: "pup", at: pt(e) }),
            true
        );
        addEventListener(
            "keydown",
            (e) => e.code === "F8" && send({ kind: "shot" }),
            true
        );
    });
    const page = await context.newPage();
    await page.goto(url);
    log(
        "Play the game. Press F8 to mark a moment to compare (a reference shot). Close the window when you're done."
    );
    await new Promise((done) => page.on("close", done));
    await browser.close().catch(() => {});
    // Events to steps: waits between, holds for long key presses, clicks and drags.
    const steps = [];
    let now = 0,
        shots = 0;
    const downs = new Map();
    let pdown = null;
    for (const e of events) {
        if (e.kind === "down") {
            downs.set(e.code, e.t);
            continue;
        }
        const pause = (t) => {
            if (t - now > 50) steps.push({ wait: Math.round(t - now) });
            now = t;
        };
        if (e.kind === "up" && downs.has(e.code)) {
            const from = downs.get(e.code);
            downs.delete(e.code);
            pause(from);
            const ms = Math.round(e.t - from);
            steps.push(ms > 200 ? { hold: e.code, ms } : { key: e.code });
            now = Math.max(now, e.t);
        } else if (e.kind === "pdown") pdown = e;
        else if (e.kind === "pup" && pdown) {
            pause(pdown.t);
            const moved =
                Math.hypot(e.at[0] - pdown.at[0], e.at[1] - pdown.at[1]) > 0.02;
            steps.push(
                moved
                    ? { drag: [pdown.at, e.at], ms: Math.round(e.t - pdown.t) }
                    : { click: pdown.at }
            );
            now = e.t;
            pdown = null;
        } else if (e.kind === "shot") {
            pause(e.t);
            steps.push({ shot: `moment-${++shots}` });
        }
    }
    return { version: 1, steps, explore: 10, seed: 1 };
}

function escapeHtml(s) {
    return String(s).replace(
        /[&<>"]/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
    );
}

/** A page to look at the run: findings, numbers and every screenshot. */
export function reportHtml(report) {
    const rows = (list) =>
        list.length
            ? list
                  .map(
                      (f) =>
                          `<li class="${f.severity}"><b>${escapeHtml(
                              f.code
                          )}</b> <span class="where">${escapeHtml(
                              f.profile ?? ""
                          )}${
                              f.at != null ? ` · ${f.at} s` : ""
                          }</span><br>${escapeHtml(f.message)}${
                              f.fix
                                  ? `<br><small>${escapeHtml(f.fix)}</small>`
                                  : ""
                          }</li>`
                  )
                  .join("")
            : "<li>Nothing found.</li>";
    const screens = Object.values(report.profiles)
        .map(
            (p) => `<section><h2>${escapeHtml(p.profile)} <small>${
                p.viewport.width
            } × ${p.viewport.height} · ${escapeHtml(p.renderer)}</small></h2>
<p>${p.frames.frames} frames over ${p.frames.seconds} s · ${
                p.frames.fps
            } fps · median ${p.frames.medianMs} ms · slowest 5 % ${
                p.frames.p95Ms
            } ms · worst ${p.frames.worstMs} ms · started drawing after ${(
                p.bootMs / 1000
            ).toFixed(1)} s${
                p.software
                    ? " · <em>no GPU: frame times are not a visitor's</em>"
                    : ""
            }</p>
<div class="shots">${p.shots
                .map((s) => {
                    const ref = p.references.find((r) => r.shot === s.name);
                    const file = s.file.split(/[\\/]/).pop();
                    return `<figure><img src="${escapeHtml(
                        file
                    )}" loading="lazy"><figcaption>${escapeHtml(s.name)} · ${
                        s.at
                    } s${
                        ref
                            ? ` · ${Math.round(ref.changed * 100)} % changed`
                            : ""
                    }</figcaption>${
                        ref
                            ? `<img src="${escapeHtml(
                                  ref.diff.split(/[\\/]/).pop()
                              )}" loading="lazy">`
                            : ""
                    }</figure>`;
                })
                .join("")}</div></section>`
        )
        .join("");
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Play test: ${escapeHtml(
        report.game
    )}</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#111;--muted:#666;--line:#ddd;--bad:#c62828;--warn:#a15c00}
@media (prefers-color-scheme:dark){:root{--bg:#0d0d0d;--fg:#eee;--muted:#999;--line:#333;--bad:#ff6b6b;--warn:#f0b041}}
body{margin:0;padding:24px 16px;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin-inline:auto}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 6px}small,.where{color:var(--muted)}
ul{padding:0;list-style:none}li{border-left:3px solid var(--line);padding:6px 10px;margin:8px 0}
li.blocking{border-color:var(--bad)}li.warning{border-color:var(--warn)}
.status{font-weight:600}.failed{color:var(--bad)}.passed{color:inherit}
.shots{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
figure{margin:0}figure img{width:100%;border:1px solid var(--line);display:block;margin-bottom:4px}figcaption{font-size:13px;color:var(--muted)}
</style>
<h1>Play test: ${escapeHtml(report.game)}</h1>
<p class="status ${report.status}">${
        report.status === "passed" ? "Passed" : "Failed"
    } · ${report.blocking} blocking, ${
        report.warnings
    } warning(s) · ${escapeHtml(report.checkedAt)}</p>
<ul>${rows(report.findings)}</ul>${screens}`;
}

/**
 * Runs the play tester. Used by this file's command, by games:check (the
 * playtest stage) and by the cloud worker.
 */
export async function playtest({
    playwright,
    launch,
    url,
    game = "game",
    script,
    profiles,
    seed = 1,
    outDir,
    refDir,
    update = false,
    headed = false,
    reviewShots = 0,
    log = console.log,
}) {
    const rules = await runtimeModule("playtest");
    const problems = rules.validateScript(script);
    if (problems.length) throw new Error(`play script: ${problems.join("; ")}`);
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    const options = {
        headless: !headed,
        channel: process.env.PW_CHANNEL || undefined,
        args: [
            "--enable-unsafe-webgpu",
            "--ignore-gpu-blocklist",
            "--autoplay-policy=no-user-gesture-required",
        ],
    };
    const browser = await (launch
        ? launch(options)
        : playwright.chromium.launch(options));
    const lab = await createLab(browser);
    const results = {};
    const review = [];
    try {
        for (const id of profiles ?? script.profiles ?? ["desktop", "phone"]) {
            log(`  play test: ${id}…`);
            results[id] = await playProfile({
                browser,
                playwright,
                rules,
                lab,
                url,
                profile: rules.PROFILES[id],
                script,
                seed: script.seed ?? seed,
                outDir,
                refDir,
                update,
                headed,
                log,
            });
        }
        // Smaller pictures for the AI reviewer, when one is asked for.
        for (const s of pickReviewShots(results, reviewShots))
            review.push({
                name: s.name,
                profile: s.profile,
                image: await lab.shrink(
                    `data:image/png;base64,${readFileSync(s.file).toString(
                        "base64"
                    )}`
                ),
            });
    } finally {
        await lab.close().catch(() => {});
        await browser.close().catch(() => {});
    }
    const findings = Object.values(results)
        .flatMap((r) => r.findings)
        .map((f) => ({ ...f, fix: rules.RULES[f.code]?.fix }));
    const verdict = rules.verdict(findings);
    const report = {
        version: 1,
        game,
        url,
        checkedAt: new Date().toISOString(),
        ...verdict,
        findings,
        profiles: results,
    };
    for (const r of Object.values(results)) delete r.findings;
    // Kept out of report.json: what the reviewer is sent.
    Object.defineProperty(report, "reviewShots", {
        value: review,
        enumerable: false,
    });
    writeFileSync(
        join(outDir, "report.json"),
        JSON.stringify(report, null, 2) + "\n"
    );
    writeFileSync(join(outDir, "report.html"), reportHtml(report));
    return report;
}

/**
 * The screenshots worth a reviewer's look, taking turns between screens:
 * the named moments first, then the last of the tester's own play.
 */
export function pickReviewShots(results, count) {
    const lists = Object.values(results).map((p) => {
        const named = p.shots.filter(
            (s) => !/^explore-/.test(s.name) && s.name !== "end"
        );
        const rest = p.shots.filter((s) => !named.includes(s));
        return [...named, ...rest.reverse()].map((s) => ({
            ...s,
            profile: p.profile,
        }));
    });
    const picked = [];
    for (let i = 0; picked.length < count && lists.some((l) => l[i]); i++)
        for (const list of lists)
            if (list[i] && picked.length < count) picked.push(list[i]);
    return picked;
}

/** One line per finding, for a terminal. */
export function describePlaytest(report) {
    const lines = [
        `play test: ${report.status} · ${report.blocking} blocking, ${report.warnings} warning(s)`,
    ];
    for (const p of Object.values(report.profiles))
        lines.push(
            `  ${p.profile}: ${p.frames.fps} fps, slowest 5 % ${
                p.frames.p95Ms
            } ms${p.software ? " (no GPU)" : ""} · ${
                p.screen.captured
            } frames looked at · ${p.shots.length} shots`
        );
    for (const f of report.findings)
        lines.push(
            `  ${f.severity === "blocking" ? "" : "warning "}${f.code} (${
                f.profile
            }): ${f.message}`
        );
    return lines;
}

/** The play script for a game: its own, else one from its bot, else exploring only. */
export async function scriptFor(source, { file, explore } = {}) {
    const rules = await runtimeModule("playtest");
    const own = file ?? (source && join(source, "playtest.json"));
    let script;
    if (own && existsSync(own)) script = JSON.parse(readFileSync(own, "utf8"));
    else if (source && existsSync(join(source, "bot.json"))) {
        const manifest = existsSync(join(source, "game.json"))
            ? JSON.parse(readFileSync(join(source, "game.json"), "utf8"))
            : {};
        script = rules.scriptFromBot(
            JSON.parse(readFileSync(join(source, "bot.json"), "utf8")),
            manifest.runtime?.input ?? {}
        );
    } else script = { version: 1, steps: [] };
    if (explore !== undefined) script.explore = explore;
    script.explore ??= 15;
    return script;
}

// ---------------------------------------------------------------------------
// The command

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const args = process.argv.slice(2);
    const flag = (name) => args.includes(`--${name}`);
    const value = (name) =>
        args.includes(`--${name}`)
            ? args[args.indexOf(`--${name}`) + 1]
            : undefined;
    const id = args[0] && !args[0].startsWith("--") ? args[0] : null;
    const { gameOut, gameSource } = await import("./layout.mjs");
    let playwright;
    try {
        playwright = createRequire(import.meta.url)("playwright");
    } catch {
        console.error(
            "playtest: Playwright not found (npm i -g playwright, or set NODE_PATH)"
        );
        process.exit(2);
    }
    // A run in Oncyber's cloud, of the game's published release: queue, wait, print.
    if (flag("cloud")) {
        const { cloudRun } = await import("./playtest-cloud.mjs");
        const game = id ?? value("game");
        if (!game) {
            console.error("playtest: --cloud needs the game's id");
            process.exit(2);
        }
        const done = await cloudRun({
            game,
            profiles: value("profiles")?.split(","),
            seconds: Number(value("seconds") ?? 60),
            reviewShots: flag("ai") ? Number(value("ai-shots") ?? 6) : 0,
            yes: flag("yes"),
            log: console.log,
        }).catch((e) => {
            console.error(`playtest: ${e.message}`);
            process.exit(1);
        });
        process.exit(done?.report?.status === "passed" ? 0 : 1);
    }
    const source = id
        ? gameSource(repo, id)
        : value("dir")
        ? resolve(value("dir"))
        : process.env.ONCYBER_GAME_DIR
        ? resolve(process.env.ONCYBER_GAME_DIR)
        : null;
    const build =
        id || process.env.ONCYBER_GAME_DIR
            ? gameOut(repo, id ?? "game")
            : value("dir")
            ? resolve(value("dir"))
            : null;
    let served = null,
        url = value("url");
    if (!url) {
        if (!build || !existsSync(join(build, "index.html"))) {
            console.error(
                "usage: playtest.mjs <id> | --dir <build with index.html> | --url <address> [--profiles desktop,phone] [--explore s] [--record] [--update-references] [--ai]"
            );
            process.exit(2);
        }
        served = await serveFolder(build);
        url = served.url;
    }
    // Beside the check's screenshots (never in the build: it would ship); for a bare build, here.
    const outDir = value("out")
        ? resolve(value("out"))
        : join(
              id || process.env.ONCYBER_GAME_DIR ? source : process.cwd(),
              ".check",
              "playtest"
          );
    const scriptFile =
        value("script") ?? (source ? join(source, "playtest.json") : null);
    if (flag("record")) {
        const script = await record({ playwright, url, log: console.log });
        if (!scriptFile) {
            console.log(JSON.stringify(script, null, 2));
        } else {
            writeFileSync(scriptFile, JSON.stringify(script, null, 4) + "\n");
            console.log(
                `playtest: saved ${script.steps.length} steps to ${scriptFile}`
            );
        }
        served?.server.close();
        process.exit(0);
    }
    const script = await scriptFor(source, {
        file: value("script"),
        explore:
            value("explore") !== undefined
                ? Number(value("explore"))
                : undefined,
    });
    const report = await playtest({
        playwright,
        url,
        game: id ?? (source ? source.split(sep).pop() : url),
        script,
        profiles: value("profiles")?.split(","),
        seed: Number(value("seed") ?? 1),
        outDir,
        refDir: value("references")
            ? resolve(value("references"))
            : join(
                  id || process.env.ONCYBER_GAME_DIR ? source : process.cwd(),
                  "playtest"
              ),
        update: flag("update-references"),
        headed: flag("headed"),
        reviewShots: flag("ai") ? Number(value("ai-shots") ?? 6) : 0,
    });
    served?.server.close();
    if (flag("ai")) {
        const { aiReview } = await import("./playtest-cloud.mjs");
        await aiReview(report, { outDir, log: console.log }).catch((e) =>
            console.log(`  AI review: ${e.message}`)
        );
    }
    for (const line of describePlaytest(report)) console.log(line);
    console.log(`  report: ${join(outDir, "report.html")}`);
    process.exit(report.status === "passed" ? 0 : 1);
}
