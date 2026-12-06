/**
 * KTX2 (Basis ETC1S) encoding with the encoder the site already ships
 * (frontend/public/basis), so the tool needs no native binary.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { stripProfile } from "./images.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const BASIS_DIR = path.resolve(HERE, "../../../frontend/public/basis");

let encoderModule: Promise<any> | null = null;

function loadEncoder() {
    encoderModule ??= (async () => {
        const require = createRequire(import.meta.url);
        const BASIS = require(path.join(BASIS_DIR, "basis_encoder.js"));
        const module = await BASIS({
            wasmBinary: readFileSync(
                path.join(BASIS_DIR, "basis_encoder.wasm")
            ),
        });
        module.initializeBasis();
        return module;
    })();
    return encoderModule;
}

export type Ktx2Options = {
    /** ETC1S quality, 1 to 255. */
    quality: number;
    /** The image holds colour (sRGB), not data. */
    srgb: boolean;
};

/** Encodes a PNG or JPEG as KTX2 with its full mip chain. */
export async function encodeKtx2(
    image: Uint8Array,
    { quality, srgb }: Ktx2Options
): Promise<Uint8Array> {
    const module = await loadEncoder();
    const { data, info } = await sharp(stripProfile(image))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    if (info.width % 4 || info.height % 4) {
        throw new Error(
            `KTX2 needs sizes in multiples of 4, got ${info.width}x${info.height}`
        );
    }
    const encoder = new module.BasisEncoder();
    try {
        encoder.setCreateKTX2File(true);
        encoder.setKTX2SRGBTransferFunc(srgb);
        encoder.setSliceSourceImage(
            0,
            new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
            info.width,
            info.height,
            false
        );
        encoder.setUASTC(false);
        encoder.setQualityLevel(quality);
        encoder.setCompressionLevel(2);
        encoder.setMipGen(true);
        encoder.setPerceptual(srgb);
        encoder.setMipSRGB(srgb);
        const out = new Uint8Array(info.width * info.height * 4 + 65536);
        const length = encoder.encode(out);
        if (!length) throw new Error("KTX2 encoding failed");
        return out.slice(0, length);
    } finally {
        encoder.delete();
    }
}
