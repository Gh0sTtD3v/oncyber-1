// @ts-check
import {
    FIRST_RANGE_BYTES,
    bytesThrough,
    headerLength,
    largestLevelIn,
    levelForDimension,
    levelSize,
    partialKtx2,
    readKtx2Header,
} from "./ktx2Stream";

/**
 * Texture streaming for rooms whose textures are separate KTX2 files
 * (prototype behind ?texstream, see streamedRoom.js).
 *
 * Each file is read with HTTP Range requests, smallest mip levels first: the
 * first request brings the header and every level up to a few hundred pixels,
 * each later one exactly the next larger level. The bytes held are kept in a
 * pool keyed by URL. The files are named by their content hash, so the same
 * texture in two rooms is one entry, and a room visited again in the same
 * session starts at the sharpness it reached, without a request.
 */

/** The first textures a room shows: about this many pixels on a side. */
export const FIRST_DIMENSION = 256;

/** Bytes the pool keeps once a room no longer uses them. */
const POOL_BUDGET_BYTES = 192 * 1024 * 1024;

export const streamStats = {
    requests: 0,
    bytes: 0,
    poolHits: 0,
};

/** @type {Map<string, Ktx2Entry>} */
const pool = new Map();

class Ktx2Entry {
    /** @param {string} url */
    constructor(url) {
        this.url = url;
        /** @type {Uint8Array} */
        this.bytes = new Uint8Array(0);
        this.length = 0;
        /** @type {ReturnType<typeof readKtx2Header> | null} */
        this.header = null;
        /** @type {Promise<void> | null} */
        this.pending = null;
        this.lastUsed = 0;
        this.users = 0;
        /** The file's length, once known. */
        this.total = Infinity;
    }

    /** The largest level held with every smaller one (-1 for none). */
    get level() {
        return this.header ? largestLevelIn(this.header, this.length) : -1;
    }

    /**
     * Downloads up to `length` bytes of the file, once: concurrent callers
     * share the request; a shorter request already made counts.
     *
     * @param {number} length
     * @param {AbortSignal} [signal]
     */
    async ensure(length, signal) {
        while (this.length < Math.min(length, this.total)) {
            if (!this.pending) {
                const start = this.length;
                this.pending = this.fetchRange(start, length, signal).finally(
                    () => {
                        this.pending = null;
                    }
                );
            }
            await this.pending;
            if (signal?.aborted) throw abortError();
        }
    }

    async fetchRange(start, end, signal) {
        const response = await fetch(this.url, {
            headers: { Range: `bytes=${start}-${end - 1}` },
            signal,
        });
        if (!response.ok)
            throw new Error(`Texture request failed (${response.status})`);
        const chunk = new Uint8Array(await response.arrayBuffer());
        streamStats.requests++;
        streamStats.bytes += chunk.length;
        // A server that ignores ranges answers 200 with the whole file.
        const whole = response.status === 200;
        const total = whole
            ? chunk.length
            : this.header
            ? bytesThrough(this.header, 0)
            : Number(
                  (response.headers.get("Content-Range") || "").split("/")[1]
              ) || start + chunk.length;
        if (this.bytes.length < total) {
            const grown = new Uint8Array(total);
            grown.set(this.bytes.subarray(0, this.length));
            this.bytes = grown;
        }
        if (whole) {
            this.bytes.set(chunk);
            this.length = chunk.length;
        } else {
            this.bytes.set(chunk, start);
            this.length = Math.max(this.length, start + chunk.length);
        }
        if (whole) this.total = chunk.length;
        if (
            !this.header &&
            this.length >= headerLength(this.bytes.subarray(0, this.length))
        ) {
            this.header = readKtx2Header(this.bytes.subarray(0, this.length));
            this.total = Math.min(this.total, bytesThrough(this.header, 0));
        }
        if (this.length >= this.total) this.length = this.total;
        else if (chunk.length < end - start)
            throw new Error("Texture file ended early");
    }

    /** Reads the header and the smallest levels. */
    async open(signal) {
        if (this.header) return this.header;
        await this.ensure(FIRST_RANGE_BYTES, signal);
        if (!this.header)
            await this.ensure(
                headerLength(this.bytes.subarray(0, this.length)),
                signal
            );
        if (!this.header) throw new Error("Not a KTX2 file");
        return /** @type {ReturnType<typeof readKtx2Header>} */ (this.header);
    }

    /** Downloads everything a level and the smaller ones need. */
    async load(level, signal) {
        const header = await this.open(signal);
        await this.ensure(bytesThrough(header, level), signal);
        return header;
    }

    /** A KTX2 file of the levels from `level` down. */
    file(level) {
        if (!this.header) throw new Error("Texture file not opened");
        return partialKtx2(this.bytes.subarray(0, this.length), this.header, level);
    }
}

function abortError() {
    return Object.assign(new Error("Texture streaming cancelled"), {
        name: "AbortError",
    });
}

/** The pool entry for a texture file. */
export function ktx2Entry(url) {
    let entry = pool.get(url);
    if (!entry) {
        entry = new Ktx2Entry(url);
        pool.set(url, entry);
    }
    entry.lastUsed = Date.now();
    return entry;
}

/** Marks a room's files unused, and frees the oldest over the budget. */
export function releaseKtx2Entries(urls) {
    for (const url of urls) {
        const entry = pool.get(url);
        if (entry) entry.users = Math.max(0, entry.users - 1);
    }
    let held = 0;
    for (const entry of pool.values()) held += entry.bytes.length;
    const idle = [...pool.values()]
        .filter((entry) => !entry.users && !entry.pending)
        .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const entry of idle) {
        if (held <= POOL_BUDGET_BYTES) break;
        held -= entry.bytes.length;
        pool.delete(entry.url);
    }
}

/**
 * Transcodes a KTX2 file to a GPU texture with the engine's KTX2 loader,
 * whose transcoder runs in workers.
 *
 * @param {{ parse: Function }} ktx2Loader
 * @param {Uint8Array} file
 * @returns {Promise<any>}
 */
export function transcodeKtx2(ktx2Loader, file) {
    // The loader caches by buffer and transfers it: give it its own.
    const buffer = file.byteOffset === 0 && file.byteLength === file.buffer.byteLength
        ? file.buffer
        : file.slice().buffer;
    return new Promise((resolve, reject) =>
        ktx2Loader.parse(buffer, resolve, reject)
    );
}

/**
 * Stands in for the KTX2 loader while a streamed room's glTF loads: each
 * texture arrives at its first, small size (or the size the pool already
 * holds), tagged with userData.texstream so the room can grow it later.
 *
 * @param {{ parse: Function }} ktx2Loader the engine's KTX2 loader
 * @param {{ signal?: AbortSignal, onTexture?: (url: string, level: number) => void }} [options]
 */
export function createStreamingKtx2Loader(ktx2Loader, options = {}) {
    const { signal } = options;
    /** @type {Set<string>} */
    const urls = new Set();
    return {
        urls,
        /** GLTFLoader's KHR_texture_basisu calls this with each image URL. */
        load(url, onLoad, _onProgress, onError) {
            (async () => {
                const entry = ktx2Entry(url);
                // Held from an earlier room or visit: no request needed.
                if (entry.length) streamStats.poolHits++;
                if (!urls.has(url)) {
                    urls.add(url);
                    entry.users++;
                }
                const header = await entry.open(signal);
                // Start from the larger of the first size and whatever the
                // pool already holds for this file.
                const first = levelForDimension(header, FIRST_DIMENSION);
                const held = entry.level;
                const level = held >= 0 && held < first ? held : first;
                await entry.load(level, signal);
                const texture = await transcodeKtx2(ktx2Loader, entry.file(level));
                const { width, height } = levelSize(header, 0);
                texture.userData.texstream = { url, level, width, height };
                options.onTexture?.(url, level);
                return texture;
            })().then(onLoad, onError);
        },
        // GLTFLoader only checks that a loader is set.
        detectSupport() {
            return this;
        },
    };
}
