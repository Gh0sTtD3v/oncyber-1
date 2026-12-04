// @ts-check

/**
 * Streaming a KTX2 file smallest mip first.
 *
 * A KTX2 file lists its mip levels largest first in its level index, but
 * stores their data smallest first, right after the header, the data format
 * descriptor, the key/value data and the supercompression data. So any prefix
 * of the file that reaches past those blocks holds the N smallest levels in
 * full. These helpers read the header from a prefix, say how many bytes the
 * next level needs, and rewrite a prefix into a small but valid KTX2 file of
 * just the levels it holds, which the engine's own KTX2 loader (and its
 * transcoder workers) accept like any other file. Nothing is downloaded
 * twice: each larger level is one more range request after the bytes held.
 *
 * https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html
 */

const IDENTIFIER = [
    0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
];
const HEADER_BYTES = 80;
const LEVEL_INDEX_BYTES = 24;
/** BasisLZ global data: 20 byte header, then one 20 byte image desc per image. */
const BASISLZ_HEADER_BYTES = 20;
const BASISLZ_IMAGE_DESC_BYTES = 20;
export const SUPERCOMPRESSION_BASISLZ = 1;

/** Bytes to ask for first: the header, metadata and the smallest levels. */
export const FIRST_RANGE_BYTES = 64 * 1024;

export function isKtx2(bytes) {
    if (!bytes || bytes.length < IDENTIFIER.length) return false;
    return IDENTIFIER.every((value, i) => bytes[i] === value);
}

const u64 = (view, offset) =>
    view.getUint32(offset, true) + view.getUint32(offset + 4, true) * 2 ** 32;

/** Bytes the header and level index take, once the first 44 bytes are in. */
export function headerLength(bytes) {
    if (bytes.length < 44) return HEADER_BYTES;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    return HEADER_BYTES + Math.max(1, view.getUint32(40, true)) * LEVEL_INDEX_BYTES;
}

/**
 * The header of a KTX2 file, read from a prefix of it.
 *
 * @param {Uint8Array} bytes at least headerLength(bytes) bytes
 */
export function readKtx2Header(bytes) {
    if (!isKtx2(bytes)) throw new Error("Not a KTX2 file");
    if (bytes.length < headerLength(bytes))
        throw new Error("KTX2 header is incomplete");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const header = {
        vkFormat: view.getUint32(12, true),
        typeSize: view.getUint32(16, true),
        width: view.getUint32(20, true),
        height: view.getUint32(24, true),
        depth: view.getUint32(28, true),
        layerCount: view.getUint32(32, true),
        faceCount: view.getUint32(36, true),
        levelCount: Math.max(1, view.getUint32(40, true)),
        supercompressionScheme: view.getUint32(44, true),
        dfd: { offset: view.getUint32(48, true), length: view.getUint32(52, true) },
        kvd: { offset: view.getUint32(56, true), length: view.getUint32(60, true) },
        sgd: { offset: u64(view, 64), length: u64(view, 72) },
        /** @type {{ offset: number, length: number, uncompressedLength: number }[]} */
        levels: [],
        /** End of the header, DFD, KVD and SGD: no level is usable before it. */
        metadataEnd: 0,
    };
    for (let i = 0; i < header.levelCount; i++) {
        const at = HEADER_BYTES + i * LEVEL_INDEX_BYTES;
        header.levels.push({
            offset: u64(view, at),
            length: u64(view, at + 8),
            uncompressedLength: u64(view, at + 16),
        });
    }
    header.metadataEnd = Math.max(
        headerLength(bytes),
        header.dfd.offset + header.dfd.length,
        header.kvd.offset + header.kvd.length,
        header.sgd.offset + header.sgd.length
    );
    if (header.depth > 1 || header.layerCount > 1 || header.faceCount !== 1)
        throw new Error("Only 2D KTX2 textures stream");
    return header;
}

/** Width and height of a mip level. */
export function levelSize(header, level) {
    return {
        width: Math.max(1, header.width >> level),
        height: Math.max(1, header.height >> level),
    };
}

/** The file length that holds every level from `level` down to the smallest. */
export function bytesThrough(header, level) {
    let end = header.metadataEnd;
    for (let i = level; i < header.levelCount; i++)
        end = Math.max(end, header.levels[i].offset + header.levels[i].length);
    return end;
}

/**
 * The largest level a prefix of `length` bytes holds with every smaller one,
 * or -1 when it holds none.
 */
export function largestLevelIn(header, length) {
    if (length < header.metadataEnd) return -1;
    let best = -1;
    for (let level = header.levelCount - 1; level >= 0; level--) {
        if (bytesThrough(header, level) <= length) best = level;
        else break;
    }
    return best;
}

/** The level whose larger side is at most `dimension` (the smallest otherwise). */
export function levelForDimension(header, dimension) {
    for (let level = 0; level < header.levelCount; level++) {
        const { width, height } = levelSize(header, level);
        if (Math.max(width, height) <= dimension) return level;
    }
    return header.levelCount - 1;
}

const align = (value, to) => Math.ceil(value / to) * to;

/**
 * A complete KTX2 file of levels `level` to the smallest, built from a
 * prefix of the original that holds them. Its level 0 is the original's
 * `level`; header, DFD and key/value data are copied; BasisLZ global data
 * keeps only the image descriptions of the kept levels.
 *
 * @param {Uint8Array} prefix
 * @param {ReturnType<typeof readKtx2Header>} header
 * @param {number} level
 */
export function partialKtx2(prefix, header, level) {
    if (bytesThrough(header, level) > prefix.length)
        throw new Error(`KTX2 level ${level} is not loaded yet`);
    const kept = header.levels.slice(level);
    const count = kept.length;
    const dfd = prefix.subarray(header.dfd.offset, header.dfd.offset + header.dfd.length);
    const kvd = prefix.subarray(header.kvd.offset, header.kvd.offset + header.kvd.length);
    let sgd = prefix.subarray(header.sgd.offset, header.sgd.offset + header.sgd.length);
    if (header.supercompressionScheme === SUPERCOMPRESSION_BASISLZ && sgd.length) {
        // One image desc per level for a 2D texture, largest level first.
        const descs = BASISLZ_HEADER_BYTES;
        const dropped = level * BASISLZ_IMAGE_DESC_BYTES;
        const out = new Uint8Array(sgd.length - dropped);
        out.set(sgd.subarray(0, descs), 0);
        out.set(sgd.subarray(descs + dropped), descs);
        sgd = out;
    }
    const indexEnd = HEADER_BYTES + count * LEVEL_INDEX_BYTES;
    const dfdOffset = align(indexEnd, 4);
    const kvdOffset = dfdOffset + dfd.length;
    const sgdOffset = sgd.length ? align(kvdOffset + kvd.length, 8) : 0;
    // Uncompressed block formats align levels to the block size; 16 covers
    // every format the transcoder writes. Supercompressed data needs none.
    const levelAlign = header.supercompressionScheme ? 8 : 16;
    let cursor = align(
        sgd.length ? sgdOffset + sgd.length : kvdOffset + kvd.length,
        levelAlign
    );
    // Data stays smallest first, like the original.
    const placed = new Array(count);
    for (let i = count - 1; i >= 0; i--) {
        placed[i] = cursor;
        cursor = align(cursor + kept[i].length, levelAlign);
    }
    const out = new Uint8Array(cursor);
    const view = new DataView(out.buffer);
    out.set(prefix.subarray(0, 12), 0);
    const { width, height } = levelSize(header, level);
    view.setUint32(12, header.vkFormat, true);
    view.setUint32(16, header.typeSize, true);
    view.setUint32(20, width, true);
    view.setUint32(24, header.height ? height : 0, true);
    view.setUint32(28, header.depth, true);
    view.setUint32(32, header.layerCount, true);
    view.setUint32(36, header.faceCount, true);
    view.setUint32(40, count, true);
    view.setUint32(44, header.supercompressionScheme, true);
    view.setUint32(48, dfdOffset, true);
    view.setUint32(52, dfd.length, true);
    view.setUint32(56, kvd.length ? kvdOffset : 0, true);
    view.setUint32(60, kvd.length, true);
    view.setUint32(64, sgdOffset, true);
    view.setUint32(72, sgd.length, true);
    for (let i = 0; i < count; i++) {
        const at = HEADER_BYTES + i * LEVEL_INDEX_BYTES;
        view.setUint32(at, placed[i], true);
        view.setUint32(at + 8, kept[i].length, true);
        view.setUint32(at + 16, kept[i].uncompressedLength, true);
        out.set(
            prefix.subarray(kept[i].offset, kept[i].offset + kept[i].length),
            placed[i]
        );
    }
    out.set(dfd, dfdOffset);
    out.set(kvd, kvdOffset);
    if (sgd.length) out.set(sgd, sgdOffset);
    return out;
}
