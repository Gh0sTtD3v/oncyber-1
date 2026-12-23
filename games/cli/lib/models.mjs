// A game's models, made light for visitors as the game is built.
//
// Only build outputs are rewritten. Keep the entire original GLB if
// any image, transfer function or extension cannot be safely preserved.
// Eligible PNG/JPEG maps share the loose-texture encoder and cache. GLB
// coordinates already follow glTF's convention, so never flip the images.
// Models with eligible meshes still get meshopt compression. Keep named
// materials, empty marker nodes and custom attributes.
//
// A .gltf is left as it is, with a warning: rewriting it would split it
// into sidecar files the game does not list. A Draco-compressed model
// fails the build: the game's frame cannot run a Draco decoder.
//
// Loading the result needs the KTX2 and meshopt decoders: the models kit
// (@oncyber/kit-models) sets both up. What a model already has (KTX2
// textures, meshopt meshes) is left alone, so building twice changes
// nothing.
//
// The tools are this package's own dependencies, loaded only when a build
// has a model.
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { bakeTexture, cacheFolder, writeReport } from "./textureBake.mjs";

/** Files this step looks at: .glb is rewritten, .gltf gets a warning. */
export const MODEL_FILE = /\.(glb|gltf)$/i;

/**
 * Explicit slot allowlists. Unknown uses keep the original model.
 */
const COLOUR_SLOTS =
    /^(baseColor|emissive|sheenColor|specularColor|diffuse|diffuseTransmissionColor|specularGlossiness)Texture$/i;

/** The slots that hold directions. */
const NORMAL_SLOTS = /^(clearcoat)?normalTexture$/i;
const DATA_SLOTS =
    /^(anisotropy|clearcoat|clearcoatRoughness|diffuseTransmission|iridescence|iridescenceThickness|metallicRoughness|occlusion|sheenRoughness|specular|thickness|transmission)Texture$/i;

/** A path as the build's lines show it, with `/` on every system. */
const shown = (path) => path.split(sep).join("/");

/** Thrown for a model the build refuses: its message is the whole story. */
class ModelRefused extends Error {}

/** Textures larger than this on a side are worth a warning. */
export const LARGE_TEXTURE = 4096;

/** Every model file under `folder`, as absolute paths. */
export function findModels(folder) {
    const found = [];
    const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (entry.isFile() && MODEL_FILE.test(entry.name))
                found.push(path);
        }
    };
    if (lstatSync(folder).isDirectory()) walk(folder);
    return found.sort();
}

async function tools() {
    const [core, extensions, functions, meshopt] = await Promise.all([
        import("@gltf-transform/core"),
        import("@gltf-transform/extensions"),
        import("@gltf-transform/functions"),
        import("meshoptimizer"),
    ]);
    await meshopt.MeshoptEncoder.ready;
    await meshopt.MeshoptDecoder.ready;
    return { core, extensions, functions, meshopt };
}

/** The pixel size of a PNG or JPEG, without decoding it. */
export function imageSize(bytes) {
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50)
        return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    // JPEG: walk the segments to the first frame header.
    let at = 2;
    while (at + 9 < b.length) {
        if (b[at] !== 0xff) break;
        const marker = b[at + 1];
        const length = b.readUInt16BE(at + 2);
        if (
            marker >= 0xc0 &&
            marker <= 0xcf &&
            ![0xc4, 0xc8, 0xcc].includes(marker)
        )
            return {
                width: b.readUInt16BE(at + 7),
                height: b.readUInt16BE(at + 5),
            };
        at += 2 + length;
    }
    return null;
}

/** The slots a texture is used in (baseColorTexture, normalTexture, ...). */
function slotsOf(texture, root) {
    return texture
        .getGraph()
        .listParentEdges(texture)
        .filter((edge) => edge.getParent() !== root)
        .map((edge) => edge.getName());
}

function glbJson(bytes) {
    const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = view.readUInt32LE(12);
    return JSON.parse(view.toString("utf8", 20, 20 + length));
}

// glTF Transform ignores unknown optional extensions on read. Deciding
// after that point could silently discard an image source or material.
function incompatible(json, extensions) {
    const supported = new Set(
        extensions.ALL_EXTENSIONS.map((ext) => ext.EXTENSION_NAME)
    );
    for (const list of [json.extensionsUsed, json.extensionsRequired]) {
        for (const ext of list ?? []) {
            if (!supported.has(ext)) return `unsupported extension ${ext}`;
        }
    }
    if (json.buffers?.some((b) => b.uri) || json.images?.some((i) => i.uri))
        return "external or URI resources";
    const formats = ["image/png", "image/jpeg", "image/ktx2"];
    if (json.images?.some((i) => !formats.includes(i.mimeType)))
        return "unsupported image type";
    return null;
}

// glTF Transform's KHR_texture_basisu writer replaces texture.source.
// Add optional alternatives after serialization instead. Keep the exact
// PNG/JPEG, original sampler and UV transforms, even for non-kit loaders.
// GLB v2 has a 12-byte header and an 8-byte header per aligned chunk.
function withAlternatives(output, json, candidates) {
    const bytes = Buffer.from(
        output.buffer,
        output.byteOffset,
        output.byteLength
    );
    const binStart = 20 + bytes.readUInt32LE(12) + 8;
    if (bytes.readUInt32LE(binStart - 4) !== 0x004e4942) return null;
    const bin = bytes.subarray(binStart);
    const chunks = [bin];
    let offset = bin.length;
    for (const [index, { image, encoded }] of candidates) {
        // Refuse to attach alternatives if serialization reordered images.
        const original = json.images[index];
        const view = json.bufferViews[original.bufferView];
        if (!view || (view.buffer ?? 0) !== 0) return null;
        const start = view.byteOffset ?? 0;
        if (!bin.subarray(start, start + view.byteLength).equals(image))
            return null;
        const refs = json.textures?.filter((t) => t.source === index);
        if (!refs?.length) return null;
        const bufferView = json.bufferViews.length;
        json.bufferViews.push({
            buffer: 0,
            byteOffset: offset,
            byteLength: encoded.length,
        });
        const source = json.images.length;
        json.images.push({
            bufferView,
            mimeType: "image/ktx2",
            name: original.name,
        });
        for (const ref of refs) {
            ref.extensions ??= {};
            ref.extensions.KHR_texture_basisu = { source };
        }
        const padding = Buffer.alloc((4 - (encoded.length % 4)) % 4);
        chunks.push(encoded, padding);
        offset += encoded.length + padding.length;
    }
    json.buffers[0].byteLength = offset;
    json.extensionsUsed ??= [];
    if (!json.extensionsUsed.includes("KHR_texture_basisu"))
        json.extensionsUsed.push("KHR_texture_basisu");
    const text = Buffer.from(JSON.stringify(json));
    const pad = Buffer.alloc((4 - (text.length % 4)) % 4, 0x20);
    const header = Buffer.from(bytes.subarray(0, 20));
    const binHeader = Buffer.alloc(8);
    header.writeUInt32LE(28 + text.length + pad.length + offset, 8);
    header.writeUInt32LE(text.length + pad.length, 12);
    binHeader.writeUInt32LE(offset, 0);
    binHeader.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([header, text, pad, binHeader, ...chunks]);
}

/**
 * Rewrite one model file in place.
 *
 * @returns {Promise<{ path: string, before: number, after: number,
 *   textures: number, meshes: boolean, skipped?: string, warn?: boolean,
 *   warnings: string[] }>}
 */
export async function optimizeModel(path, t, { root = "", cacheDir } = {}) {
    const name = shown(relative(root, path) || path);
    const file = lstatSync(path);
    const before = file.size;
    const kept = (skipped, warn = false) => ({
        path: name,
        before,
        after: before,
        textures: 0,
        meshes: false,
        skipped,
        warn,
        warnings: [],
    });
    // Rewriting a .gltf splits it into .gltf, .bin and one file per
    // texture, named by slot: files the game does not list, which two
    // models in one folder would overwrite.
    if (!/\.glb$/i.test(path))
        return kept("export .glb to have it made light", true);
    if (!file.isFile() || file.nlink !== 1) return kept("linked file", true);
    const input = readFileSync(path);
    const source = glbJson(input);
    const draco = "KHR_draco_mesh_compression";
    if (
        source.extensionsUsed?.includes(draco) ||
        source.extensionsRequired?.includes(draco)
    )
        throw new ModelRefused(
            `models: ${name} is Draco-compressed, which a game cannot load (its frame cannot run a Draco decoder). ` +
                "Export it again without Draco compression: the build compresses its meshes with meshopt."
        );

    if (
        source.extensionsRequired?.includes("KHR_texture_basisu") &&
        source.images?.some((image) => image.mimeType !== "image/ktx2")
    )
        return kept("required KTX2 mixed with other sources", true);
    if (
        source.textures?.some(
            (tex) => tex.source != null && tex.extensions?.KHR_texture_basisu
        )
    )
        return kept("already has KTX2 with an alternate image source");
    const { core, extensions, functions } = t;
    const reason = incompatible(source, extensions);
    if (reason) return kept(reason, true);
    const io = new core.NodeIO()
        .setLogger(new core.Logger(core.Logger.Verbosity.ERROR))
        .registerExtensions(extensions.ALL_EXTENSIONS)
        .registerDependencies({
            "meshopt.encoder": t.meshopt.MeshoptEncoder,
            "meshopt.decoder": t.meshopt.MeshoptDecoder,
        });
    const document = await io.readBinary(input);
    // Its notes on each step are not the creator's business.
    document.setLogger(new core.Logger(core.Logger.Verbosity.ERROR));
    const root_ = document.getRoot();
    const used = root_
        .listExtensionsUsed()
        .map((extension) => extension.extensionName);
    const warnings = [];
    const isImage = (texture) => texture.getMimeType() !== "image/ktx2";
    // What is already done is left alone: meshopt meshes stay as they
    // are, KTX2 textures too. Only what is left is made light.
    const meshesDone =
        used.includes("EXT_meshopt_compression") ||
        root_.listMeshes().length === 0;
    const texturesLeft = root_.listTextures().some(isImage);
    if (
        (used.includes("EXT_meshopt_compression") ||
            used.includes("KHR_texture_basisu")) &&
        meshesDone &&
        !texturesLeft
    )
        return kept("already light");

    // Classify before any mesh optimization. A single source may be
    // referenced from multiple materials with incompatible colour spaces.
    const candidates = new Map();
    let cached = 0;
    for (const [index, texture] of root_.listTextures().entries()) {
        if (!isImage(texture)) continue;
        const image = texture.getImage();
        const label = texture.getName() || `texture ${index + 1}`;
        if (!image) return kept(`${label}: missing image`, true);
        const slots = slotsOf(texture, root_);
        const uses = new Set(
            slots.map((slot) => {
                if (COLOUR_SLOTS.test(slot)) return "color";
                if (NORMAL_SLOTS.test(slot)) return "normal";
                if (DATA_SLOTS.test(slot)) return "data";
                return null;
            })
        );
        if (!uses.size || uses.has(null))
            return kept(`${label}: unknown usage`, true);
        if (uses.size > 1) return kept(`${label}: mixed texture usage`, true);
        const size = imageSize(image);
        if (size && Math.max(size.width, size.height) > LARGE_TEXTURE)
            warnings.push(
                `${name}: ${label} is ${size.width} x ${size.height}; ${LARGE_TEXTURE} on a side is plenty, and phones may refuse more`
            );
        const result = await bakeTexture({
            bytes: image,
            mime: texture.getMimeType(),
            usage: uses.values().next().value,
            flipY: false,
            cacheDir,
        });
        if (!result.encoded) return kept(`${label}: ${result.reason}`, true);
        candidates.set(index, { image, encoded: result.encoded });
        if (result.cached) cached++;
    }

    const meshes = !meshesDone;
    if (meshes) {
        await document.transform(
            // Identical pixels are not necessarily interchangeable uses.
            functions.dedup({
                propertyTypes: [
                    core.PropertyType.ACCESSOR,
                    core.PropertyType.MESH,
                ],
            }),
            functions.prune({
                keepLeaves: true,
                keepAttributes: true,
                keepSolidTextures: true,
                keepExtras: true,
            }),
            functions.weld(),
            functions.reorder({ encoder: t.meshopt.MeshoptEncoder }),
            functions.quantize()
        );
        document
            .createExtension(extensions.EXTMeshoptCompression)
            .setRequired(true)
            .setEncoderOptions({
                method: extensions.EXTMeshoptCompression.EncoderMethod.FILTER,
            });
    }

    let output = await io.writeBinary(document);
    const built = glbJson(output);
    for (const list of ["extensionsUsed", "extensionsRequired"]) {
        if (source[list]?.some((ext) => !built[list]?.includes(ext)))
            return kept("extension would be lost", true);
    }
    const lostMaterial = source.materials?.some(
        (mat, i) => mat.name && mat.name !== built.materials?.[i]?.name
    );
    if (lostMaterial) return kept("named material would be lost", true);
    if ((built.images?.length ?? 0) !== (source.images?.length ?? 0))
        return kept("image would be lost", true);
    if (candidates.size) {
        output = withAlternatives(output, built, candidates);
        if (!output) return kept("original image references changed", true);
    }
    writeFileSync(path, output);
    return {
        path: name,
        before,
        after: output.byteLength,
        cached,
        textures: candidates.size,
        meshes,
        warnings,
    };
}

const mb = (bytes) =>
    bytes >= 1 << 20
        ? `${(bytes / (1 << 20)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** One line for a rewritten model. */
export function describe(result) {
    if (result.skipped)
        return `models: ${result.warn ? "warning " : ""}${
            result.path
        } kept as it is (${result.skipped})`;
    const parts = [];
    if (result.textures)
        parts.push(
            `${result.textures} texture${
                result.textures === 1 ? "" : "s"
            } to KTX2`
        );
    if (result.meshes) parts.push("meshes compressed");
    return `models: ${result.path} ${mb(result.before)} -> ${mb(result.after)}${
        parts.length ? ` (${parts.join(", ")})` : ""
    }`;
}

/**
 * Rewrite every model in a build folder. Prints a line for each.
 * @param {string} folder the build (dist/)
 * @param {{ log?: (line: string) => void, cacheDir?: string }} [options]
 */
export async function optimizeModels(
    folder,
    { log = console.log, cacheDir } = {}
) {
    const files = findModels(folder);
    if (!files.length) return [];
    // A build with only .gltf files has nothing to rewrite.
    const t = files.some((path) => /\.glb$/i.test(path)) ? await tools() : null;
    const results = [];
    for (const path of files) {
        try {
            const result = await optimizeModel(path, t, {
                root: folder,
                cacheDir,
            });
            results.push(result);
            log(describe(result));
            for (const warning of result.warnings)
                log(`models: warning ${warning}`);
        } catch (error) {
            if (error instanceof ModelRefused) throw error;
            throw new Error(
                `models: ${shown(
                    relative(folder, path)
                )} could not be made light: ${error.message}. ` +
                    "Open it in a glTF viewer; if it loads there, build with oncyberGame({ models: false }) and say so in your BRIEF.md."
            );
        }
    }
    return results;
}

/**
 * The Vite plugin: after a build, the models in it are made light.
 * `oncyberGame({ models: false })` turns it off.
 */
export function lightModels() {
    let outDir;
    let root;
    let publicDir;
    const linked = (dir) =>
        lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink();
    return {
        name: "oncyber:models",
        apply: "build",
        configResolved(config) {
            root = resolve(config.root);
            publicDir = config.publicDir
                ? resolve(root, config.publicDir)
                : null;
            outDir =
                config.build.write === false
                    ? null
                    : resolve(root, config.build.outDir);
        },
        async closeBundle() {
            if (!outDir) return;
            // Never walk the project or a directory reached through a link.
            const allowed = [join(root, "dist"), join(root, "build")];
            if (
                !allowed.includes(outDir) ||
                linked(root) ||
                linked(outDir) ||
                publicDir === outDir ||
                publicDir?.startsWith(outDir + sep)
            )
                throw new Error(
                    `models: refusing to rewrite '${outDir}'. Use a separate dist/ or build/ inside the project, or models: false.`
                );
            const results = await optimizeModels(outDir, {
                cacheDir: cacheFolder(root),
            });
            if (results.length)
                writeReport(root, "model-textures.json", results);
        },
    };
}
