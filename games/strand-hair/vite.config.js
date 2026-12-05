// The SDK's names (@oncyber/game-runtime/*, the kits) and the build to
// ./dist come from the oncyber package. The figure and its strand hair are
// the site's own (frontend/features/procedural-avatar/figure), drawn with
// this game's three.js: the WebGPU build, which carries the whole core.
import { resolve } from "node:path";
import { oncyberGame } from "oncyber/vite";

const figure = resolve("../../frontend/features/procedural-avatar/figure");

export default oncyberGame({
    resolve: {
        alias: [
            {
                find: /^three$/,
                replacement: resolve(
                    "node_modules/three/build/three.webgpu.js"
                ),
            },
            { find: /^@oncyber\/figure$/, replacement: `${figure}/index.ts` },
            {
                find: /^@oncyber\/strands$/,
                replacement: `${figure}/strands/index.ts`,
            },
        ],
        // The figure's files sit outside this folder: their imports of
        // three.js and the VRM loader resolve to this game's copies.
        dedupe: ["three", "@pixiv/three-vrm"],
    },
    server: { fs: { allow: ["..", "../../frontend"] } },
    build: { chunkSizeWarningLimit: 1600 },
});
