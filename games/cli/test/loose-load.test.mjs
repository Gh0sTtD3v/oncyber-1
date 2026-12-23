import test from "node:test";
import assert from "node:assert/strict";
import { createTexturePolicy } from "../../kits/models/src/loose.js";

// Substitute deterministic decoders and GPU capabilities only. No WebGL,
// Three installation, fetch, Image, DOM or worker is needed for these tests.
const constants = {
    SRGBColorSpace: "srgb",
    LinearSRGBColorSpace: "srgb-linear",
    NoColorSpace: "",
    RGBA_ASTC_4x4_Format: 1,
    RGBA_BPTC_Format: 2,
    RGB_ETC2_Format: 3,
    RGBA_ETC2_EAC_Format: 4,
    RGBA_S3TC_DXT1_Format: 5,
    RGBA_S3TC_DXT5_Format: 6,
};
const descriptor = {
    src: "wall.png",
    ktx2: "wall.ktx2",
    usage: "art",
    width: 8,
    height: 4,
};
function variant(overrides) {
    return {
        isCompressedTexture: true,
        format: constants.RGBA_ASTC_4x4_Format,
        colorSpace: "srgb",
        flipY: false,
        premultiplyAlpha: false,
        image: { width: 8, height: 4 },
        mipmaps: [
            [8, 4, 32],
            [4, 2, 16],
            [2, 1, 16],
            [1, 1, 16],
        ].map(([width, height, n]) => ({
            width,
            height,
            data: new Uint8Array(n),
        })),
        disposals: 0,
        dispose() {
            this.disposals++;
        },
        ...overrides,
    };
}
function setup(decode, options = {}) {
    const requests = [];
    const original = { flipY: true, generateMipmaps: true };
    const controller = new AbortController();
    const { loadTexture: load, basisuFallback } = createTexturePolicy({
        constants,
        workers: true,
        signal: controller.signal,
        renderer: {
            extensions: {
                has: (ext) => ext === "WEBGL_compressed_texture_astc",
            },
        },
        ktx2: {
            loadAsync(url) {
                requests.push(url);
                return decode();
            },
        },
        images: {
            async loadAsync(url) {
                requests.push(url);
                return original;
            },
        },
        ...options,
    });
    return { load, requests, original, controller, basisuFallback };
}

test("a validated variant resolves once with the correct orientation, sampling profile and mip chain", async () => {
    for (const usage of ["color", "art", "normal", "data"]) {
        const color = usage === "color" || usage === "art";
        const texture = variant({ colorSpace: color ? "srgb" : "srgb-linear" });
        const { load, requests } = setup(async () => texture);
        assert.equal(await load({ ...descriptor, usage }), texture);
        assert.equal(texture.colorSpace, color ? "srgb" : "");
        assert.equal(texture.flipY, false);
        assert.equal(texture.premultiplyAlpha, false);
        assert.equal(texture.mipmaps.length, 4);
        assert.equal(texture.disposals, 0);
        assert.deepEqual(requests, ["wall.ktx2"]);
    }
});

test("no optional request for missing metadata, workers, or usable compressed sRGB", async () => {
    const dxtOnly = {
        extensions: {
            has: (ext) => ext.startsWith("WEBGL_compressed_texture_s3tc"),
        },
    };
    const etcOnly = {
        extensions: { has: (ext) => ext === "WEBGL_compressed_texture_etc" },
    };
    for (const [fields, options] of [
        [{ ktx2: undefined }],
        [{ width: undefined }],
        [{ height: 0 }],
        [{}, { workers: false }],
        [{}, { renderer: dxtOnly }],
        [{}, { renderer: etcOnly }],
        [{}, { renderer: null }],
    ]) {
        const { load, original, requests } = setup(null, options);
        assert.equal(await load({ ...descriptor, ...fields }), original);
        assert.deepEqual(original, {
            flipY: true,
            generateMipmaps: true,
            colorSpace: "srgb",
        });
        assert.deepEqual(requests, ["wall.png"]);
    }
});

test("bad dimensions, profiles, block sizes, alpha, mip chains and unsupported formats are discarded", async () => {
    for (const fields of [
        { image: { width: 4, height: 8 } },
        { format: undefined },
        { format: -1 },
        { format: constants.RGBA_BPTC_Format },
        { isCompressedTexture: false },
        { flipY: true },
        { premultiplyAlpha: true },
        { colorSpace: "" },
        { mipmaps: [] },
        {
            mipmaps: variant().mipmaps.map((m) => ({
                ...m,
                data: new Uint8Array(1),
            })),
        },
    ]) {
        const bad = variant(fields);
        const { load, original, requests } = setup(async () => bad);
        assert.equal(await load(descriptor), original);
        assert.equal(bad.disposals, 1);
        assert.deepEqual(requests, ["wall.ktx2", "wall.png"]);
    }
});

test("decode errors fall back to original linear data and original failures propagate", async () => {
    for (const decode of [
        () => {
            throw Error("CSP");
        },
        async () => {
            throw Error("bad KTX");
        },
        async () => null,
    ]) {
        const { load, original } = setup(decode);
        assert.equal(await load({ ...descriptor, usage: "data" }), original);
        assert.equal(original.colorSpace, "");
    }
    const { load } = setup(async () => null, {
        images: {
            async loadAsync() {
                throw Error("missing png");
            },
        },
    });
    await assert.rejects(load(descriptor), /missing png/);
});

test("late worker completion after timeout cannot replace or leak over the original", async () => {
    let finish;
    const { load, original, requests } = setup(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
        { timeoutMs: 1 }
    );
    assert.equal(await load(descriptor), original);
    const late = variant();
    finish(late);
    await Promise.resolve();
    assert.equal(late.disposals, 1);
    assert.deepEqual(requests, ["wall.ktx2", "wall.png"]);
});

test("disposal cancels outstanding work without starting another request", async () => {
    let finish;
    const { load, controller, requests } = setup(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            })
    );
    const pending = load(descriptor);
    controller.abort();
    await assert.rejects(pending, /disposed/);
    await assert.rejects(load(descriptor), /disposed/);
    const late = variant();
    finish(late);
    await Promise.resolve();
    assert.equal(late.disposals, 1);
    assert.deepEqual(requests, ["wall.ktx2"]);
});

function glb(decode, { required = false, fallback = true, ...options } = {}) {
    const { basisuFallback } = setup(null, options);
    const extensions = { KHR_texture_basisu: { source: 1 } };
    const calls = [];
    const parser = {
        options: { ktx2Loader: "shared" },
        json: {
            textures: [
                fallback ? { source: 0, extensions } : { extensions },
                { source: 0 },
                { source: 0, extensions: { EXT_texture_webp: { source: 2 } } },
            ],
            extensionsRequired: required ? ["KHR_texture_basisu"] : [],
        },
        loadTextureImage(...args) {
            calls.push(args);
            return decode();
        },
        async loadTexture(index) {
            calls.push(["core", index]);
            return "original";
        },
    };
    const plugin = basisuFallback(parser);
    assert.equal(plugin.name, "KHR_texture_basisu");
    return { plugin, calls };
}

test("optional GLB Basis uses the shared transcoder and retries the original through the parser on null or error", async () => {
    for (const decode of [
        async () => null,
        async () => {
            throw Error("decode error");
        },
        async () => variant({ format: 0 }),
    ]) {
        const { plugin, calls } = glb(decode);
        assert.equal(await plugin.loadTexture(0), "original");
        assert.deepEqual(calls, [
            [0, 1, "shared"],
            ["core", 0],
        ]);
    }
    const { plugin, calls } = glb(null, { workers: false });
    assert.equal(await plugin.loadTexture(0), "original");
    assert.deepEqual(calls, [["core", 0]]);
});

test("optional GLB Basis keeps valid parser textures, does not intercept ordinary GLBs or WebP", async () => {
    const valid = variant();
    const { plugin, calls } = glb(async () => valid);
    assert.equal(plugin.loadTexture(1), null);
    assert.equal(plugin.loadTexture(2), null);
    assert.equal(await plugin.loadTexture(0), valid);
    assert.deepEqual(calls, [[0, 1, "shared"]]);
});

test("required Basis or GLBs without originals retain existing parser behavior", async () => {
    for (const fields of [{ required: true }, { fallback: false }]) {
        const { plugin, calls } = glb(async () => null, fields);
        assert.equal(await plugin.loadTexture(0), null);
        assert.deepEqual(calls, [[0, 1, "shared"]]);
    }
});

test("BC7-capable devices accept complete BPTC mips", async () => {
    const texture = variant({ format: constants.RGBA_BPTC_Format });
    const { load } = setup(async () => texture, {
        renderer: {
            extensions: {
                has: (ext) => ext === "EXT_texture_compression_bptc",
            },
        },
    });
    assert.equal(await load(descriptor), texture);
});
