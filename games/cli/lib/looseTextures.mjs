// Only an explicit texture import opts in. No global asset rewriting or
// extension-based discovery of UI, posters, canvases or dynamically used URLs.
import { readFileSync } from "node:fs";
import { basename, extname, relative } from "node:path";
import { bakeTexture, cacheFolder, writeReport } from "./textureBake.mjs";

const formats = new Map([
    [".png", "image/png"],
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".webp", "image/webp"],
]);

export function looseTextures(enabled = true) {
    let root, bake, report;
    return {
        name: "oncyber:textures",
        enforce: "pre",
        configResolved(config) {
            root = config.root;
            bake = enabled && config.command === "build";
        },
        buildStart() {
            report = new Map();
        },
        async load(id) {
            const match = /^([^?\0]+)\?texture=(art|color|normal|data)$/.exec(
                id
            );
            if (!match) return;
            const [, file, usage] = match;
            const src = JSON.stringify(file + "?url");
            const module = (variant = "") =>
                `import src from ${src};export default {src,usage:${JSON.stringify(
                    usage
                )}${variant}};`;
            if (!bake) return module();
            const name = relative(root, file).split("\\").join("/");
            this.addWatchFile(file);
            const ext = extname(file);
            const mime = formats.get(ext.toLowerCase());
            const result = mime
                ? await bakeTexture({
                      bytes: readFileSync(file),
                      mime,
                      usage,
                      flipY: true,
                      root,
                      cacheDir: cacheFolder(root),
                  })
                : { reason: "unsupported source format" };
            const { encoded, ...details } = result;
            report.set(name + "?" + usage, { name, usage, ...details });
            if (!encoded) {
                this.warn(`${name} (${usage}) kept original: ${result.reason}`);
                return module();
            }
            const stem = basename(file, ext).replace(/[^a-z0-9_-]/gi, "_");
            const ref = this.emitFile({
                type: "asset",
                name: stem + ".ktx2",
                source: encoded,
            });
            return module(
                `,ktx2:import.meta.ROLLUP_FILE_URL_${ref},width:${result.width},height:${result.height}`
            );
        },
        writeBundle() {
            if (!report.size) return;
            // Diagnostics and cache state never enter the version or release.
            writeReport(
                root,
                "texture-report.json",
                [...report.keys()].sort().map((key) => report.get(key))
            );
        },
    };
}
