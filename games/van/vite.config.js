import { resolve } from "node:path";
import { defineConfig } from "vite";

// The lifecycle runtime and the kits are TypeScript source in games/runtime
// and games/kits; the game bundles what it imports. Built straight into the
// frontend's static folder for game builds: /games/van frames it.
const runtime = resolve("../runtime/src");
const avatarKit = resolve("../kits/avatar");
export default defineConfig({
    base: "./",
    // The van draws with WebGPU (top-level await in three/webgpu's setup).
    resolve: {
        alias: [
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
                find: /^@oncyber\/kit-look\/webgpu$/,
                replacement: resolve("../kits/look/src/webgpu.ts"),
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
    server: {
        fs: { allow: ["..", "../../frontend/features"] },
        // The site frames this server for live edits
        // (/games/van?live=14760, development only). The frame is sandboxed,
        // so its requests come from the opaque origin "null".
        cors: true,
    },
    optimizeDeps: { esbuildOptions: { target: "es2022" } },
    build: {
        outDir: "../../frontend/public/game-builds/van",
        emptyOutDir: true,
        assetsInlineLimit: 0,
        chunkSizeWarningLimit: 2400,
        target: "es2022",
    },
});
