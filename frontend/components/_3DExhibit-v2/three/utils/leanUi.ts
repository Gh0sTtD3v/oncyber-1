/**
 * Marks the page when the interface over a world should cost nothing per
 * frame: the visitor's quality is below high, or the resolution governor
 * (frameBudget.js) has stepped the resolution down to keep up. Styles over
 * the world read `:root[data-lean-ui]` and drop backdrop blur, which
 * re-samples the live canvas on every frame.
 */
export function shouldLeanUi(quality: string, resolutionScale: number) {
    return quality !== "high" || resolutionScale < 1;
}

export function setLeanUi(on: boolean, root?: HTMLElement | null) {
    const el =
        root ??
        (typeof document !== "undefined" ? document.documentElement : null);
    if (!el) return;
    if (on) el.setAttribute("data-lean-ui", "");
    else el.removeAttribute("data-lean-ui");
}
