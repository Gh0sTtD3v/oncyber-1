import { resolve } from "node:path";
import { defineConfig } from "vite";

// The IK lab: a test course for the avatar kit's feet, hands, look and
// traversal, on the physics kit. `npm run lab` from games/kits/avatar.
const kits = resolve(__dirname, "../..");
const repo = resolve(kits, "../..");
export default defineConfig({
    root: __dirname,
    // The repository's sample avatars (frontend/public/models).
    publicDir: resolve(repo, "frontend/public/models"),
    resolve: {
        alias: [
            {
                find: /^@oncyber\/avatar-kit\/motion\/(.*)$/,
                replacement: `${kits}/avatar/motion/$1`,
            },
            {
                find: /^@oncyber\/avatar-kit$/,
                replacement: `${kits}/avatar/src/index.ts`,
            },
            {
                find: /^@oncyber\/kit-look\/webgpu$/,
                replacement: `${kits}/look/src/webgpu.ts`,
            },
            {
                find: /^@oncyber\/kit-physics$/,
                replacement: `${kits}/physics/src/index.ts`,
            },
            {
                find: /^@oncyber\/kit-locomotion$/,
                replacement: `${kits}/locomotion/src/index.ts`,
            },
        ],
        dedupe: ["three", "@pixiv/three-vrm"],
    },
    plugins: [
        {
            // The figure avatar asks for its files where the site serves
            // them (/models/...); here the models folder is the root.
            name: "models-prefix",
            configureServer(server) {
                server.middlewares.use((req, _res, next) => {
                    if (req.url?.startsWith("/models/"))
                        req.url = req.url.slice("/models".length);
                    next();
                });
            },
        },
    ],
    server: {
        host: "127.0.0.1",
        port: 14800,
        fs: { allow: [repo] },
    },
    optimizeDeps: { exclude: ["tumble.js"] },
});
