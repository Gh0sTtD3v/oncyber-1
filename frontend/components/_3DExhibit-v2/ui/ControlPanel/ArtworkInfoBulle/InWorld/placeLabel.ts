/**
 * Where the artwork label sits on screen: beside the artwork's bottom-right
 * corner, like a gallery label on the wall, its bottom on the artwork's
 * bottom edge, never lower. When that would leave the screen it slides
 * back inside,
 * keeping `margin` from every edge (and `bottomClear` from the bottom,
 * where the dock is).
 */
export interface ScreenRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

export function placeLabel(
    art: ScreenRect,
    label: { width: number; height: number },
    view: { width: number; height: number },
    { gap = 14, margin = 24, bottomClear = 96 } = {}
) {
    let x = art.right + gap;
    let y = art.bottom - label.height;
    // No room to the right: inside the artwork's bottom-right corner,
    // never under the artwork (that is the floor).
    if (x + label.width > view.width - margin) {
        x = art.right - label.width - gap;
        y = art.bottom - label.height - gap;
    }
    const maxX = view.width - margin - label.width;
    const maxY = view.height - bottomClear - label.height;
    x = Math.max(margin, Math.min(maxX, x));
    y = Math.max(margin, Math.min(maxY, art.bottom - label.height, y));
    return { x: Math.round(x), y: Math.round(y) };
}

/** The screen box of eight projected corners, or null when behind the eye. */
export function screenRect(
    corners: Array<{ x: number; y: number; z: number }>,
    view: { width: number; height: number }
): ScreenRect | null {
    let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
    for (const c of corners) {
        // Normalised device coordinates; z > 1 is behind the camera.
        if (c.z > 1) return null;
        const sx = ((c.x + 1) / 2) * view.width;
        const sy = ((1 - c.y) / 2) * view.height;
        left = Math.min(left, sx);
        right = Math.max(right, sx);
        top = Math.min(top, sy);
        bottom = Math.max(bottom, sy);
    }
    return { left, top, right, bottom };
}
