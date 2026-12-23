import { test } from "node:test";
import assert from "node:assert/strict";
import {
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
    symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";
import { bakeTexture, cacheFolder, writeReport } from "../lib/textureBake.mjs";
import { build } from "vite";
import { oncyberGame } from "../vite.mjs";

function fixture(t) {
    const dir = mkdtempSync(join(tmpdir(), "texture-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}
function pixels(value, width = 32, height = 32) {
    const img = new PNG({ width, height });
    for (let i = 0; i < width * height; i++) img.data.set(value(i), i * 4);
    return img;
}
const flat = (grey, alpha = 255) =>
    PNG.sync.write(pixels(() => [grey, grey, grey, alpha]));
const request = { mime: "image/png", usage: "color", flipY: true };
const encode = (bytes, extra) => bakeTexture({ ...request, bytes, ...extra });

test("all mips of native-size sRGB, alpha and linear images are decoded", async () => {
    for (const usage of ["art", "data", "normal", "color"]) {
        const image = flat(128, 128);
        const copy = Buffer.from(image);
        const result = await encode(image, { usage });
        assert.ok(result.encoded, result.reason);
        assert.deepEqual(image, copy);
        assert.equal(result.metrics.length, 6);
        assert.ok(result.metrics.every((m) => m.max === 0 && m.alpha === 0));
        const ktx = result.encoded;
        assert.equal(
            ktx[ktx.readUInt32LE(48) + 14],
            ["color", "art"].includes(usage) ? 2 : 1
        );
    }
    const bytes = jpeg.encode(
        pixels(() => [160, 160, 160, 255]),
        96
    ).data;
    const result = await encode(bytes, { mime: "image/jpeg" });
    assert.equal(result.width, 32, result.reason);
    const wide = PNG.sync.write(pixels(() => [88, 120, 140, 255], 20, 8));
    assert.equal((await encode(wide)).metrics.length, 5);
});

test("native resolution, role, orientation and bytes key the cache; corrupted entries are rebuilt", async (t) => {
    const cacheDir = fixture(t);
    const first = await encode(flat(120), { cacheDir });
    const again = await encode(flat(120), { cacheDir });
    assert.equal(first.cached, false);
    assert.equal(again.cached, true);
    assert.deepEqual(again.encoded, first.encoded);
    const changed = await encode(flat(121), { cacheDir });
    const role = await encode(flat(120), { cacheDir, usage: "art" });
    const flip = await encode(flat(120), { cacheDir, flipY: false });
    assert.equal(new Set([first.key, changed.key, role.key, flip.key]).size, 4);
    assert.equal(readdirSync(cacheDir).length, 4);
    writeFileSync(join(cacheDir, first.key + ".bin"), Buffer.from("broken"));
    const fixed = await encode(flat(120), { cacheDir });
    assert.equal(fixed.cached, false);
    assert.deepEqual(fixed.encoded, first.encoded);
    const ramp = PNG.sync.write(
        pixels((i) => {
            const c = Math.floor(100 + (10 * (i >> 5)) / 31);
            return [c, c, c, 255];
        })
    );
    const a = await encode(ramp),
        b = await encode(ramp, { flipY: false });
    assert.ok(a.encoded && b.encoded);
    assert.notDeepEqual(a.encoded, b.encoded);
});

test("a sharp boundary that passes the base level fails at a lower mip; warm cache cannot bypass it", async (t) => {
    const cacheDir = fixture(t);
    for (const cutout of [false, true]) {
        const edge = PNG.sync.write(
            pixels(
                (i) =>
                    i >= 128
                        ? [230, 230, 230, 255]
                        : [12, 12, 12, cutout ? 0 : 255],
                16,
                16
            )
        );
        for (const cached of [false, true]) {
            const result = await encode(edge, { cacheDir });
            assert.equal(result.cached, cached);
            assert.equal(result.encoded, undefined);
            assert.match(result.reason, /visual check failed at mip 1/);
            if (cutout) assert.match(result.reason, /alpha peak [1-9]/);
        }
    }
});

test("no unsafe formats, resizing, animated PNGs, ambiguous roles or linked reports", async (t) => {
    const root = fixture(t),
        target = fixture(t);
    symlinkSync(target, join(root, ".oncyber"));
    assert.equal(cacheFolder(root), undefined);
    writeReport(root, "texture-report.json", []);
    assert.deepEqual(readdirSync(target), []);
    const png = flat(80);
    const animation = Buffer.concat([
        png.subarray(0, 33),
        Buffer.from("000000006163544c00000000", "hex"),
        png.subarray(33),
    ]);
    for (const result of [
        await encode(png, { usage: "ui" }),
        await encode(animation),
        await encode(png, { mime: "image/svg+xml" }),
        await encode(Buffer.alloc(15)),
        await encode(PNG.sync.write(pixels(() => [1, 2, 3, 4], 15))),
    ]) {
        assert.ok(result.reason);
        assert.equal(result.encoded, undefined);
    }
});

test("Vite keeps unmarked UI, drawing code, unsupported imports and rejected textures on their source path", async (t) => {
    const root = fixture(t);
    writeFileSync(
        join(root, "index.html"),
        '<script type="module" src="./main.js"></script>'
    );
    writeFileSync(
        join(root, "main.js"),
        `
        import image from './avatar.png';
        import source from './bad.png?texture=art';
        import data from './sky.svg?texture=color';
        import ok from './wall.png?texture=color';
        console.log(image,source,data,ok,document.createElement('canvas'));
    `
    );
    writeFileSync(join(root, "avatar.png"), flat(111));
    writeFileSync(
        join(root, "bad.png"),
        PNG.sync.write(pixels((i) => [i % 256, (i * 79) % 256, 5, 255]))
    );
    writeFileSync(join(root, "sky.svg"), "<svg/>");
    writeFileSync(join(root, "wall.png"), flat(222));
    for (const textures of [true, false]) {
        await build({
            ...oncyberGame({ textures }),
            root,
            envFile: false,
            configFile: false,
            logLevel: "silent",
        });
        const dir = join(root, "dist/assets");
        const assets = readdirSync(dir);
        const variants = assets.filter((name) => name.endsWith(".ktx2"));
        assert.equal(variants.length, textures ? 1 : 0);
        if (textures) {
            assert.match(variants[0], /^wall-/);
            const report = JSON.parse(
                readFileSync(join(root, ".oncyber/texture-report.json"))
            );
            assert.equal(report.length, 3);
            assert.equal(report.filter((x) => x.reason).length, 2);
        }
        for (const file of ["avatar.png", "sky.svg", "bad.png", "wall.png"]) {
            const path = assets.find(
                (name) =>
                    name.startsWith(file.split(".")[0] + "-") &&
                    !name.endsWith(".ktx2")
            );
            assert.deepEqual(
                readFileSync(join(dir, path)),
                readFileSync(join(root, file))
            );
        }
    }
});
