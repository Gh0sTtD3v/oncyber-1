// The build makes a game's models light: KTX2 textures, meshopt meshes,
// the same file names. Needs this package's own dependencies (npm ci).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    copyFileSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import {
    ALL_EXTENSIONS,
    KHRMaterialsClearcoat,
} from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { PNG } from "pngjs";
import {
    describe,
    imageSize,
    lightModels,
    optimizeModels,
} from "../lib/models.mjs";

function png(size, seed, height = size) {
    const image = new PNG({ width: size, height });
    const colour = seed === 3 ? [128, 128, 255, 255] : [seed * 16, 64, 96, 255];
    image.data.fill(Buffer.from(colour));
    return PNG.sync.write(image);
}

/** A cube-ish model with a colour texture and a normal map. */
async function model(
    path,
    { colour = png(256, 7), normal = png(128, 3), mixed } = {}
) {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const positions = new Float32Array(3 * 300).map((_, i) => Math.sin(i));
    const uvs = new Float32Array(2 * 300).map((_, i) => (i % 7) / 7);
    const normals = new Float32Array(3 * 300)
        .fill(0)
        .map((_, i) => (i % 3 === 1 ? 1 : 0));
    const prim = doc
        .createPrimitive()
        .setAttribute(
            "POSITION",
            doc
                .createAccessor()
                .setType("VEC3")
                .setArray(positions)
                .setBuffer(buffer)
        )
        .setAttribute(
            "NORMAL",
            doc
                .createAccessor()
                .setType("VEC3")
                .setArray(normals)
                .setBuffer(buffer)
        )
        .setAttribute(
            "TEXCOORD_0",
            doc.createAccessor().setType("VEC2").setArray(uvs).setBuffer(buffer)
        )
        .setMaterial(
            doc
                .createMaterial("stone")
                .setBaseColorTexture(
                    doc
                        .createTexture("colour")
                        .setImage(colour)
                        .setMimeType("image/png")
                )
                .setNormalTexture(
                    doc
                        .createTexture("normal")
                        .setImage(normal)
                        .setMimeType("image/png")
                )
        );
    prim.getMaterial()
        .getBaseColorTextureInfo()
        .setWrapS(33071)
        .setWrapT(33648)
        .setMinFilter(9729)
        .setMagFilter(9728);
    if (mixed) {
        const material = prim.getMaterial();
        material.setOcclusionTexture(material.getBaseColorTexture());
    }
    doc.createScene().addChild(
        doc.createNode("thing").setMesh(doc.createMesh().addPrimitive(prim))
    );
    writeFileSync(path, await new NodeIO().writeBinary(doc));
}

test("a build's models get KTX2 textures and compressed meshes, under the same name", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    mkdirSync(join(dist, "models"));
    const file = join(dist, "models", "thing.glb");
    await model(file);
    const lines = [];
    const [result] = await optimizeModels(dist, {
        log: (line) => lines.push(line),
    });
    assert.equal(result.path, "models/thing.glb");
    assert.equal(result.textures, 2);
    assert.equal(result.meshes, true);
    assert.match(
        lines[0],
        /^models: models\/thing\.glb .* -> .* \(2 textures to KTX2, meshes compressed\)$/
    );

    const json = glbJson(readFileSync(file));
    assert.deepEqual(
        json.extensionsRequired.sort(),
        ["EXT_meshopt_compression", "KHR_mesh_quantization"].sort()
    );
    assert.ok(json.extensionsUsed.includes("KHR_texture_basisu"));
    const bytes = readFileSync(file);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    const original = { colour: png(256, 7), normal: png(128, 3) };
    for (const texture of json.textures) {
        const fallback = json.images[texture.source];
        const compressed =
            json.images[texture.extensions.KHR_texture_basisu.source];
        assert.equal(fallback.mimeType, "image/png");
        assert.deepEqual(imageBytes(bytes, fallback), original[fallback.name]);
        assert.equal(compressed.mimeType, "image/ktx2");
        assert.equal(ktx2Format(imageBytes(bytes, compressed)).model, "UASTC");
    }
    const back = await readBack(file);
    const stone = back.getRoot().listMaterials()[0];
    assert.equal(stone.getName(), "stone");
    const info = stone.getBaseColorTextureInfo();
    assert.deepEqual(
        [
            info.getWrapS(),
            info.getWrapT(),
            info.getMinFilter(),
            info.getMagFilter(),
        ],
        [33071, 33648, 9729, 9728]
    );
    assert.equal(stone.getBaseColorTexture().getMimeType(), "image/ktx2");

    // A second build leaves it as it is.
    const before = readFileSync(file);
    const [again] = await optimizeModels(dist, { log: () => {} });
    assert.match(again.skipped, /already/);
    assert.deepEqual(readFileSync(file), before);
});

test("a build with no model does not load the tools", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    writeFileSync(join(dist, "index.html"), "<!doctype html>");
    assert.deepEqual(await optimizeModels(dist, { log: assert.fail }), []);
});

test("image sizes are read without decoding", () => {
    assert.deepEqual(imageSize(png(64, 1)), { width: 64, height: 64 });
});

test("a model left alone says why", () => {
    assert.equal(
        describe({ path: "a.glb", skipped: "already light" }),
        "models: a.glb kept as it is (already light)"
    );
});

/** Read a built model back, with the meshopt decoder. */
async function readBack(file) {
    await MeshoptDecoder.ready;
    return new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({ "meshopt.decoder": MeshoptDecoder })
        .read(file);
}

/** The colour model and transfer function in a KTX2 file's descriptor. */
function ktx2Format(bytes) {
    const b = Buffer.from(bytes);
    const dfd = b.readUInt32LE(48);
    return {
        model: { 163: "ETC1S", 166: "UASTC" }[b[dfd + 12]] ?? b[dfd + 12],
        transfer: { 1: "linear", 2: "sRGB" }[b[dfd + 14]] ?? b[dfd + 14],
        width: b.readUInt32LE(20),
        height: b.readUInt32LE(24),
        levels: b.readUInt32LE(40),
    };
}

/** A small triangle list with the given attributes added. */
function primitive(doc, buffer, extra = {}) {
    const n = 30;
    const accessor = (type, array) =>
        doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute(
        "POSITION",
        accessor(
            "VEC3",
            new Float32Array(3 * n).map((_, i) => Math.sin(i))
        )
    );
    for (const [name, [type, array]] of Object.entries(extra))
        prim.setAttribute(name, accessor(type, array));
    return prim;
}

test("a .gltf is kept as it is, with a warning", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "scene.gltf");
    const gltf = JSON.stringify({ asset: { version: "2.0" } });
    writeFileSync(file, gltf);
    const lines = [];
    const [result] = await optimizeModels(dist, {
        log: (line) => lines.push(line),
    });
    assert.equal(result.skipped, "export .glb to have it made light");
    assert.deepEqual(lines, [
        "models: warning scene.gltf kept as it is (export .glb to have it made light)",
    ]);
    assert.equal(readFileSync(file, "utf8"), gltf);
});

function modelWithExtension(extension) {
    const json = {
        asset: { version: "2.0" },
        extensionsUsed: [extension],
        nodes: [{ name: "thing", extensions: { [extension]: {} } }],
    };
    let text = JSON.stringify(json);
    text += " ".repeat((4 - (text.length % 4)) % 4);
    const header = Buffer.alloc(20);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(20 + text.length, 8);
    header.writeUInt32LE(text.length, 12);
    header.writeUInt32LE(0x4e4f534a, 16);
    return Buffer.concat([header, Buffer.from(text)]);
}

test("unknown optional extensions are retained without rewriting the GLB", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "extended.glb");
    const input = modelWithExtension("VENDOR_special_material");
    writeFileSync(file, input);
    const [result] = await optimizeModels(dist, { log: () => {} });
    assert.match(
        result.skipped,
        /unsupported extension VENDOR_special_material/
    );
    assert.deepEqual(readFileSync(file), input);
});

test("a Draco-compressed model fails the build, saying to export without Draco", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    writeFileSync(
        join(dist, "squashed.glb"),
        modelWithExtension("KHR_draco_mesh_compression")
    );
    await assert.rejects(optimizeModels(dist, { log: () => {} }), (error) => {
        assert.match(error.message, /squashed\.glb is Draco-compressed/);
        assert.match(error.message, /without Draco/);
        assert.doesNotMatch(error.message, /models: false/);
        return true;
    });
});

test("empty nodes, every attribute and named materials survive the build", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "level.glb");
    const doc = new Document();
    const buffer = doc.createBuffer();
    const n = 30;
    const mesh = (material) =>
        doc.createMesh().addPrimitive(
            primitive(doc, buffer, {
                TEXCOORD_0: ["VEC2", new Float32Array(2 * n).fill(0.5)],
                TEXCOORD_1: ["VEC2", new Float32Array(2 * n).fill(0.25)],
                COLOR_0: ["VEC4", new Float32Array(4 * n).fill(1)],
            }).setMaterial(material)
        );
    const scene = doc.createScene();
    scene.addChild(doc.createNode("spawn").setTranslation([1, 0, 2]));
    scene.addChild(doc.createNode("goal"));
    scene.addChild(
        doc.createNode("left").setMesh(mesh(doc.createMaterial("door")))
    );
    scene.addChild(
        doc.createNode("right").setMesh(mesh(doc.createMaterial("wall")))
    );
    writeFileSync(file, await new NodeIO().writeBinary(doc));

    const [result] = await optimizeModels(dist, { log: () => {} });
    assert.equal(result.meshes, true);
    const back = (await readBack(file)).getRoot();
    const nodes = back.listNodes().map((node) => node.getName());
    assert.ok(nodes.includes("spawn") && nodes.includes("goal"));
    assert.deepEqual(
        back
            .listMaterials()
            .map((material) => material.getName())
            .sort(),
        ["door", "wall"]
    );
    for (const prim of back.listMeshes().flatMap((m) => m.listPrimitives()))
        assert.deepEqual(prim.listSemantics().sort(), [
            "COLOR_0",
            "POSITION",
            "TEXCOORD_0",
            "TEXCOORD_1",
        ]);
});

test("map alternatives preserve sRGB, linear data, mipmaps and dimensions", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "maps.glb");
    const doc = new Document();
    const buffer = doc.createBuffer();
    // AO and emissive have identical source bytes but require different
    // transfer functions. Keep both uses even during mesh deduplication.
    const seeds = { normal: 3, glow: 4, ao: 4 };
    const texture = (name, size, height) =>
        doc
            .createTexture(name)
            .setImage(png(size, seeds[name] ?? name.length, height))
            .setMimeType("image/png");
    const clearcoat = doc
        .createExtension(KHRMaterialsClearcoat)
        .createClearcoat()
        .setClearcoatFactor(1)
        .setClearcoatRoughnessTexture(texture("coatRough", 16));
    const material = doc
        .createMaterial("metal")
        .setBaseColorTexture(texture("colour", 32, 16))
        .setEmissiveTexture(texture("glow", 16))
        .setNormalTexture(texture("normal", 16))
        .setMetallicRoughnessTexture(texture("metalRough", 16))
        .setOcclusionTexture(texture("ao", 16))
        .setExtension("KHR_materials_clearcoat", clearcoat);
    doc.createScene().addChild(
        doc.createNode("thing").setMesh(
            doc.createMesh().addPrimitive(
                primitive(doc, buffer, {
                    TEXCOORD_0: [
                        "VEC2",
                        new Float32Array(60).map((_, i) => (i % 5) / 5),
                    ],
                }).setMaterial(material)
            )
        )
    );
    writeFileSync(
        file,
        await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc)
    );

    const [result] = await optimizeModels(dist, { log: () => {} });
    assert.equal(result.textures, 6);
    const bytes = readFileSync(file);
    const formats = Object.fromEntries(
        glbJson(bytes)
            .images.filter((image) => image.mimeType === "image/ktx2")
            .map((image) => [image.name, ktx2Format(imageBytes(bytes, image))])
    );
    for (const name of ["colour", "glow"]) {
        assert.equal(formats[name].model, "UASTC", name);
        assert.equal(formats[name].transfer, "sRGB", name);
    }
    for (const name of ["normal", "metalRough", "ao", "coatRough"]) {
        assert.equal(formats[name].model, "UASTC", name);
        assert.equal(formats[name].transfer, "linear", name);
    }
    assert.equal(formats.colour.width, 32);
    assert.equal(formats.colour.height, 16);
    assert.equal(formats.colour.levels, 6);
});

test("one rejected map keeps all textures and the original mesh byte-identical", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "unsafe.glb");
    const noise = new PNG({ width: 32, height: 32 });
    let state = 55;
    for (let i = 0; i < noise.data.length; i++) {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        noise.data[i] = state >>> 24;
    }
    for (const options of [
        { colour: png(30, 7, 18) },
        { mixed: true },
        { normal: PNG.sync.write(noise) },
    ]) {
        await model(file, options);
        const input = readFileSync(file);
        const [result] = await optimizeModels(dist, { log: () => {} });
        assert.ok(result.warn && result.skipped);
        if (options.mixed) assert.match(result.skipped, /mixed texture usage/);
        if (options.normal) assert.match(result.skipped, /normal/);
        assert.equal(result.textures, 0);
        assert.equal(result.meshes, false);
        assert.deepEqual(readFileSync(file), input);
    }
});

test("a Vite build caches GLB maps outside dist and leaves source files and links untouched", async () => {
    const root = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const dist = join(root, "dist");
    mkdirSync(dist);
    const source = join(root, "source.glb");
    const file = join(dist, "asset.glb");
    await model(source);
    const original = readFileSync(source);
    copyFileSync(source, file);
    linkSync(source, join(dist, "hardlink.glb"));
    symlinkSync(source, join(dist, "symlink.glb"));
    const plugin = lightModels();
    plugin.configResolved({ root, build: { outDir: "dist" } });
    await plugin.closeBundle();
    assert.deepEqual(readFileSync(source), original);
    const firstBuild = readFileSync(file);
    assert.notDeepEqual(firstBuild, original);
    copyFileSync(source, file);
    const [again] = await optimizeModels(dist, {
        cacheDir: join(root, ".oncyber", "ktx2"),
        log: () => {},
    });
    assert.equal(again.cached, 2);
    assert.deepEqual(readFileSync(file), firstBuild);
    assert.deepEqual(readFileSync(source), original);
});

// Simulate an existing KTX2-only asset by dropping the unused PNG
// alternatives left on the document after reading with the extension.
function removeFallbacks(document) {
    const textures = document.getRoot().listTextures();
    for (const texture of textures) {
        if (texture.getMimeType() === "image/png") texture.dispose();
    }
}

test("a model with KTX2 textures still gets its meshes compressed", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "half.glb");
    await model(file);
    // Make only the textures light: build once, then undo the meshes.
    await optimizeModels(dist, { log: () => {} });
    const document = await readBack(file);
    removeFallbacks(document);
    document
        .getRoot()
        .listExtensionsUsed()
        .filter((e) => e.extensionName === "EXT_meshopt_compression")
        .forEach((e) => e.dispose());
    writeFileSync(
        file,
        await new NodeIO()
            .registerExtensions(ALL_EXTENSIONS)
            .writeBinary(document)
    );
    assert.ok(
        !glbJson(readFileSync(file)).extensionsUsed.includes(
            "EXT_meshopt_compression"
        )
    );

    const [result] = await optimizeModels(dist, { log: () => {} });
    assert.equal(result.skipped, undefined);
    assert.equal(result.textures, 0);
    assert.equal(result.meshes, true);
    assert.ok(
        glbJson(readFileSync(file)).extensionsUsed.includes(
            "EXT_meshopt_compression"
        )
    );
});

test("a model with meshopt meshes still gets its PNG textures to KTX2", async () => {
    const dist = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const file = join(dist, "half.glb");
    await model(file);
    await optimizeModels(dist, { log: () => {} });
    // Put a PNG back, keeping the meshopt meshes.
    const document = await readBack(file);
    removeFallbacks(document);
    const texture = document.getRoot().listTextures()[0];
    texture.setImage(png(64, 5)).setMimeType("image/png");
    await MeshoptEncoder.ready;
    writeFileSync(
        file,
        await new NodeIO()
            .registerExtensions(ALL_EXTENSIONS)
            .registerDependencies({ "meshopt.encoder": MeshoptEncoder })
            .writeBinary(document)
    );
    const [result] = await optimizeModels(dist, { log: () => {} });
    assert.equal(result.skipped, undefined);
    assert.equal(result.textures, 1);
    assert.equal(result.meshes, false);
    const json = glbJson(readFileSync(file));
    assert.ok(json.extensionsUsed.includes("EXT_meshopt_compression"));
    assert.equal(
        json.images.filter((i) => i.mimeType === "image/ktx2").length,
        2
    );
    assert.equal(
        json.images.filter((i) => i.mimeType === "image/png").length,
        1
    );
    const back = (await readBack(file)).getRoot();
    assert.equal(
        back
            .listMeshes()[0]
            .listPrimitives()[0]
            .getAttribute("POSITION")
            .getCount(),
        300
    );
});

test("the plugin rejects source and symlink destinations and ignores write:false", async () => {
    const root = mkdtempSync(join(tmpdir(), "oncyber-models-"));
    const original = join(root, "assets");
    mkdirSync(original);
    symlinkSync(original, join(root, "build"), "dir");
    for (const outDir of [".", "assets", "build", "../dist"]) {
        const plugin = lightModels();
        plugin.configResolved({ root, build: { outDir } });
        await assert.rejects(plugin.closeBundle(), /refusing to rewrite/);
    }
    const dry = lightModels();
    dry.configResolved({ root, build: { outDir: ".", write: false } });
    await dry.closeBundle();
});

test("the plugin resolves an absolute outDir as it is", () => {
    const plugin = lightModels();
    const outDir = join(tmpdir(), "elsewhere", "dist");
    // Nothing is built: closeBundle on a missing folder would throw, so
    // only the resolution is checked, through the error it gives.
    plugin.configResolved({
        root: join(tmpdir(), "elsewhere"),
        build: { outDir },
    });
    return assert.rejects(plugin.closeBundle(), (error) => {
        assert.ok(String(error.message).includes(`'${outDir}'`), error.message);
        return true;
    });
});

function glbJson(bytes) {
    const length = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + length).toString("utf8"));
}

function imageBytes(bytes, image) {
    const view = glbJson(bytes).bufferViews[image.bufferView];
    const start = 28 + bytes.readUInt32LE(12) + (view.byteOffset ?? 0);
    return bytes.subarray(start, start + view.byteLength);
}
