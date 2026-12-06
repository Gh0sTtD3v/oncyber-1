/** Pixel statistics the rebuild's decisions rest on. */
import sharp from "sharp";

export type Pixels = { data: Buffer; width: number; height: number };

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** PNG chunks that change what is drawn; the rest is metadata. */
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS"]);

/**
 * The image without its colour profile and other metadata. The engine
 * decodes room textures with colour conversion off, so a profile only makes
 * tools (and the browsers that do apply it) see other colours than visitors.
 */
export function stripProfile(image: Uint8Array): Uint8Array {
    const bytes = Buffer.from(image.buffer, image.byteOffset, image.byteLength);
    if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
        const chunks: Buffer[] = [PNG_SIGNATURE];
        for (let at = 8; at + 12 <= bytes.length; ) {
            const length = bytes.readUInt32BE(at);
            const type = bytes.toString("latin1", at + 4, at + 8);
            if (PNG_KEEP.has(type))
                chunks.push(bytes.subarray(at, at + 12 + length));
            at += 12 + length;
        }
        return new Uint8Array(Buffer.concat(chunks));
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        const parts: Buffer[] = [bytes.subarray(0, 2)];
        let at = 2;
        while (at + 4 <= bytes.length && bytes[at] === 0xff) {
            const marker = bytes[at + 1];
            // Start of scan: the rest is image data.
            if (marker === 0xda) break;
            const length = bytes.readUInt16BE(at + 2);
            const icc =
                marker === 0xe2 &&
                bytes.toString("latin1", at + 4, at + 15) === "ICC_PROFILE";
            if (!icc) parts.push(bytes.subarray(at, at + 2 + length));
            at += 2 + length;
        }
        parts.push(bytes.subarray(at));
        return new Uint8Array(Buffer.concat(parts));
    }
    return image;
}

export async function readPixels(
    image: Uint8Array,
    size?: { width: number; height: number }
): Promise<Pixels> {
    let pipeline = sharp(stripProfile(image)).ensureAlpha();
    if (size) {
        pipeline = pipeline.resize(size.width, size.height, {
            fit: "fill",
            kernel: "nearest",
        });
    }
    const { data, info } = await pipeline
        .raw()
        .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
}

/** Mean and spread of each channel (0 to 255). */
export function channelStats({ data }: Pixels) {
    const count = data.length / 4;
    const mean = [0, 0, 0, 0];
    const min = [255, 255, 255, 255];
    const max = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 4; c++) {
            const value = data[i + c];
            mean[c] += value;
            if (value < min[c]) min[c] = value;
            if (value > max[c]) max[c] = value;
        }
    }
    for (let c = 0; c < 4; c++) mean[c] /= count;
    const deviation = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 4; c++) {
            deviation[c] += (data[i + c] - mean[c]) ** 2;
        }
    }
    for (let c = 0; c < 4; c++) deviation[c] = Math.sqrt(deviation[c] / count);
    return { mean, min, max, deviation };
}

/** Mean absolute difference between one channel of two same-size images. */
export function channelDifference(
    a: Pixels,
    channelA: number,
    b: Pixels,
    channelB: number
) {
    let sum = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        sum += Math.abs(a.data[i + channelA] - b.data[i + channelB]);
    }
    return sum / (a.data.length / 4);
}

export const srgbToLinear = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
