/**
 * The site around the game, for games that use it: pages outside Oncyber
 * the game offers the visitor (`link`), and data the site reads for the
 * game (`data`). See docs/games/contract.md.
 *
 * A game's frame cannot open windows and cannot reach the site's routes
 * (its origin is opaque, and it may be served from a release host). So the
 * game asks: the page offers a link on a host `page.links` lists and opens
 * it only on the visitor's own click; the page reads the route `page.data`
 * names and passes its JSON on, again after each read.
 */
import { GAME_MESSAGE_PREFIX } from "./contract.ts";

export function connectSite(
    options: {
        /** For tests: the window to talk through. */
        window?: Window;
    } = {}
) {
    const win = options.window ?? window;
    const embedded = win.parent !== win;
    const listeners = new Set<(data: unknown) => void>();
    let latest: { data: unknown } | null = null;
    // The frame's address shares the page's origin even though its own
    // origin is opaque: only the page is heard, and only it is told.
    const receive = (event: MessageEvent) => {
        if (event.source !== win.parent || event.origin !== win.location.origin)
            return;
        if (event.data?.type !== `${GAME_MESSAGE_PREFIX}data`) return;
        latest = { data: event.data.data ?? null };
        for (const listener of [...listeners]) listener(latest.data);
    };
    if (embedded) win.addEventListener("message", receive);
    return {
        /** False when there is no page (a dev server). */
        available: embedded,
        /**
         * Offer the visitor a page outside Oncyber. Returns false when there
         * is no page to ask; open it yourself then, if you want.
         */
        link(href: string, label?: string): boolean {
            if (!embedded) return false;
            win.parent.postMessage(
                {
                    type: `${GAME_MESSAGE_PREFIX}link`,
                    href: String(href).slice(0, 2048),
                    label: label ? String(label).slice(0, 60) : "",
                },
                win.location.origin
            );
            return true;
        },
        /**
         * Calls `listener` with the site's data for the game (its
         * `page.data` route), now if some has come, and after each read.
         * Returns the unsubscribe.
         */
        onData(listener: (data: unknown) => void): () => void {
            listeners.add(listener);
            if (latest) listener(latest.data);
            return () => listeners.delete(listener);
        },
        dispose() {
            listeners.clear();
            win.removeEventListener("message", receive);
        },
    };
}
