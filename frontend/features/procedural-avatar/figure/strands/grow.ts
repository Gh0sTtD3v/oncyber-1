/**
 * A groom grown on a figure's own head: what a strand reconstruction
 * would give, made here so strand hair can be drawn without one.
 *
 * Follicles are spread evenly over the scalp above the figure's hairline.
 * Each strand is combed away from a whorl at the crown (so the front
 * falls forward as a fringe, the sides and back fall down), pulled down
 * more along its length, kept off the skin by more the higher its root
 * (so hair from the top lies over hair from lower down), and cut where a
 * line round the head says: over the brows, over the ears, at the nape.
 * Strands are then gathered into clumps that narrow to their tips, and
 * given a slight wave.
 */
import { HAIRLINE, hairlineAt, turnOf, way, type Scalp } from "../hair";
import { shuffledOrder, type Groom, type V3 } from "./groom";

export interface GrowOptions {
    /** How many strands. */
    strands?: number;
    /** Places per strand. */
    points?: number;
    /** Where the whorl the hair is combed from is: [round, up] degrees. */
    whorl?: [number, number];
    /**
     * Where the hair is cut, in degrees up from the scalp's middle (as a
     * hairline is), at the eight places round the head a hairline gives:
     * in front, over the brow, temple, sideburn, before the ear, over it,
     * behind it, behind.
     */
    cut?: [number, number, number, number, number, number, number, number];
    /** How far the hair stands off the skin at most, in scalp sizes. */
    volume?: number;
    /** How ragged the cut is between clumps, in degrees either way. */
    ragged?: number;
    /** How much the hair turns about the whorl. */
    swirl?: number;
    /** How many clumps, and how tightly their tips gather (0 to 1). */
    clumps?: number;
    gather?: number;
    /** The wave's height in scalp sizes and how many along a strand. */
    wave?: number;
    waves?: number;
    seed?: number;
}

export const GROW_DEFAULTS: Required<GrowOptions> = {
    strands: 16000,
    points: 16,
    whorl: [180, 55],
    cut: [-14, -16, -22, -38, -38, -30, -48, -58],
    volume: 0.16,
    ragged: 7,
    swirl: 0.5,
    clumps: 420,
    gather: 0.8,
    wave: 0.035,
    waves: 1.3,
    seed: 7,
};

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};
const along = (a: V3, b: V3, s: number): V3 => [
    a[0] + b[0] * s,
    a[1] + b[1] * s,
    a[2] + b[2] * s,
];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
/** `v` with no part along the unit `n`. */
const flat = (v: V3, n: V3) => along(v, n, -dot(v, n));
const smooth = (lo: number, hi: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
};

function random(seed: number) {
    let state = seed >>> 0 || 1;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

/**
 * Grow a groom on a scalp. Its places are in the space the figure's
 * meshes are in; its strands in an order of no place.
 */
export function growGroom(scalp: Scalp, options: GrowOptions = {}): Groom {
    const o = { ...GROW_DEFAULTS, ...options };
    const rand = random(o.seed);
    const size = scalp.size;
    const whorl = way(o.whorl[0], o.whorl[1]);
    const cutLine = { up: o.cut };

    // Follicles: evenly over the sphere of ways, kept where there is
    // scalp (above the hairline), each a little off its even place.
    const follicles: V3[] = [];
    const tries = Math.round(o.strands * 2.6);
    for (let i = 0; i < tries && follicles.length < o.strands * 1.2; i++) {
        const y = 1 - (2 * (i + 0.5)) / tries;
        const r = Math.sqrt(1 - y * y);
        const a = i * 2.399963229728653 + rand() * 0.002;
        const d: V3 = [Math.sin(a) * r, y, Math.cos(a) * r];
        const [round, up] = turnOf(d);
        if (up < hairlineAt(HAIRLINE, round)) continue;
        follicles.push(d);
    }
    // As many as asked, from all over.
    const order = shuffledOrder(follicles.length, o.seed);
    const roots = order.slice(0, o.strands).map((i) => follicles[i]);

    /** A strand grown from a way, as places in head axes from the middle. */
    const grow = (d: V3, jitter: number) => {
        const [round0, up0] = turnOf(d);
        // How high on the head the root is: 0 at the hairline, 1 on top.
        const line = hairlineAt(HAIRLINE, round0);
        const height = Math.min(1, Math.max(0, (up0 - line) / (90 - line)));
        // Its cut, a little ragged.
        const stop = hairlineAt(cutLine, round0) + jitter;
        const step = size * 0.045;
        const most = size * 3;
        const placed: V3[] = [];
        let far = scalp.skin(d);
        let p: V3 = along([0, 0, 0], d, far);
        placed.push(p);
        let travelled = 0;
        let heading: V3 | null = null;
        while (travelled < most) {
            const n = unit(p);
            // Away from the whorl, along the skin; straight down near it
            // nothing is decided, so lean forward there.
            let comb = flat(sub(n, whorl), n);
            if (len(comb) < 1e-3) comb = flat([0, 0, 1], n);
            // A turn about the whorl, so the hair there lies round it and
            // covers it, as a crown does.
            const near = 1 - smooth(0.05, 0.6, len(sub(n, whorl)));
            comb = unit(
                along(comb, cross(n, unit(comb)), o.swirl * (0.3 + near))
            );
            const down = flat([0, -1, 0], n);
            const t = travelled / (size * 1.4);
            const pull = smooth(0, 1, t) * 0.85;
            let dir = unit([
                comb[0] * (1 - pull) + down[0] * pull,
                comb[1] * (1 - pull) + down[1] * pull,
                comb[2] * (1 - pull) + down[2] * pull,
            ]);
            // Turning slowly: hair is stiff over a short length.
            if (heading) dir = unit(along(heading, dir, 0.35 / (1 + 0.35)));
            heading = dir;
            p = along(p, dir, step);
            travelled += step;
            // Off the skin by more the higher the root and the further
            // along: the hair from the top lies over the rest.
            const nd = unit(p);
            const skin = scalp.skin(nd);
            const lift =
                size *
                (0.012 +
                    o.volume *
                        (0.25 + 0.75 * height) *
                        smooth(0, 0.6, t) *
                        (1 - 0.35 * smooth(0.8, 2, t)));
            far = Math.max(len(p), skin + lift);
            // Not further out than the lift either: the hair lies down.
            far = Math.min(far, skin + lift * 1.15 + size * 0.01);
            p = along([0, 0, 0], nd, far);
            placed.push(p);
            const [round, up] = turnOf(nd);
            if (up < hairlineAt(cutLine, round) + jitter && placed.length > 2)
                break;
            if (up < stop - 30) break;
        }
        return placed;
    };

    // Clumps, by the nearest of the first few roots; each clump cut to a
    // length of its own, so the ends are ragged in locks, not in a line.
    const centres = Math.min(o.clumps, roots.length);
    const clumpOf = new Int32Array(roots.length);
    for (let s = 0; s < roots.length; s++) {
        let best = 0;
        let bestD = Infinity;
        for (let c = 0; c < centres; c++) {
            const dd = 1 - dot(roots[s], roots[c]);
            if (dd < bestD) {
                bestD = dd;
                best = c;
            }
        }
        clumpOf[s] = best;
    }
    const clumpCut = Array.from({ length: centres }, () => rand() * 2 - 1);
    const strands = roots.map((d, s) =>
        grow(d, clumpCut[clumpOf[s]] * o.ragged + (rand() * 2 - 1) * 0.4)
    );
    const P = o.points;
    // Each strand at P places, evenly along it.
    const even = strands.map((s) => {
        const out: V3[] = [];
        const lengths = [0];
        for (let k = 1; k < s.length; k++)
            lengths.push(lengths[k - 1] + len(sub(s[k], s[k - 1])));
        const total = lengths[lengths.length - 1];
        let k = 0;
        for (let i = 0; i < P; i++) {
            const want = (total * i) / (P - 1);
            while (k < s.length - 2 && lengths[k + 1] < want) k++;
            const span = lengths[k + 1] - lengths[k] || 1;
            const f = Math.min(1, (want - lengths[k]) / span);
            out.push(along(s[k], sub(s[k + 1] ?? s[k], s[k]), f));
        }
        return out;
    });

    const position = new Float32Array(even.length * P * 3);
    for (let s = 0; s < even.length; s++) {
        const own = even[s];
        const guide = even[clumpOf[s]];
        const offset = sub(own[0], guide[0]);
        const phase = rand() * Math.PI * 2;
        const waveSize = o.wave * size * (0.6 + 0.8 * rand());
        for (let k = 0; k < P; k++) {
            const t = k / (P - 1);
            const shrink = 0.85 * smooth(0.15, 1, t);
            const g = along(guide[k], offset, 1 - shrink);
            const w = o.gather * smooth(0, 0.6, t);
            let p: V3 = along(own[k], sub(g, own[k]), w);
            // A wave across the strand, growing from the root.
            const next = own[Math.min(P - 1, k + 1)];
            const prev = own[Math.max(0, k - 1)];
            const tangent = unit(sub(next, prev));
            const side = unit(cross(tangent, unit(p)));
            p = along(
                p,
                side,
                Math.sin(phase + t * o.waves * Math.PI * 2) *
                    waveSize *
                    smooth(0, 0.5, t)
            );
            // Never inside the head.
            const d = unit(p);
            const least = k ? scalp.skin(d) + size * 0.008 : 0;
            if (len(p) < least) p = along([0, 0, 0], d, least);
            const at = scalp.at(p, len(p));
            position.set(at, (s * P + k) * 3);
        }
    }
    return { count: even.length, points: P, position };
}
