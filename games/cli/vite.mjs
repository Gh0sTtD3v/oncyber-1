// The Vite settings of an Oncyber game:
//
//   // vite.config.js
//   import { oncyberGame } from "oncyber/vite";
//   export default oncyberGame();
//
// It maps every name the SDK's packages export (@oncyber/game-runtime/*,
// @oncyber/avatar-kit, @oncyber/kit-locomotion, @oncyber/kit-physics,
// @oncyber/kit-look, @oncyber/game-ui, @oncyber/figure) to the source this
// package carries, which the game bundles, and builds to ./dist with
// relative URLs so the build runs from any release address. Pass your own
// Vite settings to add to these: oncyberGame({ plugins: [...] }).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SDK } from "./lib/paths.mjs";

const runtime = `${SDK}/games/runtime/src`;
const kits = `${SDK}/games/kits`;
// The procedural figure the site's avatars are made with.
const figure = `${SDK}/frontend/features/procedural-avatar/figure`;

/**
 * The SDK's packages: each one's import name and its folder. The names a
 * package exports come from its own package.json, so a kit that gains an
 * export is importable from a game with no change here.
 */
export const SDK_PACKAGES = [
    ["@oncyber/game-runtime", "games/runtime"],
    ["@oncyber/avatar-kit", "games/kits/avatar"],
    ["@oncyber/kit-locomotion", "games/kits/locomotion"],
    ["@oncyber/kit-physics", "games/kits/physics"],
    ["@oncyber/kit-look", "games/kits/look"],
    ["@oncyber/game-ui", "games/kits/ui"],
];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Every `exports` entry of one package, as exact aliases. */
function exportAliases(name, folder) {
    const manifest = join(SDK, folder, "package.json");
    if (!existsSync(manifest)) return [];
    const { exports = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    return Object.entries(exports)
        .filter(([, target]) => typeof target === "string")
        .map(([path, target]) => ({
            find: new RegExp(`^${escape(name + path.slice(1))}$`),
            replacement: join(SDK, folder, target),
        }));
}

/** The SDK's import names, as Vite aliases. */
export const sdkAliases = () => [
    ...SDK_PACKAGES.flatMap(([name, folder]) => exportAliases(name, folder)),
    // A runtime module not (yet) in its exports: the file of that name.
    {
        find: /^@oncyber\/game-runtime\/(.+)$/,
        replacement: `${runtime}/$1.ts`,
    },
    // The UI kit's stylesheets and fonts, by path.
    { find: /^@oncyber\/game-ui\/(.*)$/, replacement: `${kits}/ui/$1` },
    {
        find: /^@oncyber\/avatar-kit\/motion\/(.*)$/,
        replacement: `${kits}/avatar/motion/$1`,
    },
    { find: /^@oncyber\/figure$/, replacement: `${figure}/index.ts` },
];

const plain = (value) =>
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype;

/** `extra` over `base`: objects merge, lists join, anything else replaces. */
function merge(base, extra) {
    const merged = { ...base };
    for (const [key, value] of Object.entries(extra ?? {})) {
        const before = merged[key];
        merged[key] =
            Array.isArray(before) && Array.isArray(value)
                ? [...before, ...value]
                : plain(before) && plain(value)
                ? merge(before, value)
                : value;
    }
    return merged;
}

/** A game's Vite config. `extra` is added to it. */
export function oncyberGame(extra = {}) {
    const { alias, ...resolveExtra } = extra.resolve ?? {};
    // The game's own aliases first, in either of Vite's two forms.
    const own = Array.isArray(alias)
        ? alias
        : Object.entries(alias ?? {}).map(([find, replacement]) => ({
              find,
              replacement,
          }));
    return merge(
        {
            // Relative URLs: a release is loaded from an address of its own.
            base: "./",
            resolve: {
                alias: [...own, ...sdkAliases()],
                // The kits import three from the game's own node_modules.
                dedupe: ["three", "@pixiv/three-vrm"],
            },
            server: {
                fs: { allow: [process.cwd(), SDK] },
                // A game's page frames its dev server sandboxed, with an
                // opaque origin (`/games/<id>?dev=<port>`,
                // docs/games/live-dev.md): its module requests say
                // `Origin: null`. Only that may read across origins.
                cors: { origin: "null" },
            },
            // The SDK is source the game bundles, not a dependency to
            // pre-bundle: an installed package sits under node_modules,
            // where the dev server would otherwise take it for one.
            optimizeDeps: {
                exclude: [
                    "@oncyber/game-runtime",
                    "@oncyber/avatar-kit",
                    "@oncyber/kit-locomotion",
                    "@oncyber/kit-physics",
                    "@oncyber/kit-look",
                    "@oncyber/game-ui",
                    "@oncyber/figure",
                    // Finds its wasm beside its own modules, which the dev
                    // server's pre-bundle would move away from it.
                    "tumble.js",
                ],
            },
            build: {
                outDir: "dist",
                emptyOutDir: true,
                assetsInlineLimit: 0,
                chunkSizeWarningLimit: 1400,
            },
        },
        { ...extra, resolve: resolveExtra }
    );
}

export default oncyberGame;
