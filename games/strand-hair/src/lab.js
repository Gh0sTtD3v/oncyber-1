// What the lab offers and how its camera turns, as plain data and pure
// functions: the cuts the figure's hair is grown in, its colours, and the
// orbit the visitor drives. Tested in test/lab.test.js.

/**
 * Cuts the hair is grown in: options for the figure's `growGroom`. Each
 * `cut` is where the hair ends, in degrees up from the head's middle, at
 * eight places round it (in front, over the brow, temple, sideburn, before
 * the ear, over it, behind it, behind).
 */
export const CUTS = [
    { id: "tousled", label: "Tousled", grow: {} },
    {
        id: "cropped",
        label: "Cropped",
        grow: {
            cut: [6, 2, -4, -18, -20, -14, -28, -36],
            volume: 0.1,
            ragged: 4,
            wave: 0.02,
        },
    },
    {
        id: "long",
        label: "Long",
        grow: {
            cut: [-16, -24, -60, -80, -85, -85, -88, -88],
            volume: 0.2,
            ragged: 9,
            wave: 0.05,
            waves: 1.8,
            whorl: [180, 70],
        },
    },
];

/** Root and tip colours. */
export const COLOURS = [
    { id: "espresso", label: "Espresso", root: "#1d1418", tip: "#3a2a2c" },
    { id: "black", label: "Black", root: "#0c0b0d", tip: "#24222a" },
    { id: "auburn", label: "Auburn", root: "#3a140c", tip: "#8a3a1c" },
    { id: "honey", label: "Honey", root: "#5a3c1c", tip: "#c89a5a" },
    { id: "silver", label: "Silver", root: "#6c6a72", tip: "#d4d2da" },
    { id: "rose", label: "Rose", root: "#6a2040", tip: "#e07aa8" },
];

/** How far the camera may stand from the head, in metres. */
export const NEAR = 0.45;
export const FAR = 12;

/** Where the camera starts: three-quarters round, a little above. */
export const START = { yaw: 0.6, pitch: 0.12, distance: 1.1 };

/** Turning rates: radians a second, and the share of distance a second. */
export const RATES = { turn: 1.6, zoom: 1.1, idleTurn: 0.12, idleAfter: 4 };

export function createOrbit(start = START) {
    return { ...start, idle: 0 };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * One step of the orbit. `turn` and `zoom` are held axes (-1 to 1: right
 * and closer are positive); `dragX`, `dragY` are drags this frame in
 * hundreds of pixels. With nothing pressed for a while it turns slowly
 * on its own; `hold` keeps it where it is.
 */
export function stepOrbit(
    orbit,
    seconds,
    { turn = 0, zoom = 0, dragX = 0, dragY = 0, hold = false } = {}
) {
    // Held still (arriving, or typing in chat): it neither moves nor idles.
    if (hold) {
        orbit.idle = 0;
        return orbit;
    }
    const touched = turn || zoom || dragX || dragY;
    orbit.idle = touched ? 0 : orbit.idle + seconds;
    orbit.yaw += turn * RATES.turn * seconds + dragX * 1.2;
    orbit.pitch = clamp(orbit.pitch + dragY * 0.8, -0.35, 1.2);
    orbit.distance = clamp(
        orbit.distance * Math.exp(-zoom * RATES.zoom * seconds),
        NEAR,
        FAR
    );
    if (orbit.idle > RATES.idleAfter) orbit.yaw += RATES.idleTurn * seconds;
    orbit.yaw = ((orbit.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return orbit;
}

/**
 * Where the camera stands and looks, from the head's middle `head` ([x, y,
 * z]) and which way the figure faces (`forward` +1 or -1 on z). Close up
 * it looks at the head; further back it drops to the body's middle, so the
 * whole figure is in view.
 */
export function orbitView(orbit, head, forward = 1) {
    const away = clamp((orbit.distance - 0.9) / 2.6, 0, 1);
    const target = [head[0], head[1] - 0.72 * away, head[2]];
    const d = orbit.distance;
    const c = Math.cos(orbit.pitch);
    return {
        position: [
            target[0] + Math.sin(orbit.yaw) * c * d,
            target[1] + Math.sin(orbit.pitch) * d,
            target[2] + Math.cos(orbit.yaw) * c * d * forward,
        ],
        target,
    };
}

export const next = (list, index) => (index + 1) % list.length;
