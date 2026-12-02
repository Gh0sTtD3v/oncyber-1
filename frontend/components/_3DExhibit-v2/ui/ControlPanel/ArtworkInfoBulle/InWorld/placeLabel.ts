/**
 * Where the artwork label sits on screen: beside the artwork's bottom-right
 * corner, like a gallery label on the wall, its bottom on the artwork's
 * bottom edge, never lower. When that would leave the screen it slides
 * back inside,
 * keeping `margin` from every edge (and `bottomClear` from the bottom,
 * where the dock is).
 */
/** A picture's caption sits this share of its height under its edge. */
export const PICTURE_OUTSET = 0.01;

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
    { gap = 14, margin = 24, bottomClear = 96, onPicture = false } = {}
) {
    let x = art.right + gap;
    let y = art.bottom - label.height;
    // A picture: just under its bottom-left corner, 1% of its height out,
    // like a caption on the wall.
    if (onPicture) {
        x = art.left;
        y = art.bottom + (art.bottom - art.top) * PICTURE_OUTSET;
    }
    // No room to the right: inside the artwork's bottom-right corner,
    // never under the artwork (that is the floor).
    if (!onPicture && x + label.width > view.width - margin) {
        x = art.right - label.width - gap;
        y = art.bottom - label.height - gap;
    }
    const maxX = view.width - margin - label.width;
    const maxY = view.height - bottomClear - label.height;
    x = Math.max(margin, Math.min(maxX, x));
    // A 3D artwork's label never goes below its base (that is the floor).
    const lowest = onPicture ? maxY : Math.min(maxY, art.bottom - label.height);
    y = Math.max(margin, Math.min(lowest, y));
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

type Vec = { x: number; y: number; z: number };

/**
 * How far a box with half-sizes `half` reaches along a camera axis (unit
 * length): its silhouette's half-width as the camera sees it, at its centre.
 */
export function reachAlong(half: Vec, axis: Vec) {
    return (
        half.x * Math.abs(axis.x) +
        half.y * Math.abs(axis.y) +
        half.z * Math.abs(axis.z)
    );
}

/**
 * Whether a box is a flat face (a picture, a video): its thinnest side is
 * a small share of its widest.
 */
export function isFlat(size: Vec) {
    const sides = [size.x, size.y, size.z].sort((a, b) => a - b);
    return sides[0] <= sides[2] * 0.08;
}
