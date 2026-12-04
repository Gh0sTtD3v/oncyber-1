import { resolve } from "node:path";
import { defineConfig } from "vite";

// The lifecycle runtime and the kits are TypeScript source in games/runtime
// and games/kits; the game bundles what it imports. Built straight into the
// frontend's static folder for game builds: /games/party-plaza frames it.
const runtime = resolve("../runtime/src");
const avatarKit = resolve("../kits/avatar");
export default defineConfig({
    base: "./",
    resolve: {
        alias: [
            // One three.js: the WebGPU build carries the whole core, so the
            // addons (GLTFLoader) that import "three" share it.
            {
                find: /^three$/,
                replacement: resolve(
                    "node_modules/three/build/three.webgpu.js"
                ),
            },
            // The look kit: Oncyber's toon look (games/kits/look).
            {
                find: /^@oncyber\/kit-look\/webgpu$/,
                replacement: resolve("../kits/look/src/webgpu.ts"),
            },
            {
                find: /^@oncyber\/kit-look\/three$/,
                replacement: resolve("../kits/look/src/three.ts"),
            },
            {
                find: /^@oncyber\/kit-look$/,
                replacement: resolve("../kits/look/src/index.ts"),
            },
            {
                find: /^@oncyber\/game-runtime\/keys-browser$/,
                replacement: `${runtime}/keysBrowser.ts`,
            },
            {
                find: /^@oncyber\/game-runtime\/device-controls$/,
                replacement: `${runtime}/deviceControls.ts`,
            },
            {
                find: /^@oncyber\/game-runtime\/device-check$/,
                replacement: `${runtime}/deviceCheck.ts`,
            },
            {
                find: /^@oncyber\/game-runtime\/(.+)$/,
                replacement: `${runtime}/$1.ts`,
            },
            {
                find: /^@oncyber\/game-runtime$/,
                replacement: `${runtime}/index.ts`,
            },
            {
                find: /^@oncyber\/kit-locomotion$/,
                replacement: resolve("../kits/locomotion/src/index.ts"),
            },
            {
                find: /^@oncyber\/game-ui\/(.*)$/,
                replacement: `${resolve("../kits/ui")}/$1`,
            },
            {
                find: /^@oncyber\/game-ui$/,
                replacement: resolve("../kits/ui/src/index.ts"),
            },
            {
                find: /^@oncyber\/avatar-kit\/page$/,
                replacement: `${avatarKit}/src/page.ts`,
            },
            {
                find: /^@oncyber\/avatar-kit\/motion\/(.*)$/,
                replacement: `${avatarKit}/motion/$1`,
            },
            {
                find: /^@oncyber\/avatar-kit$/,
                replacement: `${avatarKit}/src/index.ts`,
            },
        ],
        dedupe: ["three", "@pixiv/three-vrm"],
    },
    server: { fs: { allow: [".."] } },
    // tumble.js loads its wasm by URL; the pre-bundle would lose it.
    optimizeDeps: { exclude: ["tumble.js"] },
    build: {
        outDir: "../../frontend/public/game-builds/party-plaza",
        emptyOutDir: true,
        assetsInlineLimit: 0,
        chunkSizeWarningLimit: 2400,
        // WebGPU: top-level await in three/webgpu's setup.
        target: "es2022",
    },
});
