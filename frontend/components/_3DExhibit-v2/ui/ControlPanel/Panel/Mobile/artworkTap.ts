/**
 * A tap on an artwork in the 3D view, on a phone. It opens the work the
 * way a tap on its label does: the label for that work takes the tap
 * (takeArtworkTap) once the page shows it. A work with no label, or none
 * within `wait`, gets the old look-closer flight (preview) instead.
 *
 * Before this, every tap flew to the work and straight back to the floor
 * without its details (Rayan, 2026-12-04).
 */
export type ArtworkTap = {
    id: string;
    /** The camera's look-closer flight, out and back. */
    preview: () => void;
    /** Lets the engine follow the look again once the tap is resolved. */
    release?: () => void;
};

let pending: ArtworkTap | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function clear() {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
}

export function tapArtwork(tap: ArtworkTap, wait = 700) {
    clear();
    pending = tap;
    timer = setTimeout(() => {
        const unclaimed = pending;
        clear();
        unclaimed?.preview();
    }, wait);
    listeners.forEach((listener) => listener());
}

/** The pending tap on this work, now claimed; null when there is none. */
export function takeArtworkTap(id: string | undefined): ArtworkTap | null {
    if (!id || !pending || pending.id !== id) return null;
    const tap = pending;
    clear();
    return tap;
}

export function subscribeArtworkTap(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
