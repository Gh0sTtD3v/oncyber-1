/**
 * Sets a groom made for another head on a figure's: the head a strand
 * reconstruction grows hair on is a real adult's, a figure's is rounder
 * and larger, so a groom is not simply scaled.
 *
 * How: the roots of the groom lie on its head's scalp, so an ellipsoid
 * fitted to them stands for that scalp; each root is moved to the
 * figure's skin the same way from the middle, and the rest of its strand
 * comes with it, stretched as the two scalps differ along each axis.
 * Then no place of any strand is left inside the figure's head (or the
 * neck below it).
 */
import type { Scalp } from "../hair";
import type { Groom, V3 } from "./groom";

export interface GroomFrame {
    /**
     * Which way the groom's axes point, as the head's: `left` is +1 if
     * its x grows to the head's left (the viewer's right, seen from in
     * front), `forward` +1 if its z grows towards the face. Its y is up.
     * The canonical frame of the strand reconstruction (x right as seen,
     * y up, z to the face) is `{ left: 1, forward: 1 }`.
     */
    left: number;
    forward: number;
}

export const CANONICAL_FRAME: GroomFrame = { left: 1, forward: 1 };

export interface FitOptions {
    frame?: GroomFrame;
    /** How far off the skin a strand keeps, in metres. */
    clearance?: number;
}

/** An ellipsoid with its axes along x, y and z. */
export interface Ellipsoid {
    centre: V3;
    radii: V3;
}

/**
 * The ellipsoid along the axes that best passes through `points`, by
 * least squares on a·x² + b·y² + c·z² + d·x + e·y + f·z = 1. Null where
 * the points do not make one (too few, or all on a plane).
 */
export function fitEllipsoid(points: V3[]): Ellipsoid | null {
    if (points.length < 9) return null;
    // Centred and scaled first, so the sums stay well-conditioned.
    const mean: V3 = [0, 0, 0];
    for (const p of points) for (let c = 0; c < 3; c++) mean[c] += p[c];
    for (let c = 0; c < 3; c++) mean[c] /= points.length;
    let spread = 0;
    for (const p of points)
        spread = Math.max(
            spread,
            Math.hypot(p[0] - mean[0], p[1] - mean[1], p[2] - mean[2])
        );
    if (!spread) return null;
    const A = Array.from({ length: 6 }, () => new Float64Array(6));
    const B = new Float64Array(6);
    for (const p of points) {
        const [x, y, z] = [0, 1, 2].map((c) => (p[c] - mean[c]) / spread);
        const row = [x * x, y * y, z * z, x, y, z];
        for (let i = 0; i < 6; i++) {
            B[i] += row[i];
            for (let j = 0; j < 6; j++) A[i][j] += row[i] * row[j];
        }
    }
    const s = solve(A, B);
    if (!s) return null;
    const [a, b, c, d, e, f] = s;
    if (!(a > 0 && b > 0 && c > 0)) return null;
    const centre: V3 = [-d / (2 * a), -e / (2 * b), -f / (2 * c)];
    const g = 1 + (d * d) / (4 * a) + (e * e) / (4 * b) + (f * f) / (4 * c);
    if (!(g > 0)) return null;
    return {
        centre: [
            mean[0] + centre[0] * spread,
            mean[1] + centre[1] * spread,
            mean[2] + centre[2] * spread,
        ],
        radii: [
            Math.sqrt(g / a) * spread,
            Math.sqrt(g / b) * spread,
            Math.sqrt(g / c) * spread,
        ],
    };
}

/** Gaussian elimination with partial pivoting; null if singular. */
function solve(A: Float64Array[], B: Float64Array): number[] | null {
    const n = B.length;
    const m = A.map((row, i) => [...row, B[i]]);
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let r = col + 1; r < n; r++)
            if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
        if (Math.abs(m[pivot][col]) < 1e-12) return null;
        [m[col], m[pivot]] = [m[pivot], m[col]];
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const k = m[r][col] / m[col][col];
            for (let c = col; c <= n; c++) m[r][c] -= k * m[col][c];
        }
    }
    return m.map((row, i) => row[n] / row[i]);
}

const unit = (v: V3): V3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
};

/**
 * A groom set on a figure's head: a new groom in the space the figure's
 * meshes are in, and how it was set (for a report).
 */
export function fitGroom(groom: Groom, scalp: Scalp, options: FitOptions = {}) {
    const frame = options.frame ?? CANONICAL_FRAME;
    const clearance = options.clearance ?? 0.0015;
    const { count, points } = groom;
    const src = groom.position;
    // The groom in the head's axes ([left, up, forward]).
    const head = (i: number): V3 => [
        src[i * 3] * frame.left,
        src[i * 3 + 1],
        src[i * 3 + 2] * frame.forward,
    ];
    const roots: V3[] = [];
    for (let s = 0; s < count; s++) roots.push(head(s * points));
    const theirs = fitEllipsoid(roots);
    if (!theirs)
        throw new Error("The groom's roots do not lie on anything like a head");
    // Where each root lies on its head's ellipsoid, as a way out of the
    // middle of a ball the ellipsoid is squeezed from.
    const ways = roots.map((r) =>
        unit([
            (r[0] - theirs.centre[0]) / theirs.radii[0],
            (r[1] - theirs.centre[1]) / theirs.radii[1],
            (r[2] - theirs.centre[2]) / theirs.radii[2],
        ])
    );
    // Each root goes to the same place on the figure's scalp, taken as an
    // ellipsoid too, and then onto its skin from the scalp's middle.
    // Which ellipsoid that is depends on where the roots land, so it is
    // found by going round a few times, starting from a ball.
    let ours: Ellipsoid = {
        centre: [0, 0, 0],
        radii: [scalp.size, scalp.size, scalp.size],
    };
    let onSkin: V3[] = [];
    for (let round = 0; round < 6; round++) {
        onSkin = ways.map((w) => {
            const d = unit([
                ours.centre[0] + w[0] * ours.radii[0],
                ours.centre[1] + w[1] * ours.radii[1],
                ours.centre[2] + w[2] * ours.radii[2],
            ]);
            const far = scalp.skin(d);
            return [d[0] * far, d[1] * far, d[2] * far] as V3;
        });
        ours = fitEllipsoid(onSkin) ?? ours;
    }
    const stretch: V3 = [0, 1, 2].map(
        (c) => ours.radii[c] / theirs.radii[c]
    ) as V3;
    const position = new Float32Array(src.length);
    for (let s = 0; s < count; s++) {
        const root = roots[s];
        const target = onSkin[s];
        for (let k = 0; k < points; k++) {
            const i = s * points + k;
            const p = head(i);
            // Relative to the middle of the figure's scalp, head axes.
            let q: V3 = [
                target[0] + (p[0] - root[0]) * stretch[0],
                target[1] + (p[1] - root[1]) * stretch[1],
                target[2] + (p[2] - root[2]) * stretch[2],
            ];
            // Out of the head: the root sits on the skin, the rest of
            // the strand keeps a little off it.
            const far = Math.hypot(q[0], q[1], q[2]);
            const d = unit(q);
            const least = k ? scalp.skin(d) + clearance : 0;
            if (far < least) q = [d[0] * least, d[1] * least, d[2] * least];
            const at = scalp.at(q, Math.hypot(q[0], q[1], q[2]));
            position[i * 3] = at[0];
            position[i * 3 + 1] = at[1];
            position[i * 3 + 2] = at[2];
        }
    }
    return {
        groom: { count, points, position } as Groom,
        theirs,
        ours,
        stretch,
    };
}

/** How far in metres a groom's places are spread, to tell mm from m. */
export function spanOf(groom: Groom) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 1; i < groom.position.length; i += 3) {
        lo = Math.min(lo, groom.position[i]);
        hi = Math.max(hi, groom.position[i]);
    }
    return hi - lo;
}

/** A groom in millimetres (as the canonical frame is) made metres. */
export function inMetres(groom: Groom): Groom {
    if (spanOf(groom) < 5) return groom;
    return {
        ...groom,
        position: groom.position.map((v) => v / 1000),
    };
}

/**
 * A groom worn on a figure, in the reconstruction's canonical frame:
 * millimetres from the middle of the scalp, x to the head's left, y up,
 * z to the face. What a groom grown here is written out in, to be read
 * by tools that read strand files (and back, by `fitGroom`).
 */
export function toCanonical(groom: Groom, scalp: Scalp): Groom {
    const position = new Float32Array(groom.position.length);
    for (let i = 0; i < position.length; i += 3) {
        const d = scalp.out([
            groom.position[i] - scalp.centre[0],
            groom.position[i + 1] - scalp.centre[1],
            groom.position[i + 2] - scalp.centre[2],
        ]);
        position[i] = d[0] * 1000;
        position[i + 1] = d[1] * 1000;
        position[i + 2] = d[2] * 1000;
    }
    return { count: groom.count, points: groom.points, position };
}
