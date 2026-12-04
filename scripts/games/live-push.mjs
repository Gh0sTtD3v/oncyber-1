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
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { baseUrl, sessionToken } from "../../games/cli/lib/auth.mjs";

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
 * Build the game's draft. With `onBundle`, keeps watching and calls it with
 * each new bundle; without, resolves with the one bundle.
 */
export async function bundleDraft(id, { onBundle, onError } = {}) {
    const dir = join(repo, "games", id);
    const manifest = JSON.parse(readFileSync(join(dir, "game.json"), "utf8"));
    const { entry, shared } = liveSettings(manifest);
    if (!existsSync(join(dir, entry)))
        throw new Error(
            `games/${id}/${entry} does not exist: set live.entry in game.json to the module whose default export is the game's factory`
        );
    const vite = await import(
        pathToFileURL(join(dir, "node_modules/vite/dist/node/index.js")).href
    );
    // A game's vite.config.js resolves its aliases from the working folder.
    process.chdir(dir);
    const builds = join(repo, "frontend/public/game-builds", id);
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
            last = (
                await vite.transformWithEsbuild(chunk.code, "draft.js", {
                    minify: true,
                    format: "esm",
                    legalComments: "none",
                })
            ).code;
            onBundle?.(last);
        },
    };
    const built = await vite.build({
        root: dir,
        configFile: join(dir, "vite.config.js"),
        logLevel: "warn",
        mode: "production",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        plugins: [sharedPlugin(shared), capture],
        experimental: {
            renderBuiltUrl(file) {
                if (!existsSync(join(builds, file)) && !missing.has(file)) {
                    missing.add(file);
                    console.warn(
                        `live: ${file} is not in the deployed build of ${id}: publish the game to add a new asset`
                    );
                }
                return `/game-builds/${id}/${file}`;
            },
        },
        build: {
            write: false,
            // Watching, Vite writes the bundle all the same: into a folder
            // of its own, never beside the game's committed build.
            outDir: join(tmpdir(), `oncyber-live-${id}`),
            emptyOutDir: false,
            // Small files inline; larger ones are read from the game's
            // deployed build, where an unchanged file has the same name.
            assetsInlineLimit: ASSET_INLINE_MAX,
            cssCodeSplit: false,
            sourcemap: false,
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
        built.on("event", (event) => {
            if (event.type === "ERROR") onError?.(event.error);
            event.result?.close?.();
        });
        return built;
    }
    if (!last) throw new Error(`the build of games/${id} wrote no module`);
    return last;
}

/** Send one draft. Resolves with the site's `{ version }`. */
export async function pushDraft({
    site,
    token,
    game,
    code,
    fetch = globalThis.fetch,
}) {
    if (code.length > DRAFT_MAX)
        throw new Error(
            `the draft is ${code.length} characters; the site keeps at most ${DRAFT_MAX}. Share large modules from the host (live.shared)`
        );
    const response = await fetch(`${site}/api/_v2/gameLive`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
            type: "method",
            method: "push",
            params: [{ game, code }],
        }),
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
            ? `${site} did not accept the login: run \`oncyber login\` with ONCYBER_BASE_URL=${site}, or set ONCYBER_SESSION_TOKEN`
            : `${site} refused the draft: ${why}`
    );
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
            `live: no login for ${site}; sending without one (oncyber login, or ONCYBER_SESSION_TOKEN)`
        );
    const send = async (code) => {
        const started = Date.now();
        try {
            const { version } = await pushDraft({
                site,
                token,
                game: id,
                code,
            });
            console.log(
                `live: draft ${version} of ${id} sent (${Math.round(
                    code.length / 1024
                )} kB, ${Date.now() - started} ms)`
            );
        } catch (error) {
            console.error(`live: ${error.message}`);
            if (argv.includes("--once")) process.exitCode = 1;
        }
    };
    if (argv.includes("--once")) {
        await send(await bundleDraft(id));
        return;
    }
    let sending = Promise.resolve();
    await bundleDraft(id, {
        onBundle: (code) => {
            sending = sending.then(() => send(code));
        },
        onError: (error) =>
            console.error(`live: the build failed: ${error.message}`),
    });
    console.log(
        [
            "",
            `live: pushing drafts of ${id} to ${site} as you save`,
            `      open ${site}/games/${id}?live signed in as the same account`,
            "",
        ].join("\n")
    );
}
