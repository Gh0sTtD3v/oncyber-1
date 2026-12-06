#!/usr/bin/env node
// One thing a game draws, alone, from six sides, with its numbers:
//
//   npx oncyber look src/world.js createLantern        a game of its own
//   pnpm games:look lantern-tag src/world.js createLantern   in this repository
//
// A game's shapes are written as three.js code, and whoever writes them
// cannot see them. The whole check takes a minute and a half and shows the
// game, not the crate. This takes a few seconds and shows the crate: a
// sheet of six views with a visitor beside it for scale, and what it
// measures of it (size, where it stands, triangles, draw calls, textures,
// faces seen from behind, parts that touch nothing). docs/games/shapes.md
// says how to read both.
//
// How: the game's own dev server (its Vite, its config, its three) serves
// a page (look-page.js) that imports the module the way the game does,
// calls the export, and draws what it returns. A model file (.glb, .gltf,
// .vrm) is opened as it is.
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gameSource } from "./layout.mjs";
import {
    MODEL_FILE,
    MODULE_FILE,
    factLines,
    faults,
    fileName,
    notes,
    parseCallArgs,
} from "./look-facts.mjs";
import { launchProblem } from "./stages.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** The page's files, served under this folder of the game's dev server. */
const SERVED = "__oncyber_look__";

/** What went wrong, said as it is: no stack, exit 1. */
export class LookProblem extends Error {}

const posix = (path) => path.split("\\").join("/");

/**
 * A package of the game's own: its folder and its package.json. Found from
 * its entry, since a package need not export its package.json (three does
 * not).
 */
function gamePackage(dir, name) {
    let at;
    try {
        at = dirname(createRequire(join(dir, "package.json")).resolve(name));
    } catch {
        return null;
    }
    for (;;) {
        const manifest = join(at, "package.json");
        if (existsSync(manifest)) {
            const read = JSON.parse(readFileSync(manifest, "utf8"));
            if (read.name === name) return { dir: at, manifest: read };
        }
        const up = dirname(at);
        if (up === at) return null;
        at = up;
    }
}

const NOT_INSTALLED =
    "the game's packages are not installed: run `npm install` in its folder first";

async function loadVite(dir) {
    const found = gamePackage(dir, "vite");
    if (!found) throw new LookProblem(NOT_INSTALLED);
    const main = found.manifest.exports?.["."];
    const entry =
        (typeof main === "string"
            ? main
            : main?.import?.default ?? main?.import) ?? "dist/node/index.js";
    return import(pathToFileURL(join(found.dir, entry)).href);
}

/** Playwright: the game's own, else the one this machine has. */
function loadPlaywright(dir) {
    for (const from of [join(dir, "package.json"), import.meta.url]) {
        try {
            return createRequire(from)("playwright");
        } catch {
            // Not there: the next place.
        }
    }
    return null;
}

const NO_BROWSER = `it draws in a real browser and needs Playwright with Chromium, which is not installed. In the game's folder:

  npm install --save-dev playwright
  npx playwright install chromium

PW_CHANNEL=chrome uses an installed Chrome instead of the downloaded Chromium.`;

/**
 * What the page may ask for, as a module of imports the dev server can
 * resolve: the parts of the game's own three (a three too old for one gets
 * `null` in its place, not a page that fails to load), and the module to
 * look at. Each import is written out, so the server reads it as the
 * game's own imports and adds nothing of its own to the page.
 *
 * @param {{ dir: string, manifest: object }} three the game's three
 * @param {string | null} [module] the address of the module to look at
 */
export function extrasSource(three, module = null) {
    const exported = three.manifest.exports ?? {};
    const addons = exported["./addons/*"]
        ? "three/addons"
        : "three/examples/jsm";
    const addon = (name, path) =>
        existsSync(join(three.dir, "examples/jsm", path))
            ? `export const ${name} = () => import("${addons}/${path}");`
            : `export const ${name} = null;`;
    return [
        "// Written by look.mjs for this game's three.",
        exported["./webgpu"]
            ? 'export const webgpu = () => import("three/webgpu");'
            : "export const webgpu = null;",
        addon("gltf", "loaders/GLTFLoader.js"),
        addon("draco", "loaders/DRACOLoader.js"),
        addon("ktx2", "loaders/KTX2Loader.js"),
        addon("meshopt", "libs/meshopt_decoder.module.js"),
        module
            ? `export const thing = () => import(${JSON.stringify(module)});`
            : "export const thing = null;",
        "",
    ].join("\n");
}

/**
 * What a model costs to download: the file, and for a .gltf the buffers
 * and pictures it keeps in files beside it.
 */
export function modelBytes(path) {
    let bytes = statSync(path).size;
    let files = 1;
    if (!/\.gltf$/i.test(path)) return { bytes, files };
    try {
        const gltf = JSON.parse(readFileSync(path, "utf8"));
        const seen = new Set();
        for (const { uri } of [
            ...(gltf.buffers ?? []),
            ...(gltf.images ?? []),
        ]) {
            if (!uri || /^[a-z][a-z0-9+.-]*:/i.test(uri)) continue;
            const beside = resolve(dirname(path), decodeURIComponent(uri));
            if (seen.has(beside) || !existsSync(beside)) continue;
            seen.add(beside);
            bytes += statSync(beside).size;
            files++;
        }
    } catch {
        // Not JSON: the page says so when it cannot read it.
    }
    return { bytes, files };
}

/** The page: its options, then the module that draws. */
const pageHtml = (options) => `<!doctype html>
<meta charset="utf-8">
<title>oncyber look</title>
<script>
window.__lookOptions = ${JSON.stringify(options).replace(/</g, "\\u003c")};
// A module that never loads never says so itself: its script element
// does. Errors thrown later by the game's own code are not this page's.
addEventListener("error", (event) => {
    const from = event.target?.src;
    if (!from || window.__lookResult) return;
    window.__lookResult = {
        error: { message: "could not load " + from, stack: "" },
    };
}, true);
</script>
<script type="module" src="/${SERVED}/look-page.js"></script>
`;

/**
 * A Vite plugin that serves the look's page and its three files from the
 * game's own root, so their imports of `three` resolve to the game's.
 */
function lookPlugin({ root, extras, options }) {
    const files = {
        "look-page.js": () => readFileSync(join(here, "look-page.js"), "utf8"),
        "look-facts.mjs": () =>
            readFileSync(join(here, "look-facts.mjs"), "utf8"),
        "look-extras.mjs": () => extras,
    };
    const idOf = (name) => `${posix(root)}/${SERVED}/${name}`;
    const nameOf = (id) => {
        const clean = posix(id).split("?")[0];
        const at = clean.lastIndexOf(`/${SERVED}/`);
        const name = at < 0 ? null : clean.slice(at + SERVED.length + 2);
        return name && Object.hasOwn(files, name) ? name : null;
    };
    return {
        name: "oncyber:look",
        enforce: "pre",
        resolveId(source, importer) {
            const direct = nameOf(source);
            if (direct) return idOf(direct);
            if (importer && nameOf(importer) && source.startsWith("./")) {
                const name = source.slice(2);
                if (Object.hasOwn(files, name)) return idOf(name);
            }
            return null;
        },
        load(id) {
            const name = nameOf(id);
            return name ? files[name]() : null;
        },
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                if (request.url?.split("?")[0] !== `/${SERVED}/`) return next();
                response.setHeader("content-type", "text/html; charset=utf-8");
                response.end(pageHtml(options));
            });
        },
    };
}

// eslint-disable-next-line no-control-regex
const plainText = (text) => String(text).replace(/\x1b\[[0-9;]*m/g, "");

/**
 * Where a module's syntax breaks, by Node's own reading of it. The dev
 * server says only that it could not read a .js file, and points at its
 * first line.
 *
 * @returns {{ line: number, message: string, frame: string[] } | null}
 */
export function syntaxProblem(path) {
    let checked;
    try {
        checked = spawnSync(
            process.execPath,
            ["--input-type=module", "--check"],
            { input: readFileSync(path), encoding: "utf8", timeout: 10_000 }
        );
    } catch {
        return null;
    }
    if (checked.status === 0 || !checked.stderr) return null;
    const lines = checked.stderr.split("\n");
    const at = lines.findIndex((line) => /^\[stdin\]:\d+$/.test(line));
    const said = lines.find((line) => /^SyntaxError: /.test(line));
    if (at < 0 || !said) return null;
    return {
        line: Number(lines[at].slice("[stdin]:".length)),
        message: said.slice("SyntaxError: ".length),
        frame: lines.slice(at + 1, at + 3).filter((line) => line.trim()),
    };
}

/** A package's name, from what was imported: `a/b` is `a`, `@a/b/c` is `@a/b`. */
const packageOf = (source) =>
    source
        .split("/")
        .slice(0, source.startsWith("@") ? 2 : 1)
        .join("/");

/**
 * What the dev server said of files it could not serve (a syntax error, an
 * import that does not resolve), as the place in the game's source and the
 * words: its prefix, its plugin's name and its own stack taken off.
 *
 * @param {string[]} said what the server logged as errors
 * @param {string} dir the game's folder, which places are given from
 * @param {{ syntax?: typeof syntaxProblem }} [how]
 */
export function serverWords(said, dir, { syntax = syntaxProblem } = {}) {
    const from = posix(dir).replace(/\/$/, "") + "/";
    const local = (text) => text.split(from).join("");
    const found = [];
    for (const one of said) {
        // The server says an error as it reads a file ahead of the page,
        // and again as it fails to serve it: the same words, twice.
        const lines = plainText(one)
            .replace(/^(Internal server|Pre-transform) error: /, "")
            .split("\n");
        const stack = lines.findIndex((line) => /^\s+at\s/.test(line));
        const kept = stack < 0 ? lines : lines.slice(0, stack);
        const head = kept.findIndex((line) =>
            /^ {2}(Plugin|File): /.test(line)
        );
        let message = (head < 0 ? kept : kept.slice(0, head))
            .map((line) => line.trim())
            .filter(Boolean);
        const fileAt = kept.findIndex((line) => /^ {2}File: /.test(line));
        const file = fileAt < 0 ? "" : kept[fileAt].slice("  File: ".length);
        let place = local(posix(file));
        let frame = fileAt < 0 ? [] : kept.slice(fileAt + 1);
        const first = message[0] ?? "";

        // The builder of a TypeScript file says each error as
        // `<file>:<line>:<column>: ERROR: <words>` under a count, and its
        // words again above the source.
        const built = message
            .map((line) => /^.*:\d+:\d+: ERROR: (.*)$/.exec(line)?.[1])
            .filter(Boolean);
        if (built.length) {
            message = built;
            frame = frame.filter((line) => !built.includes(line.trim()));
        }
        // A .js file the server could not read: it points at line 1.
        if (
            /Failed to parse source for import analysis/.test(message[0] ?? "")
        ) {
            const path = file.replace(/:\d+:\d+$/, "");
            const read = path && existsSync(path) ? syntax(path) : null;
            if (read) {
                place = `${local(posix(path))}:${read.line}`;
                message = [read.message];
                frame = read.frame.map((line) => `  ${line}`);
            }
        }
        // The place is said once, at the start of the line.
        if (message.length)
            message[0] = message[0].replace(
                /^(Failed to resolve import "[^"]*") from "[^"]*"/,
                "$1"
            );
        // An import of a package, not of a file beside it.
        const unresolved = /^Failed to resolve import "([^"./][^"]*)"/.exec(
            message[0] ?? ""
        );
        if (unresolved)
            message.push(
                `It reads as a package: is it in package.json and installed (\`npm install ${packageOf(
                    unresolved[1]
                )}\`)?`
            );

        while (frame.length && !frame[0].trim()) frame.shift();
        while (frame.length && !frame.at(-1).trim()) frame.pop();
        const words = local(message.join(" "));
        if (!words && !place) continue;
        found.push({
            first,
            placed: Boolean(place),
            block: [place ? `${place}: ${words}` : words, ...frame].join("\n"),
        });
    }
    const blocks = [];
    for (const { first, placed, block } of found) {
        // Said with its place elsewhere: that one says more.
        if (!placed && found.some((one) => one.placed && one.first === first))
            continue;
        if (!blocks.includes(block)) blocks.push(block);
    }
    return blocks.slice(0, 3).join("\n");
}

/** An address the page asked for, as a place: the game's own by its path. */
function placeOf(url, origin) {
    const own = url.startsWith(origin + "/");
    const short = (own ? url.slice(origin.length) : url).replace(
        /\?(?:t|v|import)(?:=[^&]*)?$/,
        ""
    );
    return short.length > 120 ? `${short.slice(0, 117)}...` : short;
}

/**
 * A page error's stack as places in the game's source: the server's
 * address and its cache marks taken off, the look's own frames left out.
 */
export function sourceFrames(stack, origin) {
    return String(stack ?? "")
        .split("\n")
        .filter((line) => /^\s*at\s/.test(line) || /@http/.test(line))
        .map((line) =>
            line
                .split(origin)
                .join("")
                .replace(/\?(?:t|v|import)=?[^:)\s]*/g, "")
                .replace(/\(\//, "(")
                .replace(/^(\s*at\s+)\//, "$1")
        )
        .filter(
            (line) =>
                !line.includes(SERVED) &&
                !line.includes("node_modules") &&
                !line.includes("@vite") &&
                !line.includes("<anonymous>")
        )
        .slice(0, 4)
        .map((line) => `  ${line.trim()}`);
}

/**
 * Look at one thing.
 *
 * @param {object} asked
 * @param {string} asked.dir the game's folder
 * @param {string} asked.file a module or a model file, from the game's folder
 * @param {string} [asked.exportName] which export of a module
 * @param {unknown[]} [asked.args] what to call it with
 * @param {string} [asked.part] a named part of what it returns, alone
 * @param {number} [asked.span] frame this many metres around its origin
 * @param {boolean} [asked.ownLight] by its own lights, not the studio's
 * @param {"light" | "dark"} [asked.paper] what it is drawn on
 * @param {string} [asked.command] how the command is typed, for messages
 * @param {string} [asked.cwd] what printed paths are relative to
 * @returns {Promise<{ facts: object, picture: string, report: object, reportPath: string, lines: string[] }>}
 *   `picture` is the sheet's path; `report` is what was measured with the
 *   sentences made of it (also written beside the sheet, at `reportPath`);
 *   `lines` is what the command prints.
 */
export async function look({
    dir,
    file,
    exportName,
    args = [],
    part,
    span,
    ownLight = false,
    paper = "light",
    command = "npx oncyber look",
    cwd = process.cwd(),
    timeoutMs = Number(process.env.ONCYBER_LOOK_TIMEOUT_S ?? 90) * 1000,
}) {
    dir = resolve(dir);
    const path = resolve(dir, file);
    const typed = posix(relative(dir, path));
    if (!existsSync(path) || !statSync(path).isFile())
        throw new LookProblem(
            `${typed} is not a file in ${
                posix(relative(cwd, dir)) || "this folder"
            }. ${
                MODEL_FILE.test(path)
                    ? `Give the model's path from the game's folder, as in: ${command} public/models/tree.glb`
                    : `Give the module that builds the thing, from the game's folder: ${command} src/world.js`
            }`
        );
    const isModel = MODEL_FILE.test(path);
    if (!isModel && !MODULE_FILE.test(path))
        throw new LookProblem(
            `${typed} is neither a module (.js, .ts) nor a model (.glb, .gltf, .vrm): it looks at a module's export, or at a model file as it is`
        );
    if (isModel && exportName)
        throw new LookProblem(
            `${typed} is a model file: it is opened as it is, with no export to name. --part "${exportName}" looks at one named part of it`
        );

    const vite = await loadVite(dir);
    const three = gamePackage(dir, "three");
    if (!three) throw new LookProblem(NOT_INSTALLED);
    const playwright = loadPlaywright(dir);
    if (!playwright?.chromium) throw new LookProblem(NO_BROWSER);

    const inRoot = (target) => {
        const rel = posix(relative(dir, target));
        return rel && !rel.startsWith("..") && !/^[A-Za-z]:/.test(rel)
            ? `/${rel}`
            : `/@fs/${posix(target).replace(/^\//, "")}`;
    };
    const options = {
        url: inRoot(path),
        file: typed,
        base: basename(path, extname(path)),
        model: isModel,
        export: exportName ?? null,
        args,
        part: part ?? null,
        span: span ?? null,
        ownLight,
        paper,
        command,
        decoders: {
            draco: `${inRoot(
                join(three.dir, "examples/jsm/libs/draco/gltf")
            )}/`,
            basis: `${inRoot(join(three.dir, "examples/jsm/libs/basis"))}/`,
        },
    };

    // What the dev server says of a file it cannot serve: the syntax error,
    // the import that does not resolve.
    const said = [];
    const quiet = () => {};
    const server = await vite.createServer({
        root: dir,
        // Its own cache of bundled packages, so it never empties the one
        // `oncyber dev` keeps.
        cacheDir: join(dir, "node_modules/.vite-oncyber-look"),
        clearScreen: false,
        appType: "custom",
        customLogger: {
            info: quiet,
            warn: quiet,
            warnOnce: quiet,
            clearScreen: quiet,
            hasErrorLogged: () => false,
            hasWarned: false,
            error: (message) => said.push(plainText(message)),
        },
        plugins: [
            lookPlugin({
                root: dir,
                extras: extrasSource(three, isModel ? null : options.url),
                options,
            }),
        ],
        optimizeDeps: { include: ["three"] },
        server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    });
    const http = createServer(server.middlewares);
    await new Promise((done, fail) => {
        http.once("error", fail);
        http.listen(0, "127.0.0.1", done);
    });
    const origin = `http://127.0.0.1:${http.address().port}`;

    let browser;
    try {
        try {
            browser = await playwright.chromium.launch({
                headless: true,
                channel: process.env.PW_CHANNEL || undefined,
                args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist"],
            });
        } catch (error) {
            const known = launchProblem(error, {
                channel: process.env.PW_CHANNEL || "",
            });
            if (!known) throw error;
            throw new LookProblem(known);
        }
        const page = await browser.newPage({
            viewport: { width: 800, height: 600 },
        });
        // What went wrong while it was made and did not stop it: errors it
        // logged, files it asked for that did not come.
        const logged = [];
        const missing = [];
        const add = (to, one) => {
            if (!to.some((had) => JSON.stringify(had) === JSON.stringify(one)))
                to.push(one);
        };
        const short = (text) =>
            text.length > 300 ? `${text.slice(0, 297)}...` : text;
        // The dev server's own client, when a module brings it in (one
        // that imports a stylesheet does), looks for a live-reload socket
        // that this server does not keep: its words are not the thing's.
        const servers = (where) => /\/@vite\//.test(String(where ?? ""));
        page.on("console", (message) => {
            if (message.type() !== "error") return;
            const text = message.text().trim();
            // A file that did not come is said by its address, below.
            if (!text || /^Failed to load resource/.test(text)) return;
            if (servers(message.location()?.url) || /^\[vite\]/.test(text))
                return;
            add(logged, short(text.split(origin).join("")));
        });
        page.on("pageerror", (error) => {
            if (servers(error?.stack)) return;
            add(logged, short(`uncaught: ${error?.message ?? error}`));
        });
        page.on("response", (response) => {
            const url = response.url();
            if (response.status() < 400 || /\/favicon\.ico$/.test(url)) return;
            add(missing, { url: placeOf(url, origin), why: response.status() });
        });
        page.on("requestfailed", (request) => {
            const why = request.failure()?.errorText ?? "failed";
            // Dropped by the page starting over, not by the thing.
            if (/ERR_ABORTED/.test(why)) return;
            add(missing, { url: placeOf(request.url(), origin), why });
        });
        let result;
        // A package the dev server bundles on first use makes it start
        // over once: the page is asked again, as a browser would reload.
        for (let attempt = 1; attempt <= 4; attempt++) {
            said.length = 0;
            logged.length = 0;
            missing.length = 0;
            await page.goto(`${origin}/${SERVED}/`, {
                waitUntil: "domcontentloaded",
                timeout: timeoutMs,
            });
            const handle = await page
                .waitForFunction(() => window.__lookResult, null, {
                    timeout: timeoutMs,
                })
                .catch(() => null);
            if (!handle)
                throw new LookProblem(
                    `${typed} gave nothing to draw within ${Math.round(
                        timeoutMs / 1000
                    )} s: the function may be waiting on something that never loads (ONCYBER_LOOK_TIMEOUT_S allows longer)`
                );
            result = await handle.jsonValue();
            const reload =
                result.error &&
                !said.length &&
                /Outdated Optimize Dep|could not load|dynamically imported module|Failed to fetch/i.test(
                    result.error.message
                );
            if (!reload) break;
            await new Promise((done) => setTimeout(done, 400 * attempt));
        }
        if (result.error) {
            const frames = sourceFrames(result.error.stack, origin);
            // The dev server's own words for a file it could not serve say
            // more than the browser's.
            const server = serverWords(said, dir);
            throw new LookProblem(
                [
                    server || result.error.message,
                    ...(server ? [] : frames),
                ].join("\n")
            );
        }

        const { facts, png } = result;
        if (isModel) facts.file = modelBytes(path);
        facts.missing = missing;
        facts.logged = logged;
        const out = join(dir, ".oncyber", "look");
        mkdirSync(out, { recursive: true });
        const name = fileName(facts.name);
        const picture = join(out, `${name}.png`);
        writeFileSync(
            picture,
            Buffer.from(png.slice(png.indexOf(",") + 1), "base64")
        );
        const shown = posix(relative(cwd, picture)) || picture;
        // What was measured, with the sentences made of it: the same
        // facts the lines say, for a program. A tenth of a millimetre is
        // as fine as a measure is worth reading.
        const report = JSON.parse(
            JSON.stringify(
                {
                    picture: shown,
                    ...facts,
                    faults: faults(facts),
                    notes: notes(facts),
                },
                (key, value) =>
                    typeof value === "number" && !Number.isInteger(value)
                        ? Math.round(value * 1e4) / 1e4
                        : value
            )
        );
        const reportPath = join(out, `${name}.json`);
        writeFileSync(reportPath, JSON.stringify(report, null, 4) + "\n");
        return {
            facts,
            picture,
            report,
            reportPath,
            lines: factLines(facts, { picture: shown }),
        };
    } finally {
        await browser?.close().catch(() => {});
        await server.close().catch(() => {});
        http.close();
    }
}

/**
 * The command's flags, as `look` takes them. `words` are the flags as
 * parsed: a number or a name that cannot be used is said here.
 */
export function lookOptions({
    args: callArgs,
    span,
    part,
    paper,
    "own-light": own,
}) {
    const parsed = parseCallArgs(typeof callArgs === "string" ? callArgs : "");
    if (parsed.problem) throw new LookProblem(parsed.problem);
    let metres;
    if (span !== undefined) {
        metres = Number(span);
        if (!(metres > 0))
            throw new LookProblem(
                `--span is a width in metres, as in --span 40. Got: ${span}`
            );
    }
    if (paper !== undefined && paper !== "light" && paper !== "dark")
        throw new LookProblem(
            `--paper is light or dark: dark is the night a glow is made for. Got: ${paper}`
        );
    return {
        args: parsed.args,
        span: metres,
        part: typeof part === "string" ? part : undefined,
        paper: paper ?? "light",
        ownLight: Boolean(own),
    };
}

// `pnpm games:look <id> <file> [export] [--args <json>] [--part <name>]
// [--span <metres>] [--paper dark] [--own-light] [--json]`: a game in this
// repository.
if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const VALUE = new Set(["args", "part", "span", "paper"]);
    const words = [];
    const flags = {};
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i++) {
        const word = argv[i];
        if (!word.startsWith("--")) words.push(word);
        else if (VALUE.has(word.slice(2))) flags[word.slice(2)] = argv[++i];
        else flags[word.slice(2)] = true;
    }
    const [id, file, exportName] = words;
    const usage =
        'usage: pnpm games:look <id> <file> [export] [--args "<json>"] [--part <name>] [--span <metres>] [--paper dark] [--own-light] [--json]';
    if (!id || !file || flags.help) {
        console.error(usage);
        process.exit(flags.help ? 0 : 2);
    }
    const root = resolve(here, "../..");
    try {
        const { report, lines } = await look({
            dir: gameSource(root, id),
            file,
            exportName,
            command: `pnpm games:look ${id}`,
            ...lookOptions(flags),
        });
        console.log(
            flags.json ? JSON.stringify(report, null, 2) : lines.join("\n")
        );
    } catch (error) {
        if (!(error instanceof LookProblem)) throw error;
        console.error(`look: ${error.message}`);
        process.exit(1);
    }
}
