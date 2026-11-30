/**
 * Films how an avatar moves in the lobby, as a strip of pictures: the
 * lobby's own avatar code (clips, gait clock, turns, foot planting), moved
 * by the movement rules the lobby server shares, from a scripted key
 * sequence. For judging motion where the app cannot be opened or felt.
 *
 *   cd tasks/avatar-figure && npm ci
 *   npm run motion -- --keys w:1.5,s:1 --from 1.4 --every 2 --shots 20
 *   npm run motion -- --keys W:4 --from 2 --classic --out out/sprint-old.png
 *
 * `--keys` is what is held and for how long, in order: w a s d (and two
 * at once, as wd), capitals with Shift, `~` after a key for half pressed
 * (a walk), `-` for nothing. `--from` is the
 * second the strip starts at, `--every` the frames (sixtieths) between
 * pictures. `--view` is side (the default), feet (the side, close on the
 * feet), back, quarter, front (from ahead and to one side), or lobby
 * (where the lobby's own camera sits,
 * behind and over the shoulder). `--avatar`
 * is an avatar URL (`/avatars/procedural/figure?outfit=street`).
 * `--classic` is the motion as it was (`?motion=classic`); `--set
 * holdGait=2` changes one number of the gait's feel (repeatable).
 *
 * `--video run.mp4` also writes the pictures as a film playing at the
 * speed they were taken (`--every 1` for every frame; needs ffmpeg), and
 * `--trace L_Hand,C_Head` prints where those bones are at each picture (by
 * the end of their names in the avatar file), in
 * centimetres from the floor under the avatar: left, up, ahead.
 *
 * The strip is written to `out/motion.png` unless `--out` says where.
 * Drawn by a headless browser's software WebGL, so it comes out the same
 * on any machine; needs the frontend's packages (`pnpm install`).
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const FRONTEND = path.join(ROOT, "frontend");
const { values } = parseArgs({
    options: {
        keys: { type: "string", default: "w:3" },
        from: { type: "string", default: "0" },
        every: { type: "string", default: "3" },
        shots: { type: "string", default: "16" },
        columns: { type: "string", default: "8" },
        view: { type: "string", default: "side" },
        avatar: { type: "string", default: "/avatars/procedural/figure" },
        classic: { type: "boolean", default: false },
        set: { type: "string", multiple: true, default: [] },
        size: { type: "string", default: "250x330" },
        out: { type: "string" },
        video: { type: "string" },
        trace: { type: "string" },
    },
});
const out = path.resolve(values.out || path.join(HERE, "out", "motion.png"));
mkdirSync(path.dirname(out), { recursive: true });

const need = createRequire(import.meta.url);
const { build } = need("esbuild") as typeof import("esbuild");
const { chromium } = need("playwright") as typeof import("playwright");
const three = path.join(ROOT, "node_modules/three");
const bundle = path.join(HERE, "out", "motion-page.js");
await build({
    entryPoints: [path.join(HERE, "motion/page.ts")],
    bundle: true,
    format: "iife",
    outfile: bundle,
    target: "es2022",
    logLevel: "error",
    // The app's own aliases (@components/..., @utils/...).
    tsconfig: path.join(FRONTEND, "tsconfig.json"),
    nodePaths: [
        path.join(ROOT, "node_modules"),
        path.join(FRONTEND, "node_modules"),
    ],
    define: {
        "process.env.NODE_ENV": '"production"',
        // Worker and decoder addresses the page never fetches.
        "import.meta.url": '"http://localhost/page.js"',
    },
    // One copy of three, the build the app uses.
    alias: {
        "three/webgpu": path.join(three, "build/three.webgpu.js"),
        "three/tsl": path.join(three, "build/three.tsl.js"),
        three: path.join(three, "build/three.webgpu.js"),
    },
    plugins: [
        {
            name: "three-addons",
            setup(b) {
                b.onResolve({ filter: /^three\/(examples|addons)\// }, (a) => ({
                    path: path.join(
                        three,
                        a.path
                            .replace(/^three\/addons\//, "examples/jsm/")
                            .replace(/^three\//, "")
                    ),
                }));
            },
        },
    ],
});

// The page, and whatever it asks of the app's public folder.
const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/") {
        response.setHeader("content-type", "text/html");
        response.end(
            "<!doctype html><style>html,body{margin:0;overflow:hidden}" +
                "canvas{display:block}</style><body>" +
                '<script src="/page.js"></script></body>'
        );
        return;
    }
    const file =
        url.pathname === "/page.js"
            ? bundle
            : path.join(FRONTEND, "public", decodeURIComponent(url.pathname));
    if (
        !file.startsWith(path.join(FRONTEND, "public")) && file !== bundle
            ? true
            : !existsSync(file) || !statSync(file).isFile()
    ) {
        response.statusCode = 404;
        response.end();
        return;
    }
    response.end(readFileSync(file));
}).listen(0);
const address = server.address();
const origin = `http://localhost:${
    typeof address === "object" ? address.port : 0
}`;

const [width, height] = values.size.split("x").map(Number);
const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
    ],
});
try {
    const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: 1,
    });
    page.on("pageerror", (error) => console.error(`  ${error}`));
    const query = new URLSearchParams({
        keys: values.keys,
        view: values.view,
        avatar: values.avatar,
    });
    if (values.classic) query.set("motion", "classic");
    if (values.trace) query.set("trace", values.trace);
    for (const change of values.set) {
        const [key, value] = change.split("=");
        query.set(key, value);
    }
    await page.goto(`${origin}/?${query}`, { timeout: 600_000 });
    await page.waitForFunction("window.__ready || window.__error", null, {
        timeout: 600_000,
    });
    const failed = await page.evaluate("window.__error");
    if (failed) throw new Error(String(failed));
    const gaits = (await page.evaluate("window.__gaits")) as Record<
        string,
        { cycle?: number; speed?: number }
    >;
    console.log(
        Object.entries(gaits)
            .map(
                ([name, g]) =>
                    `${name} ${g.cycle?.toFixed(2)} s a cycle, made for ` +
                    `${g.speed?.toFixed(2)} m/s`
            )
            .join("; ")
    );
    const tiles: string[] = [];
    const frames = values.video
        ? mkdtempSync(path.join(tmpdir(), "motion-"))
        : undefined;
    const first = Math.round(Number(values.from) * 60);
    for (let i = 0; i < Number(values.shots); i++) {
        const at = (await page.evaluate(
            `window.__advance(${i ? Number(values.every) : first})`
        )) as {
            t: number;
            v: number;
            key: string;
            where: Record<string, number[]>;
        };
        if (values.trace)
            console.log(
                `${at.t.toFixed(3)} ` +
                    Object.entries(at.where)
                        .map(([name, p]) => `${name} ${p.join(" ")}`)
                        .join("  ")
            );
        const picture = await page.screenshot();
        if (frames)
            writeFileSync(
                path.join(frames, `${String(i).padStart(5, "0")}.png`),
                picture
            );
        tiles.push(
            `<figure><img src="data:image/png;base64,${picture.toString(
                "base64"
            )}"><figcaption>${at.t.toFixed(2)} s &nbsp; ${
                at.key
            } &nbsp; ${at.v.toFixed(1)} m/s</figcaption></figure>`
        );
    }
    if (frames) {
        // The same pictures as a film, at the speed they were taken.
        const film = path.resolve(values.video);
        mkdirSync(path.dirname(film), { recursive: true });
        execFileSync("ffmpeg", [
            "-y",
            "-loglevel",
            "error",
            "-framerate",
            String(60 / Number(values.every)),
            "-i",
            path.join(frames, "%05d.png"),
            "-pix_fmt",
            "yuv420p",
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            film,
        ]);
        rmSync(frames, { recursive: true });
        console.log(`Wrote ${path.relative(process.cwd(), film)}`);
    }
    // The strip: the pictures in rows, each under its time, key and speed.
    const columns = Math.min(Number(values.columns), tiles.length);
    const rows = Math.ceil(tiles.length / columns);
    const sheet = await browser.newPage({
        viewport: { width: columns * width, height: rows * (height + 16) },
        deviceScaleFactor: 1,
    });
    await sheet.setContent(
        `<style>body{margin:0;display:grid;grid-template-columns:repeat(${columns},${width}px);font:11px sans-serif;background:#fff}figure{margin:0}img{display:block}figcaption{height:16px;line-height:16px;padding-left:6px}</style>${tiles.join(
            ""
        )}`
    );
    await sheet.screenshot({ path: out });
    console.log(`Wrote ${path.relative(process.cwd(), out)}`);
} finally {
    await browser.close();
    server.close();
}
