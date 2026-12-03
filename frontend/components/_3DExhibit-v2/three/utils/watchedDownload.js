// @ts-check

/**
 * How long a room download may go without a single byte before it counts as
 * stuck. A gateway that is still fetching a big file from IPFS sends nothing
 * at all, sometimes for minutes; a slow but live connection keeps sending.
 */
export const ROOM_STALL_MS = 20000;

export class DownloadStalledError extends Error {
    /** @param {number} stallMs */
    constructor(stallMs) {
        super(`The download sent nothing for ${Math.round(stallMs / 1000)} s`);
        this.name = "DownloadStalledError";
    }
}

/** @param {unknown} error */
export function isDownloadStalled(error) {
    return /** @type {any} */ (error)?.name === "DownloadStalledError";
}

/**
 * Downloads a whole file, giving up when it sends nothing for `stallMs`
 * (waiting for the answer, or between two chunks), so a stuck gateway fails
 * and the caller can try another file instead of waiting forever. There is
 * no limit on the total time: a big file on a slow line still arrives.
 *
 * @param {(signal: AbortSignal) => Promise<Response>} start starts the request
 * @param {{ signal?: AbortSignal | null, stallMs?: number }} [options]
 * @returns {Promise<ArrayBuffer>}
 */
export async function downloadWatched(
    start,
    { signal = null, stallMs = ROOM_STALL_MS } = {}
) {
    const controller = new AbortController();
    const stalled = new DownloadStalledError(stallMs);
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(stalled), stallMs);
    };
    const forward = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", forward, { once: true });
    if (signal?.aborted) forward();
    arm();
    try {
        const response = await start(controller.signal);
        if (!response.ok)
            throw new Error(
                `Failed to download the room (HTTP ${response.status})`
            );
        arm();
        const reader = response.body?.getReader?.();
        if (!reader) {
            // No stream to watch: let the stall timer abort the read.
            const whole = response.arrayBuffer();
            const stop = new Promise((_, reject) =>
                controller.signal.addEventListener("abort", () =>
                    reject(controller.signal.reason)
                )
            );
            return /** @type {ArrayBuffer} */ (
                await Promise.race([whole, stop])
            );
        }
        const stop = new Promise((_, reject) =>
            controller.signal.addEventListener("abort", () => {
                void reader.cancel().catch(() => {});
                reject(controller.signal.reason);
            })
        );
        void stop.catch(() => {});
        /** @type {Uint8Array[]} */
        const chunks = [];
        let size = 0;
        for (;;) {
            const { done, value } =
                /** @type {ReadableStreamReadResult<Uint8Array>} */ (
                    await Promise.race([reader.read(), stop])
                );
            if (done) break;
            arm();
            chunks.push(value);
            size += value.byteLength;
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return bytes.buffer;
    } catch (error) {
        if (controller.signal.reason === stalled) throw stalled;
        throw error;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", forward);
    }
}
