/** @jest-environment node */
import {
    downloadWatched,
    DownloadStalledError,
    isDownloadStalled,
} from "./watchedDownload";

// A fetch Response as far as downloadWatched reads it.
const answer = (chunks, { hangAfter = false, status = 200 } = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    body: {
        getReader: () => ({
            read: () =>
                chunks.length
                    ? Promise.resolve({ done: false, value: chunks.shift() })
                    : hangAfter
                    ? new Promise(() => {})
                    : Promise.resolve({ done: true, value: undefined }),
            cancel: () => Promise.resolve(),
        }),
    },
});

test("a file that keeps arriving is read whole", async () => {
    const bytes = await downloadWatched(
        async () => answer([new Uint8Array([1, 2]), new Uint8Array([3])]),
        { stallMs: 50 }
    );
    expect([...new Uint8Array(bytes)]).toEqual([1, 2, 3]);
});

test("a gateway that never answers fails as stalled", async () => {
    let seen;
    const error = await downloadWatched(
        (signal) =>
            new Promise((_, reject) => {
                seen = signal;
                signal.addEventListener("abort", () => reject(signal.reason));
            }),
        { stallMs: 30 }
    ).catch((e) => e);
    expect(error).toBeInstanceOf(DownloadStalledError);
    expect(isDownloadStalled(error)).toBe(true);
    expect(seen.aborted).toBe(true);
});

test("a download that stops mid-file fails as stalled", async () => {
    const error = await downloadWatched(
        async () => answer([new Uint8Array([1])], { hangAfter: true }),
        { stallMs: 30 }
    ).catch((e) => e);
    expect(isDownloadStalled(error)).toBe(true);
});

test("an HTTP error and the caller's own abort are not stalls", async () => {
    const http = await downloadWatched(
        async () => answer([], { status: 504 }),
        { stallMs: 30 }
    ).catch((e) => e);
    expect(isDownloadStalled(http)).toBe(false);
    expect(http.message).toMatch(/HTTP 504/);

    const owner = new AbortController();
    const pending = downloadWatched(
        (signal) =>
            new Promise((_, reject) =>
                signal.addEventListener("abort", () => reject(signal.reason))
            ),
        { signal: owner.signal, stallMs: 1000 }
    ).catch((e) => e);
    const left = new Error("left");
    left.name = "AbortError";
    owner.abort(left);
    const aborted = await pending;
    expect(aborted.name).toBe("AbortError");
});
