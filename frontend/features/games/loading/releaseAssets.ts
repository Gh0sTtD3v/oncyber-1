import { LOCAL_RELEASES_PATH, type GameFrame } from "../publish/gameRelease";

const FILE =
    /^(assets|helpers)\/[a-zA-Z0-9_-]{1,128}\.(ktx2|webp|vrm|glb|mp3|wasm)$/;
const MAX_BYTES = 8 * 1024 * 1024;

/** Bound the decoded size too, including chunked and compressed responses. */
async function bytesOf(response: Response): Promise<ArrayBuffer | null> {
    const cache =
        response.headers
            .get("cache-control")
            ?.toLowerCase()
            .split(",")
            .map((s) => s.trim()) ?? [];
    if (
        response.status !== 200 ||
        !response.body ||
        !cache.includes("public") ||
        !cache.includes("immutable") ||
        cache.some((v) => /^(private|no-store|no-cache)\b/.test(v)) ||
        Number(response.headers.get("content-length")) > MAX_BYTES
    ) {
        await response.body?.cancel();
        return null;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    if (!size) return null;
    if (chunks.length === 1 && chunks[0].buffer.byteLength === size)
        return chunks[0].buffer as ArrayBuffer;
    const out = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
    }
    return out.buffer;
}

/**
 * Called only after fromFrame checks the opaque child and its window.
 * Use the site's HTTP cache for the public bytes of this exact release.
 * A port ties the reply to the requesting document across navigations.
 */
export function releaseAssetResponder(
    game: string,
    frame: GameFrame | null | undefined,
    signal: AbortSignal,
    request: (url: string, options: RequestInit) => Promise<Response> = (
        input,
        init
    ) => fetch(input, init)
) {
    const base = LOCAL_RELEASES_PATH + "/" + game + "/" + frame?.release + "/";
    const allowed =
        frame?.source === "hosted" &&
        /^[a-z0-9][a-z0-9-]{0,62}$/.test(game) &&
        /^[0-9a-f]{16}$/.test(frame.release ?? "") &&
        frame.src === base + "index.html";
    let remaining = 48,
        active = 0,
        budget = 40 * 1024 * 1024;
    return async (path: unknown, port?: MessagePort) => {
        if (!port) return;
        if (
            !allowed ||
            signal.aborted ||
            active >= 8 ||
            remaining <= 0 ||
            budget <= 0 ||
            typeof path !== "string" ||
            !FILE.test(path)
        ) {
            port.postMessage(null);
            port.close();
            return;
        }
        remaining--;
        active++;
        try {
            port.postMessage(true);
            const response = await request(base + path, {
                cache: "force-cache",
                credentials: "omit",
                redirect: "error",
                mode: "same-origin",
                referrerPolicy: "no-referrer",
                signal,
            });
            const bytes = await bytesOf(response);
            if (bytes && !signal.aborted && bytes.byteLength <= budget) {
                budget -= bytes.byteLength;
                port.postMessage(bytes, [bytes]);
            } else port.postMessage(null);
        } catch {
            port.postMessage(null);
        } finally {
            active--;
            port.close();
        }
    };
}
