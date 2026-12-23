/**
 * Optional acceleration for public release files in an opaque game frame.
 * On an older page, on a draft, or on failure the caller loads normally.
 */
export async function releaseAsset(
    path: string,
    signal?: AbortSignal
): Promise<ArrayBuffer | null> {
    if (
        typeof window === "undefined" ||
        window.parent === window ||
        typeof MessageChannel === "undefined" ||
        signal?.aborted
    )
        return null;
    let url: URL, base: URL;
    try {
        base = new URL(".", location.href);
        url = new URL(path, document.baseURI);
    } catch {
        return null;
    }

    if (
        !/^\/api\/games\/releases\/[a-z0-9][a-z0-9-]{0,62}\/[0-9a-f]{16}\/$/.test(
            base.pathname
        ) ||
        !url.href.startsWith(base.href)
    )
        return null;
    const file = url.href.slice(base.href.length);
    if (
        !/^(assets|helpers)\/[a-zA-Z0-9_-]{1,128}\.(ktx2|webp|vrm|glb|mp3|wasm)$/.test(
            file
        )
    )
        return null;

    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const finish = (bytes: ArrayBuffer | null) => {
            clearTimeout(timer);
            signal?.removeEventListener("abort", cancel);
            port1.close();
            resolve(bytes);
        };
        const cancel = () => finish(null);
        let timer = setTimeout(cancel, 100);
        signal?.addEventListener("abort", cancel, { once: true });
        port1.onmessageerror = cancel;
        port1.onmessage = ({ data }) => {
            if (data === true) {
                clearTimeout(timer);
                timer = setTimeout(cancel, 10000);
            } else finish(data instanceof ArrayBuffer ? data : null);
        };
        try {
            window.parent.postMessage(
                { type: "oncyber:game:release-asset", path: file },
                base.origin,
                [port2]
            );
        } catch {
            port2.close();
            cancel();
        }
    });
}
