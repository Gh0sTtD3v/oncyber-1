// The figure's lips, modelled further than its own mouth shapes go. Its
// face has symmetric visemes (A, I, U, E, O) and moods; a visitor's lips
// move one side at a time, slide, press and roll. These shapes are built
// here from the face mesh itself and added to its resting positions each
// frame, under the figure's own morphs.
//
// Mesh space: the face looks along -z, the figure's left is -x, metres.

/** Where the mouth is on the full-form figure's face mesh. */
export const MOUTH = {
    x: 0.0006,
    y: 1.5359,
    z: -0.0927,
    /** From the middle to a corner. */
    half: 0.022,
    /** How far the upper and lower lips move in the figure's own A. */
    upperOpen: 0.0068,
    lowerOpen: 0.0135,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => {
    const t = clamp01(v);
    return t * t * (3 - 2 * t);
};

/**
 * How much a vertex belongs to one side, crossing over within half a
 * half-mouth of the middle; the two sides always add up to 1, so both
 * together are the whole shape. `side` is -1 for the figure's left (-x),
 * 1 for its right.
 */
const sideOf = (u, side) => smooth(0.5 + side * u);

/** Every shape this rig adds, by the name its drive uses. */
export const LIP_SHAPES = [
    "smileL",
    "smileR",
    "frownL",
    "frownR",
    "stretchL",
    "stretchR",
    "upperUpL",
    "upperUpR",
    "lowerDownL",
    "lowerDownR",
    "shift",
    "press",
    "rollUpper",
    "rollLower",
    "shrugUpper",
    "shrugLower",
];

/**
 * Build the shapes for one face mesh: for each vertex near the mouth, a
 * delta per shape. `rest` is the mesh's untouched positions; `morph(name)`
 * gives one of the figure's own relative morphs (or null).
 */
export function buildLipShapes(rest, morph, mouth = MOUTH) {
    const open = morph("MTH_A");
    const fun = morph("MTH_Fun");
    const sorrow = morph("MTH_Sorrow");
    const count = rest.length / 3;
    const verts = [];
    const deltas = Object.fromEntries(LIP_SHAPES.map((name) => [name, []]));
    for (let i = 0; i < count; i++) {
        const x = rest[i * 3];
        const y = rest[i * 3 + 1];
        const z = rest[i * 3 + 2];
        const dx = x - mouth.x;
        const dy = y - mouth.y;
        if (Math.abs(dx) > 0.055 || Math.abs(dy) > 0.04 || z > -0.05) continue;
        const u = dx / mouth.half;
        // Upper and lower lip, as the figure's own A moves them.
        const aY = open ? open[i * 3 + 1] : 0;
        const upper = clamp01(aY / mouth.upperOpen);
        const lower = clamp01(-aY / mouth.lowerOpen);
        // The lips proper: near the line between them, not the chin.
        const nearLine = smooth(1 - Math.abs(dy) / 0.012);
        const lips = nearLine * smooth(1.25 - Math.abs(u) * 0.75);
        // A soft disc around the mouth.
        const ring = smooth(1 - Math.hypot(dx / 0.04, dy / 0.028));
        // The corners.
        const corner = (side) =>
            Math.exp(
                -(((dx - side * mouth.half) ** 2 + dy * dy) / (0.011 * 0.011))
            );
        if (!(ring > 0 || upper > 0 || lower > 0)) continue;
        const at = verts.length;
        verts.push(i);
        const put = (name, vx, vy, vz) => {
            deltas[name][at * 3] = vx;
            deltas[name][at * 3 + 1] = vy;
            deltas[name][at * 3 + 2] = vz;
        };
        const split = (name, source, side) =>
            source
                ? put(
                      name,
                      source[i * 3] * sideOf(u, side),
                      source[i * 3 + 1] * sideOf(u, side),
                      source[i * 3 + 2] * sideOf(u, side)
                  )
                : put(name, 0, 0, 0);
        // A smile or a frown on one side: the figure's own, halved.
        split("smileL", fun, -1);
        split("smileR", fun, 1);
        split("frownL", sorrow, -1);
        split("frownR", sorrow, 1);
        // A corner drawn outward and a little back.
        put(
            "stretchL",
            -0.004 * corner(-1),
            -0.0005 * corner(-1),
            0.0015 * corner(-1)
        );
        put(
            "stretchR",
            0.004 * corner(1),
            -0.0005 * corner(1),
            0.0015 * corner(1)
        );
        // One side of the upper lip lifted, of the lower lip dropped.
        const up = upper * lips;
        const down = lower * nearLine * smooth(1.2 - Math.abs(u) * 0.7);
        put(
            "upperUpL",
            0,
            0.0045 * up * sideOf(u, -1),
            -0.0006 * up * sideOf(u, -1)
        );
        put(
            "upperUpR",
            0,
            0.0045 * up * sideOf(u, 1),
            -0.0006 * up * sideOf(u, 1)
        );
        put(
            "lowerDownL",
            0,
            -0.0055 * down * sideOf(u, -1),
            -0.0006 * down * sideOf(u, -1)
        );
        put(
            "lowerDownR",
            0,
            -0.0055 * down * sideOf(u, 1),
            -0.0006 * down * sideOf(u, 1)
        );
        // The whole mouth slid toward the figure's right (+x).
        put("shift", 0.0075 * ring, 0, 0.0012 * ring * Math.sign(dx) * -1);
        // Lips pressed: each toward the line between them, and thinner.
        put(
            "press",
            0,
            -0.0016 * up + 0.0016 * lower * nearLine,
            0.0012 * (up + lower * nearLine)
        );
        // Lips rolled in over the teeth.
        put("rollUpper", 0, -0.0018 * up, 0.0035 * up);
        put(
            "rollLower",
            0,
            0.0022 * lower * nearLine,
            0.0035 * lower * nearLine
        );
        // Lips pushed up and out (a pout, a doubtful shrug).
        put("shrugUpper", 0, 0.0016 * up, -0.0022 * up);
        put(
            "shrugLower",
            0,
            0.003 * lower * nearLine,
            -0.0028 * lower * nearLine
        );
    }
    for (const name of LIP_SHAPES)
        deltas[name] = Float32Array.from(deltas[name], (v) => v ?? 0);
    return { verts: Uint32Array.from(verts), deltas };
}

/**
 * Write the lips into `positions` (the mesh's live position array) for a
 * drive: each shape's weight, any of them missing as 0. Only the mouth's
 * vertices are written: rest plus every weighted delta.
 */
export function applyLips(positions, rest, shapes, drive) {
    const { verts, deltas } = shapes;
    const used = LIP_SHAPES.filter((name) => drive[name]);
    for (let k = 0; k < verts.length; k++) {
        const i = verts[k] * 3;
        let x = rest[i];
        let y = rest[i + 1];
        let z = rest[i + 2];
        for (const name of used) {
            const w = drive[name];
            const d = deltas[name];
            x += d[k * 3] * w;
            y += d[k * 3 + 1] * w;
            z += d[k * 3 + 2] * w;
        }
        positions[i] = x;
        positions[i + 1] = y;
        positions[i + 2] = z;
    }
}
