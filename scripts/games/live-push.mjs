// Push drafts of a game's code to a site, where its open
// `/games/<id>?live` pages swap them in through the lifecycle without
// reloading (docs/games/live.md).
//
//   pnpm games:live <id> --push [--site <url>] [--once]
//
// Bundles the game's live entry (game.json `live.entry`, else src/game.js:
// a module whose default export is the game's factory) with the game's own
// Vite config, and on every change sends the bundle as the signed-in
// account's draft. The modules the game's host shares (`live.shared`,
// else three.js and the VRM loader) are not bundled: the draft reads the
// host's copies, so every version draws with the same renderer.
//
// The login is the `oncyber` command's: ONCYBER_SESSION_TOKEN, else the
// one `oncyber login` saved for that site. It is sent in the
// Authorization header only.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { baseUrl, sessionToken } from "../../games/cli/lib/auth.mjs";
import { gameOut, gameSource } from "./layout.mjs";
import { originalPlace } from "./source-map.mjs";

export { originalPlace };

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** What the host shares unless game.json says otherwise. */
export const DEFAULT_SHARED = [
    "three",
    "three/webgpu",
    "three/tsl",
    "@pixiv/three-vrm",
];
/** As LIVE_DRAFT_MAX on the site. */
export const DRAFT_MAX = 900_000;
/** Files up to this size go inside the draft; larger ones by address. */
const ASSET_INLINE_MAX = 8192;

/** The game's live settings from its game.json, with the defaults. */
export function liveSettings(manifest) {
    const live = manifest?.live ?? {};
    return {
        entry: typeof live.entry === "string" ? live.entry : "src/game.js",
        shared: Array.isArray(live.shared) ? live.shared : DEFAULT_SHARED,
    };
}

/**
 * A module standing for a shared one: the host's copy, by name. Named
 * imports read its properties (Rollup's synthetic named exports).
 */
export function sharedModule(name) {
    const key = JSON.stringify(name);
    return [
        `const shared = globalThis.__oncyberShared?.[${key}];`,
        `if (!shared) throw new Error("The game's host does not share " + ${key} + ": shareModules() in its host, or live.shared in game.json");`,
        "export default shared;",
    ].join("\n");
}

const SHARED = "\0oncyber-live-shared:";

/** What a name becomes through a game's aliases (Vite's resolve.alias). */
export function aliasOf(name, aliases = []) {
    for (const { find, replacement } of aliases) {
        if (typeof find === "string" ? find === name : find.test(name))
            return typeof find === "string"
                ? replacement
                : name.replace(find, replacement);
    }
    return name;
}

/**
 * Swaps each shared module for a stand-in that reads the host's copy. An
 * import is matched by its name, or by what the game's aliases turn the
 * name into (`three` to the WebGPU build), since Vite applies aliases
 * before any plugin sees an import.
 */
function sharedPlugin(names) {
    const byId = new Map(names.map((name) => [name, name]));
    return {
        name: "oncyber-live-shared",
        enforce: "pre",
        configResolved(config) {
            for (const name of names) {
                const aliased = aliasOf(name, config.resolve.alias);
                if (!byId.has(aliased)) byId.set(aliased, name);
            }
        },
        resolveId(source) {
            const name = byId.get(source);
            if (name) return SHARED + name;
        },
        load(id) {
            if (!id.startsWith(SHARED)) return;
            return {
                code: sharedModule(id.slice(SHARED.length)),
                syntheticNamedExports: true,
            };
        },
    };
}

/**
 * The deployed build's copy of a file, by its bytes: a build names a file
 * `assets/<name>-<hash><ext>`, so an unchanged file is found there by
 * name, extension and content. Null when the build has no such file.
 */
export function deployedCopy(file, built) {
    const folder = join(built, "assets");
    if (!existsSync(folder)) return null;
    const bytes = readFileSync(file);
    const name = basename(file, extname(file));
    for (const entry of readdirSync(folder)) {
        if (extname(entry) !== extname(file) || !entry.startsWith(`${name}-`))
            continue;
        const path = join(folder, entry);
        if (statSync(path).size !== bytes.length) continue;
        if (readFileSync(path).equals(bytes)) return `assets/${entry}`;
    }
    return null;
}

/**
 * A library build (which a draft is) inlines every `?url` file as a data
 * address, whatever its size: a WebAssembly decoder alone would fill the
 * draft. A file bigger than ASSET_INLINE_MAX is read from the deployed
 * build instead, where an unchanged file sits under the same name.
 */
function deployedAssetsPlugin({ built, assets, deployed, warn }) {
    return {
        name: "oncyber-live-assets",
        enforce: "pre",
        load(id) {
            if (!id.endsWith("?url")) return;
            const file = id.slice(0, -"?url".length);
            if (!existsSync(file) || statSync(file).size <= ASSET_INLINE_MAX)
                return;
            const copy = deployedCopy(file, built);
            if (!copy || !deployed(copy)) {
                warn(file);
                return;
            }
            return `export default ${JSON.stringify(assets + copy)};`;
        },
    };
}

/** A short hash of each of the game's own modules in a bundle, by path. */
export function moduleHashes(chunk, dir) {
    const hashes = {};
    for (const [id, module] of Object.entries(chunk.modules ?? {})) {
        // Shared modules and other generated ones are no file of the game.
        if (id.startsWith("\0")) continue;
        const path = relative(dir, id.split("?")[0]).split("\\").join("/");
        // The game's own files only: not the SDK, not node_modules.
        if (!path || path.startsWith("..") || path.includes("node_modules"))
            continue;
        hashes[path] = createHash("sha256")
            .update(module.code ?? "")
            .digest("hex")
            .slice(0, 16);
    }
    return hashes;
}

/** The game's files that changed between two bundles' module hashes. */
export function changedFiles(before, after) {
    if (!before) return [];
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .filter((path) => before[path] !== after[path])
        .sort();
}

/**
 * The places an error was thrown, as the game's author reads them:
 * `src/world.js:83:5` for each of the draft's frames (`where`: lines and
 * columns of the bundle, innermost first) that came from a file. The
 * game's own files first; with none, the innermost one whatever it is.
 */
export function sourcePlaces(where, map, { dir, root = dir } = {}) {
    if (!Array.isArray(where) || !map) return [];
    const places = [];
    for (let at = 0; at + 1 < where.length; at += 2) {
        const place = originalPlace(map, where[at], where[at + 1]);
        if (!place) continue;
        const file = resolve(root, place.source.split("?")[0]);
        const path = relative(dir, file).split("\\").join("/");
        places.push({
            own: !path.startsWith("..") && !path.includes("node_modules/"),
            text: `${path}:${place.line}:${place.column}`,
        });
    }
    const own = places.filter((place) => place.own);
    return (own.length ? own : places.slice(0, 1)).map((place) => place.text);
}

/**
 * Build the game's draft. With `onBundle`, keeps watching and calls it with
 * each new bundle; without, resolves with the one bundle. Each bundle is
 * `{ code, modules, map, root }`: the module, a hash of each of the game's
 * own files in it, to say which changed (changedFiles), and its source map
 * with the folder its sources are named from, to say where an error in it
 * was thrown (sourcePlaces). The map stays here: a draft carries code only.
 *
 * `dir` is the game's folder (games/<id>/ here, else ./ for the `oncyber`
 * command); `assets` is the address its deployed build's files are read
 * from, and `deployed` says whether a file is there.
 */
export async function bundleDraft(
    id,
    {
        onBundle,
        onError,
        dir = gameSource(repo, id),
        assets = `/game-builds/${id}/`,
        built = gameOut(repo, id),
        deployed = (file) => existsSync(join(built, file)),
    } = {}
) {
    const manifest = JSON.parse(readFileSync(join(dir, "game.json"), "utf8"));
    const { entry, shared } = liveSettings(manifest);
    if (!existsSync(join(dir, entry)))
        throw new Error(
            `${entry} does not exist in the game: set live.entry in game.json to the module whose default export is the game's factory`
        );
    if (!existsSync(join(dir, "node_modules/vite/dist/node/index.js")))
        throw new Error(
            "the game's packages are not installed: run npm install"
        );
    const vite = await import(
        pathToFileURL(join(dir, "node_modules/vite/dist/node/index.js")).href
    );
    // A game's vite.config.js resolves its aliases from the working folder.
    process.chdir(dir);
    const missing = new Set();
    let last = null;
    const capture = {
        name: "oncyber-live-capture",
        async generateBundle(_, bundle) {
            const chunk = Object.values(bundle).find(
                (file) => file.type === "chunk" && file.isEntry
            );
            if (!chunk) return;
            // A library build keeps its whitespace; a draft needs none.
            const small = await vite.transformWithEsbuild(
                chunk.code,
                "draft.js",
                {
                    minify: true,
                    format: "esm",
                    legalComments: "none",
                    sourcemap: true,
                },
                chunk.map ?? undefined
            );
            last = {
                // No pointer to a map: it is never sent.
                code: small.code.replace(/\n\/\/# sourceMappingURL=.*\s*$/, ""),
                modules: moduleHashes(chunk, dir),
                map: small.map ?? null,
                root: outDir,
            };
            onBundle?.(last);
        },
    };
    const outDir = join(tmpdir(), `oncyber-live-${id}`);
    const watcher = await vite.build({
        root: dir,
        configFile: join(dir, "vite.config.js"),
        logLevel: "warn",
        mode: "production",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        plugins: [
            sharedPlugin(shared),
            deployedAssetsPlugin({
                built,
                assets,
                deployed,
                warn: (file) => {
                    if (missing.has(file)) return;
                    missing.add(file);
                    console.warn(
                        `live: ${relative(
                            dir,
                            file
                        )} is not in the published build of ${id}, so the draft carries it whole: publish the game to send it once`
                    );
                },
            }),
            capture,
        ],
        experimental: {
            renderBuiltUrl(file) {
                if (!deployed(file) && !missing.has(file)) {
                    missing.add(file);
                    console.warn(
                        `live: ${file} is not in the published build of ${id}: publish the game to add a new file (a draft carries code, and files up to ${ASSET_INLINE_MAX} bytes)`
                    );
                }
                return `${assets}${file}`;
            },
        },
        build: {
            write: false,
            // Watching, Vite writes the bundle all the same: into a folder
            // of its own, never beside the game's build.
            outDir,
            emptyOutDir: false,
            // Small files inline; larger ones are read from the game's
            // deployed build (deployedAssetsPlugin, renderBuiltUrl).
            assetsInlineLimit: ASSET_INLINE_MAX,
            cssCodeSplit: false,
            // Kept here, to turn a failed draft's place into a file and a line.
            sourcemap: "hidden",
            minify: "esbuild",
            reportCompressedSize: false,
            lib: {
                entry: join(dir, entry),
                formats: ["es"],
                fileName: () => "draft.js",
            },
            rollupOptions: {
                output: { inlineDynamicImports: true },
            },
            watch: onBundle ? {} : null,
        },
    });
    if (onBundle) {
        watcher.on("event", (event) => {
            if (event.type === "ERROR") onError?.(event.error);
            event.result?.close?.();
        });
        return watcher;
    }
    if (!last) throw new Error(`the build of ${id} wrote no module`);
    return last;
}

/** One call to the site's live service. Resolves with its value. */
async function liveCall({ site, token, method, params, fetch }) {
    const response = await fetch(`${site}/api/_v2/gameLive`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ type: "method", method, params: [params] }),
    });
    let data = null;
    try {
        data = await response.json();
    } catch {
        // Not JSON: an error page from something in front of the site.
    }
    if (data?.type === "Success") return data.value;
    const why =
        typeof data?.error === "string" && data.error
            ? data.error
            : `the site answered ${response.status}`;
    throw new Error(
        response.status === 401 || /unauthori[sz]ed/i.test(why)
            ? `${site} did not accept the login (it may have expired): run \`npx oncyber login --site ${site}\`, or set ONCYBER_SESSION_TOKEN`
            : `${site} refused the ${
                  method === "push" ? "draft" : "request"
              }: ${why}`
    );
}

/** Send one draft. Resolves with the site's `{ version }`. */
export async function pushDraft({
    site,
    token,
    game,
    code,
    note,
    files,
    fetch = globalThis.fetch,
}) {
    if (code.length > DRAFT_MAX)
        throw new Error(
            `the draft is ${code.length} characters; the site keeps at most ${DRAFT_MAX}. Share large modules from the host (live.shared)`
        );
    return liveCall({
        site,
        token,
        fetch,
        method: "push",
        params: {
            game,
            code,
            ...(note ? { note } : {}),
            ...(files?.length ? { files } : {}),
        },
    });
}

/**
 * Wait for the open live page to say how its swap of `version` went.
 * Resolves with the status, or null when no page said so in time (none is
 * open, or its game's host does not run LiveSession).
 */
export async function waitForSwap({
    site,
    token,
    game,
    version,
    timeoutMs = 30_000,
    everyMs = 1000,
    fetch = globalThis.fetch,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    onNewer,
}) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        const draft = await liveCall({
            site,
            token,
            fetch,
            method: "pull",
            // The code is not wanted here, only what is known about it.
            params: { game, after: version },
        });
        if (draft?.version > version) {
            onNewer?.();
            return null; // a newer one was sent
        }
        if (draft?.status?.version === version) return draft.status;
        await sleep(everyMs);
    }
    return null;
}

/** The subject of the newest commit, when the game is in a git checkout. */
export function commitSubject(dir) {
    try {
        return execFileSync("git", ["log", "-1", "--format=%H %s"], {
            cwd: dir,
            stdio: ["ignore", "pipe", "ignore"],
        })
            .toString()
            .trim();
    } catch {
        return "";
    }
}

/**
 * The note a draft carries: the one given, else the newest commit's
 * subject when a commit was made since the draft before, else none.
 */
export function draftNote({ given, commit, lastCommit }) {
    if (typeof given === "string" && given.trim()) return given.trim();
    if (!commit || commit === lastCommit) return undefined;
    return commit.slice(commit.indexOf(" ") + 1) || undefined;
}

/** What the last draft sent from here was, for the next one's changes. */
const memoryPath = (dir) => join(dir, ".oncyber", "live.json");

export function readMemory(dir) {
    try {
        return JSON.parse(readFileSync(memoryPath(dir), "utf8"));
    } catch {
        return {};
    }
}

export function writeMemory(dir, memory) {
    mkdirSync(dirname(memoryPath(dir)), { recursive: true });
    writeFileSync(memoryPath(dir), JSON.stringify(memory, null, 2) + "\n");
}

/**
 * A swap's result for the terminal: one line when it runs; the error and
 * where it was thrown (`places`, from sourcePlaces) when it does not.
 */
export function swapLine(status, places = []) {
    if (!status) return null;
    if (status.state === "applied")
        return `live: draft ${status.version} is running in the open page (swapped in ${status.ms} ms)`;
    return [
        `live: draft ${status.version} ${
            status.state === "rolled-back" ? "was rolled back" : "failed"
        } in the open page; the last good version runs.`,
        status.error ?? "",
        ...places.map((place) => `    at ${place}`),
    ]
        .filter(Boolean)
        .join("\n");
}

/**
 * Push drafts of the game in `dir`: on every save, or once (`once`). The
 * `oncyber live` command and `pnpm games:live --push` both run this.
 * Resolves with the exit code for `once` (0 sent and running, 1 not).
 * The open page is asked how each draft went every `everyMs`, for `waitMs`.
 */
export async function liveDrafts({
    id,
    dir,
    site,
    token,
    once = false,
    note,
    waitMs = 30_000,
    everyMs = 1000,
    assets,
    built,
    deployed,
    log = console.log,
    error = console.error,
    bundle = bundleDraft,
    fetch = globalThis.fetch,
    commitOf = commitSubject,
}) {
    const memory = readMemory(dir);
    let last = memory.modules ?? null;
    let lastCommit = memory.commit ?? "";
    const page = `${site}/games/${id}?live`;
    let reminded = false;
    const send = async ({ code, modules, map, root }) => {
        const commit = commitOf(dir);
        const files = changedFiles(last, modules);
        const said = draftNote({
            given: note,
            commit,
            lastCommit,
        });
        const started = Date.now();
        try {
            const { version } = await pushDraft({
                site,
                token,
                game: id,
                code,
                note: said,
                files,
                fetch,
            });
            last = modules;
            lastCommit = commit;
            // A note given on the command line is for the first draft only.
            note = undefined;
            writeMemory(dir, { site, version, commit, modules });
            log(
                `live: draft ${version} of ${id} sent (${Math.round(
                    code.length / 1024
                )} kB, ${Date.now() - started} ms)${said ? `: ${said}` : ""}${
                    files.length ? `\n      changed: ${files.join(", ")}` : ""
                }`
            );
            // How the open page took it: awaited when one draft is sent,
            // said when it comes while drafts are sent on every save.
            let newer = false;
            const heard = waitForSwap({
                site,
                token,
                game: id,
                version,
                timeoutMs: waitMs,
                everyMs,
                fetch,
                onNewer: () => (newer = true),
            }).then((status) => {
                if (!status) {
                    // Passed by a newer draft: that one is the news.
                    if (newer || (reminded && !once)) return 2;
                    reminded = true;
                    log(
                        `live: no open page has run draft ${version} yet. Open ${page} signed in as the same account; it swaps in the newest draft. (The game's host must run LiveSession: \`npx oncyber docs live\`.)`
                    );
                    return 2;
                }
                (status.state === "applied" ? log : error)(
                    swapLine(
                        status,
                        sourcePlaces(status.where, map, { dir, root })
                    )
                );
                return status.state === "applied" ? 0 : 1;
            });
            if (once) return await heard;
            heard.catch(() => {
                // The draft was sent; only its news is missed.
            });
            return 0;
        } catch (failure) {
            error(`live: ${failure.message}`);
            return 1;
        }
    };
    if (once) return send(await bundle(id, { dir, assets, built, deployed }));
    let sending = Promise.resolve();
    await bundle(id, {
        dir,
        assets,
        built,
        deployed,
        onBundle: (bundle) => {
            sending = sending.then(() => send(bundle));
        },
        onError: (failure) =>
            error(`live: the build failed: ${failure.message}`),
    });
    log(
        [
            "",
            `live: pushing drafts of ${id} to ${site} as you save`,
            `      open ${page} signed in as the same account`,
            "",
        ].join("\n")
    );
    return 0;
}

export async function runPush(id, argv) {
    const value = (name) => {
        const at = argv.indexOf(`--${name}`);
        return at >= 0 ? argv[at + 1] : undefined;
    };
    const env = value("site")
        ? { ...process.env, ONCYBER_BASE_URL: value("site") }
        : process.env;
    const site = baseUrl(env);
    // Behind a proxy that signs requests for us, any placeholder will do.
    const token = sessionToken({ env, site });
    if (!token)
        console.log(
            `live: no login for ${site}; sending without one (\`npx oncyber login --site ${site}\`, or ONCYBER_SESSION_TOKEN)`
        );
    const code = await liveDrafts({
        id,
        dir: gameSource(repo, id),
        site,
        token,
        once: argv.includes("--once"),
        note: value("note"),
    });
    if (argv.includes("--once")) process.exitCode = code;
}
