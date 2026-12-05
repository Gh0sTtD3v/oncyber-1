/**
 * Draws a figure avatar with strand hair: a groom grown on its head, or a
 * strand file (`.data` or `.hair`, as a strand reconstruction from a photo
 * exports) set on it, from five views close up and through the lobby's
 * camera at 1.5 to 20 m, on one sheet, with what the hair took to draw.
 *
 *   cd tasks/avatar-figure && npm ci
 *   npm run strands                       # a groom grown on the head
 *   npm run strands -- --groom photo.data # a reconstruction's groom
 *   npm run strands -- --hair file        # the hair file avatars wear now
 *   npm run strands -- --renderer webgpu  # through WebGPU, not WebGL 2
 *
 * `--export groom.data` also writes the grown groom as a `.data` file in
 * the reconstruction's canonical frame (millimetres, x to the head's
 * left, y up, z to the face), for other tools, or to read back.
 *
 * `--count 8000` grows that many strands; `--points 24` keeps that many
 * places along each strand of a file (16 unless given); `--whole` draws
 * every strand at every distance; `--colour #3b2418 --tip #6b4630`.
 * Writes `out/strands/<name>.png` and prints the counts.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { ROOT, bundlePage } from "./compare/bundle.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const { values } = parseArgs({
    options: {
        groom: { type: "string" },
        hair: { type: "string", default: "strands" },
        renderer: { type: "string", default: "webgl" },
        count: { type: "string" },
        points: { type: "string" },
        whole: { type: "boolean", default: false },
        colour: { type: "string" },
        tip: { type: "string" },
        name: { type: "string" },
        export: { type: "string" },
        out: { type: "string" },
    },
});
const outDir = path.resolve(values.out || path.join(HERE, "out", "strands"));
mkdirSync(outDir, { recursive: true });
const groom = values.groom && path.resolve(values.groom);
if (groom && !existsSync(groom)) throw new Error(`No strand file at ${groom}`);

const need = createRequire(import.meta.url);
const { chromium } = need("playwright") as typeof import("playwright");
const bundle = await bundlePage(
    path.join(HERE, "strands/page.ts"),
    path.join(HERE, "out", "strands-page.js")
);
const served: Record<string, string | undefined> = {
    "/page.js": bundle,
    "/figure.vrm": path.join(ROOT, "frontend/public/models/figure_male.vrm"),
    "/models/hair/sakurada.glb": path.join(
        ROOT,
        "frontend/public/models/hair/sakurada.glb"
    ),
};
if (groom) served[`/groom/${path.basename(groom)}`] = groom;
const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/") {
        response.setHeader("content-type", "text/html");
        response.end(
            '<!doctype html><body><script src="/page.js"></script></body>'
        );
        return;
    }
    const file = served[decodeURIComponent(url.pathname)];
    if (!file || !existsSync(file)) {
        response.statusCode = 404;
        response.end();
        return;
    }
    response.end(readFileSync(file));
}).listen(0);
const address = server.address();
const port = typeof address === "object" ? address.port : 0;

const webgpu = values.renderer === "webgpu";
const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
        ...(webgpu
            ? ["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader"]
            : []),
    ],
});
try {
    const query = new URLSearchParams({
        renderer: values.renderer,
        hair: values.hair,
    });
    if (groom) query.set("groom", path.basename(groom));
    if (values.count) query.set("count", values.count);
    if (values.points) query.set("points", values.points);
    if (values.whole) query.set("whole", "1");
    if (values.colour) query.set("colour", values.colour);
    if (values.tip) query.set("tip", values.tip);
    if (values.export) query.set("export", "1");
    const page = await browser.newPage({
        viewport: { width: 800, height: 600 },
    });
    page.on("pageerror", (error) => console.error(`page: ${error}`));
    page.on(
        "console",
        (m) => m.type() === "error" && console.error(`page: ${m.text()}`)
    );
    await page.goto(`http://localhost:${port}/?${query}`);
    await page.waitForFunction(
        "window.__strands && window.__strands.status",
        null,
        {
            timeout: 900_000,
        }
    );
    const result = (await page.evaluate("window.__strands")) as Record<
        string,
        any
    >;
    if (result.status !== "ready") throw new Error(result.message);
    const name =
        values.name ||
        (groom ? path.basename(groom).replace(/\.\w+$/, "") : values.hair) +
            (webgpu ? "-webgpu" : "");
    const file = path.join(outDir, `${name}.png`);
    writeFileSync(file, Buffer.from(result.sheet.split(",")[1], "base64"));
    delete result.sheet;
    if (values.export && result.exported) {
        writeFileSync(
            path.resolve(values.export),
            Buffer.from(result.exported, "base64")
        );
        console.log(`Wrote the groom to ${values.export}`);
    }
    delete result.exported;
    console.log(JSON.stringify(result, null, 2));
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
} finally {
    await browser.close();
    server.close();
}
