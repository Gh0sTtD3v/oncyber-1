/**
 * Times a lobby's worth of figures on this machine, to show where a
 * frame goes before anything is changed to make one shorter.
 *
 *   cd tasks/avatar-figure && npm ci
 *   npm run bench               # then open the address it prints
 *   npm run bench -- --run      # or have it open a browser itself
 *
 * It needs the frontend's packages installed (`pnpm install` at the
 * root) and, for `--run`, a Chromium for Playwright (`npx playwright
 * install chromium`, once).
 *
 * It stands 200 figures of a style at random within 24 metres of a
 * visitor, each in a stance and a look of its own, looks at them as the
 * lobby's camera looks at its visitor, and draws them thirteen ways,
 * each several times round:
 *
 * - as the lobby draws avatars now: whole, those its own crowd finds in
 *   the picture (by a ball of 1.8 metres round each), in its larger
 *   picture (it starts by drawing more pixels than the screen has and
 *   scaling down);
 * - every figure whole;
 * - every figure as fine as its size can show (figure/levels.ts);
 * - only the figures in the picture, as fine as their size can show;
 * - the same nearest first;
 * - the same from a copy of the figure's vertices in which each size's
 *   lie in a run from the start, which with the last two is how a crowd
 *   draws when it is told who is looking (figure/crowd.ts);
 * - that with each figure's two poses made one for the whole figure and
 *   not by every vertex for itself, which a crowd does when asked;
 * - a crowd's own way to within a quarter of a pixel, as it was, where
 *   it now allows a whole one, and with each figure at its coarsest;
 * - that in the lobby's larger picture (as fine as the picture shows
 *   once it is brought down to the screen);
 * - that in a picture a tenth as high, which has next to no pixels in
 *   it: what is left is placing vertices and sending draws;
 * - no figures, in a picture of each of those two sizes.
 *
 * For each it gives the picture's size, the figures, triangles and draws
 * in it, and three times in milliseconds: the page's own work for a
 * frame; a whole frame, from starting it until the card has drawn it,
 * with nothing waiting on the screen; and the card's own count of its
 * drawing, where the browser gives one. Under the table it reads the
 * differences: what the pixels cost and what the vertices cost, and what
 * levels, leaving out unseen figures, drawing nearest first, keeping a
 * size's vertices together, posing a figure once and the larger picture
 * are worth here. Last it draws two of the ways once for each beat of the screen
 * for a few seconds, as a visitor would have them.
 *
 * A time is this machine's, in this browser. Without `--run` the page is
 * served for any browser to open: this machine's own or, with `--lan`, a
 * phone's on the same network. Keep the page in front while it runs: a
 * browser slows a page it cannot see. A phone that is warm or saving its
 * battery draws at half its screen's beat whatever the page does, which
 * shows in the beats and not in the table. A browser gives WebGPU only
 * to a page it holds secure, which one fetched over a network without
 * HTTPS is not: such a page measures the WebGL fallback, and says so.
 * To measure WebGPU on a phone, make the address the phone's own
 * localhost (for Android, `adb reverse tcp:4173 tcp:4173`) or serve it
 * over HTTPS.
 *
 * `--figures 200`, `--within 24` (metres), `--style stagehand` and
 * `--cut bob` (or `none`) say what stands there. `--frames 120` is how
 * many frames of each way are kept, over `--rounds 3`; `--live 3` how
 * many seconds each of the last two runs (0 leaves them out).
 * `--samples 4,1` measures with the lobby's four samples to a pixel and
 * then with one; `--renderer webgl` measures the WebGL fallback instead
 * of WebGPU, `--renderer webgpu,webgl` both. `--ways whole,seen,none`
 * measures only those (the names are in bench/page.ts). `--card 0`
 * leaves the card's own count unasked, for a browser that stalls on it.
 * `--port 4173` is where the page is served. `--size 1920x1080` is the
 * page `--run` opens and `--scale 2` how many of the screen's pixels it
 * has to a point, as a laptop's sharper screen has (`--size 1512x982
 * --scale 2`); the lobby draws such a screen at three to a point. What
 * a page measured is printed here, whichever browser opened it, and
 * written to `out/bench/` (`--out` for another folder).
 *
 * `--room` measures a room instead (bench/room.ts): visitors each with
 * a look, a body and a height of their own, as a lobby has them
 * (figure/vary.ts). It times
 * getting them there (the figure's file, `--characters 8` characters
 * made on the page and made by workers, with how long the page stood
 * still for either, every visitor's own body, and their hair) and then
 * nine ways of drawing
 * them: undressed, with hair grown on them, as a crowd for each
 * character and as one cast; in bodysuits with the hair from its file,
 * every figure whole, and then as the lobby draws them, each as fine as
 * its size shows and none with more triangles than a figure may have
 * (a suit is drawn on its wearer's body and has no mesh or file:
 * figure/suit.ts); that with no such most, as the lobby drew them
 * before; with each figure's colours read
 * once a vertex and not once a pixel (the same picture: which is quicker
 * is the card's to say), with nothing worked out for a pixel (no way to
 * draw anyone: it tells what the pixels cost at most), to within a
 * quarter of a pixel as it was drawn at first, and with twice as much
 * left out by size. For each way it gives
 * the shaders written for its first picture and how long that took. A
 * cast's shaders are compiled in the background before that picture, as
 * the lobby compiles them before a visitor is added: `--shaders late`
 * leaves them to the picture, to compare.
 * `--figures`, `--within`, `--frames`, `--rounds`, `--ways`, `--samples`
 * and `--renderer` are as above.
 *
 * `--software` runs it in a browser with no card, drawing in software:
 * that checks the tool, and its times say nothing about a card. Such a
 * browser cannot show WebGPU on a page, so through WebGPU it draws into
 * a picture kept off the page (`to=target` in the page's address), and
 * the beats of the screen, which nothing then waits on, are left out.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { ROOT, bundlePage } from "./compare/bundle.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const FIGURE = path.join(ROOT, "frontend/public/models/figure_male.vrm");

const { values } = parseArgs({
    options: {
        figures: { type: "string" },
        within: { type: "string" },
        style: { type: "string" },
        cut: { type: "string" },
        frames: { type: "string" },
        rounds: { type: "string" },
        live: { type: "string" },
        ways: { type: "string" },
        card: { type: "string" },
        room: { type: "boolean", default: false },
        characters: { type: "string" },
        shaders: { type: "string" },
        samples: { type: "string", default: "4,1" },
        renderer: { type: "string", default: "webgpu" },
        size: { type: "string", default: "1920x1080" },
        scale: { type: "string", default: "1" },
        port: { type: "string", default: "4173" },
        lan: { type: "boolean", default: false },
        run: { type: "boolean", default: false },
        software: { type: "boolean", default: false },
        out: { type: "string" },
    },
});

const bundle = values.room
    ? await bundlePage(
          path.join(HERE, "bench/room.ts"),
          path.join(HERE, "out", "bench-room.js"),
          path.join(HERE, "bench/makerWorker.ts")
      )
    : await bundlePage(
          path.join(HERE, "bench/page.ts"),
          path.join(HERE, "out", "bench.js")
      );
const SHELL =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" ' +
    'content="width=device-width,initial-scale=1"><title>Figures: what a ' +
    "frame costs</title><style>" +
    "html,body{margin:0;height:100%;overflow:hidden;background:#f5edf0;" +
    "font:14px/1.45 system-ui,sans-serif;color:#1b1719}" +
    "canvas{position:fixed;inset:0;width:100vw;height:100vh;display:block}" +
    "section{position:fixed;left:16px;top:16px;box-sizing:border-box;" +
    "max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);" +
    "overflow:auto;padding:14px 18px;border-radius:10px;" +
    "background:rgba(255,255,255,.92)}" +
    "h1{margin:0 0 6px;font-size:17px}p{margin:0 0 8px;max-width:76ch}" +
    ".note{color:#5c5357;font-size:13px}.warn{font-weight:600}" +
    "table{border-collapse:collapse;margin:8px 0}" +
    "th,td{padding:3px 14px 3px 0;text-align:left;vertical-align:top}" +
    "th{font-weight:600;font-size:12px;color:#5c5357}" +
    "td.count{text-align:right;white-space:nowrap;" +
    "font-variant-numeric:tabular-nums}" +
    "ul{margin:8px 0 0;padding-left:18px;max-width:76ch}" +
    '</style><body><script src="/page.js"></script></body>';
const served: Record<string, string> = {
    "/page.js": bundle,
    "/figure.vrm": FIGURE,
};
if (values.room) {
    // A room needs the worker that makes characters, the figure as the
    // app loads it, and its hair.
    served["/maker.js"] = await bundlePage(
        path.join(
            ROOT,
            "frontend/features/procedural-avatar/figure/makeWorker.ts"
        ),
        path.join(HERE, "out", "bench-maker.js")
    );
    served["/figure.packed.vrm"] = path.join(
        ROOT,
        "frontend/public/models/figure_male.packed.vrm"
    );
    const folder = path.join(ROOT, "frontend/public/models/hair");
    for (const file of readdirSync(folder))
        if (file.endsWith(".glb"))
            served[`/models/hair/${file}`] = path.join(folder, file);
}
const outDir = path.resolve(values.out || path.join(HERE, "out/bench"));
mkdirSync(outDir, { recursive: true });

/** Print a table: its first column from the left, the rest from the right. */
const print = (table: string[][]) => {
    const wide = table[0].map((_, column) =>
        Math.max(...table.map((row) => row[column].length))
    );
    for (const row of table)
        console.log(
            "  " +
                row
                    .map((cell, column) =>
                        column
                            ? cell.padStart(wide[column])
                            : cell.padEnd(wide[column])
                    )
                    .join("  ")
        );
};
/**
 * Print what a page measured and keep it, and say what it was kept as.
 * A page can be anyone's on the network: what it sends is taken as
 * text of a known shape and no more.
 */
const keep = (result: Record<string, any>) => {
    const plain = (text: unknown) =>
        String(text ?? "")
            .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
            .slice(0, 400);
    const lines = (list: unknown, most: number) =>
        Array.isArray(list) ? list.slice(0, most).map(plain) : [];
    const table = Array.isArray(result.table)
        ? result.table.slice(0, 24).map((row: unknown) => lines(row, 12))
        : [];
    if (result.status !== "ready" || table.length < 2)
        throw new Error("Not a page's results");
    const name = [result.through, `${plain(result.samples)}x`, result.card]
        .map((part) =>
            plain(part)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "")
                .slice(0, 48)
        )
        .filter(Boolean)
        .join("_");
    writeFileSync(
        path.join(outDir, `${name}.json`),
        JSON.stringify(result, null, 4)
    );
    console.log(`\n${plain(result.heading)}`);
    if (result.software) console.log(plain(result.software));
    console.log("");
    print(table);
    console.log(`\n${plain(result.columns)}\n`);
    for (const line of lines(result.reading, 24)) console.log(`  - ${line}`);
    console.log(`\n  Kept in ${path.join(outDir, `${name}.json`)}`);
    return name;
};

const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/") {
        response.setHeader("content-type", "text/html");
        response.end(SHELL);
        return;
    }
    // A page tells what it measured. With `--run` this command reads
    // the page itself.
    if (url.pathname === "/result" && request.method === "POST") {
        let sent = "";
        request.setEncoding("utf8");
        request.on("data", (part) => {
            sent += part;
            if (sent.length > 1e6) request.destroy();
        });
        request.on("end", () => {
            try {
                if (!values.run) keep(JSON.parse(sent));
            } catch {
                response.statusCode = 400;
            }
            response.end();
        });
        return;
    }
    const file = served[url.pathname];
    if (!file) {
        response.statusCode = 404;
        response.end();
        return;
    }
    if (file.endsWith(".js"))
        response.setHeader("content-type", "text/javascript");
    response.end(readFileSync(file));
});
// With `--run` the page is this command's own: any free port will do.
await new Promise<void>((listening) =>
    server.listen(
        values.run ? 0 : Number(values.port),
        values.lan ? "0.0.0.0" : "127.0.0.1",
        listening
    )
);
const address = server.address();
const port = typeof address === "object" ? address.port : 0;

/** The page's address for one way of measuring. */
const queryOf = (renderer: string, samples: string) => {
    const query = new URLSearchParams({ renderer, samples });
    for (const name of [
        "figures",
        "within",
        "style",
        "cut",
        "frames",
        "rounds",
        "live",
        "ways",
        "card",
        "characters",
        "shaders",
    ] as const)
        if (values[name] !== undefined) query.set(name, values[name]);
    // A browser with no card cannot show WebGPU on a page.
    if (values.software && renderer === "webgpu") query.set("to", "target");
    return query;
};
const measured = values.renderer
    .split(",")
    .flatMap((renderer) =>
        values.samples
            .split(",")
            .map((samples) => [renderer.trim(), samples.trim()])
    );

if (!values.run) {
    const hosts = values.lan
        ? Object.values(networkInterfaces())
              .flat()
              .filter((one) => one && one.family === "IPv4" && !one.internal)
              .map((one) => one.address)
        : [];
    console.log("Open one of these in the browser to measure, and keep it");
    console.log("in front until the table shows:");
    for (const [renderer, samples] of measured) {
        console.log(
            `  ${renderer}, ${samples} sample${
                samples === "1" ? "" : "s"
            } a pixel:`
        );
        for (const host of ["localhost", ...hosts])
            console.log(
                `    http://${host}:${port}/?${queryOf(renderer, samples)}`
            );
    }
    if (hosts.length)
        console.log(
            "A page fetched over the network without HTTPS is given no " +
                "WebGPU: it\nmeasures the WebGL fallback, and says so."
        );
    console.log(
        "What each page measures is printed here and kept in " +
            `${outDir}.\nCtrl-C stops serving.`
    );
} else {
    const need = createRequire(import.meta.url);
    const { chromium } = need("playwright") as typeof import("playwright");
    const [width, height] = values.size.split("x").map(Number);
    if (!(width > 0 && height > 0))
        throw new Error("--size is a width and a height: 1920x1080");
    // A window, so that the browser draws with the machine's card;
    // without one, a browser that draws in software.
    const browser = await chromium
        .launch(
            values.software
                ? {
                      args: [
                          "--use-gl=angle",
                          "--use-angle=swiftshader",
                          "--enable-unsafe-swiftshader",
                          "--ignore-gpu-blocklist",
                          "--enable-unsafe-webgpu",
                          "--use-webgpu-adapter=swiftshader",
                      ],
                  }
                : {
                      headless: false,
                      args: [
                          "--ignore-gpu-blocklist",
                          "--enable-unsafe-webgpu",
                          ...(process.platform === "linux"
                              ? ["--enable-features=Vulkan"]
                              : []),
                      ],
                  }
        )
        .catch((error) => {
            throw new Error(
                "No browser window could be opened here. Run without " +
                    "--run and open the address in a browser, or with " +
                    `--software to check the tool.\n${error}`
            );
        });
    try {
        for (const [renderer, samples] of measured) {
            const page = await browser.newPage({
                viewport: { width, height },
                deviceScaleFactor: Number(values.scale) || 1,
            });
            page.on("pageerror", (error) => console.error(`  ${error}`));
            page.on("console", (message) => {
                const text = message.text();
                if (text.startsWith("bench: "))
                    console.log(`  ${text.slice(7)}`);
            });
            console.log(`\nMeasuring through ${renderer}, ${samples}x:`);
            await page.goto(
                `http://localhost:${port}/?${queryOf(renderer, samples)}`,
                {
                    timeout: 600_000,
                }
            );
            await page.bringToFront();
            await page.waitForFunction(
                "window.__bench && window.__bench.status !== 'running'",
                null,
                { timeout: 3_600_000 }
            );
            const result = (await page.evaluate("window.__bench")) as Record<
                string,
                any
            >;
            if (result.status !== "ready") throw new Error(result.message);
            const name = keep(result);
            await page.screenshot({ path: path.join(outDir, `${name}.png`) });
            await page.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
}
