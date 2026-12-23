// Offline, in-process and serialized. No resizing, generated source files,
// downloads or GPU. A failure anywhere leaves the caller's original intact.
import { createHash, randomUUID } from "node:crypto";
import {
    lstatSync,
    mkdirSync,
    readFileSync,
    renameSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { sdk } from "./paths.mjs";

const digest = (...parts) => {
    const hash = createHash("sha256");
    for (const part of parts) hash.update(part);
    return hash.digest("hex");
};
// Bump when preprocessing or the reference filter changes. Each encode
// also includes the actual encoder settings and the decoded RGBA digest.
const policy = "uastc-3-v1";
const limits = { color: [3, 1], art: [0, 0], normal: [0, 0], data: [0, 0] };
const maxPixels = 4096 * 4096;
function size(width, height) {
    if (!width || !height || width % 4 || height % 4)
        throw Error("dimensions must be whole 4x4 blocks");
    if (width > 4096 || height > 4096 || width * height > maxPixels)
        throw Error("image exceeds the 4096 native-size limit");
}

async function decode(bytes, mime, root) {
    if (mime === "image/png") {
        if (
            bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
            bytes[24] !== 8
        )
            throw Error("expected 8-bit PNG");
        size(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
        for (
            let p = 8;
            p + 12 <= bytes.length;
            p += 12 + bytes.readUInt32BE(p)
        ) {
            const chunk = bytes.toString("ascii", p + 4, p + 8);
            if (
                ["acTL", "iCCP", "eXIf", "cICP", "cHRM"].includes(chunk) ||
                (chunk === "gAMA" && bytes.readUInt32BE(p + 8) !== 45455)
            )
                throw Error("unsupported PNG metadata " + chunk);
        }
        const { PNG } = await import("pngjs");
        const { width, height, data } = PNG.sync.read(bytes);
        return { width, height, data, decoder: "pngjs@7" };
    }
    if (mime === "image/jpeg") {
        if (bytes.readUInt16BE(0) !== 0xffd8) throw Error("invalid JPEG");
        let frame = false;
        for (
            let p = 2;
            p + 10 < bytes.length;
            p += 2 + bytes.readUInt16BE(p + 2)
        ) {
            const marker = bytes.readUInt16BE(p);
            if (marker === 0xffda) break;
            if ([0xffe1, 0xffe2, 0xffee].includes(marker))
                throw Error("JPEG with profile, EXIF or Adobe metadata");
            if ([0xffc0, 0xffc2].includes(marker)) {
                if (
                    frame ||
                    bytes[p + 4] !== 8 ||
                    ![1, 3].includes(bytes[p + 9])
                )
                    throw Error("unsupported JPEG frame");
                size(bytes.readUInt16BE(p + 7), bytes.readUInt16BE(p + 5));
                frame = true;
            }
        }
        if (!frame) throw Error("unsupported JPEG encoding");
        const { default: jpeg } = await import("jpeg-js");
        const { width, height, data } = jpeg.decode(bytes, {
            useTArray: true,
            maxResolutionInMP: 17,
            maxMemoryUsageInMB: 256,
        });
        return { width, height, data, decoder: "jpeg-js@0.4.4" };
    }
    if (mime !== "image/webp") throw Error("unsupported source format");
    // Use the project's existing optional WebP decoder only.
    let sharp;
    try {
        sharp = createRequire(resolve(root, "package.json"))("sharp");
    } catch {
        throw Error("no local sharp decoder for WebP");
    }
    const input = sharp(bytes, {
        limitInputPixels: maxPixels,
        failOn: "warning",
    });
    const meta = await input.metadata();
    if (
        meta.format !== "webp" ||
        meta.hasProfile ||
        meta.exif ||
        meta.pages > 1 ||
        meta.depth !== "uchar" ||
        (bytes.toString("ascii", 12, 16) === "VP8X" && bytes[20] & 2)
    )
        throw Error("unsupported, animated or profiled WebP");
    size(meta.width, meta.height);
    const data = await input.ensureAlpha().raw().toBuffer();
    return {
        width: meta.width,
        height: meta.height,
        data,
        decoder: sharp.versions,
    };
}

let ready;
async function decoder() {
    if (!ready)
        ready = (async () => {
            const dir = sdk("games/kits/models/transcoder");
            const context = vm.createContext(
                { WebAssembly, console, TextDecoder, setTimeout },
                { codeGeneration: { strings: false, wasm: true } }
            );
            const script = readFileSync(
                join(dir, "basis_transcoder.js"),
                "utf8"
            );
            const wasmBinary = readFileSync(join(dir, "basis_transcoder.wasm"));
            vm.runInContext(script + "\n;globalThis.BASIS=BASIS;", context);
            const basis = await context.BASIS({ wasmBinary });
            basis.initializeBasis();
            return { basis, hash: digest(script, wasmBinary) };
        })();
    return ready;
}

const linear = Float64Array.from({ length: 256 }, (_, i) =>
    i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4
);
const gamma = (v) =>
    255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

// Reference minification, in linear light for sRGB. Never compare a mip
// to the encoder's own previous output. Odd reductions use bilinear sampling at texel centers.
function smaller({ data, width, height }, srgb) {
    const w = Math.max(1, width >> 1),
        h = Math.max(1, height >> 1);
    const out = new Uint8Array(w * h * 4);
    const dx = width > 1 ? 4 : 0,
        dy = height > 1 ? width * 4 : 0;
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            for (let c = 0; c < 4; c++) {
                const u = width === 1 ? 0 : ((x + 0.5) * width) / w - 0.5;
                const v = height === 1 ? 0 : ((y + 0.5) * height) / h - 0.5;
                const i = (Math.floor(v) * width + Math.floor(u)) * 4 + c;
                const fx = u - Math.floor(u),
                    fy = v - Math.floor(v);
                const a = data[i],
                    b = data[i + dx],
                    d = data[i + dy],
                    e = data[i + dx + dy];
                out[(y * w + x) * 4 + c] = Math.round(
                    srgb && c < 3
                        ? gamma(
                              (linear[a] * (1 - fx) + linear[b] * fx) *
                                  (1 - fy) +
                                  (linear[d] * (1 - fx) + linear[e] * fx) * fy
                          )
                        : (a * (1 - fx) + b * fx) * (1 - fy) +
                              (d * (1 - fx) + e * fx) * fy
                );
            }
        }
    return { data: out, width: w, height: h };
}

function verify(basis, encoded, image, usage, srgb) {
    const dfd = encoded.readUInt32LE(48);
    if (
        encoded[dfd + 12] !== 166 ||
        encoded[dfd + 14] !== (srgb ? 2 : 1) ||
        encoded[dfd + 15] !== 0
    )
        throw Error("wrong KTX2 encoding, transfer or alpha mode");
    const file = new basis.KTX2File(new Uint8Array(encoded));
    const levels =
        1 + Math.floor(Math.log2(Math.max(image.width, image.height)));
    const [peak, mean] = limits[usage];
    const metrics = [];
    try {
        if (
            !file.isValid() ||
            file.getWidth() !== image.width ||
            file.getHeight() !== image.height ||
            file.getLevels() !== levels ||
            !file.startTranscoding()
        )
            throw Error("invalid KTX2 dimensions or incomplete mip chain");
        for (let n = 0; n < levels; n++) {
            const { data } = image;
            const rgba = new Uint8Array(data.length);
            if (
                file.getImageTranscodedSizeInBytes(n, 0, 0, 13) !==
                    data.length ||
                !file.transcodeImage(rgba, n, 0, 0, 13, 0, -1, -1)
            )
                throw Error("RGBA decode failed at mip " + n);
            let max = 0,
                total = 0,
                alpha = 0;
            for (let i = 0; i < data.length; i++) {
                const error = Math.abs(data[i] - rgba[i]);
                if (i % 4 === 3) alpha = Math.max(alpha, error);
                else {
                    max = Math.max(max, error);
                    total += error;
                }
            }
            const mae = total / (data.length * 0.75);
            if (alpha || max > peak || mae > mean)
                throw Error(
                    `visual check failed at mip ${n} (RGB peak ${max}, mean ${mae.toFixed(
                        3
                    )}, alpha peak ${alpha})`
                );
            metrics.push({ max, mae, alpha });
            if (n + 1 < levels) image = smaller(image, srgb);
        }
    } finally {
        file.close();
        file.delete();
    }
    return metrics;
}

// Never follow a project cache symlink into tracked files. Replace
// diagnostics atomically too, so even a linked old report is safe.
export function cacheFolder(root) {
    const local = join(root, ".oncyber");
    const dir = join(local, "ktx2");
    if (
        [local, dir].some((p) =>
            lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()
        )
    )
        return;
    return dir;
}

export function writeReport(root, name, data) {
    if (!cacheFolder(root)) return;
    const local = join(root, ".oncyber");
    mkdirSync(local, { recursive: true });
    const path = join(local, name);
    const temp = path + "." + randomUUID();
    writeFileSync(temp, JSON.stringify(data, null, 2), { flag: "wx" });
    renameSync(temp, path);
}

function remember(path, key, encoded) {
    const temp = path + "." + randomUUID();
    try {
        writeFileSync(
            temp,
            Buffer.concat([Buffer.from(digest(key, encoded), "hex"), encoded]),
            { flag: "wx" }
        );
        renameSync(temp, path);
    } catch {
        try {
            unlinkSync(temp);
        } catch {}
        // A read-only cache must not affect a release.
    }
}

async function bake({
    bytes,
    mime,
    usage,
    flipY,
    cacheDir,
    root = process.cwd(),
}) {
    if (!Object.hasOwn(limits, usage) || typeof flipY !== "boolean")
        throw Error("undeclared texture usage or orientation");
    const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const image = await decode(input, mime, root);
    const { data, width, height } = image;
    size(width, height);
    if (data.length !== width * height * 4) throw Error("expected RGBA8");

    if (flipY) {
        const row = width * 4;
        const copy = new Uint8Array(row);
        for (let y = 0; y < height / 2; y++) {
            const a = y * row,
                b = (height - 1 - y) * row;
            copy.set(data.subarray(a, a + row));
            data.copyWithin(a, b, b + row);
            data.set(copy, b);
        }
    }
    const srgb = usage === "art" || usage === "color";
    const options = {
        isUASTC: true,
        isNormalMap: usage === "normal",
        isKTX2File: true,
        generateMipmap: true,
        uastcLDRQualityLevel: 3,
        enableRDO: false,
        needSupercompression: true,
        isPerceptual: srgb,
        isSetKTX2SRGBTransferFunc: srgb,
        enableDebug: false,
    };
    const { basis, hash } = await decoder();
    const key = digest(
        JSON.stringify({
            policy,
            options,
            usage,
            flipY,
            mime,
            width,
            height,
            encoder: "ktx2-encoder@0.6.0",
            decoder: image.decoder,
            hash,
            limits,
        }),
        input,
        data
    );
    const path =
        cacheDir &&
        !lstatSync(cacheDir, { throwIfNoEntry: false })?.isSymbolicLink() &&
        join(cacheDir, key + ".bin");
    let encoded;
    if (path) {
        try {
            const bytes = readFileSync(path);
            const variant = bytes.subarray(32);
            if (bytes.subarray(0, 32).toString("hex") === digest(key, variant))
                encoded = variant;
        } catch {}
    }
    const cached = !!encoded;
    if (!cached) {
        const { encodeToKTX2 } = await import("ktx2-encoder");
        encoded = Buffer.from(
            await encodeToKTX2(input, {
                ...options,
                imageDecoder: async () => ({
                    data: new Uint8Array(data),
                    width,
                    height,
                }),
            })
        );
    }
    // Even a byte-authenticated cache hit has to pass today's pixel gate.
    // Keep rejected candidates only in the private cache to avoid re-encoding
    // difficult maps on each publish. Never return their bytes to a caller.
    if (path && !cached) {
        try {
            mkdirSync(cacheDir, { recursive: true });
            remember(path, key, encoded);
        } catch {}
    }
    try {
        const metrics = verify(basis, encoded, image, usage, srgb);
        return { encoded, width, height, cached, metrics, key };
    } catch (error) {
        return { reason: error.message, width, height, cached, key };
    }
}

// Vite loads unrelated assets concurrently. Bound the WASM work to one
// image, including verification, without changing global console handlers.
let queue = Promise.resolve();
export function bakeTexture(request) {
    const job = queue
        .then(() => bake(request))
        .catch((error) => ({
            reason: error.message || "texture conversion failed",
        }));
    queue = job.then(() => {});
    return job;
}
