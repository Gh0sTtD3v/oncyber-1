import { resolve } from "node:path";
import { defineConfig } from "vite";

// The lifecycle runtime and the UI kit are TypeScript source in
// games/runtime and games/kits; the figure is the site's own
// (frontend/features/procedural-avatar/figure), drawn with this game's
// three.js. Built straight into the frontend's static folder for game
// builds: /games/face-lab frames it.
const runtime = resolve("../runtime/src");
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
            {
                find: /^@oncyber\/figure$/,
                replacement: resolve(
                    "../../frontend/features/procedural-avatar/figure/index.ts"
                ),
            },
            {
                find: /^@oncyber\/game-runtime\/keys-browser$/,
                replacement: `${runtime}/keysBrowser.ts`,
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
                find: /^@oncyber\/game-ui\/(.*)$/,
                replacement: `${resolve("../kits/ui")}/$1`,
            },
            {
                find: /^@oncyber\/game-ui$/,
                replacement: resolve("../kits/ui/src/index.ts"),
            },
        ],
        // The figure's files sit outside this folder: their imports of
        // three.js and the VRM loader resolve to this game's copies.
        dedupe: ["three", "@pixiv/three-vrm"],
    },
    server: { fs: { allow: ["..", "../../frontend"] } },
    build: {
        outDir: "../../frontend/public/game-builds/face-lab",
        emptyOutDir: true,
        assetsInlineLimit: 0,
        chunkSizeWarningLimit: 1600,
    },
});
