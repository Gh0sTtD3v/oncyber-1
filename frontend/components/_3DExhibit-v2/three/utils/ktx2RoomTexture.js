// @ts-check

/** Sampler and placement state a room binding keeps across an upgrade. */
const KEPT = [
    "name",
    "mapping",
    "channel",
    "wrapS",
    "wrapT",
    "magFilter",
    "anisotropy",
    "rotation",
    "matrixAutoUpdate",
    "colorSpace",
];

/** True for a donor texture that still holds an encoded KTX2 file. */
export function isEncodedKtx2(texture) {
    const image = texture?.source?.data || texture?.image;
    return !!(image?.ktx2 && image.encodedBlob);
}

const aborted = () =>
    Object.assign(new Error("Room texture refinement cancelled"), {
        name: "AbortError",
    });

/**
 * Transcodes a donor's KTX2 file into a GPU-compressed texture with the
 * engine's own KTX2 loader (its transcoder runs in workers), keeping the
 * binding's sampler and placement. A compressed texture uploads whole and
 * quickly, so it needs none of the tiled upload a PNG upgrade does.
 *
 * @param {any} texture a donor texture holding { encodedBlob, ktx2 }
 * @param {{ signal?: AbortSignal, ktx2Loader?: { parse: Function } }} [options]
 */
export async function transcodeRoomTexture(texture, options = {}) {
    const { signal } = options;
    let ktx2Loader = options.ktx2Loader;
    if (!ktx2Loader) {
        // Loaded on use: the engine's loader module imports half the engine.
        const { default: Loader } = await import("../loader");
        if (!Loader.ktxLoader) await Loader.addKTX();
        ktx2Loader = Loader.ktxLoader;
    }
    const image = texture.source?.data || texture.image;
    const buffer = await image.encodedBlob.arrayBuffer();
    if (signal?.aborted) throw aborted();
    /** @type {any} */
    const compressed = await new Promise((resolve, reject) =>
        ktx2Loader.parse(buffer, resolve, reject)
    );
    if (signal?.aborted) {
        compressed.dispose();
        throw aborted();
    }
    for (const key of KEPT) if (key in texture) compressed[key] = texture[key];
    for (const key of ["offset", "repeat", "center", "matrix"])
        compressed[key]?.copy?.(texture[key]);
    // A file with its full mip chain filters like the room's own maps; a
    // single level cannot use a mipmap filter.
    if ((compressed.mipmaps?.length || 0) > 1)
        compressed.minFilter = texture.minFilter;
    compressed.flipY = false;
    compressed.userData = { ...texture.userData };
    compressed.needsUpdate = true;
    return compressed;
}

/** GPU bytes of a compressed texture with its mipmaps (1 byte a pixel or less). */
export function estimateCompressedBytes(width, height) {
    return Math.ceil((width * height * 4) / 3);
}
