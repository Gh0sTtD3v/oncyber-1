/**
 * Where a script's HUD may go: clear of the site's own interface over the
 * world (the header with the title and Back, the dock, a phone's notch).
 * That interface comes and goes: the header steps aside while the visitor
 * looks around, and a HUD line that kept its place under it looked lost.
 * So the HUD follows the space the page actually leaves, as the four
 * `--oncyber-safe-*` variables games use (docs/games/safe-area.md).
 *
 * In a framed world the page measures its overlays and sends `safe-area`
 * (features/worlds/WorldFrameView); unframed, the interface is in this
 * document and is measured here, the same way.
 */
import {
    bridgeGameSafeArea,
    type SafeInsets,
} from "@features/games/contract/safeArea";
import type { WorldDocument } from "@features/worlds/worldDocument";

export const SAFE_VARIABLES = {
    top: "--oncyber-safe-top",
    right: "--oncyber-safe-right",
    bottom: "--oncyber-safe-bottom",
    left: "--oncyber-safe-left",
} as const;

const EDGES = ["top", "right", "bottom", "left"] as const;
const MAX_INSET = 4096;

/** Insets from a message, or null when malformed. */
export function readInsets(value: unknown): SafeInsets | null {
    if (!value || typeof value !== "object") return null;
    const out = { top: 0, right: 0, bottom: 0, left: 0 };
    for (const edge of EDGES) {
        const n = (value as Record<string, unknown>)[edge];
        if (typeof n !== "number" || !Number.isFinite(n)) return null;
        out[edge] = Math.min(MAX_INSET, Math.max(0, Math.ceil(n)));
    }
    return out;
}

function apply(root: HTMLElement, insets: SafeInsets) {
    for (const edge of EDGES)
        root.style.setProperty(SAFE_VARIABLES[edge], `${insets[edge]}px`);
}

function clear(root: HTMLElement) {
    for (const edge of EDGES) root.style.removeProperty(SAFE_VARIABLES[edge]);
}

/** The larger inset on each edge: clear of both. */
export function widest(a: SafeInsets, b: SafeInsets): SafeInsets {
    return {
        top: Math.max(a.top, b.top),
        right: Math.max(a.right, b.right),
        bottom: Math.max(a.bottom, b.bottom),
        left: Math.max(a.left, b.left),
    };
}

const NONE: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Keeps the safe-area variables on this document's root up to date until
 * the returned function is called. What floats over the world in this
 * document (the room chat) is measured here; `page` is a framed world's
 * line to its page, which measures its own (the header, the dock) and
 * says so. The HUD keeps clear of both.
 */
export function followSafeArea(
    page: Pick<WorldDocument, "listen"> | null,
    doc: Document = document
): () => void {
    const root = doc.documentElement;
    let own: SafeInsets | null = null;
    let fromPage: SafeInsets | null = null;
    const show = () => {
        // Nothing heard yet: the CSS's own guesses stand.
        if (!own && !fromPage) return;
        // Unframed, this document has the header too: its word is whole.
        apply(root, widest(own || NONE, fromPage || NONE));
    };
    // Overlays are measured against the viewport. Not the body: in a space
    // everything is fixed, so the body is 0 px tall and every inset came
    // out 0, which left the HUD under the header.
    const viewport = doc.createElement("div");
    viewport.setAttribute("aria-hidden", "true");
    viewport.style.cssText =
        "position:fixed;inset:0;visibility:hidden;pointer-events:none;";
    doc.body.appendChild(viewport);
    const stopOwn = bridgeGameSafeArea(viewport as any, "world", {
        post(kind, data: any) {
            const insets =
                kind === "safe-area" ? readInsets(data?.insets) : null;
            if (!insets) return;
            own = insets;
            // Framed, the page's word on the header is awaited.
            if (!page || fromPage) show();
        },
        kindOf: () => null,
    });
    const stopPage =
        page?.listen((kind, data) => {
            if (kind !== "safe-area") return;
            const insets = readInsets(data?.insets);
            if (!insets) return;
            fromPage = insets;
            show();
        }) ?? (() => {});
    return () => {
        stopOwn();
        stopPage();
        viewport.remove();
        clear(root);
    };
}
