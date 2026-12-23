import type { GameMenuItem } from "../contract/gameMenu";

// Opt in with the native action's exact wording. A game may use "photo"
// for something else, such as a gallery or an in-world puzzle.
export const isGamePhoto = (item: GameMenuItem) =>
    item.id === "photo" && item.label === "Take a photo";

/** One fresh reply port per visitor click. No window-level download
 * listener, game-provided URL, filename or encoded bytes. Re-encode only
 * bounded pixels as PNG on the page. */
export function photoRequest(title: string) {
    const { port1: inbox, port2: reply } = new MessageChannel();
    let active = true;
    const finish = (offered = false) => {
        if (!active) return;
        active = false;
        clearTimeout(timer);
        inbox.onmessage = inbox.onmessageerror = null;
        // The browser can decline a download after accepting the click.
        inbox.postMessage(offered);
        inbox.close();
    };
    const timer = setTimeout(() => finish(), 6000);
    inbox.onmessageerror = () => finish();
    inbox.onmessage = ({ data }) => {
        inbox.onmessage = null;
        if (!active || !(data instanceof ImageBitmap)) return finish();
        try {
            const { width, height } = data;
            if (
                !width ||
                !height ||
                width > 8192 ||
                height > 8192 ||
                width * height > 33554432
            )
                return finish();
            const canvas =
                typeof OffscreenCanvas !== "undefined" &&
                typeof OffscreenCanvas.prototype.convertToBlob === "function"
                    ? new OffscreenCanvas(width, height)
                    : Object.assign(document.createElement("canvas"), {
                          width,
                          height,
                      });
            const ctx = canvas.getContext("2d");
            if (!ctx) return finish();
            ctx.drawImage(data, 0, 0);
            const download = (png: Blob | null) => {
                if (!active || !png || png.type !== "image/png" || !png.size)
                    return finish();
                try {
                    const url = URL.createObjectURL(png);
                    setTimeout(() => URL.revokeObjectURL(url), 30000);
                    const link = document.createElement("a");
                    const name = title
                        .replace(/[^a-zA-Z0-9]+/g, "-")
                        .slice(0, 64);
                    link.download =
                        (name || "Oncyber") + "-" + Date.now() + ".png";
                    link.href = url;
                    link.click();
                    finish(true);
                } catch {
                    finish();
                }
            };
            // Encoding on an idle callback can starve on a moving ride.
            if ("convertToBlob" in canvas) {
                void canvas
                    .convertToBlob({ type: "image/png" })
                    .then(download, () => finish());
            } else canvas.toBlob(download, "image/png");
        } catch {
            finish();
        } finally {
            data.close();
        }
    };
    return { reply, cancel: () => finish() };
}
