#!/usr/bin/env node
/**
 * Splits a room into what the streamed room prototype (?texstream) loads:
 * room.gltf + room.bin with the geometry and materials, and one KTX2 file
 * per texture, named by the hash of its content, with its full mip chain.
 * The page reads each texture smallest mip first with range requests.
 *
 *   node scripts/prepareStreamedRoom.mjs --src <room.glb or URL> \
 *        --out ../../frontend/public/ktx-stream/void [--max 4096] \
 *        [--uastc "floor|ceil|wall"] [--all-uastc] [--all-etc1s]
 *
 * Colour textures use ETC1S at full quality, except those whose texture,
 * image or material name matches --uastc (large, smooth baked surfaces,
 * where ETC1S shows colour patches): those and normal maps use UASTC with
 * RDO and Zstandard. A texture already in KTX2 is kept as it is.
 *
 * Writes nothing outside --out and uploads nothing.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { listTextureSlots } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import sharp from "sharp";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const BASISU = join(here, "..", "node_modules", ".bin", "basisu");
const LINEAR_SLOTS =
    /normal|metallicRoughness|occlusion|clearcoatRoughness|transmission|thickness/i;

function options(argv) {
    const out = {
        max: 4096,
        uastc: "floor|ceil|wall",
        allUastc: false,
        allEtc1s: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--src") out.src = argv[++i];
        else if (arg === "--out") out.out = argv[++i];
        else if (arg === "--max") out.max = Number(argv[++i]);
        else if (arg === "--uastc") out.uastc = argv[++i];
        else if (arg === "--all-uastc") out.allUastc = true;
        else if (arg === "--all-etc1s") out.allEtc1s = true;
        else throw new Error(`Unknown option ${arg}`);
    }
    if (!out.src || !out.out) throw new Error("--src and --out are required");
    return out;
}

async function source(src) {
    if (/^https?:\/\//.test(src)) {
        const response = await fetch(src);
        if (!response.ok) throw new Error(`${src}: ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
    }
    return new Uint8Array(await readFile(src));
}

async function limited(items, jobs, work) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(jobs, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                results[i] = await work(items[i], i);
            }
        })
    );
    return results;
}

const kb = (bytes) => `${Math.round(bytes / 1024)} KB`;

async function main() {
    const opts = options(process.argv.slice(2));
    const outDir = resolve(opts.out);
    await mkdir(outDir, { recursive: true });
    const io = new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
            "draco3d.decoder": await draco3d.createDecoderModule(),
            "draco3d.encoder": await draco3d.createEncoderModule(),
        });
    const input = await source(opts.src);
    const doc = await io.readBinary(input);
    const basisu = doc.createExtension(KHRTextureBasisu).setRequired(true);
    const uastcNames = new RegExp(opts.uastc, "i");
    const work = await mkdtemp(join(tmpdir(), "streamed-room-"));
    const textures = doc.getRoot().listTextures();
    const materialNames = (texture) =>
        texture
            .listParents()
            .filter((parent) => parent.propertyType === "Material")
            .map((material) => material.getName());
    const report = await limited(
        textures,
        Math.max(1, Math.floor(cpus().length / 2)),
        async (texture, index) => {
            const slots = listTextureSlots(texture);
            const names = [
                texture.getName(),
                texture.getURI(),
                ...materialNames(texture),
            ].join(" ");
            let bytes = texture.getImage();
            let mode = "kept";
            let size = texture.getSize() || [0, 0];
            if (texture.getMimeType() !== "image/ktx2") {
                const linear =
                    slots.length > 0 &&
                    slots.every((s) => LINEAR_SLOTS.test(s));
                const uastc =
                    !opts.allEtc1s &&
                    (opts.allUastc ||
                        slots.some((s) => /normal/i.test(s)) ||
                        uastcNames.test(names));
                mode = uastc ? "uastc" : "etc1s";
                const png = join(work, `${index}.png`);
                const ktx2 = join(work, `${index}.ktx2`);
                const image = sharp(Buffer.from(bytes));
                const meta = await image.metadata();
                const scale = Math.min(
                    1,
                    opts.max / Math.max(meta.width, meta.height)
                );
                size = [
                    Math.round(meta.width * scale),
                    Math.round(meta.height * scale),
                ];
                await image.resize(size[0], size[1]).png().toFile(png);
                const params = ["-ktx2", "-mipmap"];
                if (linear) params.push("-linear");
                if (uastc)
                    params.push(
                        "-uastc",
                        "-uastc_level",
                        "2",
                        "-uastc_rdo_l",
                        "4",
                        "-ktx2_zstandard_level",
                        "18"
                    );
                else params.push("-q", "255", "-comp_level", "2");
                params.push("-file", png, "-output_file", ktx2);
                await run(BASISU, params, {
                    cwd: work,
                    maxBuffer: 64 * 1024 * 1024,
                });
                bytes = new Uint8Array(await readFile(ktx2));
            }
            const hash = createHash("sha256")
                .update(bytes)
                .digest("hex")
                .slice(0, 16);
            const name = `${hash}.ktx2`;
            await writeFile(join(outDir, name), bytes);
            texture.setImage(bytes).setMimeType("image/ktx2").setURI(name);
            return {
                texture: texture.getName() || `#${index}`,
                slots: slots.join(","),
                size: size.join("x"),
                mode,
                bytes: bytes.length,
                file: name,
            };
        }
    );
    void basisu;
    await io.write(join(outDir, "room.gltf"), doc);
    await rm(work, { recursive: true, force: true });
    const geometry =
        (await readFile(join(outDir, "room.gltf"))).length +
        (await readFile(join(outDir, "room.bin")).catch(() => Buffer.alloc(0)))
            .length;
    const textureBytes = report.reduce((sum, row) => sum + row.bytes, 0);
    console.table(report.map((row) => ({ ...row, bytes: kb(row.bytes) })));
    console.log(
        `source ${kb(input.length)}; geometry ${kb(geometry)}; ` +
            `${report.length} textures ${kb(
                textureBytes
            )}; written to ${outDir}`
    );
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
