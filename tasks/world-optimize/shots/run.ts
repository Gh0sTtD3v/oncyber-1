/**
 * Draws a room file in a headless browser from fixed views and prints what
 * the draw costs, so two files can be compared picture by picture.
 *
 *   npm run shots -- --model <file.glb> --out <dir> [--sky <image>]
 *                    [--views <views.json>] [--size 1280x720]
 *                    [--mod <module.ts>] [--query "sky=image"]
 *
 * --mod names a module run on the loaded room (a world's code with a
 * stand-in for the engine, see kongtopia_final.mod.ts); --query is added to
 * the page's address for that module to read.
 *
 * Software WebGL (SwiftShader): the pictures and counts are exact, the
 * timings are not those of a visitor's GPU.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import {
    mkdirSync,
    readFileSync,
    writeFileSync,
    existsSync,
    statSync,
} from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../../..");
const PUBLIC = path.join(ROOT, "frontend/public");

const args = process.argv.slice(2);
const option = (name: string, fallback?: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : fallback;
};
const model = option("model");
const out = option("out");
if (!model || !out) {
    console.error(
        "usage: --model <file.glb> --out <dir> [--sky <image>] [--views <json>] [--size WxH] [--mod <module.ts>] [--query <a=b>]"
    );
    process.exit(1);
}
const sky = option("sky");
const mod = option("mod");
const [width, height] = (option("size", "1280x720") as string)
    .split("x")
    .map(Number);
const views = JSON.parse(
    readFileSync(
        option(
            "views",
            path.join(HERE, "views.kongtopia_final.json")
        ) as string,
        "utf8"
    )
);

const require = createRequire(import.meta.url);
function loadPlaywright() {
    for (const base of [HERE, "/opt/node-tools/node_modules/"]) {
        try {
            return createRequire(path.join(base, "x.js"))("playwright");
        } catch {}
    }
    throw new Error("playwright is not installed");
}

// One bundle for the page and the mod: a mod bundled on its own would carry
// a second copy of three, and its materials would not be the renderer's.
const entry = [
    `import ${JSON.stringify(path.join(HERE, "page.ts"))};`,
    mod
        ? `import * as worldMod from ${JSON.stringify(path.resolve(mod))};\n` +
          `window.__worldMod = worldMod.default || worldMod;`
        : "",
].join("\n");
const bundled = await build({
    stdin: { contents: entry, resolveDir: HERE, loader: "ts" },
    bundle: true,
    write: false,
    format: "iife",
    target: "es2022",
    tsconfig: path.join(ROOT, "frontend/tsconfig.json"),
    nodePaths: [path.join(HERE, "../node_modules")],
    alias: {
        "three/webgpu": require.resolve("three/webgpu"),
        "three/tsl": require.resolve("three/tsl"),
        "three/addons": path.dirname(
            require.resolve("three/examples/jsm/Addons.js")
        ),
        three: require.resolve("three/webgpu"),
    },
    define: {
        "import.meta.url": "__pageUrl",
        "process.env.NODE_ENV": '"development"',
    },
    banner: {
        js: 'var __pageUrl = location.href; var process = { env: { NODE_ENV: "development" } };',
    },
    logLevel: "warning",
});
const pageJs = bundled.outputFiles[0].text;

const files: Record<string, string> = {
    "/model.glb": path.resolve(model),
    ...(sky ? { "/sky": path.resolve(sky) } : {}),
};
const TYPES: Record<string, string> = {
    ".js": "text/javascript",
    ".wasm": "application/wasm",
    ".glb": "model/gltf-binary",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".bin": "application/octet-stream",
    ".ktx2": "image/ktx2",
};
const server = createServer((request, response) => {
    const url = decodeURIComponent((request.url || "/").split("?")[0]);
    if (url === "/") {
        response.setHeader("content-type", "text/html");
        response.end(
            `<!doctype html><body style="margin:0;background:#000"><script>${pageJs}</script>`
        );
        return;
    }
    const file = files[url] || path.join(PUBLIC, path.normalize(url));
    if (!file.startsWith(PUBLIC) && !Object.values(files).includes(file)) {
        response.statusCode = 403;
        response.end();
        return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
        response.statusCode = 404;
        response.end();
        return;
    }
    response.setHeader(
        "content-type",
        TYPES[path.extname(file)] || "application/octet-stream"
    );
    response.end(readFileSync(file));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = (server.address() as any).port;

const { chromium } = loadPlaywright();
const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
    ],
});
const page = await browser.newPage({ viewport: { width, height } });
page.on("console", (message: any) => {
    if (message.type() === "error" || message.type() === "warning")
        console.error(`[page ${message.type()}]`, message.text());
});
page.on("pageerror", (error: any) => console.error("[page error]", error));
const query = (option("query", "") as string).replace(/^\??(?=.)/, "?");
await page.goto(`http://127.0.0.1:${port}/${query}`);
const result = await page.evaluate(
    (request: any) => (window as any).__run(request),
    {
        model: "/model.glb",
        sky: sky ? "/sky" : undefined,
        views: views.views,
        width,
        height,
        fog: views.fog,
        far: views.far,
        near: views.near,
        mod: !!mod,
        time: Number(option("time", "0")),
    }
);
await browser.close();
server.close();

mkdirSync(out, { recursive: true });
for (const [name, dataUrl] of Object.entries(
    result.shots as Record<string, string>
)) {
    writeFileSync(
        path.join(out, `${name}.png`),
        Buffer.from(dataUrl.split(",")[1], "base64")
    );
}
const { shots: _shots, ...report } = result;
report.fileBytes = statSync(path.resolve(model)).size;
writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
