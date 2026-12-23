import { TriangleTree } from "./bake";
import type { FigureLandmarks, FigureRim } from "./format";
import type { FaceChin, FaceFeature, FaceLandmark, FaceNose } from "./style";

/**
 * The geometry a style needs from a figure, and does to it: where its
 * eyes and mouth open, the reshaping of its face, and where its brows
 * lie. Plain arrays, in the space the figure's vertices are stored in.
 */

export type V2 = [number, number];
export type V3 = [number, number, number];

/** Points an opening's edge is described by: half above, half below. */
export const RIM_POINTS = 24;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};
const point = (array: ArrayLike<number>, v: number): V3 => [
    array[v * 3],
    array[v * 3 + 1],
    array[v * 3 + 2],
];

/** An opening in the face (an eye, the mouth) in a flat frame of its own. */
export interface OpeningFrame {
    centre: V3;
    /** From its first corner to its far one; up; and out of the face. */
    across: V3;
    up: V3;
    out: V3;
    /**
     * Its edge in that frame, `RIM_POINTS` of them from the first corner:
     * the upper edge to the far corner, then the lower edge back.
     */
    rim: V2[];
}

/** Points evenly spaced along a line of points. */
export function resample(points: V2[], count: number): V2[] {
    const lengths = [0];
    for (let i = 1; i < points.length; i++)
        lengths.push(
            lengths[i - 1] +
                Math.hypot(
                    points[i][0] - points[i - 1][0],
                    points[i][1] - points[i - 1][1]
                )
        );
    const total = lengths[lengths.length - 1];
    const out: V2[] = [];
    let at = 1;
    for (let k = 0; k < count; k++) {
        const want = (total * k) / (count - 1);
        while (at < points.length - 1 && lengths[at] < want) at++;
        const span = lengths[at] - lengths[at - 1] || 1;
        const t = Math.min(1, Math.max(0, (want - lengths[at - 1]) / span));
        out.push([
            points[at - 1][0] + (points[at][0] - points[at - 1][0]) * t,
            points[at - 1][1] + (points[at][1] - points[at - 1][1]) * t,
        ]);
    }
    return out;
}

/** Round a line of points off, keeping its two ends (corner cutting). */
export function roundOff(points: V2[], passes = 2): V2[] {
    let line = points;
    for (let pass = 0; pass < passes; pass++) {
        const next: V2[] = [line[0]];
        for (let i = 0; i < line.length - 1; i++) {
            const a = line[i];
            const b = line[i + 1];
            next.push(
                [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
                [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]
            );
        }
        next.push(line[line.length - 1]);
        line = next;
    }
    return line;
}

/**
 * The frame of an opening, from the vertices round it. `forwardZ` is
 * which way the figure faces along z, +1 or -1.
 */
export function openingFrame(
    position: ArrayLike<number>,
    normal: ArrayLike<number>,
    rim: FigureRim,
    forwardZ: number
): OpeningFrame {
    const points = rim.loop.map((v) => point(position, v));
    const centre: V3 = [0, 0, 0];
    for (const p of points)
        for (let k = 0; k < 3; k++) centre[k] += p[k] / points.length;
    // Out of the face: square to the opening where it has an area (an
    // eye), otherwise the way the skin round it faces (a closed mouth).
    const area: V3 = [0, 0, 0];
    let around = 0;
    points.forEach((p, i) => {
        const q = points[(i + 1) % points.length];
        const c = cross(sub(p, centre), sub(q, centre));
        for (let k = 0; k < 3; k++) area[k] += c[k] / 2;
        around += Math.hypot(...sub(q, p));
    });
    let out = unit(area);
    if (Math.hypot(...area) < 0.01 * around * around) {
        const sum: V3 = [0, 0, 0];
        for (const v of rim.loop)
            for (let k = 0; k < 3; k++) sum[k] += normal[v * 3 + k];
        out = unit(sum);
    }
    if (out[2] * forwardZ < 0) out = [-out[0], -out[1], -out[2]];
    const span = sub(points[rim.turn], points[0]);
    const along = dot(span, out);
    const across = unit([
        span[0] - out[0] * along,
        span[1] - out[1] * along,
        span[2] - out[2] * along,
    ]);
    let up = cross(across, out);
    if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
    const flat = points.map((p): V2 => {
        const d = sub(p, centre);
        return [dot(d, across), dot(d, up)];
    });
    const half = RIM_POINTS / 2;
    // The edges as curves: the mesh's own corners are rounded off, so
    // lines drawn along them are smooth.
    const upper = resample(roundOff(flat.slice(0, rim.turn + 1)), half + 1);
    const lower = resample(
        roundOff([...flat.slice(rim.turn), flat[0]]),
        half + 1
    );
    return {
        centre,
        across,
        up,
        out,
        rim: [...upper.slice(0, half), ...lower.slice(0, half)],
    };
}

/**
 * Landmarks of the face, with the figure folded onto one side (x is the
 * distance from its middle), so that one description serves both halves.
 */
export type FaceMarks = Record<FaceLandmark, V3>;

export function faceMarks(
    position: ArrayLike<number>,
    isSkin: (vertex: number) => boolean,
    landmarks: FigureLandmarks,
    forwardZ: number
): FaceMarks {
    const mean = (vertices: number[]): V3 => {
        const sum: V3 = [0, 0, 0];
        for (const v of vertices) {
            sum[0] += Math.abs(position[v * 3]) / vertices.length;
            sum[1] += position[v * 3 + 1] / vertices.length;
            sum[2] += position[v * 3 + 2] / vertices.length;
        }
        return sum;
    };
    const eye = mean([
        ...landmarks.eyes.left.loop,
        ...landmarks.eyes.right.loop,
    ]);
    const lips = mean(landmarks.mouth.loop);
    let nose: V3 = [0, 0, -Infinity * forwardZ];
    let chin: V3 = [0, 0, -Infinity * forwardZ];
    let widest = 0;
    const count = position.length / 3;
    for (let v = 0; v < count; v++) {
        if (!isSkin(v)) continue;
        const p = point(position, v);
        widest = Math.max(widest, Math.abs(p[0]));
        const further = (than: V3) => p[2] * forwardZ > than[2] * forwardZ;
        if (Math.abs(p[0]) < 0.006 && p[1] > lips[1] && p[1] < eye[1]) {
            if (further(nose)) nose = p;
        } else if (Math.abs(p[0]) < 0.01 && p[1] < lips[1] - 0.006)
            if (further(chin)) chin = p;
    }
    const side: number[] = [];
    for (let v = 0; v < count; v++)
        if (isSkin(v) && Math.abs(position[v * 3]) > widest * 0.92)
            side.push(v);
    const ear = side.length ? mean(side) : ([widest, eye[1], 0] as V3);
    return {
        eye,
        nose: [0, nose[1], nose[2]],
        mouth: [0, lips[1], lips[2]],
        chin: [0, chin[1], chin[2]],
        ear,
        // The corner of the jaw: level with the mouth, under the ear.
        jaw: [
            ear[0] * 0.72,
            lips[1] + (chin[1] - lips[1]) * 0.1,
            (ear[2] + nose[2]) / 2,
        ],
    };
}

/** Vertices and the offsets that expressions move them by. */
export interface ShapeGeometry {
    position: Float32Array;
    /** Each morph as an offset from `position`, three numbers a vertex. */
    morphs: Float32Array[];
    /** The vertices' normals, where a reshaping should turn them too. */
    normal?: Float32Array;
}

/** The morphs an expression is stored as: itself, or its parts. */
function storedMorphs(
    geometry: ShapeGeometry,
    names: string[],
    composites: Record<string, string[]>,
    name: string
): Float32Array[] {
    const index = names.findIndex((n) => n.endsWith(name));
    if (index >= 0) return [geometry.morphs[index]].filter(Boolean);
    if (!composites[name])
        throw new Error(`The figure has no expression called ${name}`);
    return composites[name].flatMap((part) =>
        storedMorphs(geometry, names, composites, part)
    );
}

/**
 * One expression as how far it moves each vertex, whether the figure
 * stores it whole or as parts.
 */
export function expressionOf(
    geometry: ShapeGeometry,
    names: string[],
    name: string,
    composites: Record<string, string[]> = {}
) {
    const whole = new Float32Array(geometry.position.length);
    for (const morph of storedMorphs(geometry, names, composites, name))
        for (let i = 0; i < whole.length; i++) whole[i] += morph[i];
    return whole;
}

/**
 * Make some of a figure's expressions its resting face, and keep the
 * others sensible on top of it:
 *
 * - expressions that shut the eyes (a blink, a smile's closed eyes) still
 *   end in the figure's own shut eye, exactly: whatever the worn
 *   expressions did to the lids is undone as they close;
 * - other expressions of the eyes only lower a lid by what is left of
 *   its travel, so lids that already rest half shut are not driven past
 *   each other.
 */
export function wearMorphs(
    geometry: ShapeGeometry,
    names: string[],
    worn: Record<string, number>,
    composites: Record<string, string[]> = {},
    closing = /EYE_(Close|Joy)|ALL_Joy/
) {
    const { position } = geometry;
    const stored = (name: string) =>
        storedMorphs(geometry, names, composites, name);
    const baked = new Float32Array(position.length);
    // What of it moved the eyes.
    const lids = new Float32Array(position.length);
    let any = false;
    for (const [name, weight] of Object.entries(worn)) {
        if (!weight || !geometry.morphs.length) continue;
        const eyes = /EYE_|ALL_/.test(name);
        for (const morph of stored(name)) {
            any = true;
            for (let i = 0; i < baked.length; i++) {
                baked[i] += morph[i] * weight;
                if (eyes) lids[i] += morph[i] * weight;
            }
        }
    }
    if (!any) return;
    for (let i = 0; i < baked.length; i++) position[i] += baked[i];
    // How each vertex travels when the eyes shut, before that changes.
    let shut: Float32Array | null = null;
    if (names.some((n) => n.endsWith("EYE_Close")) || composites.EYE_Close) {
        shut = new Float32Array(position.length);
        for (const morph of stored("EYE_Close"))
            for (let i = 0; i < shut.length; i++) shut[i] += morph[i];
    }
    geometry.morphs.forEach((morph, index) => {
        const name = names[index] || "";
        if (closing.test(name)) {
            // It may shut one eye only: a side counts if a fair share
            // of its movement is there.
            const moved = [0, 0];
            for (let v = 0; v < morph.length; v += 3)
                moved[position[v] > 0 ? 1 : 0] += Math.hypot(
                    morph[v],
                    morph[v + 1],
                    morph[v + 2]
                );
            const share = (moved[0] + moved[1]) * 0.1;
            for (let v = 0; v < morph.length; v += 3)
                if (moved[position[v] > 0 ? 1 : 0] > share)
                    for (let k = 0; k < 3; k++) morph[v + k] -= lids[v + k];
            return;
        }
        if (!shut || !/EYE_|ALL_/.test(name)) return;
        for (let v = 0; v < morph.length; v += 3) {
            const travel =
                shut[v] * shut[v] +
                shut[v + 1] * shut[v + 1] +
                shut[v + 2] * shut[v + 2];
            if (travel < 4e-8) continue;
            const along = (from: Float32Array) =>
                (from[v] * shut[v] +
                    from[v + 1] * shut[v + 1] +
                    from[v + 2] * shut[v + 2]) /
                travel;
            const rests = Math.min(1, Math.max(0, along(lids)));
            const moves = along(morph);
            if (!rests || moves <= 0) continue;
            for (let k = 0; k < 3; k++)
                morph[v + k] -= moves * rests * shut[v + k];
        }
    });
}

/**
 * The reshaping of a face as a function of where a point is, so that
 * skin, lids, the eye behind them and every expression's version of them
 * all move together.
 */
export function faceWarp(
    features: FaceFeature[],
    marks: FaceMarks,
    forwardZ: number
): (p: V3) => V3 {
    const plans = features.map((feature) => {
        const base = marks[feature.at];
        const offset = feature.offset || [0, 0, 0];
        const turn = ((feature.turn || 0) * Math.PI) / 180;
        return {
            centre: [
                base[0] + offset[0],
                base[1] + offset[1],
                base[2] + offset[2] * forwardZ,
            ] as V3,
            radius: feature.radius,
            scale: feature.scale || [1, 1, 1],
            move: feature.move || [0, 0, 0],
            turn,
        };
    });
    return (p) => {
        const side = p[0] < 0 ? -1 : 1;
        // Folded onto one side: x is outwards.
        let q: V3 = [Math.abs(p[0]), p[1], p[2]];
        for (const plan of plans) {
            const d = sub(q, plan.centre);
            const t = Math.hypot(d[0], d[1], d[2]) / plan.radius;
            if (t >= 1) continue;
            const w = (1 - t * t) ** 2;
            const angle = plan.turn * w;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const turned: V3 = [
                d[0] * cos - d[1] * sin,
                d[0] * sin + d[1] * cos,
                d[2],
            ];
            // Nothing crosses the middle of the face.
            const out = plan.centre[0] < 1e-6 ? 0 : plan.move[0];
            q = [
                Math.max(
                    0,
                    plan.centre[0] +
                        turned[0] * (1 + (plan.scale[0] - 1) * w) +
                        out * w
                ),
                plan.centre[1] +
                    turned[1] * (1 + (plan.scale[1] - 1) * w) +
                    plan.move[1] * w,
                plan.centre[2] +
                    turned[2] * (1 + (plan.scale[2] - 1) * w) +
                    plan.move[2] * forwardZ * w,
            ];
        }
        return [q[0] * side, q[1], q[2]];
    };
}

/**
 * Reshape vertices, and what every expression makes of them. `amount`
 * says how much of the reshaping each vertex takes, 0 to 1: all of it if
 * left out. Where the geometry has normals, they are turned as the
 * surface is.
 */
export function warpGeometry(
    geometry: ShapeGeometry,
    warp: (p: V3) => V3,
    amount?: ArrayLike<number>
) {
    const { position, morphs, normal } = geometry;
    const part = (from: V3, share: number): V3 => {
        const to = warp(from);
        return share === 1
            ? to
            : [
                  from[0] + (to[0] - from[0]) * share,
                  from[1] + (to[1] - from[1]) * share,
                  from[2] + (to[2] - from[2]) * share,
              ];
    };
    for (let v = 0; v < position.length; v += 3) {
        const share = amount ? amount[v / 3] : 1;
        if (share <= 0) continue;
        const from: V3 = [position[v], position[v + 1], position[v + 2]];
        const to = part(from, share);
        if (to[0] === from[0] && to[1] === from[1] && to[2] === from[2])
            continue;
        for (const morph of morphs) {
            if (!morph[v] && !morph[v + 1] && !morph[v + 2]) continue;
            const moved = part(
                [
                    from[0] + morph[v],
                    from[1] + morph[v + 1],
                    from[2] + morph[v + 2],
                ],
                share
            );
            for (let k = 0; k < 3; k++) morph[v + k] = moved[k] - to[k];
        }
        if (normal) {
            // How the reshaping stretches space here, by small steps
            // each way; a normal turns by the inverse of that, transposed.
            const h = 2e-4;
            const j: number[][] = [[], [], []];
            for (let axis = 0; axis < 3; axis++) {
                const ahead: V3 = [from[0], from[1], from[2]];
                const behind: V3 = [from[0], from[1], from[2]];
                ahead[axis] += h;
                behind[axis] -= h;
                const [a, b] = [part(ahead, share), part(behind, share)];
                for (let row = 0; row < 3; row++)
                    j[row][axis] = (a[row] - b[row]) / (2 * h);
            }
            const n = [normal[v], normal[v + 1], normal[v + 2]];
            const c = (r0: number, c0: number, r1: number, c1: number) =>
                j[r0][c0] * j[r1][c1] - j[r0][c1] * j[r1][c0];
            // The cofactors of the stretch, applied to the normal.
            const turned: V3 = [
                c(1, 1, 2, 2) * n[0] -
                    c(1, 0, 2, 2) * n[1] +
                    c(1, 0, 2, 1) * n[2],
                -c(0, 1, 2, 2) * n[0] +
                    c(0, 0, 2, 2) * n[1] -
                    c(0, 0, 2, 1) * n[2],
                c(0, 1, 1, 2) * n[0] -
                    c(0, 0, 1, 2) * n[1] +
                    c(0, 0, 1, 1) * n[2],
            ];
            const length = Math.hypot(turned[0], turned[1], turned[2]);
            if (length > 1e-9)
                for (let k = 0; k < 3; k++) normal[v + k] = turned[k] / length;
        }
        for (let k = 0; k < 3; k++) position[v + k] = to[k];
    }
}

/**
 * A curve through points that never turns back on itself (a monotone
 * cubic). Beyond its ends it carries on at a slope of 1: what lies
 * outside is only moved along.
 */
export function monotone(xs: number[], ys: number[]): (x: number) => number {
    const n = xs.length;
    const secant: number[] = [];
    for (let i = 0; i < n - 1; i++)
        secant.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    const slope: number[] = new Array(n).fill(1);
    for (let i = 1; i < n - 1; i++) {
        if (secant[i - 1] * secant[i] <= 0) slope[i] = 0;
        else {
            const [h0, h1] = [xs[i] - xs[i - 1], xs[i + 1] - xs[i]];
            const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
            slope[i] = (w0 + w1) / (w0 / secant[i - 1] + w1 / secant[i]);
        }
    }
    // No steeper than keeps it from overshooting.
    for (let i = 0; i < n - 1; i++) {
        slope[i] = Math.min(slope[i], 3 * secant[i]);
        slope[i + 1] = Math.min(slope[i + 1], 3 * secant[i]);
    }
    return (x) => {
        if (x <= xs[0]) return ys[0] + (x - xs[0]);
        if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]);
        let i = 0;
        while (x > xs[i + 1]) i++;
        const h = xs[i + 1] - xs[i];
        const t = (x - xs[i]) / h;
        const [t2, t3] = [t * t, t * t * t];
        return (
            (2 * t3 - 3 * t2 + 1) * ys[i] +
            (t3 - 2 * t2 + t) * h * slope[i] +
            (3 * t2 - 2 * t3) * ys[i + 1] +
            (t3 - t2) * h * slope[i + 1]
        );
    };
}

/**
 * The middle line of a face from the side, between two heights: each
 * point [height, how far forward], lowest first. It is read off the
 * vertices that lie on the middle itself, a face being made alike on
 * both sides; a face with too few of those gives what lies nearest.
 */
export function profileOf(
    position: ArrayLike<number>,
    isSkin: (vertex: number) => boolean,
    centre: number,
    forwardZ: number,
    low: number,
    high: number
): V2[] {
    const within = (reach: number) => {
        const found: V2[] = [];
        for (let v = 0; v < position.length / 3; v++) {
            if (!isSkin(v)) continue;
            const [x, y, z] = point(position, v);
            if (Math.abs(x - centre) < reach && y > low && y < high)
                found.push([y, z * forwardZ]);
        }
        return found.sort((a, b) => a[0] - b[0]);
    };
    const exact = within(0.0006);
    return exact.length >= 6 ? exact : within(0.004);
}

/** Heights of the face's features, metres. */
export interface FaceLevels {
    /** The bottom of the nose, where it meets the lip. */
    nose: number;
    /** The line of the mouth. */
    mouth: number;
    /** The bottom of the chin. */
    chin: number;
}

/** Where a face's nose ends, its mouth is and its chin ends. */
export function faceLevels(
    position: ArrayLike<number>,
    isSkin: (vertex: number) => boolean,
    landmarks: FigureLandmarks,
    forwardZ: number,
    centre: number
): FaceLevels {
    const mouth =
        landmarks.mouth.loop.reduce((sum, v) => sum + position[v * 3 + 1], 0) /
        landmarks.mouth.loop.length;
    const eyes =
        (position[landmarks.eyes.left.loop[0] * 3 + 1] +
            position[landmarks.eyes.right.loop[0] * 3 + 1]) /
        2;
    let chin = Infinity;
    for (let v = 0; v < position.length / 3; v++) {
        if (!isSkin(v)) continue;
        const [x, y, z] = point(position, v);
        if (Math.abs(x - centre) < 0.01 && z * forwardZ > 0.04 && y < mouth)
            chin = Math.min(chin, y);
    }
    const profile = profileOf(position, isSkin, centre, forwardZ, mouth, eyes);
    // The tip of the nose stands furthest forward; the lip is what stands
    // furthest forward just above the mouth.
    const tip = profile.reduce((a, b) => (b[1] > a[1] ? b : a), [mouth, -1]);
    const lip = profile
        .filter((p) => p[0] < mouth + 0.008)
        .reduce((a, b) => (b[1] > a[1] ? b : a), [mouth, -1]);
    const end = noseEnd(profile, tip, lip);
    return {
        nose: end ? end[0] : tip[0] - (tip[0] - mouth) * 0.4,
        mouth,
        chin,
    };
}

/**
 * Where a nose meets the lip, on the line down the middle of a face
 * (points [height, how far forward], in order of height) between the
 * nose's `tip` and the `lip` where it stands furthest forward: the place
 * deepest behind the straight line from one to the other. A surface
 * seldom has a vertex in that corner itself, so where the underside of
 * the nose is straight above the deepest vertex, it is carried on down
 * to the line of the lip, and the corner is where the two meet.
 */
function noseEnd(line: V2[], tip: V2, lip: V2): V2 | null {
    // One point to a height.
    const points = line.filter(
        (p, i) => !i || Math.abs(p[0] - line[i - 1][0]) > 1e-5
    );
    let at = -1;
    let deepest = 0;
    points.forEach((p, i) => {
        if (p[0] >= tip[0] || p[0] <= lip[0]) return;
        const along = (tip[0] - p[0]) / (tip[0] - lip[0]);
        const behind = tip[1] + (lip[1] - tip[1]) * along - p[1];
        if (behind > deepest) {
            deepest = behind;
            at = i;
        }
    });
    if (at < 0) return null;
    const found = points[at];
    const [under, over, further] = [
        points[at - 1],
        points[at + 1],
        points[at + 2],
    ];
    if (!under || !over || !further || further[0] > tip[0] + 1e-6) return found;
    // Forward for each metre of height: along the lip below, and along
    // the nose's underside above.
    const ofLip = (found[1] - under[1]) / (found[0] - under[0]);
    const ofNose = (further[1] - over[1]) / (further[0] - over[0]);
    if (Math.abs(ofNose - ofLip) < 1e-9) return found;
    const y =
        (found[1] - over[1] + ofNose * over[0] - ofLip * found[0]) /
        (ofNose - ofLip);
    if (!(y > found[0] && y < over[0])) return found;
    return [y, found[1] + ofLip * (y - found[0])];
}

/**
 * How wide surfaces are at each height, seen from the front: the furthest
 * they reach from a middle line, measured where their triangles cross
 * each height.
 */
export function silhouette(
    surfaces: {
        position: ArrayLike<number>;
        indices: ArrayLike<number>;
        /** Which triangles count; all of them if left out. */
        keep?: (a: number, b: number, c: number) => boolean;
    }[],
    centre: number,
    step = 0.002
): (y: number) => number {
    const reach = new Map<number, number>();
    const note = (bin: number, out: number) => {
        if (out > (reach.get(bin) ?? 0)) reach.set(bin, out);
    };
    for (const { position, indices, keep } of surfaces)
        for (let t = 0; t < indices.length; t += 3) {
            const tri = [indices[t], indices[t + 1], indices[t + 2]];
            if (keep && !keep(tri[0], tri[1], tri[2])) continue;
            for (let k = 0; k < 3; k++) {
                const a = point(position, tri[k]);
                const b = point(position, tri[(k + 1) % 3]);
                const [lo, hi] = a[1] < b[1] ? [a, b] : [b, a];
                const first = Math.ceil(lo[1] / step);
                const last = Math.floor(hi[1] / step);
                for (let bin = first; bin <= last; bin++) {
                    const along =
                        hi[1] === lo[1]
                            ? 0
                            : (bin * step - lo[1]) / (hi[1] - lo[1]);
                    note(
                        bin,
                        Math.abs(lo[0] + (hi[0] - lo[0]) * along - centre)
                    );
                }
            }
        }
    return (y) => {
        const at = y / step;
        const bin = Math.floor(at);
        const [a, b] = [reach.get(bin) ?? 0, reach.get(bin + 1) ?? 0];
        return a + (b - a) * (at - bin);
    };
}

/**
 * The reshaping that moves the face's features up or down: heights that
 * are `from` go to `to`, what lies between is stretched or squeezed
 * smoothly, and what lies beyond the ends is only moved along.
 */
export function levelsWarp(from: number[], to: number[]): (p: V3) => V3 {
    // Counted downwards, so that the heights run upwards in order.
    const order = from.map((_, i) => i).sort((a, b) => from[a] - from[b]);
    const curve = monotone(
        order.map((i) => from[i]),
        order.map((i) => to[i])
    );
    return (p) => [p[0], curve(p[1]), p[2]];
}

export interface OutlineFit {
    /** The middle of the face. */
    centre: number;
    /** How wide the head is at a height now, from the middle. */
    width: (y: number) => number;
    /** How much wider it should be there: 1 leaves it. */
    widen: (y: number) => number;
    /**
     * The part of its width, from the middle, that is left as it is:
     * what holds the eyes or the mouth.
     */
    core: (y: number) => number;
}

/**
 * The reshaping that gives a head another outline, seen from the front.
 * At each height its edge goes to the new width; towards the middle less
 * and less moves, and the core not at all. What stands outside the edge,
 * an ear, goes with it unchanged.
 */
export function outlineWarp(fit: OutlineFit): (p: V3) => V3 {
    return (p) => {
        const edge = fit.width(p[1]);
        if (edge < 1e-4) return p;
        const widen = fit.widen(p[1]);
        if (widen === 1) return p;
        const side = p[0] < fit.centre ? -1 : 1;
        const out = Math.abs(p[0] - fit.centre);
        const shift = edge * (widen - 1);
        if (out >= edge) return [p[0] + side * shift, p[1], p[2]];
        // Narrowing, the core gives way before anything would fold.
        const core = Math.min(
            fit.core(p[1]),
            widen < 1 ? 1 - (1 - widen) * 2.2 : 1
        );
        const t = (out / edge - core) / (1 - core);
        if (t <= 0) return p;
        return [p[0] + side * shift * t * t * (3 - 2 * t), p[1], p[2]];
    };
}

/** A smooth curve through a few points, as many (Catmull-Rom). */
export function smoothCurve(points: V2[], perSpan = 8): V2[] {
    if (points.length < 3) return points.slice();
    const out: V2[] = [];
    const at = (i: number) =>
        points[Math.min(points.length - 1, Math.max(0, i))];
    for (let i = 0; i < points.length - 1; i++) {
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        for (let step = 0; step < perSpan; step++) {
            const t = step / perSpan;
            const blend = (k: number) =>
                0.5 *
                (2 * b[k] +
                    (c[k] - a[k]) * t +
                    (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
                    (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
            out.push([blend(0), blend(1)]);
        }
    }
    out.push(points[points.length - 1]);
    return out;
}

/** How far along a line of points each of them is, 0 to 1. */
function alongLine(points: V2[]): number[] {
    const run = [0];
    for (let i = 1; i < points.length; i++)
        run.push(
            run[i - 1] +
                Math.hypot(
                    points[i][0] - points[i - 1][0],
                    points[i][1] - points[i - 1][1]
                )
        );
    const total = run[run.length - 1] || 1;
    return run.map((r) => r / total);
}

/** The point a part of the way along a line of points. */
function pointAlong(points: V2[], part: number[], t: number): V2 {
    let i = 1;
    while (i < points.length - 1 && part[i] < t) i++;
    const span = part[i] - part[i - 1] || 1;
    const k = Math.min(1, Math.max(0, (t - part[i - 1]) / span));
    return [
        points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k,
        points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k,
    ];
}

/** An eye's outline, as a style draws it. */
export interface EyeOutline {
    /**
     * Its upper edge and its lower, each from the inner corner at [0, 0]
     * to the outer: [out, up] in eye widths, seen from the front.
     */
    upper: V2[];
    lower: V2[];
}

export interface EyeFit {
    /** The places of the rim's vertices, in the rim's own order. */
    rim: V3[];
    /** Where in `rim` the outer corner is. */
    turn: number;
    /** The sign of x on this eye's side of the face. */
    side: number;
    forwardZ: number;
    outline: EyeOutline;
    /** The new eye's width, as a multiple of the one it has. */
    size: number;
    /** Where the inner corner goes: [outwards, up] in the width it has. */
    inset: V2;
}

const smoothstep = (from: number, to: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
};

/**
 * The reshaping that puts an eye's rim on an outline. Each vertex of the
 * rim goes to the same part of the way along its edge of the outline;
 * what lies inside and round the rim, at any depth, goes with the nearest
 * of them, and it fades out over the width of the eye. Seen from the
 * front, the rim then is the outline exactly.
 */
export function eyeWarp(fit: EyeFit): (p: V3) => V3 {
    const { rim, turn, side } = fit;
    const inner = rim[0];
    const width = Math.abs(rim[turn][0] - inner[0]) || 1;
    // The rim seen from the front: [out from the inner corner, up].
    const flat = rim.map(
        (p): V2 => [(p[0] - inner[0]) * side, p[1] - inner[1]]
    );
    const target = flat.map((): V2 => [0, 0]);
    const place = (edge: number[], curve: V2[]) => {
        const now = edge.map((i) => flat[i]);
        const part = alongLine(now);
        const smooth = smoothCurve(curve);
        const curvePart = alongLine(smooth);
        edge.forEach((i, k) => {
            const at = pointAlong(smooth, curvePart, part[k]);
            target[i] = [
                at[0] * width * fit.size + fit.inset[0] * width,
                at[1] * width * fit.size + fit.inset[1] * width,
            ];
        });
    };
    const upper = Array.from({ length: turn + 1 }, (_, i) => i);
    const lower = [
        0,
        ...Array.from(
            { length: rim.length - turn },
            (_, i) => rim.length - 1 - i
        ),
    ];
    place(lower, fit.outline.lower);
    place(upper, fit.outline.upper);
    const move = flat.map(
        (p, i): V2 => [target[i][0] - p[0], target[i][1] - p[1]]
    );
    const depth = rim.reduce((sum, p) => sum + p[2], 0) / rim.length;
    const soft = (0.02 * width) ** 2;
    return (p) => {
        const out = p[0] * side;
        const deep = Math.abs(p[2] - depth);
        if (out < 0.002 || deep > 0.06) return p;
        const x = (p[0] - inner[0]) * side;
        const y = p[1] - inner[1];
        let nearest = Infinity;
        let total = 0;
        let dx = 0;
        let dy = 0;
        for (let i = 0; i < flat.length; i++) {
            const d2 = (flat[i][0] - x) ** 2 + (flat[i][1] - y) ** 2;
            if (d2 < nearest) nearest = d2;
            const weight = 1 / (d2 + soft) ** 2;
            total += weight;
            dx += move[i][0] * weight;
            dy += move[i][1] * weight;
        }
        const reach =
            (1 - smoothstep(0.3 * width, width, Math.sqrt(nearest))) *
            (1 - smoothstep(0.03, 0.06, deep)) *
            // Nothing crosses the middle of the face.
            smoothstep(0.002, 0.014, out);
        if (reach <= 0) return p;
        return [
            p[0] + (dx / total) * reach * side,
            p[1] + (dy / total) * reach,
            p[2],
        ];
    };
}

/** The direction a flat thing is thinnest in. */
function thinAxis(points: V3[]): V3 {
    const mean: V3 = [0, 0, 0];
    for (const p of points)
        for (let k = 0; k < 3; k++) mean[k] += p[k] / points.length;
    const c = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
    ];
    for (const p of points)
        for (let i = 0; i < 3; i++)
            for (let j = 0; j < 3; j++)
                c[i][j] += (p[i] - mean[i]) * (p[j] - mean[j]);
    // The axis the points vary least along: found by repeated
    // multiplication, with the spread turned upside down.
    const trace = c[0][0] + c[1][1] + c[2][2];
    let v: V3 = [1, 0.3, 0.2];
    for (let pass = 0; pass < 120; pass++)
        v = unit([
            trace * v[0] - (c[0][0] * v[0] + c[0][1] * v[1] + c[0][2] * v[2]),
            trace * v[1] - (c[1][0] * v[0] + c[1][1] * v[1] + c[1][2] * v[2]),
            trace * v[2] - (c[2][0] * v[0] + c[2][1] * v[1] + c[2][2] * v[2]),
        ]);
    return v;
}

/** The band stretched round some points: its corners, in order. */
export function hullOf(points: V2[]): V2[] {
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (from: V2[]) => {
        const chain: V2[] = [];
        for (const p of from) {
            while (chain.length >= 2) {
                const [o, a] = [
                    chain[chain.length - 2],
                    chain[chain.length - 1],
                ];
                const turn =
                    (a[0] - o[0]) * (p[1] - o[1]) -
                    (a[1] - o[1]) * (p[0] - o[0]);
                if (turn > 0) break;
                chain.pop();
            }
            chain.push(p);
        }
        return chain.slice(0, -1);
    };
    return [...half(sorted), ...half(sorted.reverse())];
}

/** The oval of the same area and spread as an outline: where, and how. */
function ovalOf(outline: V2[]) {
    let [area, cx, cy, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
    outline.forEach((p, i) => {
        const q = outline[(i + 1) % outline.length];
        const w = p[0] * q[1] - q[0] * p[1];
        area += w / 2;
        cx += (p[0] + q[0]) * w;
        cy += (p[1] + q[1]) * w;
        xx += (p[0] * p[0] + p[0] * q[0] + q[0] * q[0]) * w;
        yy += (p[1] * p[1] + p[1] * q[1] + q[1] * q[1]) * w;
        xy +=
            (p[0] * q[1] + 2 * p[0] * p[1] + 2 * q[0] * q[1] + q[0] * p[1]) * w;
    });
    cx /= 6 * area;
    cy /= 6 * area;
    const sxx = xx / (12 * area) - cx * cx;
    const syy = yy / (12 * area) - cy * cy;
    const sxy = xy / (24 * area) - cx * cy;
    const mid = (sxx + syy) / 2;
    const off = Math.hypot((sxx - syy) / 2, sxy);
    return {
        centre: [cx, cy] as V2,
        tilt: 0.5 * Math.atan2(2 * sxy, sxx - syy),
        // Half its length and half its width.
        long: 2 * Math.sqrt(mid + off),
        short: 2 * Math.sqrt(Math.max(1e-12, mid - off)),
    };
}

/** Where an ear's bowl is. */
export interface EarFrame {
    /** Its middle. */
    centre: V3;
    /**
     * Along the ear's length and across its width, each divided by half
     * that size: a point's offset from the middle, measured along them,
     * is 0 there and 1 at the ear's rim.
     */
    long: V3;
    short: V3;
    /** Out of the side of the ear that faces away from the head. */
    out: V3;
}

/**
 * Round an ear off. An ear is a flap: in the flap's own plane its outline
 * is drawn towards the oval of the same area and spread, so a point comes
 * in and a flat stretch fills out. It keeps its place on the head, where
 * nothing moves, and what lies inside the outline moves less than the
 * outline does. `size` makes it larger or smaller about where it joins,
 * and `cup` hollows it: its middle is set back by that part of its
 * half-width, so that its rim stands round a bowl.
 */
export function roundEar(
    position: Float32Array,
    ear: { all: number[]; root: number[] },
    forwardZ: number,
    round: number,
    size = 1,
    cup = 0
): EarFrame | null {
    const roots = ear.root.map((v) => point(position, v));
    const fixed = new Set(ear.root);
    const free = ear.all.filter((v) => !fixed.has(v));
    if (!free.length || !roots.length) return null;
    const points = ear.all.map((v) => point(position, v));
    // The flap's plane: towards the back of the head, and up.
    const thin = thinAxis(points);
    const lie = (axis: V3): V3 => {
        const along = dot(axis, thin);
        return unit([
            axis[0] - thin[0] * along,
            axis[1] - thin[1] * along,
            axis[2] - thin[2] * along,
        ]);
    };
    const back = lie([0, 0, -forwardZ]);
    const up = cross(thin, back);
    if (up[1] < 0) for (let k = 0; k < 3; k++) up[k] = -up[k];
    const hold: V3 = [0, 0, 0];
    for (const r of roots)
        for (let k = 0; k < 3; k++) hold[k] += r[k] / roots.length;
    // The side of the flap that faces away from the head.
    const outward = thin[0] * hold[0] < 0 ? -1 : 1;
    const flat = (p: V3): V2 => [
        dot(sub(p, hold), back),
        dot(sub(p, hold), up),
    ];
    // Its outline in that plane, and the oval of the same area and spread.
    const outline = hullOf(points.map(flat));
    const oval = ovalOf(outline);
    const centre = oval.centre;
    /** How far from its middle the outline is, in a direction. */
    const reachAt = (angle: number) => {
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        let reach = 0;
        outline.forEach((a, i) => {
            const b = outline[(i + 1) % outline.length];
            const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
            const det = dy * ex - dx * ey;
            if (Math.abs(det) < 1e-14) return;
            const [px, py] = [a[0] - centre[0], a[1] - centre[1]];
            const along = (py * ex - px * ey) / det;
            const on = (dx * py - dy * px) / det;
            if (along > 0 && on > -1e-9 && on < 1 + 1e-9)
                reach = Math.max(reach, along);
        });
        return reach;
    };
    const ovalAt = (angle: number) =>
        1 /
        Math.hypot(
            Math.cos(angle - oval.tilt) / oval.long,
            Math.sin(angle - oval.tilt) / oval.short
        );
    for (const v of free) {
        const p = point(position, v);
        let nearest = Infinity;
        for (const r of roots)
            nearest = Math.min(nearest, Math.hypot(...sub(p, r)));
        const loose = smoothstep(0.002, 0.016, nearest);
        const q = flat(p);
        const r = Math.hypot(q[0] - centre[0], q[1] - centre[1]);
        const angle = Math.atan2(q[1] - centre[1], q[0] - centre[0]);
        const now = reachAt(angle) || 1;
        const want = now + (ovalAt(angle) - now) * round;
        const outer = smoothstep(0.2, 0.9, r / now);
        const grow = (want / now - 1) * outer * loose;
        // Out from the ear's middle, in its plane.
        const du = (q[0] - centre[0]) * grow;
        const dv = (q[1] - centre[1]) * grow;
        // The bowl: deepest a little forward of the middle, nothing at
        // the rim or where the ear joins the head.
        const bu = q[0] - centre[0] + oval.short * 0.15;
        const bv = q[1] - centre[1];
        const rho = Math.hypot(
            (bu * Math.cos(oval.tilt) + bv * Math.sin(oval.tilt)) / oval.long,
            (bv * Math.cos(oval.tilt) - bu * Math.sin(oval.tilt)) / oval.short
        );
        const sunk =
            -outward *
            cup *
            oval.short *
            (1 - smoothstep(0.25, 0.85, rho)) *
            smoothstep(0.003, 0.014, nearest);
        // Then its size.
        const scale = 1 + (size - 1) * loose;
        for (let k = 0; k < 3; k++)
            position[v * 3 + k] =
                hold[k] +
                (p[k] + back[k] * du + up[k] * dv + thin[k] * sunk - hold[k]) *
                    scale;
    }
    // Where its bowl is now, for whoever shades it.
    const [cos, sin] = [Math.cos(oval.tilt), Math.sin(oval.tilt)];
    const middle: V2 = [centre[0] - oval.short * 0.15, centre[1]];
    const axis = (u: number, v: number, half: number): V3 => [
        (back[0] * u + up[0] * v) / (half * size),
        (back[1] * u + up[1] * v) / (half * size),
        (back[2] * u + up[2] * v) / (half * size),
    ];
    return {
        centre: [
            hold[0] + (back[0] * middle[0] + up[0] * middle[1]) * size,
            hold[1] + (back[1] * middle[0] + up[1] * middle[1]) * size,
            hold[2] + (back[2] * middle[0] + up[2] * middle[1]) * size,
        ],
        long: axis(cos, sin, oval.long),
        short: axis(-sin, cos, oval.short),
        out: [thin[0] * outward, thin[1] * outward, thin[2] * outward],
    };
}

/**
 * The local change that gives a face the chin's breadth and length a
 * style asks for, about the chin itself, so that nothing else of the
 * face moves. `eye` is the width of an eye.
 */
export function chinFeatures(
    chin: FaceChin | undefined,
    eye: number
): FaceFeature[] {
    const features: FaceFeature[] = [];
    const broad = chin?.width ?? 1;
    const longer = chin?.longer ?? 0;
    if (broad !== 1 || longer)
        // Centred low, so that the mouth stays as it is; a broader chin
        // is a little deeper too.
        features.push({
            name: "chin",
            at: "chin",
            offset: [0, -0.018, 0],
            radius: 0.034,
            scale: [broad, 1, 1 + (broad - 1) * 0.1875],
            move: [0, -longer * eye, 0],
        });
    return features;
}

/**
 * Shut a mouth whose lips do not meet along one line at rest. Expressions
 * a character wears can leave them a little apart, or the lower one tucked
 * up behind the upper; either way a line drawn where they meet is then
 * drawn twice. The lower lip's edge is brought to the upper lip's, which
 * stays where it is over the teeth; the skin just under the edge and the
 * lining just behind it follow, less the further they are from it. Teeth
 * and tongue stay where they are.
 *
 * A mouth that opens is opened as it was before: an expression that parts
 * the lips takes back as much of this as the lips are parted, so that
 * wide open they are exactly where they were.
 *
 * `indices` are the triangles of everything round the mouth, and `rim` its
 * edge as a loop from one corner over one lip to the other corner (at
 * `turn`) and back along the other lip. Says whether anything was moved.
 */
export function shutLips(
    geometry: ShapeGeometry,
    indices: ArrayLike<number>,
    rim: { loop: number[]; turn: number }
): boolean {
    const { position, morphs, normal } = geometry;
    // Places, as in `surfacePatch`: vertices in one place are one.
    const key = (v: number) =>
        ((Math.round(position[v * 3] * 2e4) + 32768) * 131072 +
            Math.round(position[v * 3 + 1] * 2e4)) *
            32768 +
        Math.round(position[v * 3 + 2] * 2e4) +
        16384;
    const places = new Map<number, number>();
    const placeOf = new Int32Array(position.length / 3);
    const first: number[] = [];
    for (let v = 0; v < placeOf.length; v++) {
        const k = key(v);
        let at = places.get(k);
        if (at === undefined) {
            places.set(k, (at = first.length));
            first.push(v);
        }
        placeOf[v] = at;
    }
    const near: number[][] = first.map(() => []);
    for (let t = 0; t < indices.length; t += 3)
        for (let k = 0; k < 3; k++) {
            const [a, b] = [
                placeOf[indices[t + k]],
                placeOf[indices[t + ((k + 1) % 3)]],
            ];
            if (a === b) continue;
            near[a].push(b);
            near[b].push(a);
        }

    const halves = [
        rim.loop.slice(0, rim.turn + 1),
        [...rim.loop.slice(rim.turn), rim.loop[0]],
    ];
    if (halves.some((half) => half.length < 3)) return false;
    const corners = new Set(
        [rim.loop[0], rim.loop[rim.turn]].map((v) => placeOf[v])
    );
    const onRim = new Set(rim.loop.map((v) => placeOf[v]));
    // The upper lip is the one whose skin lies above its edge: which
    // edge is higher does not say, since one lip can lie behind the other.
    const leaning = (half: number[]) => {
        let sum = 0;
        let count = 0;
        for (const v of half) {
            if (corners.has(placeOf[v])) continue;
            for (const other of near[placeOf[v]]) {
                if (onRim.has(other)) continue;
                sum += position[first[other] * 3 + 1] - position[v * 3 + 1];
                count++;
            }
        }
        return count ? sum / count : 0;
    };
    const [upper, lower] =
        leaning(halves[0]) >= leaning(halves[1])
            ? halves
            : [halves[1], halves[0]];
    /** A lip's edge as places across the mouth, with what stands there. */
    const line = (half: number[], of: (v: number) => V3) =>
        half.map(of).sort((a, b) => a[0] - b[0]);
    const edges = [upper, lower].map((half) =>
        line(half, (v) => point(position, v))
    );
    const edgeAt = (edge: V3[], x: number): V2 => {
        let i = 1;
        while (i < edge.length - 1 && edge[i][0] < x) i++;
        const [a, b] = [edge[i - 1], edge[i]];
        const t =
            b[0] > a[0]
                ? Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])))
                : 0;
        return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    };
    const from = Math.max(edges[0][0][0], edges[1][0][0]);
    const to = Math.min(
        edges[0][edges[0].length - 1][0],
        edges[1][edges[1].length - 1][0]
    );
    const width = to - from;
    if (!(width > 0)) return false;
    /** How far the lower lip's edge has to go at a place across the mouth. */
    const toGo = (x: number): V2 => {
        const [above, below] = [edgeAt(edges[0], x), edgeAt(edges[1], x)];
        return [above[0] - below[0], above[1] - below[1]];
    };
    if (edges[1].every((p) => Math.hypot(...toGo(p[0])) < 2e-5)) return false;

    // What belongs to the lower lip: whatever is fewer steps over the
    // surface from its edge than from the upper lip's.
    const steps = [upper, lower].map((half) => {
        const count = new Int16Array(first.length).fill(-1);
        let front = half
            .map((v) => placeOf[v])
            .filter((at) => !corners.has(at));
        for (const at of front) count[at] = 0;
        for (let step = 1; step <= 12 && front.length; step++) {
            const next: number[] = [];
            for (const at of front)
                for (const other of near[at])
                    if (count[other] < 0 && !corners.has(other)) {
                        count[other] = step;
                        next.push(other);
                    }
            front = next;
        }
        return count;
    });
    const reach = 0.3 * width;
    const moved: number[] = [];
    const by = new Float32Array(position.length);
    for (let v = 0; v < placeOf.length; v++) {
        const [up, down] = [steps[0][placeOf[v]], steps[1][placeOf[v]]];
        if (down < 0 || (up >= 0 && up <= down)) continue;
        const x = position[v * 3];
        if (x <= from || x >= to) continue;
        const own = edgeAt(edges[1], x);
        const away =
            Math.hypot(
                position[v * 3 + 1] - own[0],
                position[v * 3 + 2] - own[1]
            ) / reach;
        if (away >= 1) continue;
        const go = toGo(x);
        const share = (1 - away * away) ** 2;
        by[v * 3 + 1] = go[0] * share;
        by[v * 3 + 2] = go[1] * share;
        if (by[v * 3 + 1] || by[v * 3 + 2]) moved.push(v);
    }
    if (!moved.length) return false;

    // Expressions that part the lips take it back as they do.
    const apart = (pair: V3[][], x: number) =>
        edgeAt(pair[0], x)[0] - edgeAt(pair[1], x)[0];
    for (const morph of morphs) {
        if (!rim.loop.some((v) => morph[v * 3 + 1] || morph[v * 3 + 2]))
            continue;
        const worn = [upper, lower].map((half) =>
            line(half, (v) => [
                position[v * 3] + morph[v * 3],
                position[v * 3 + 1] + morph[v * 3 + 1],
                position[v * 3 + 2] + morph[v * 3 + 2],
            ])
        );
        for (const v of moved) {
            const x = position[v * 3];
            const parted = apart(worn, x) - apart(edges, x);
            const whole = 2 * Math.hypot(by[v * 3 + 1], by[v * 3 + 2]) + 0.001;
            const back = ramp(0, whole, parted);
            if (!back) continue;
            morph[v * 3 + 1] -= by[v * 3 + 1] * back;
            morph[v * 3 + 2] -= by[v * 3 + 2] * back;
        }
    }
    const had = normal && Float32Array.from(normal);
    for (const v of moved) {
        position[v * 3 + 1] += by[v * 3 + 1];
        position[v * 3 + 2] += by[v * 3 + 2];
    }
    if (normal) {
        // What moved faces as its surface now does, by as much as it
        // moved: a millimetre and a half or more, wholly.
        renewNormals(position, normal, indices, moved);
        for (const v of moved) {
            const t = ramp(0, 0.0015, Math.hypot(by[v * 3 + 1], by[v * 3 + 2]));
            const n = unit([
                had[v * 3] + (normal[v * 3] - had[v * 3]) * t,
                had[v * 3 + 1] + (normal[v * 3 + 1] - had[v * 3 + 1]) * t,
                had[v * 3 + 2] + (normal[v * 3 + 2] - had[v * 3 + 2]) * t,
            ]);
            normal.set(n, v * 3);
        }
    }
    return true;
}

/**
 * The reshaping that bends the line of a mouth: its corners go down by
 * `bend` (up, if that is negative) while its middle stays, and what lies
 * round the mouth goes with them, less the further off it is. `corners`
 * are the two ends of the line.
 */
export function mouthBendWarp(corners: [V3, V3], bend: number): (p: V3) => V3 {
    const [a, b] = corners;
    const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const half = Math.abs(b[0] - a[0]) / 2 || 1;
    const reach = half * 1.1;
    return (p) => {
        // How far along the line from its middle, and how far off it.
        const along = Math.min(1, Math.abs(p[0] - middle[0]) / half);
        const side = p[0] < middle[0] === a[0] < b[0] ? a : b;
        const on = [
            middle[0] + (side[0] - middle[0]) * along,
            middle[1] + (side[1] - middle[1]) * along,
            middle[2] + (side[2] - middle[2]) * along,
        ];
        const off =
            Math.hypot(p[0] - on[0], p[1] - on[1], p[2] - on[2]) / reach;
        if (off >= 1) return p;
        // Level across its middle, dipping towards its ends.
        const share = along ** 3 * (1 - off * off) ** 2;
        return share ? [p[0], p[1] - bend * share, p[2]] : p;
    };
}

/**
 * Where a face's lips and chin stand, seen from the side: how far in
 * front of the place where the nose meets the lip each is (behind is
 * negative), with the height it was read at. All in metres.
 */
export interface FaceProfile {
    /** Where the nose meets the lip: [height, how far forward]. */
    root: V2;
    /**
     * Just above the mouth, the line where the lips meet, just under
     * it, and the chin's front.
     */
    upper: V2;
    line: V2;
    lower: V2;
    chin: V2;
}

/** Read a face's lips and chin off its middle line. */
export function measureProfile(
    position: ArrayLike<number>,
    isSkin: (vertex: number) => boolean,
    landmarks: FigureLandmarks,
    forwardZ: number,
    centre: number,
    root: V2,
    chinBottom: number
): FaceProfile | null {
    const rim = landmarks.mouth.loop.map((v) => position[v * 3 + 1]);
    const [mouthTop, mouthBottom] = [Math.max(...rim), Math.min(...rim)];
    // The lips meet where the mouth's edge crosses the middle of the
    // face: the two of its vertices nearest that, one on each lip.
    const nearest = landmarks.mouth.loop
        .slice()
        .sort(
            (a, b) =>
                Math.abs(position[a * 3] - centre) -
                Math.abs(position[b * 3] - centre)
        )
        .slice(0, 2);
    const meet: V2 = [
        nearest.reduce((sum, v) => sum + position[v * 3 + 1], 0) /
            nearest.length,
        nearest.reduce((sum, v) => sum + position[v * 3 + 2] * forwardZ, 0) /
            nearest.length,
    ];
    const line = profileOf(
        position,
        isSkin,
        centre,
        forwardZ,
        chinBottom,
        root[0] + 1e-4
    );
    if (line.length < 4) return null;
    const furthest = (low: number, high: number): V2 | null => {
        let best: V2 | null = null;
        for (const p of line)
            if (p[0] >= low && p[0] <= high && (!best || p[1] > best[1]))
                best = p;
        return best;
    };
    const reach = root[0] - mouthTop;
    const upper = furthest(mouthTop, mouthTop + reach * 0.35);
    const lower = furthest(mouthBottom - reach * 0.8, mouthBottom);
    // The chin's front is the lower part of it: above that the face is
    // still coming back from the lip.
    const chin = furthest(
        chinBottom + (mouthBottom - chinBottom) * 0.12,
        chinBottom + (mouthBottom - chinBottom) * 0.45
    );
    if (!upper || !lower || !chin) return null;
    const behind = (p: V2): V2 => [p[0], p[1] - root[1]];
    return {
        root,
        upper: behind(upper),
        line: behind(meet),
        lower: behind(lower),
        chin: behind(chin),
    };
}

/**
 * The reshaping that brings places down the middle of a face forwards or
 * back, each by its own amount: `moves` are [height, how far forward]. A
 * place between two of them goes as far as each says by turns, eased from
 * one to the other, and nothing moves above the first of `ends` or below
 * the second. To each side it fades out over `across`, and it leaves
 * alone what lies well behind the face, whose middle stands `front` far
 * forward at a height.
 */
export function profileWarp(
    moves: V2[],
    ends: [number, number],
    centre: number,
    across: number,
    front: (y: number) => number,
    forwardZ: number
): (p: V3) => V3 {
    const [top, bottom] = ends;
    const stops: V2[] = [
        [top, 0],
        ...moves
            .filter((move) => move[0] < top && move[0] > bottom)
            .sort((a, b) => b[0] - a[0]),
        [bottom, 0],
    ];
    const forwardAt = (y: number) => {
        for (let i = 1; i < stops.length; i++) {
            const [a, b] = [stops[i - 1], stops[i]];
            if (y >= b[0]) return a[1] + (b[1] - a[1]) * ramp(a[0], b[0], y);
        }
        return 0;
    };
    return (p) => {
        if (p[1] >= top || p[1] <= bottom) return p;
        const side = Math.abs(p[0] - centre) / across;
        if (side >= 1) return p;
        const behind = front(p[1]) - p[2] * forwardZ;
        const share = (1 - side * side) ** 2 * (1 - ramp(0.03, 0.06, behind));
        const forward = forwardAt(p[1]) * share;
        return forward ? [p[0], p[1], p[2] + forward * forwardZ] : p;
    };
}

/** A nose as a figure has it, measured down the middle of its face. */
export interface NoseFrame {
    /** The middle of the face, the eyes' inner corners, an eye's width. */
    centre: number;
    eyeLine: number;
    unit: number;
    forwardZ: number;
    /**
     * Its tip, the place it meets the lip, and where its ridge starts
     * between the eyes: each [height, how far forward].
     */
    tip: V2;
    root: V2;
    top: V2;
    /** The lip above the mouth, where it stands furthest forward. */
    lip: V2;
}

/**
 * The place furthest forward on a line of points, each [height, how far
 * forward], in order of height. The points are a surface's vertices and
 * the place is seldom one of them: it is read off the curve through the
 * foremost point and the one to each side of it.
 */
function foremost(line: V2[]): V2 {
    let at = 0;
    for (let i = 1; i < line.length; i++) if (line[i][1] > line[at][1]) at = i;
    const b = line[at];
    // The nearest point each way that is not in the same place.
    const beside = (step: number) => {
        for (let i = at + step; i >= 0 && i < line.length; i += step)
            if (Math.abs(line[i][0] - b[0]) > 1e-5) return line[i];
        return null;
    };
    const [a, c] = [beside(-1), beside(1)];
    if (!a || !c) return b;
    const [ba, bc] = [b[0] - a[0], b[0] - c[0]];
    const [fa, fc] = [b[1] - a[1], b[1] - c[1]];
    const under = ba * fc - bc * fa;
    if (Math.abs(under) < 1e-12) return b;
    const y = Math.min(
        c[0],
        Math.max(a[0], b[0] - (0.5 * (ba * ba * fc - bc * bc * fa)) / under)
    );
    // The curve's height there.
    const forward =
        (a[1] * (y - b[0]) * (y - c[0])) / ((a[0] - b[0]) * (a[0] - c[0])) +
        (b[1] * (y - a[0]) * (y - c[0])) / ((b[0] - a[0]) * (b[0] - c[0])) +
        (c[1] * (y - a[0]) * (y - b[0])) / ((c[0] - a[0]) * (c[0] - b[0]));
    return [y, Math.max(b[1], forward)];
}

/** Where a figure's nose is, or null if its face has no middle line. */
export function measureNose(
    position: ArrayLike<number>,
    isSkin: (vertex: number) => boolean,
    landmarks: FigureLandmarks,
    forwardZ: number,
    centre: number,
    eyeLine: number,
    unit: number
): NoseFrame | null {
    const mouth =
        landmarks.mouth.loop.reduce((sum, v) => sum + position[v * 3 + 1], 0) /
        landmarks.mouth.loop.length;
    const profile = profileOf(
        position,
        isSkin,
        centre,
        forwardZ,
        mouth,
        eyeLine + 0.5 * unit
    );
    if (profile.length < 4) return null;
    const below = profile.filter((p) => p[0] < eyeLine);
    const tip = foremost(below);
    const lip = below
        .filter((p) => p[0] < mouth + 0.008)
        .reduce((a, b) => (b[1] > a[1] ? b : a), [mouth, -Infinity] as V2);
    if (!(lip[1] > -Infinity) || tip[0] <= lip[0]) return null;
    const root: V2 = noseEnd(below, tip, lip) ?? [
        tip[0] - (tip[0] - lip[0]) * 0.6,
        tip[1],
    ];
    // Its ridge starts between the eyes, where the profile lies deepest
    // behind the line from the tip to the brow.
    const brow = profile[profile.length - 1];
    let top: V2 = brow;
    let deepest = -Infinity;
    for (const p of profile) {
        if (p[0] <= tip[0] || p[0] >= brow[0]) continue;
        const along = (p[0] - tip[0]) / (brow[0] - tip[0]);
        const behind = tip[1] + (brow[1] - tip[1]) * along - p[1];
        if (behind > deepest) {
            deepest = behind;
            top = p;
        }
    }
    return { centre, eyeLine, unit, forwardZ, tip, root, top, lip };
}

const ramp = (from: number, to: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
};

/**
 * A nose seen from the side, as a line a character's sheet shows: straight
 * down its ridge from where that starts, round its tip, and back along its
 * underside to where it meets the lip. `top` and `root` are those two ends
 * on the face, `tip` the place furthest forward and `radius` how round the
 * tip is; each place is [height, how far forward]. Gives how far forward
 * the line is at a height, or null above and below the nose.
 */
export function noseLine(
    top: V2,
    root: V2,
    tip: V2,
    radius: number
): (y: number) => number | null {
    // The ball of the tip, as points round it; the line is what a string
    // drawn tight over the ball from one end to the other would follow.
    const points: V2[] = [top, root];
    const steps = 64;
    for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        points.push([
            tip[0] + Math.sin(a) * radius,
            tip[1] - radius + Math.cos(a) * radius,
        ]);
    }
    const hull = hullOf(points);
    const at = (y: number) => {
        let most = -Infinity;
        for (let i = 0; i < hull.length; i++) {
            const [a, b] = [hull[i], hull[(i + 1) % hull.length]];
            if ((a[0] - y) * (b[0] - y) > 0) continue;
            const t = a[0] === b[0] ? 0 : (y - a[0]) / (b[0] - a[0]);
            most = Math.max(most, a[1] + (b[1] - a[1]) * t);
        }
        return most;
    };
    // It is asked for many times over: read off a table of it.
    const rows = 256;
    const span = top[0] - root[0];
    const table = Float64Array.from({ length: rows + 1 }, (_, i) =>
        at(root[0] + (span * i) / rows)
    );
    return (y) => {
        if (y > top[0] || y < root[0] || !(span > 0)) return null;
        const along = ((y - root[0]) / span) * rows;
        const i = Math.min(rows - 1, Math.floor(along));
        return table[i] + (table[i + 1] - table[i]) * (along - i);
    };
}

/**
 * A ridge seen end on: how high it stands at a place `across` it (0 down
 * its middle, 1 at its edge), as a part of its height. Its top is rounded
 * as far out as `crest`, its sides are flat, and it comes down to the
 * ground without a crease.
 */
export function ridged(across: number, crest: number): number {
    const land = 0.3;
    const top = Math.max(0.01, Math.min(crest, 1 - land));
    const t = Math.min(1, Math.abs(across));
    const peak = 1 - land / 2 - top / 2;
    if (t >= 1 - land) return (1 - t) ** 2 / (2 * land) / peak;
    if (t <= top) return (peak - (t * t) / (2 * top)) / peak;
    return (1 - land / 2 - t) / peak;
}

/**
 * Give a face the nose a style describes. `patch` is the nose's part of
 * the face, taken with the figure's own nose already smoothed away (see
 * `surfacePatch`): on it the new one is raised, as high down the middle
 * as the nose's line from the side says, and falling away to nothing at
 * its edges, which lie as far out at each height as the nose is wide
 * there seen from the front. Across its ridge it is a crest with a flat
 * side to each hand, across its tip the ball of the tip.
 *
 * The patch's vertices are spread evenly over the new surface, which is
 * steep where the old one was not. Gives how far the nose stands off the
 * skin at a place, or null if there was no making it.
 */
export function raiseNose(
    position: Float32Array,
    patch: ReturnType<typeof surfacePatch>,
    nose: FaceNose,
    frame: NoseFrame
): ((x: number, y: number) => number) | null {
    const { centre, unit: eye, forwardZ, top, root } = frame;
    const [high, low] = [top[0], root[0]];
    // The face without its nose, as a smooth surface: how far forward it
    // is at a place, fitted to the patch (alike on both sides, gently
    // curved). Each vertex keeps what it differs from that by.
    const scale = 0.02;
    const middleY = (high + low) / 2;
    const terms = (x: number, y: number) => {
        const [u, v] = [(x - centre) / scale, (y - middleY) / scale];
        return [1, v, v * v, v * v * v, u * u, u * u * v, u * u * u * u];
    };
    const count = terms(0, 0).length;
    const sums: number[][] = Array.from({ length: count }, () =>
        new Array(count + 1).fill(0)
    );
    for (const v of patch.all) {
        const t = terms(position[v * 3], position[v * 3 + 1]);
        const forward = position[v * 3 + 2] * forwardZ;
        for (let i = 0; i < count; i++) {
            for (let j = 0; j < count; j++) sums[i][j] += t[i] * t[j];
            sums[i][count] += t[i] * forward;
        }
    }
    const fitted = solve(sums);
    if (!fitted) return null;
    const skin = (x: number, y: number) =>
        terms(x, y).reduce((sum, term, i) => sum + term * fitted[i], 0);
    const off = new Map<number, number>();
    for (const v of patch.all)
        off.set(
            v,
            position[v * 3 + 2] * forwardZ -
                skin(position[v * 3], position[v * 3 + 1])
        );

    // The middle of the face as it now lies, nose smoothed away: the
    // fitted surface, and what the patch differs from it by at each
    // height. The nose is raised off that.
    const middle: V2[] = [];
    // The tip stands forward of the lip the nose comes down to: the
    // furthest back the middle of the face is from there down.
    let lip = Infinity;
    for (const v of patch.all) {
        if (Math.abs(position[v * 3] - centre) >= 0.0006) continue;
        const y = position[v * 3 + 1];
        middle.push([y, off.get(v)]);
        if (y <= low + 1e-6)
            lip = Math.min(lip, position[v * 3 + 2] * forwardZ);
    }
    middle.sort((a, b) => a[0] - b[0]);
    const base = (y: number) => {
        let differs = 0;
        if (middle.length) {
            let i = 1;
            while (i < middle.length - 1 && middle[i][0] < y) i++;
            const [a, b] = [middle[Math.max(0, i - 1)], middle[i] ?? middle[0]];
            const t =
                b[0] > a[0]
                    ? Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])))
                    : 0;
            differs = a[1] + (b[1] - a[1]) * t;
        }
        return skin(centre, y) + differs;
    };
    if (lip === Infinity) lip = base(low);
    const tip: V2 = [low + nose.tip[0] * eye, lip + nose.tip[1] * eye];
    if (tip[0] >= high) return null;
    const radius = Math.min(
        (nose.ball ?? 0.15) * eye,
        (tip[1] - base(tip[0])) * 0.9
    );
    if (radius <= 0) return null;
    const line = noseLine([high, base(high)], [low, base(low)], tip, radius);
    // How wide it is at each height, from where its ridge starts to where
    // it meets the lip: slim between the eyes, broadening down the ridge
    // to the ball, widest at the wings, and drawn in again under them.
    const [slim, broad] = nose.bridge
        ? [nose.bridge[0] * eye, nose.bridge[1] * eye]
        : [nose.wings[0] * eye * 0.35, nose.wings[0] * eye * 0.6];
    const wide = nose.wings[0] * eye;
    const wingY = Math.min(
        tip[0] - 0.02 * eye,
        Math.max(low + 0.02 * eye, low + nose.wings[1] * eye)
    );
    const ballTop = Math.min(high - 0.02 * eye, tip[0] + radius * 0.8);
    const knots: V2[] = [
        [low, wide * 0.8],
        [wingY, wide],
        [ballTop, broad],
        [high, slim],
    ];
    const widthAt = (y: number) => {
        for (let i = 1; i < knots.length; i++)
            if (y <= knots[i][0]) {
                const [a, b] = [knots[i - 1], knots[i]];
                return a[1] + (b[1] - a[1]) * ramp(a[0], b[0], y);
            }
        return slim;
    };
    // What it is across. Down its ridge, a crest with a flat side falling
    // to the face from each edge of it: the crest is as broad as the nose
    // is full, and at the tip it is the ball of the tip itself. Under the
    // tip it is a flat thing between its wings.
    const full = Math.min(1, Math.max(0, nose.full ?? 0.5));
    const onRidge = 0.1 + 0.65 * full;
    const onBall = Math.min(0.75, Math.max(onRidge, radius / widthAt(tip[0])));
    /** How much of its height the nose has at a place: 1 down its middle. */
    const share = (x: number, y: number) => {
        if (line(y) === null) return 0;
        const across = Math.abs(x - centre) / widthAt(y);
        if (across >= 1) return 0;
        if (y >= tip[0]) {
            const ball = 1 - ramp(tip[0], ballTop, y);
            return ridged(across, onRidge + (onBall - onRidge) * ball);
        }
        const flat = (1 - across ** 5) ** 2;
        const round = ridged(across, onBall);
        return flat + (round - flat) * ramp(wingY, tip[0], y);
    };
    /** How far the nose stands off the skin at a place. */
    const stands = (x: number, y: number) => {
        const part = share(x, y);
        return part ? (line(y) - base(y)) * part : 0;
    };
    // What lies down the middle of the face stays there: the nose's
    // crest and its tip are made of it.
    const down = new Set(
        patch.all.filter((v) => Math.abs(position[v * 3] - centre) < 0.0006)
    );
    patch.settle(
        (v, x, y) => (skin(x, y) + (off.get(v) ?? 0) + stands(x, y)) * forwardZ,
        16,
        (v) => down.has(v)
    );
    return stands;
}

/**
 * The numbers that answer a set of equations, each row its multipliers
 * and then what they come to; null if they have no one answer.
 */
function solve(rows: number[][]): number[] | null {
    const n = rows.length;
    const m = rows.map((row) => [...row]);
    for (let col = 0; col < n; col++) {
        let best = col;
        for (let r = col + 1; r < n; r++)
            if (Math.abs(m[r][col]) > Math.abs(m[best][col])) best = r;
        if (Math.abs(m[best][col]) < 1e-14) return null;
        [m[col], m[best]] = [m[best], m[col]];
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const by = m[r][col] / m[col][col];
            for (let c = col; c <= n; c++) m[r][c] -= by * m[col][c];
        }
    }
    return m.map((row, i) => row[n] / row[i]);
}

/**
 * A part of a surface, taken as its places rather than its vertices
 * (vertices in the same place count as one), with what each place is
 * joined to: what rounding it off and reading how it turns both need, and
 * need only once however often they are done.
 */
export function surfacePatch(
    position: Float32Array,
    indices: ArrayLike<number>,
    vertices: number[]
) {
    // A place as one number: its three coordinates to a twentieth of a
    // millimetre, side by side.
    const key = (v: number) =>
        ((Math.round(position[v * 3] * 2e4) + 32768) * 131072 +
            Math.round(position[v * 3 + 1] * 2e4)) *
            32768 +
        Math.round(position[v * 3 + 2] * 2e4) +
        16384;
    const place = new Map<number, number>();
    const of = new Map<number, number>();
    const members: number[][] = [];
    const placeOf = (v: number) => {
        let at = of.get(v);
        if (at === undefined) {
            const k = key(v);
            at = place.get(k);
            if (at === undefined) {
                at = members.length;
                place.set(k, at);
                members.push([]);
            }
            members[at].push(v);
            of.set(v, at);
        }
        return at;
    };
    const wanted = new Set(vertices.map(placeOf));
    // A triangle counts if it touches the part: by one of the vertices
    // given, or by another in the same place as one.
    const given = new Set(vertices);
    const taken = new Set(place.keys());
    const near: Set<number>[] = [];
    const joined = (at: number) => (near[at] ||= new Set<number>());
    for (let t = 0; t < indices.length; t += 3) {
        const tri = [indices[t], indices[t + 1], indices[t + 2]];
        if (!tri.some((v) => given.has(v) || taken.has(key(v)))) continue;
        const at = tri.map(placeOf);
        for (let k = 0; k < 3; k++) {
            joined(at[k]).add(at[(k + 1) % 3]);
            joined(at[(k + 1) % 3]).add(at[k]);
        }
    }
    const around = members.map((_, at) => [...(near[at] || [])]);
    // Places with a neighbour outside the part hold it to its surroundings.
    const free = [...wanted].filter((at) =>
        around[at].every((other) => wanted.has(other))
    );
    const first = (at: number) => members[at][0] * 3;
    return {
        /** The vertices inside the part: all but those that hold its edge. */
        inner: free.flatMap((at) => members[at]),
        /** Every vertex of the part, its edge included. */
        all: [...wanted].flatMap((at) => members[at]),
        /**
         * Put the part on a surface, given as where along z the surface
         * is for a vertex standing at a place (x, y), and spread its
         * places evenly over it: `passes` times, each slides along the
         * surface towards the middle of its neighbours. The part's edge
         * does not move, and a vertex `upright` slides only up and down
         * (for those down the middle of a face, which belong there).
         */
        settle(
            heightAt: (vertex: number, x: number, y: number) => number,
            passes: number,
            upright?: (vertex: number) => boolean
        ) {
            const kept = free.map((at) =>
                members[at].some((v) => upright?.(v))
            );
            const drop = (at: number) => {
                const v = members[at][0];
                const z = heightAt(v, position[v * 3], position[v * 3 + 1]);
                for (const m of members[at]) position[m * 3 + 2] = z;
            };
            free.forEach(drop);
            const step = 0.0002;
            const next = new Float64Array(free.length * 2);
            for (let pass = 0; pass < passes; pass++) {
                free.forEach((at, i) => {
                    const own = first(at);
                    const v = members[at][0];
                    const [x, y] = [position[own], position[own + 1]];
                    // Towards the middle of its neighbours, less what of
                    // that would take it off the surface.
                    const to = [0, 0, 0];
                    for (const other of around[at])
                        for (let k = 0; k < 3; k++)
                            to[k] +=
                                (position[first(other) + k] -
                                    position[own + k]) /
                                around[at].length;
                    const slopeX =
                        (heightAt(v, x + step, y) - heightAt(v, x - step, y)) /
                        (2 * step);
                    const slopeY =
                        (heightAt(v, x, y + step) - heightAt(v, x, y - step)) /
                        (2 * step);
                    const length = Math.hypot(slopeX, slopeY, 1);
                    const n = [-slopeX / length, -slopeY / length, 1 / length];
                    const out = to[0] * n[0] + to[1] * n[1] + to[2] * n[2];
                    next[i * 2] = kept[i] ? x : x + (to[0] - out * n[0]) * 0.6;
                    next[i * 2 + 1] = y + (to[1] - out * n[1]) * 0.6;
                });
                free.forEach((at, i) => {
                    for (const m of members[at]) {
                        position[m * 3] = next[i * 2];
                        position[m * 3 + 1] = next[i * 2 + 1];
                    }
                    drop(at);
                });
            }
        },
        /**
         * Round the part off: each place moves `strength` of the way to
         * the middle of its neighbours, `passes` times over. Its edge
         * stays, so it keeps its join with what is round it.
         */
        smooth(passes: number, strength = 0.5) {
            const next = new Float64Array(free.length * 3);
            for (let pass = 0; pass < passes; pass++) {
                free.forEach((at, i) => {
                    const own = first(at);
                    for (let k = 0; k < 3; k++) {
                        let sum = 0;
                        for (const other of around[at])
                            sum += position[first(other) + k];
                        next[i * 3 + k] =
                            position[own + k] +
                            (sum / around[at].length - position[own + k]) *
                                strength;
                    }
                });
                free.forEach((at, i) => {
                    for (const v of members[at])
                        for (let k = 0; k < 3; k++)
                            position[v * 3 + k] = next[i * 3 + k];
                });
            }
        },
        /**
         * Numbers that go with the vertices given, with those inside the
         * part made over from those on its edge: each inside takes what
         * its neighbours come to, over and over, so that across the part
         * the numbers run smoothly from one side of its edge to the
         * other. For what a surface carries that no longer suits it once
         * the part has been given another shape.
         */
        inherit(values: ArrayLike<number>, passes = 80): Float32Array {
            const now = new Float64Array(members.length);
            const seen = new Float64Array(members.length);
            vertices.forEach((v, i) => {
                now[of.get(v)] += values[i];
                seen[of.get(v)]++;
            });
            for (let at = 0; at < now.length; at++) now[at] /= seen[at] || 1;
            // What lies outside the part altogether has no number: it
            // stands out of the reckoning.
            const counts = (at: number) => seen[at] > 0;
            for (let pass = 0; pass < passes; pass++)
                for (const at of free) {
                    let total = 0;
                    let among = 0;
                    for (const other of around[at])
                        if (counts(other)) {
                            total += now[other];
                            among++;
                        }
                    if (among) now[at] = total / among;
                }
            return Float32Array.from(vertices, (v) => now[of.get(v)]);
        },
        /**
         * Numbers that go with the vertices given, evened out over the
         * part: each is mixed half and half with its neighbours',
         * `passes` times. A number for a vertex outside the part counts
         * as nothing.
         */
        even(values: ArrayLike<number>, passes: number): Float32Array {
            let now = new Float64Array(members.length);
            const seen = new Float64Array(members.length);
            vertices.forEach((v, i) => {
                now[of.get(v)] += values[i];
                seen[of.get(v)]++;
            });
            for (let at = 0; at < now.length; at++) now[at] /= seen[at] || 1;
            for (let pass = 0; pass < passes; pass++) {
                const next = new Float64Array(now.length);
                for (let at = 0; at < now.length; at++) {
                    if (!around[at].length) {
                        next[at] = now[at];
                        continue;
                    }
                    let total = 0;
                    for (const other of around[at]) total += now[other];
                    next[at] =
                        now[at] * 0.5 + (total / around[at].length) * 0.5;
                }
                now = next;
            }
            return Float32Array.from(vertices, (v) => now[of.get(v)]);
        },
        /**
         * How sharply the surface turns at each of the vertices given,
         * per metre: 1/r on a ball of radius r, negative in a hollow. It
         * is what a figure's file stores as `round` (see `bakeCurvature`),
         * worked out for the part as it now is.
         */
        turn(normal: Float32Array): Float32Array {
            const count = members.length;
            const facing = new Float64Array(count * 3);
            for (let at = 0; at < count; at++) {
                for (const v of members[at])
                    for (let k = 0; k < 3; k++)
                        facing[at * 3 + k] += normal[v * 3 + k];
                const length =
                    Math.hypot(
                        facing[at * 3],
                        facing[at * 3 + 1],
                        facing[at * 3 + 2]
                    ) || 1;
                for (let k = 0; k < 3; k++) facing[at * 3 + k] /= length;
            }
            let turn = new Float64Array(count);
            for (let at = 0; at < count; at++) {
                let total = 0;
                let counted = 0;
                for (const other of around[at]) {
                    let along = 0;
                    let length2 = 0;
                    for (let k = 0; k < 3; k++) {
                        const d =
                            position[first(at) + k] -
                            position[first(other) + k];
                        along += d * facing[at * 3 + k];
                        length2 += d * d;
                    }
                    if (length2 < 1e-12) continue;
                    total += (2 * along) / length2;
                    counted++;
                }
                turn[at] = counted ? total / counted : 0;
            }
            // Evened out over the surface, as the file's is.
            for (let pass = 0; pass < 2; pass++) {
                const evened = new Float64Array(count);
                for (let at = 0; at < count; at++) {
                    if (!around[at].length) {
                        evened[at] = turn[at];
                        continue;
                    }
                    let total = 0;
                    for (const other of around[at]) total += turn[other];
                    evened[at] =
                        turn[at] * 0.5 + (total / around[at].length) * 0.5;
                }
                turn = evened;
            }
            return Float32Array.from(vertices, (v) => turn[of.get(v)]);
        },
    };
}

/**
 * Normals for some of a surface's vertices, from the triangles that touch
 * them; vertices in the same place share one.
 */
export function renewNormals(
    position: Float32Array,
    normal: Float32Array,
    indices: ArrayLike<number>,
    vertices: number[]
) {
    const wanted = new Set(vertices);
    const key = (v: number) =>
        Math.round(position[v * 3] * 2e4) +
        "," +
        Math.round(position[v * 3 + 1] * 2e4) +
        "," +
        Math.round(position[v * 3 + 2] * 2e4);
    const sums = new Map<string, V3>();
    for (let t = 0; t < indices.length; t += 3) {
        const tri = [indices[t], indices[t + 1], indices[t + 2]];
        if (!tri.some((v) => wanted.has(v))) continue;
        const [p, q, r] = tri.map((v) => point(position, v));
        const face = cross(sub(q, p), sub(r, p));
        for (const v of tri) {
            if (!wanted.has(v)) continue;
            const k = key(v);
            const sum = sums.get(k) || [0, 0, 0];
            sums.set(k, [sum[0] + face[0], sum[1] + face[1], sum[2] + face[2]]);
        }
    }
    for (const v of vertices) {
        const sum = sums.get(key(v));
        if (!sum) continue;
        const n = unit(sum);
        normal[v * 3] = n[0];
        normal[v * 3 + 1] = n[1];
        normal[v * 3 + 2] = n[2];
    }
}

/** How far forward the skin is at a place seen from the front. */
export function depthFinder(
    position: Float32Array,
    indices: ArrayLike<number>,
    forwardZ: number
): (x: number, y: number) => number | null {
    const tree = new TriangleTree(position, Uint32Array.from(indices));
    return (x, y) => {
        const hit = tree.cast(x, y, forwardZ, 0, 0, -forwardZ, 2);
        return hit < 2 ? forwardZ * (1 - hit) : null;
    };
}

/** Where a brow's line has its points, and how thick it is at each. */
export interface BrowLine {
    /**
     * Each point: how far along the strip (0 at the nose), how far up it
     * (0 at its lower edge), and the line's thickness there in metres.
     */
    knots: { along: number; up: number; width: number }[];
    /** The strip's height, metres. */
    height: number;
    /** The strip's length, metres. */
    length: number;
}

/** The strip a brow is drawn on: its vertices by column and row. */
function browStrip(coords: ArrayLike<number>, vertices: number[]) {
    const columns = [
        ...new Set(vertices.map((v) => Math.round(coords[v * 2] * 1e4))),
    ]
        .sort((a, b) => a - b)
        .map((c) => c / 1e4);
    const column = (v: number) =>
        columns.reduce(
            (best, c, i) =>
                Math.abs(c - coords[v * 2]) <
                Math.abs(columns[best] - coords[v * 2])
                    ? i
                    : best,
            0
        );
    return { columns, column };
}

/** The size of a brow's strip as the figure has it. */
export function measureBrow(
    position: ArrayLike<number>,
    coords: ArrayLike<number>,
    vertices: number[]
) {
    const { columns, column } = browStrip(coords, vertices);
    // Its middle row, end to end; and its columns, bottom to top.
    const mid = columns.map((_, c) => {
        const mine = vertices.filter((v) => column(v) === c);
        const lo = mine.reduce((a, b) =>
            coords[a * 2 + 1] < coords[b * 2 + 1] ? a : b
        );
        const hi = mine.reduce((a, b) =>
            coords[a * 2 + 1] > coords[b * 2 + 1] ? a : b
        );
        return { lo: point(position, lo), hi: point(position, hi) };
    });
    let length = 0;
    let height = 0;
    mid.forEach((c, i) => {
        height += Math.hypot(...sub(c.hi, c.lo)) / mid.length;
        if (!i) return;
        const a = mid[i - 1];
        length += Math.hypot(
            (c.lo[0] + c.hi[0] - a.lo[0] - a.hi[0]) / 2,
            (c.lo[1] + c.hi[1] - a.lo[1] - a.hi[1]) / 2,
            (c.lo[2] + c.hi[2] - a.lo[2] - a.hi[2]) / 2
        );
    });
    return { length, height };
}

/** How far off the skin a brow's strip lies, metres. */
const PROUD = 0.0009;

export interface LayBrow {
    position: Float32Array;
    /** Per vertex: how far along its strip, and how far up it. */
    coords: ArrayLike<number>;
    /** The strip's vertices. */
    vertices: number[];
    /** Which side of the face the strip is on: the sign of its x. */
    side: number;
    /** [out from the middle of the face, up from the eye line]. */
    path: V2[];
    widths: number[];
    eyeLine: number;
    /** Depth of the skin at a place, to lay the strip on. */
    depth: (x: number, y: number) => number | null;
    forwardZ: number;
    /** How far below the line its shadow may fall, metres. */
    shadow?: number;
    /**
     * The expressions that move the strip, as offsets. They were made
     * for where the strip used to lie: each keeps its movement across
     * the face and is put back on the skin there.
     */
    morphs?: Float32Array[];
}

/**
 * Lay a brow's strip along a path over the face: its columns follow the
 * path, with one at every corner of it, and it stays just proud of the
 * skin. Each vertex keeps what its expressions add to it.
 */
export function layBrow(args: LayBrow): BrowLine {
    const { position, coords, vertices, side, path, widths } = args;
    const { columns, column } = browStrip(coords, vertices);
    const margin = 0.0035;
    // Room round the line for its soft edge, and below it for the shadow
    // it casts.
    const thickest = Math.max(...widths);
    const below = thickest / 2 + margin + (args.shadow ?? 0);
    const height = below + thickest / 2 + margin;
    const middle = below / height;
    // The path, run on a little at both ends.
    const ends = (a: V2, b: V2): V2 => {
        const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        return [
            a[0] + ((a[0] - b[0]) / l) * margin,
            a[1] + ((a[1] - b[1]) / l) * margin,
        ];
    };
    const line: V2[] = [
        ends(path[0], path[1]),
        ...path,
        ends(path[path.length - 1], path[path.length - 2]),
    ];
    const run = [0];
    for (let i = 1; i < line.length; i++)
        run.push(
            run[i - 1] +
                Math.hypot(
                    line[i][0] - line[i - 1][0],
                    line[i][1] - line[i - 1][1]
                )
        );
    const total = run[run.length - 1];
    // A column for every point of the path, in order, the rest between.
    const last = columns.length - 1;
    const anchor = [0];
    for (let i = 1; i < line.length - 1; i++)
        anchor.push(
            Math.min(
                last - (line.length - 1 - i),
                Math.max(anchor[i - 1] + 1, Math.round((run[i] / total) * last))
            )
        );
    anchor.push(last);
    const normalOf = (i: number): V2 => {
        const a = line[Math.max(0, i - 1)];
        const b = line[Math.min(line.length - 1, i)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    };
    const at = (c: number) => {
        let i = 1;
        while (i < anchor.length - 1 && anchor[i] < c) i++;
        const span = anchor[i] - anchor[i - 1] || 1;
        const t = (c - anchor[i - 1]) / span;
        const x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t;
        const y = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t;
        let normal = normalOf(i);
        if (c === anchor[i] && i < line.length - 1) {
            // At a corner: between the two sides, and as much longer as
            // keeps the line's thickness round the bend.
            const next = normalOf(i + 1);
            const sum: V2 = [normal[0] + next[0], normal[1] + next[1]];
            const l = Math.hypot(sum[0], sum[1]) || 1;
            const cos = (sum[0] * normal[0] + sum[1] * normal[1]) / l;
            const stretch = Math.min(2, 1 / Math.max(cos, 0.5));
            normal = [(sum[0] / l) * stretch, (sum[1] / l) * stretch];
        }
        return { x, y, normal };
    };
    let known = 0;
    for (const v of vertices) {
        const place = at(column(v));
        const offset = (coords[v * 2 + 1] - middle) * height;
        const x = (place.x + place.normal[0] * offset) * side;
        const y = args.eyeLine + place.y + place.normal[1] * offset;
        const skin = args.depth(x, y);
        if (skin !== null) known = skin;
        position[v * 3] = x;
        position[v * 3 + 1] = y;
        // Just proud of the skin, so it never dips into it.
        position[v * 3 + 2] = (skin ?? known) + PROUD * args.forwardZ;
        for (const morph of args.morphs || []) {
            if (!morph[v * 3] && !morph[v * 3 + 1] && !morph[v * 3 + 2])
                continue;
            const there = args.depth(x + morph[v * 3], y + morph[v * 3 + 1]);
            if (there !== null)
                morph[v * 3 + 2] =
                    there + PROUD * args.forwardZ - position[v * 3 + 2];
        }
    }
    return {
        knots: path.map((_, i) => ({
            along: columns[anchor[i + 1]],
            up: middle,
            width: widths[Math.min(i, widths.length - 1)],
        })),
        height,
        length: total,
    };
}
