/** The lobby and the game SDK render this same thumbpad. CSS pixels. */
export const TOUCH = {
    diameter: 88,
    thumb: 34,
    stickRadius: 30,
    travel: 22,
    left: 22,
    bottom: 184,
    // tokens-ok: shared border token exported to standalone games without frontend imports.
    border: "#ffffff1f",
    // tokens-ok: shared background token exported to standalone games without frontend imports.
    background: "#111318b3",
    // tokens-ok: shared knob token exported to standalone games without frontend imports.
    knob: "#d8dce04d",
} as const;

/** A touch stick: pixels from its centre to { strafe, forward }, at most length 1. */
export function stickVector(
    dx: number,
    dy: number,
    radius: number = TOUCH.stickRadius
) {
    let strafe = dx / radius,
        forward = dy / radius;
    const length = Math.hypot(strafe, forward);
    if (length > 1) {
        strafe /= length;
        forward /= length;
    }
    return { strafe, forward };
}

/**
 * A thumb on the stick turns the view as the arrows do (Rayan,
 * 2026-12-04): its sideways part turns the camera while walking, less as
 * it points back and not at all straight back. `x` is right, `y` is back,
 * both -1 to 1. Returns radians to add to the yaw (positive turns left).
 */
export function touchFollowTurn(x: number, y: number, dt: number) {
    const length = Math.hypot(x, y);
    if (length < 0.05 || !Number.isFinite(dt) || dt <= 0) return 0;
    const back = Math.max(0, y / length);
    return -x * (1 - back) * (Math.PI / 2) * Math.min(dt, 0.1);
}
