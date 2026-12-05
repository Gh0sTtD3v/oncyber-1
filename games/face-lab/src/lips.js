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

// Following the visitor's own lips. The page can send the outline of their
// lips with each reading (40 points, docs/games/media.md); from how far
// each has moved since the lips were last at rest, the figure's lips are
// moved point for point, and the skin around them with them. Where this
// rules, the figure's own mouth morphs are taken back out of the lips (the
// GPU adds them on top), so its mouth is the visitor's and not both.

/** The page's points, as four runs from one corner to the other. */
const RUN_POINTS = {
    outerUpper: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    outerLower: [0, 11, 12, 13, 14, 15, 16, 17, 18, 19, 10],
    innerUpper: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
    innerLower: [20, 31, 32, 33, 34, 35, 36, 37, 38, 39, 30],
};
const RUNS = Object.keys(RUN_POINTS);
/** Each run is sampled at this many places from corner to corner. */
export const LIP_GRID = 25;

/** The line between the lips, falling a little toward the corners. */
const seamAt = (u) => -0.003 * u * u;
/** How full each lip is at `u`: upper and lower, to the lip's edge. */
const upperFull = (u) => 0.0085 * (1 - u * u) + 0.002;
const lowerFull = (u) => 0.0085 * (1 - u * u) + 0.002;

/**
 * For each of the rig's vertices (`verts`, from buildLipShapes): which lip
 * it follows, where along it, how far from the opening to the lip's outer
 * edge, and how much it follows at all (1 on the lips, fading over the
 * skin around them and to nothing inside the mouth).
 */
export function buildLipTrack(rest, open, verts, mouth = MOUTH) {
    const n = verts.length;
    const lower = new Uint8Array(n);
    const at = new Float32Array(n);
    const outer = new Float32Array(n);
    const weight = new Float32Array(n);
    for (let k = 0; k < n; k++) {
        const i = verts[k];
        const dx = rest[i * 3] - mouth.x;
        const dy = rest[i * 3 + 1] - mouth.y;
        const z = rest[i * 3 + 2];
        const u = dx / mouth.half;
        const uc = Math.max(-1, Math.min(1, u));
        const above = dy - seamAt(uc);
        const aY = open ? open[i * 3 + 1] : 0;
        const isLower = aY < -0.0005 || (Math.abs(aY) <= 0.0005 && above < 0);
        const full = isLower ? lowerFull(uc) : upperFull(uc);
        const off = Math.abs(above);
        lower[k] = isLower ? 1 : 0;
        at[k] = ((uc + 1) / 2) * (LIP_GRID - 1);
        outer[k] = clamp01(off / full);
        // Beyond the lip's edge and beyond the corners the skin follows
        // less; inside the mouth (the teeth, the far side of the lips)
        // not at all.
        const fy = smooth(1 - Math.max(0, off - full) / 0.009);
        const fx = smooth(
            1 - (Math.max(0, Math.abs(u) - 1) * mouth.half) / 0.009
        );
        const front = mouth.z + 12 * dx * dx;
        const fz = smooth(1 - (z - front - 0.014) / 0.01);
        weight[k] = fx * fy * fz;
    }
    return { lower, at, outer, weight };
}

/**
 * How far the visitor's lips have moved from `rest`, as the figure's
 * mesh moves: for each run, LIP_GRID samples of x, y, z, in metres, from
 * the figure's left corner (-x) to its right. Their mouth is scaled to
 * the figure's by its width at rest. `mirror` as the face lab's.
 * `opening: false` leaves out how far the lips part (see below).
 */
export function lipCurves(
    points,
    rest,
    { mirror = true, gain = 1, depth = 0.5, mouth = MOUTH, opening = true } = {}
) {
    const side = mirror ? 1 : -1;
    const x = (p, k) => p[k * 3];
    // The visitor's corners at rest: their middle and half-width.
    const middle = (x(rest, 0) + x(rest, 10)) / 2;
    const half = Math.abs(x(rest, 10) - x(rest, 0)) / 2 || 1;
    const scale = (mouth.half / half) * gain;
    const out = new Float32Array(RUNS.length * LIP_GRID * 3);
    RUNS.forEach((run, r) => {
        // Knots along the run by where each point sat at rest, sorted.
        const knots = RUN_POINTS[run]
            .map((k) => ({
                u: side * ((x(rest, k) - middle) / half),
                d: [
                    side * (points[k * 3] - rest[k * 3]),
                    points[k * 3 + 1] - rest[k * 3 + 1],
                    -depth * (points[k * 3 + 2] - rest[k * 3 + 2]),
                ],
            }))
            .sort((a, b) => a.u - b.u);
        if (!opening) {
            // Without the opening: how far the lip's middle moved up or
            // down is taken off, most in the middle and none at the
            // corners, as an opening jaw moves it. The figure's own
            // open shape carries that, with its teeth and jaw.
            const middles = knots.filter((k) => Math.abs(k.u) < 0.35);
            const lift =
                middles.reduce((sum, k) => sum + k.d[1], 0) /
                Math.max(1, middles.length);
            for (const k of knots) k.d[1] -= lift * Math.max(0, 1 - k.u * k.u);
        }
        let j = 0;
        for (let g = 0; g < LIP_GRID; g++) {
            const u = (g / (LIP_GRID - 1)) * 2 - 1;
            while (j < knots.length - 2 && knots[j + 1].u < u) j++;
            const a = knots[j];
            const b = knots[j + 1];
            const t = clamp01((u - a.u) / (b.u - a.u || 1));
            for (let c = 0; c < 3; c++)
                out[(r * LIP_GRID + g) * 3 + c] =
                    (a.d[c] + (b.d[c] - a.d[c]) * t) * scale;
        }
    });
    return out;
}

/**
 * The figure's lips where the visitor's are: each tracked vertex at rest,
 * plus its share of the visitor's movement, less its share of `cancel`
 * (what the GPU's mouth morphs add there beyond the resting face, per
 * vertex), so on the lips only the visitor's movement shows. Vertices the
 * track does not hold keep the shapes' drive (applyLips).
 */
export function trackLips(positions, rest, shapes, track, curves, cancel) {
    const { verts } = shapes;
    const { lower, at, outer, weight } = track;
    const sample = (run, g, c) => curves[(run * LIP_GRID + g) * 3 + c];
    for (let k = 0; k < verts.length; k++) {
        const i = verts[k] * 3;
        const f = weight[k];
        if (!(f > 0)) {
            positions[i] = rest[i];
            positions[i + 1] = rest[i + 1];
            positions[i + 2] = rest[i + 2];
            continue;
        }
        const g0 = Math.floor(at[k]);
        const g1 = Math.min(LIP_GRID - 1, g0 + 1);
        const t = at[k] - g0;
        // innerUpper 2, innerLower 3; outerUpper 0, outerLower 1.
        const inner = lower[k] ? 3 : 2;
        const outerRun = lower[k] ? 1 : 0;
        const o = outer[k];
        for (let c = 0; c < 3; c++) {
            const a = sample(inner, g0, c) * (1 - t) + sample(inner, g1, c) * t;
            const b =
                sample(outerRun, g0, c) * (1 - t) + sample(outerRun, g1, c) * t;
            positions[i + c] =
                rest[i + c] + f * (a + (b - a) * o - cancel[k * 3 + c]);
        }
    }
}

/**
 * What a mesh's morphs add at the rig's vertices: `morphs` is a list of
 * `[array, weight]` (relative deltas and influence). Into `out`.
 */
export function morphSum(out, verts, morphs) {
    out.fill(0);
    for (const [array, w] of morphs) {
        if (!w) continue;
        for (let k = 0; k < verts.length; k++) {
            const i = verts[k] * 3;
            out[k * 3] += array[i] * w;
            out[k * 3 + 1] += array[i + 1] * w;
            out[k * 3 + 2] += array[i + 2] * w;
        }
    }
    return out;
}
