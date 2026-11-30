import type { TriangleTree } from "./bake";
import type { V3 } from "./shape";

/**
 * Hair, grown on a figure's head from a cut.
 *
 * Hair here is locks: each a flattened piece that tapers to its tip, laid
 * along a line from a root on the scalp. A cut says what locks a head
 * has, and it is data: locks given outright (read off another model's
 * hair, or written by hand), and groups that grow many locks from a few
 * numbers (where their roots are, which way they are combed, how long,
 * how far they stand off the head, how they wave). Under them a cover
 * lies on the scalp, so no skin shows between locks.
 *
 * A cut knows nothing of the head it will be worn on. Every place in it
 * is the way that place lies from the head's middle, and how far off the
 * skin it stands, in head sizes; so one cut fits any figure's head,
 * whatever its shape, and is laid on a head by asking that head where
 * its skin is.
 *
 * Nothing here draws: this makes the mesh, which shading.ts colours.
 */

const DEG = Math.PI / 180;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (lo: number, hi: number, x: number) => {
    const t = clamp((x - lo) / (hi - lo));
    return t * t * (3 - 2 * t);
};
const add = (a: V3, b: V3, s = 1): V3 => [
    a[0] + b[0] * s,
    a[1] + b[1] * s,
    a[2] + b[2] * s,
];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
    const l = size(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const scaled = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

/** Numbers from 0 to 1 that look unrelated, the same for the same seed. */
export function mulberry(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The way a place lies from the middle of a head, in the head's own
 * axes: [to its left, up, forwards]. Given by how far round it is from
 * straight ahead (0 in front, 90 over the left ear, 180 behind) and how
 * far up (90 on top), in degrees.
 */
export const way = (round: number, up: number): V3 => [
    Math.sin(round * DEG) * Math.cos(up * DEG),
    Math.sin(up * DEG),
    Math.cos(round * DEG) * Math.cos(up * DEG),
];

/** How far round and how far up a way is: what `way` was given. */
export const turnOf = (d: V3): [number, number] => {
    const l = size(d) || 1;
    return [
        Math.atan2(d[0], d[2]) / DEG,
        Math.asin(clamp(d[1] / l, -1, 1)) / DEG,
    ];
};

/**
 * The same, counted the way a parting runs: how far over the head from
 * the brow (0 straight ahead, 90 on top, 180 behind), and how far down
 * to the left of that line (to the right if negative). Locks either side
 * of a parting are easier said this way.
 */
export const arch = (over: number, aside: number): V3 => [
    Math.sin(aside * DEG),
    Math.cos(aside * DEG) * Math.sin(over * DEG),
    Math.cos(aside * DEG) * Math.cos(over * DEG),
];

/** One place along a lock. */
export interface LockPoint {
    /** The way it lies from the head's middle: [left, up, forwards]. */
    way: V3;
    /** How far off the skin it stands, in head sizes. */
    off: number;
    /** Half the lock's width there, in head sizes. */
    width: number;
    /** How far its outer side stands from its line, and its inner. */
    outer: number;
    inner: number;
}

/** A lock: its line from its root to its tip. */
export interface HairLock {
    points: LockPoint[];
    /** Which of a cut's groups grew it; -1 for a lock given outright. */
    group: number;
    /**
     * How far it is lit as part of one head of hair, not as a lock by
     * itself, 0 to 1: sleek hair shines as one, a lock by itself has a
     * streak of its own.
     */
    sleek?: number;
}

/** Where hair grows: the line round the head that it stops at. */
export interface Hairline {
    /**
     * How far up the line is, in degrees, at eight places round the
     * head from the middle of the brow to the middle of the nape: in
     * front, over the outer end of the brow, at the temple, at the
     * point of the sideburn, between that and the ear, over the ear,
     * behind it, and behind. The other side is the same.
     */
    up: [number, number, number, number, number, number, number, number];
}

/** How far round the head each of a hairline's eight places is. */
export const HAIRLINE_ROUND = [0, 36, 62, 75, 87, 101, 124, 180];

/**
 * Where a figure's hair stops unless a cut says otherwise: high over the
 * brow, back at the temple, down to a point in front of the ear, close
 * over the ear and down behind it to the nape.
 */
export const HAIRLINE: Hairline = {
    up: [18, 12, 3, -36, -15, -4, -44, -56],
};

/** How far up the hairline is, at a place so far round the head. */
export function hairlineAt(line: Hairline, round: number) {
    let a = Math.abs(((round + 180) % 360) - 180);
    if (Number.isNaN(a)) a = 0;
    const xs = HAIRLINE_ROUND;
    const ys = line.up;
    let k = 0;
    while (k < xs.length - 2 && a > xs[k + 1]) k++;
    // A curve through the eight that never overshoots one: each piece
    // leaves and arrives with the slope of its neighbours, flat where
    // they turn.
    const slope = (i: number) => {
        if (i === 0 || i === xs.length - 1) return 0;
        const before = (ys[i] - ys[i - 1]) / (xs[i] - xs[i - 1]);
        const after = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
        return before * after <= 0
            ? 0
            : (2 * before * after) / (before + after);
    };
    const h = xs[k + 1] - xs[k];
    const t = clamp((a - xs[k]) / h);
    const [m0, m1] = [slope(k) * h, slope(k + 1) * h];
    return (
        (2 * t ** 3 - 3 * t * t + 1) * ys[k] +
        (t ** 3 - 2 * t * t + t) * m0 +
        (-2 * t ** 3 + 3 * t * t) * ys[k + 1] +
        (t ** 3 - t * t) * m1
    );
}

/**
 * Locks grown together from a few numbers. Lengths are in head sizes: 1
 * is about from the middle of the head to its skin.
 */
export interface LockGroup {
    /** How many locks; with `mirror`, so many each side. */
    count: number;
    /**
     * Where their roots are: a patch of the scalp between two angles
     * each way, in degrees. Either `round` and `up` (see `way`), or
     * `over` and `aside` (see `arch`). Or all at one place, `at` so
     * far round and up, `within` so many degrees of it: where hair is
     * tied.
     */
    roots:
        | { round: [number, number]; up: [number, number] }
        | { over: [number, number]; aside: [number, number] }
        | { at: [number, number]; within?: number };
    /** Grown again on the other side of the head, as in a mirror. */
    mirror?: boolean;
    /**
     * Which way they are combed, in the head's axes [left, up,
     * forwards]: down is [0, -1, 0], back [0, 0, -1]. A lock goes that
     * way where the head lets it, and slides round the head where it
     * does not.
     */
    comb: V3;
    /**
     * How far each lock's comb turns from that, by where its root is in
     * the patch: 0 all alike, 1 fanning out from the middle of the
     * patch as far as the patch is wide.
     */
    fan?: number;
    /**
     * How long they are. Or how long at the patch's first edge and at
     * its last (the first of `round` or `over`, and the second), and
     * in between as they lie between the two: hair cut longer in the
     * middle of the nape than at its sides, or shorter towards the
     * crown.
     */
    length: number | [number, number];
    /**
     * How steeply they leave the scalp: 0 lying on it, 1 standing
     * straight out of it.
     */
    lift?: number;
    /**
     * How soon they turn to the way they are combed: 1 at once, less
     * for locks that carry on the way they set out.
     */
    turn?: number;
    /**
     * A place on the head they are gathered to, as far round and as
     * far up: each is combed straight to it over the head, whatever
     * `comb` says, and ends there. Hair tied back is gathered to where
     * it is tied, and the tail is another group, rooted at that place.
     */
    gather?: [number, number];
    /** How much they fall towards the ground along their length. */
    fall?: number;
    /**
     * How closely the head holds them, 0 to 1: held, a lock runs round
     * the head as far off it as the hair has body, and hangs straight
     * down past the head's widest; not held, it carries on the way it
     * set out, as a spike does. Half way if left out.
     */
    hold?: number;
    /**
     * They lie on the skin all the way, under the head's widest as
     * well: the short hair in front of the ears and at the nape, which
     * does not hang.
     */
    lie?: boolean;
    /**
     * How far off the head they stand at their fullest, part way
     * along: the body of the hair.
     */
    body?: number;
    /** How far off the scalp they lie at the least. */
    off?: number;
    /**
     * How much higher the locks lie whose roots are furthest back along
     * the way they are combed: hair lies over the hair it is combed
     * onto, like tiles. A little if left out.
     */
    stack?: number;
    /**
     * Waves along them: how far to each side, and how many. With a
     * third number, so much of each wave stands in and out as well.
     */
    wave?: [number, number] | [number, number, number];
    /**
     * Curls: each lock wound round its own line, so far out and so many
     * times.
     */
    curl?: [number, number];
    /**
     * Their ends turned away from the head (or in towards it, if
     * negative): how sharply.
     */
    flick?: number;
    /** Half a lock's width where it is widest, and half its thickness. */
    width: number;
    thick?: number;
    /** Where along a lock it is widest, 0 to 1. */
    belly?: number;
    /** How wide it is at its root, as a part of its widest. */
    root?: number;
    /**
     * How wide it is at its tip, as a part of its widest: a point if
     * left out, more for hair cut straight across.
     */
    tip?: number;
    /**
     * How it comes in to its tip, 0 to 1: 0 keeps its width nearly to
     * the end and is rounded off there, as a leaf is; 1 narrows evenly
     * all the way from where it is widest, to a long point. 0 if left
     * out.
     */
    taper?: number;
    /**
     * How far they are lit as one head of hair, 0 to 1 (see
     * `HairLock.sleek`): about a third if left out.
     */
    sleek?: number;
    /** How much one lock differs from the next, 0 to 1. */
    vary?: number;
}

/** A cut: what locks a head has. */
export interface HairCut {
    id: string;
    name: string;
    /** Where the hair stops, where that is not as `HAIRLINE` has it. */
    hairline?: Hairline;
    /** No cover on the scalp under the locks, if false. */
    cover?: boolean;
    /**
     * How full the hair is under its locks, 0 to 1: the cover is raised
     * off the scalp so far of the way out to where the edges of the
     * locks lie, so that what shows between two locks is more hair and
     * the whole reads as one mass, each lock a ridge on it. On the
     * scalp if left out, as for short hair and hair that stands in
     * points.
     */
    fill?: number;
    /** How sleek the locks given outright are: see `HairLock.sleek`. */
    sleek?: number;
    /** Locks grown from a few numbers, group by group. */
    groups?: LockGroup[];
    /**
     * Locks given outright, each as whole numbers, six to a place along
     * it: how far round and how far up the place lies (tenths of a
     * degree), how far off the skin, half the width, and how far the
     * outer side and the inner stand from the line (ten-thousandths of
     * a head size).
     */
    given?: number[][];
    /** What it was taken from, if it was read off another model's hair. */
    from?: string;
    /** Tells one growing of the same cut from another. */
    seed?: number;
}

/** A lock given outright, from its whole numbers; and back. */
export function unpackLock(packed: number[]): HairLock {
    const points: LockPoint[] = [];
    for (let i = 0; i + 5 < packed.length; i += 6)
        points.push({
            way: way(packed[i] / 10, packed[i + 1] / 10),
            off: packed[i + 2] / 1e4,
            width: packed[i + 3] / 1e4,
            outer: packed[i + 4] / 1e4,
            inner: packed[i + 5] / 1e4,
        });
    return { points, group: -1 };
}

export function packLock(lock: HairLock): number[] {
    return lock.points.flatMap((p) => {
        const [round, up] = turnOf(p.way);
        return [
            Math.round(round * 10),
            Math.round(up * 10),
            Math.round(p.off * 1e4),
            Math.round(p.width * 1e4),
            Math.round(p.outer * 1e4),
            Math.round(p.inner * 1e4),
        ];
    });
}

/** Steps a grown lock's line is worked out in. */
const STEPS = 28;

/**
 * The table a scalp's skin is kept in: steps round, and rows up from
 * `FLOOR` degrees, below which a head's skin is taken to run straight
 * down.
 */
const ROUND = 36;
const FLOOR = -60;
const ROWS = (90 - FLOOR) / 10 + 1;

/**
 * Grow a group's locks. Each is combed over a head that is a ball of
 * size 1: it sets out from its root, turns to the way it is combed and
 * falls, slides round the ball where that way lies through it, and is
 * then waved, curled and flicked. Where a real head's skin is in or out
 * of the ball's, the lock goes with it when it is laid (`layLocks`).
 */
export function growGroup(
    group: LockGroup,
    index: number,
    random: () => number
): HairLock[] {
    const locks: HairLock[] = [];
    const vary = group.vary ?? 0.3;
    const roots = group.roots;
    // Roots at one place are a patch a few degrees across about it.
    const about = "at" in roots ? roots.within ?? 4 : 0;
    const [from, to] =
        "at" in roots
            ? [roots.at[0] - about, roots.at[0] + about]
            : "round" in roots
            ? roots.round
            : roots.over;
    const [low, high] =
        "at" in roots
            ? [roots.at[1] - about, roots.at[1] + about]
            : "round" in roots
            ? roots.up
            : roots.aside;
    const place = (a: number, b: number): V3 =>
        "over" in roots
            ? arch(mix(from, to, a), mix(low, high, b))
            : way(mix(from, to, a), mix(low, high, b));
    // Roots in rows across the patch, each a little out of line.
    const across = Math.max(
        1,
        Math.round(
            Math.sqrt(
                (group.count * Math.max(1, Math.abs(to - from))) /
                    Math.max(1, Math.abs(high - low))
            )
        )
    );
    const rows = Math.max(1, Math.ceil(group.count / across));
    const sides = group.mirror ? [1, -1] : [1];
    const swell = random() * Math.PI * 2;
    // What each lock is to be, before any is combed: where a lock lies
    // among the others decides how high it lies.
    const sown: {
        root: V3;
        comb: V3;
        length: number;
        wide: number;
        phase: number;
        side: number;
        before: number;
    }[] = [];
    for (const side of sides)
        for (let n = 0; n < group.count; n++) {
            const row = Math.floor(n / across);
            const inRow = Math.min(across, group.count - row * across);
            // Each row half a step along from the one before it, as
            // bricks are laid, so that no gap runs through them all.
            const a =
                (n -
                    row * across +
                    (row % 2 ? 0.75 : 0.25) +
                    (random() - 0.5) * vary) /
                inRow;
            const b = (row + 0.5 + (random() - 0.5) * vary) / rows;
            let root = place(clamp(a), clamp(b));
            let comb = unit(group.comb);
            if (group.fan) {
                // Away from the middle of the patch, as far as it is.
                const middle = place(0.5, 0.5);
                const out = sub(root, scaled(middle, dot(root, middle)));
                comb = unit(add(comb, out, group.fan * 2));
            }
            if (side < 0) {
                root = [-root[0], root[1], root[2]];
                comb = [-comb[0], comb[1], comb[2]];
            }
            // How far back along the way it is combed its root is: hair
            // is combed over what lies ahead of it.
            const before = -dot(root, comb);
            // Each lock is combed a little its own way.
            const stray = vary * 0.5;
            comb = unit([
                comb[0] + (random() - 0.5) * stray,
                comb[1] + (random() - 0.5) * stray,
                comb[2] + (random() - 0.5) * stray,
            ]);
            const cut =
                typeof group.length === "number"
                    ? group.length
                    : mix(group.length[0], group.length[1], clamp(a));
            const length = cut * (1 + (random() - 0.5) * vary);
            // Locks side by side wave together, each a little after
            // the one before it.
            const phase = swell + a * 1.2 + (random() - 0.5) * vary * 3;
            const wide = group.width * (1 + (random() - 0.5) * vary * 0.6);
            sown.push({ root, comb, length, wide, phase, side, before });
        }
    const first = Math.min(...sown.map((lock) => lock.before));
    const last = Math.max(...sown.map((lock) => lock.before));
    for (const lock of sown) {
        const over =
            (group.stack ?? 0.03) *
            (last > first ? (lock.before - first) / (last - first) : 0);
        locks.push(comb1(group, index, lock, over));
    }
    return locks;
}

/**
 * The head locks are combed over before they are laid on a real one: a
 * ball of size 1, carried straight down below `FLOOR` as a real head's
 * skin is taken to be (`scalpOf`), so that hair hangs past the skull
 * and does not wrap under it.
 */
const BALL_LOW = Math.sin(FLOOR * DEG);
const BALL_WALL = Math.cos(FLOOR * DEG);

/** How far from its middle that head's skin is, the way `d` looks. */
function ballSkin(d: V3) {
    return d[1] >= BALL_LOW
        ? 1
        : BALL_WALL / Math.max(0.2, Math.hypot(d[0], d[2]));
}

/** At a place by that head: which way is out, and how far off it. */
function standing(p: V3): { out: V3; height: number } {
    const far = size(p) || 1;
    if (p[1] / far >= BALL_LOW)
        return { out: scaled(p, 1 / far), height: far - 1 };
    const beside = Math.hypot(p[0], p[2]) || 1e-9;
    return {
        out: [p[0] / beside, 0, p[2] / beside],
        height: beside - BALL_WALL,
    };
}

/** A place moved further off that head, by `more`. */
function raised(p: V3, more: number): V3 {
    return add(p, standing(p).out, more);
}

/** One lock of a group, combed from its root. */
function comb1(
    group: LockGroup,
    index: number,
    lock: {
        root: V3;
        comb: V3;
        length: number;
        wide: number;
        phase: number;
        side: number;
    },
    over: number
): HairLock {
    const { root, comb, length, wide, phase, side } = lock;
    const lift = group.lift ?? 0;
    const turn = group.turn ?? 0.5;
    const off = (group.off ?? 0.015) + over;
    const body = group.body ?? 0;
    const thick = group.thick ?? wide * 0.35;
    const belly = group.belly ?? 0.35;
    const hold = group.hold ?? 0.5;
    const step = length / STEPS;
    // How far off the head a lock lies, along its length: its own
    // thickness and the body of the hair, most part way along.
    const least = (u: number) =>
        off + thick + body * Math.sin(Math.PI * Math.min(1, u * 1.15) ** 0.8);
    const along = (n: V3, v: V3) => sub(v, scaled(n, dot(n, v)));
    let p = raised(scaled(unit(root), ballSkin(unit(root))), least(0));
    let { out: n } = standing(p);
    // It sets out along the scalp the way it is combed, or straight
    // out of it.
    let lying = along(n, comb);
    if (size(lying) < 1e-3) lying = along(n, [0, -1, 0.01]);
    let t = unit(add(scaled(unit(lying), 1 - lift), n, lift));
    const line: V3[] = [p];
    for (let i = 1; i <= STEPS; i++) {
        const u = i / STEPS;
        const here = standing(p);
        n = here.out;
        // Gathered, it makes for the place it is gathered to, and
        // ends when it is there.
        const tied = group.gather
            ? raised(
                  scaled(
                      way(group.gather[0] * side, group.gather[1]),
                      ballSkin(way(group.gather[0] * side, group.gather[1]))
                  ),
                  least(1)
              )
            : null;
        if (tied && size(sub(tied, p)) < step * 1.2) {
            line.push(tied);
            break;
        }
        const want = tied
            ? sub(tied, p)
            : add(comb, [0, -1, 0], (group.fall ?? 0) * u);
        t = unit(add(t, sub(unit(want), t), tied ? 0.6 : turn * 0.5));
        // A flicked end turns away from the head, whatever it is
        // combed towards.
        if (group.flick && u > 0.62)
            t = unit(add(t, n, group.flick * 0.55 * ((u - 0.62) / 0.38)));
        // Held to the head: what stands further off it than the hair
        // has body is brought back down to it, but for a flicked end.
        // The head holds hair up only where it is under the hair:
        // past its widest, hair hangs. Hair that lies on the skin
        // (in front of the ears, at the nape) does so anywhere.
        const high = here.height - least(u);
        const under = group.lie ? 1 : clamp(1 + n[1] * 2.5);
        const held =
            hold * under * (group.flick ? 1 - smooth(0.55, 0.75, u) : 1) * 0.6;
        if (high > 0 && held > 0)
            t = unit(sub(t, scaled(n, held * Math.min(1, high / 0.15))));
        p = add(p, t, step);
        // The head is in the way: slide round it.
        const there = standing(p);
        if (there.height < least(u)) {
            p = raised(p, least(u) - there.height);
            const inward = dot(t, there.out);
            if (inward < 0) t = unit(sub(t, scaled(there.out, inward)));
        }
        line.push(p);
    }
    // Waves and curls, about the line as it now runs.
    const [swing, waves, depth = 0] = group.wave ?? [0, 0];
    const [wound, turns] = group.curl ?? [0, 0];
    const steps = line.length - 1;
    const shaped = line.map((at, i) => {
        if ((!swing || !waves) && (!wound || !turns)) return at;
        const u = i / steps;
        const ahead = unit(
            sub(line[Math.min(steps, i + 1)], line[Math.max(0, i - 1)])
        );
        const out = unit(along(ahead, unit(at)));
        const aside = cross(ahead, out);
        // Nothing at the root, where it is held.
        const held = smooth(0, 0.25, u);
        let moved = at;
        if (swing && waves) {
            const angle = u * waves * Math.PI * 2 + phase;
            moved = add(moved, aside, Math.sin(angle) * swing * held * side);
            moved = add(moved, out, Math.cos(angle) * swing * depth * held);
        }
        if (wound && turns) {
            const angle = u * turns * Math.PI * 2 + phase;
            moved = add(moved, aside, Math.sin(angle) * wound * held * side);
            moved = add(moved, out, (1 - Math.cos(angle)) * wound * held);
        }
        return moved;
    });
    // As few places as say the line: every fourth step and the last,
    // every other one for a lock that winds.
    const points: LockPoint[] = [];
    const winds = Math.max(swing ? waves : 0, wound ? turns : 0);
    const every = winds > 1.6 ? 2 : 4;
    const tip = group.tip ?? 0;
    for (let i = 0; i <= steps; i += every) {
        // The last place is always kept.
        if (i + every > steps) i = steps;
        const u = i / steps;
        const at = shaped[i];
        // Widest at its belly; a point at its tip, or cut across.
        const past = (u - belly) / (1 - belly);
        const grown =
            u < belly
                ? mix(group.root ?? 0.7, 1, smooth(0, 1, u / belly))
                : mix(
                      tip,
                      1,
                      mix(
                          Math.sqrt(Math.max(0, 1 - past * past)),
                          1 - past,
                          clamp(group.taper ?? 0)
                      )
                  );
        points.push({
            way: unit(at),
            off: size(at) - ballSkin(unit(at)),
            width: wide * grown,
            outer: thick * Math.max(grown, 0.02),
            inner: thick * 0.6 * Math.max(grown, 0.02),
        });
    }
    return { points, group: index, sleek: group.sleek };
}

/** Every lock of a cut: the same each time for the same cut. */
export function locksOf(cut: HairCut): HairLock[] {
    const random = mulberry((cut.seed ?? 1) * 7919 + 13);
    const locks = (cut.given ?? []).map(
        (packed): HairLock => ({ ...unpackLock(packed), sleek: cut.sleek })
    );
    (cut.groups ?? []).forEach((group, index) =>
        locks.push(...growGroup(group, index, random))
    );
    return locks;
}

/** A head, as hair is laid on it. */
export interface Scalp {
    /** Its middle, in the figure's own space. */
    centre: V3;
    /** Its size: how far its skin is from its middle, taken over it. */
    size: number;
    /** The signs of x on the figure's left and of z in front of it. */
    left: number;
    forward: number;
    /**
     * How far from the middle the skin is, the way `d` looks ([left,
     * up, forwards]): smoothed, so that hair laid by it does not take
     * on every bump, and carried on straight down below the skull.
     */
    skin(d: V3): number;
    /** The same as the skin exactly is, or null where there is none. */
    exactly(d: V3): number | null;
    /** A way in the head's axes, in the figure's. */
    out(d: V3): V3;
    /** The place that lies a way from the middle, so far from it. */
    at(d: V3, far: number): V3;
}

/**
 * Measure a head for hair. `tree` holds the head's skin; `joint` is
 * where its bone is, `eyes` the place midway between its eyes. Its
 * middle is taken a set way from those two, so that every head's is in
 * the same place in it, and its skin is found by looking in from
 * outside, every ten degrees.
 */
export function scalpOf(
    tree: TriangleTree,
    joint: V3,
    eyes: V3,
    left: number,
    forward: number
): Scalp {
    const reach = size(sub(eyes, joint));
    const out = (d: V3): V3 => [d[0] * left, d[1], d[2] * forward];
    const far = reach * 12;
    /** How far along a way the skin is, looking in from outside. */
    const seen = (centre: V3, d: V3): number | null => {
        const o = out(d);
        const from = add(centre, o, far);
        const hit = tree.cast(
            from[0],
            from[1],
            from[2],
            -o[0],
            -o[1],
            -o[2],
            far
        );
        return hit < far ? far - hit : null;
    };
    // Its middle: above the joint by half again the eyes' distance from
    // it, and midway between brow and the back of the head there.
    let centre: V3 = [joint[0], joint[1] + reach * 1.5, joint[2]];
    const front = seen(centre, [0, 0, 1]);
    const back = seen(centre, [0, 0, -1]);
    if (front !== null && back !== null)
        centre = add(centre, out([0, 0, 1]), (front - back) / 2);
    const raw = new Float64Array(ROUND * ROWS).fill(NaN);
    let sum = 0;
    let found = 0;
    for (let row = 0; row < ROWS; row++)
        for (let k = 0; k < ROUND; k++) {
            const hit = seen(centre, way(k * 10, FLOOR + row * 10));
            if (hit === null) continue;
            raw[row * ROUND + k] = hit;
            if (FLOOR + row * 10 >= 0) {
                sum += hit;
                found++;
            }
        }
    const mean = found ? sum / found : reach * 1.3;
    // Where nothing was seen, as its neighbours are; failing that, a
    // ball.
    for (let pass = 0; pass < ROWS + ROUND; pass++) {
        let missing = false;
        for (let row = 0; row < ROWS; row++)
            for (let k = 0; k < ROUND; k++) {
                if (!Number.isNaN(raw[row * ROUND + k])) continue;
                let [total, count] = [0, 0];
                for (const [dr, dk] of [
                    [0, 1],
                    [0, -1],
                    [1, 0],
                    [-1, 0],
                ]) {
                    const r = row + dr;
                    if (r < 0 || r >= ROWS) continue;
                    const v = raw[r * ROUND + ((k + dk + ROUND) % ROUND)];
                    if (Number.isNaN(v)) continue;
                    total += v;
                    count++;
                }
                if (count) raw[row * ROUND + k] = total / count;
                else missing = true;
            }
        if (!missing) break;
    }
    for (let i = 0; i < raw.length; i++)
        if (Number.isNaN(raw[i])) raw[i] = mean;
    // Smoothed, round the head and up it.
    let table = raw;
    for (let pass = 0; pass < 2; pass++) {
        const next = new Float64Array(table.length);
        for (let row = 0; row < ROWS; row++)
            for (let k = 0; k < ROUND; k++) {
                const at = (r: number, c: number) =>
                    table[
                        clamp(r, 0, ROWS - 1) * ROUND + ((c + ROUND) % ROUND)
                    ];
                next[row * ROUND + k] =
                    (at(row, k) * 4 +
                        at(row, k - 1) +
                        at(row, k + 1) +
                        at(row - 1, k) +
                        at(row + 1, k)) /
                    8;
            }
        // On top, one place whichever way round it is come to.
        let top = 0;
        for (let k = 0; k < ROUND; k++) top += next[(ROWS - 1) * ROUND + k];
        for (let k = 0; k < ROUND; k++)
            next[(ROWS - 1) * ROUND + k] = top / ROUND;
        table = next;
    }
    const skin = (d: V3): number => {
        const [round, up] = turnOf(d);
        const column = (((round % 360) + 360) % 360) / 10;
        const k = Math.floor(column) % ROUND;
        const fk = column - Math.floor(column);
        // Below the skull, straight down from its lowest row.
        const height = Math.max(FLOOR, up);
        const r = Math.min(ROWS - 1.0001, (height - FLOOR) / 10);
        const row = Math.floor(r);
        const fr = r - row;
        const cell = (a: number, b: number) => table[a * ROUND + (b % ROUND)];
        const value = mix(
            mix(cell(row, k), cell(row, k + 1), fk),
            mix(cell(row + 1, k), cell(row + 1, k + 1), fk),
            fr
        );
        return up < FLOOR
            ? (value * Math.cos(FLOOR * DEG)) /
                  Math.max(0.2, Math.cos(up * DEG))
            : value;
    };
    return {
        centre,
        size: mean,
        left,
        forward,
        skin,
        exactly: (d) => seen(centre, unit(d)),
        out,
        at: (d, distance) => add(centre, out(unit(d)), distance),
    };
}

/** A lock where it lies on a figure. */
export interface LaidLock {
    /** Places along its line, in the figure's space. */
    places: V3[];
    /** At each: the way out from the head, as a way in that space. */
    out: V3[];
    /** At each: half its width, and how far each side stands, metres. */
    width: number[];
    outer: number[];
    inner: number[];
    group: number;
    sleek: number;
}

/** How deep in the skin a lock's root is set, in head sizes. */
const SUNK = 0.02;
/** How sleek a lock is that does not say. */
const SLEEK = 0.35;
/** How far under the skin a place is that was put there on purpose. */
const BURIED = -0.03;
/**
 * How far the skin may stand out of its own smoothed self and still be
 * head that hair is kept off, in metres; further out it is an ear.
 */
const PROUD = 0.004;

/**
 * Lay locks on a head: each place goes where the head's own skin puts
 * it, so far off it. No lock is left in the head: whatever of one would
 * be is pushed out to lie on the skin, and its root is set in the
 * scalp.
 */
export function layLocks(locks: HairLock[], scalp: Scalp): LaidLock[] {
    return locks
        .filter((lock) => lock.points.length >= 2)
        .map((lock) => {
            const laid: LaidLock = {
                places: [],
                out: [],
                width: [],
                outer: [],
                inner: [],
                group: lock.group,
                sleek: clamp(lock.sleek ?? SLEEK),
            };
            lock.points.forEach((point, i) => {
                const d = unit(point.way);
                const inner = point.inner * scalp.size;
                const smoothed = scalp.skin(d);
                let far = smoothed + point.off * scalp.size;
                // What sticks out of the head (an ear) is not head to
                // be kept off: a lock may lie against it.
                const exact = scalp.exactly(d);
                const skin =
                    exact === null ? null : Math.min(exact, smoothed + PROUD);
                if (skin !== null) {
                    // Its root is set in the scalp. What of it was made
                    // to run inside the head (a lock can start deep in
                    // it, and come out through the skin) is left there;
                    // the rest is kept out of this head.
                    if (i === 0) far = Math.min(far, skin - SUNK * scalp.size);
                    else if (point.off > BURIED)
                        far = Math.max(far, skin + inner + 0.001);
                }
                laid.places.push(scalp.at(d, far));
                laid.out.push(scalp.out(d));
                laid.width.push(point.width * scalp.size);
                laid.outer.push(point.outer * scalp.size);
                laid.inner.push(inner);
            });
            return laid;
        });
}

/** A mesh of hair: what a geometry is made of. */
export interface HairMesh {
    position: Float32Array;
    normal: Float32Array;
    /**
     * For each vertex: how far along its lock it is (0 at the root, 1
     * at the tip), how far across it (-1 and 1 at its edges), a number
     * of its lock's own, and how open it is to the light, each 0 to 1
     * but the second.
     */
    strand: Float32Array;
    index: Uint32Array;
    /** How many locks it is made of, and how many triangles its cover. */
    locks: number;
    cover: number;
}

/** A curve through places, as many steps between each two. */
function through<T extends number[]>(points: T[], steps: number): T[] {
    const out: T[] = [];
    const at = (i: number) => points[clamp(i, 0, points.length - 1)];
    for (let i = 0; i < points.length - 1; i++)
        for (let s = 0; s < steps; s++) {
            const t = s / steps;
            const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
            out.push(
                b.map(
                    (_, k) =>
                        0.5 *
                        (2 * b[k] +
                            (c[k] - a[k]) * t +
                            (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
                            (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)
                ) as T
            );
        }
    out.push(points[points.length - 1]);
    return out;
}

export interface HairOptions {
    /**
     * How fine the mesh is: 1 keeps every turn of a lock to within half
     * a millimetre, less lets it go further for fewer triangles.
     */
    detail?: number;
    /** Where the hair stops: what its cover reaches to. */
    hairline?: Hairline;
    /** No cover under the locks, if false. */
    cover?: boolean;
    /** How far out in the hair's body the cover lies: see `HairCut`. */
    fill?: number;
}

/** How far a ring of a lock may be from the true line, at full detail. */
export const HAIR_TRUE = 0.0016;

/**
 * Make locks laid on a head into a mesh, with a cover on the scalp
 * under them.
 */
export function buildHair(
    laid: LaidLock[],
    scalp: Scalp,
    options: HairOptions = {}
): HairMesh {
    const detail = clamp(options.detail ?? 1, 0.05, 4);
    const position: number[] = [];
    const normal: number[] = [];
    const strand: number[] = [];
    const index: number[] = [];
    const random = mulberry(laid.length * 31 + 7);
    // The edges of each ring of a lock whose flat side faces out from
    // the head, to be brought down onto the hair under them once that
    // is known.
    const edges: { vertex: number; facing: number; room: number }[] = [];
    for (const lock of laid) {
        // The line drawn fine, with everything known along it.
        const fine = through(
            lock.places.map(
                (p, i) =>
                    [
                        ...p,
                        ...lock.out[i],
                        lock.width[i],
                        lock.outer[i],
                        lock.inner[i],
                    ] as number[]
            ),
            6
        );
        const lengths = [0];
        for (let i = 1; i < fine.length; i++)
            lengths.push(
                lengths[i - 1] +
                    size(
                        sub(
                            fine[i].slice(0, 3) as V3,
                            fine[i - 1].slice(0, 3) as V3
                        )
                    )
            );
        const whole = lengths[lengths.length - 1];
        if (whole < 1e-5) continue;
        // As few rings as keep to the line: a ring wherever leaving it
        // out would take the lock off its line, or change its width,
        // by more than a view at this detail shows.
        const allowed = HAIR_TRUE / detail;
        const kept = new Set<number>([0, fine.length - 1]);
        const split = (a: number, b: number) => {
            if (b - a < 2) return;
            const [pa, pb] = [fine[a], fine[b]];
            let worst = 0;
            let where = -1;
            for (let i = a + 1; i < b; i++) {
                const t = (lengths[i] - lengths[a]) / (lengths[b] - lengths[a]);
                let off = 0;
                for (let k = 0; k < 3; k++)
                    off += (fine[i][k] - mix(pa[k], pb[k], t)) ** 2;
                const wide = Math.abs(fine[i][6] - mix(pa[6], pb[6], t));
                const error = Math.sqrt(off) + wide * 0.5;
                if (error > worst) {
                    worst = error;
                    where = i;
                }
            }
            if (worst > allowed && where > 0) {
                kept.add(where);
                split(a, where);
                split(where, b);
            }
        };
        split(0, fine.length - 1);
        const rings = [...kept].sort((a, b) => a - b);
        const hash = random();
        const base = position.length / 3;
        let before: V3 | null = null;
        let pointed = false;
        const widest = Math.max(...lock.width, 1e-6);
        rings.forEach((at, r) => {
            const here = fine[at];
            const p = here.slice(0, 3) as V3;
            const ahead = unit(
                sub(
                    fine[Math.min(fine.length - 1, at + 1)].slice(0, 3) as V3,
                    fine[Math.max(0, at - 1)].slice(0, 3) as V3
                )
            );
            // Its flat side faces out from the head; where it stands
            // straight out of the head, as the ring before it faced.
            const outward = unit(here.slice(3, 6) as V3);
            const flat = sub(outward, scaled(ahead, dot(outward, ahead)));
            let out: V3;
            if (size(flat) > 0.35 || !before) {
                out =
                    size(flat) > 1e-4
                        ? unit(flat)
                        : unit(cross(ahead, [ahead[1], ahead[2], ahead[0]]));
                if (before && size(flat) < 0.7) {
                    const carried = unit(
                        sub(before, scaled(ahead, dot(before, ahead)))
                    );
                    const share = smooth(0.35, 0.7, size(flat));
                    out = unit(add(scaled(carried, 1 - share), out, share));
                }
            } else out = unit(sub(before, scaled(ahead, dot(before, ahead))));
            before = out;
            const aside = cross(ahead, out);
            const along = lengths[at] / whole;
            const [wide, outer, inner] = [here[6], here[7], here[8]];
            const last = r === rings.length - 1;
            if (last && wide < widest * 0.2) {
                // A point: one vertex.
                pointed = true;
                position.push(...p);
                normal.push(...ahead);
                strand.push(1, 0, hash, 1);
                return;
            }
            // A broad lock lying on the head is bent round it: its
            // edges come in by as much as the head falls away under
            // them. One standing off the head stays flat.
            const fromMiddle = sub(p, scalp.centre);
            const reach = size(fromMiddle) || 1;
            const radial = scaled(fromMiddle, 1 / reach);
            const above =
                reach -
                scalp.skin([
                    radial[0] * scalp.left,
                    radial[1],
                    radial[2] * scalp.forward,
                ]);
            const lying =
                clamp(dot(out, radial)) *
                (1 - smooth(0.1 * scalp.size, 0.45 * scalp.size, above));
            const bent = Math.min(
                wide * 0.5,
                ((wide * wide) / (2 * reach)) * lying
            );
            const edge = (way: number): V3 =>
                add(add(p, aside, wide * way), out, -bent);
            // Its edges face part the way its flat side does, by as
            // much as it is sleek.
            const faces = (way: number): V3 =>
                unit(
                    add(scaled(aside, way * (1 - lock.sleek)), out, lock.sleek)
                );
            // Near its root a lock that lies on the head is hair all
            // the way down to the scalp: its inner side reaches the
            // skin there, so that nothing shows under it where it
            // rises from the hairline.
            const deep = Math.max(
                inner,
                Math.min(above, 0.25 * scalp.size) *
                    lying *
                    (1 - smooth(0.08, 0.3, along))
            );
            const corners: [V3, V3, number, number][] = [
                [edge(1), faces(1), 1, 1],
                [add(p, out, outer), out, 0, 1],
                [edge(-1), faces(-1), -1, 1],
                [add(p, out, -deep), scaled(out, -1), 0, 0.6],
            ];
            const facing = clamp(dot(out, radial));
            if (facing > 0)
                for (const k of [0, 2])
                    edges.push({
                        vertex: position.length / 3 + k,
                        facing,
                        room: outer + inner,
                    });
            for (const [corner, faces, across, open] of corners) {
                position.push(...corner);
                normal.push(...faces);
                strand.push(along, across, hash, open);
            }
        });
        const full = pointed ? rings.length - 1 : rings.length;
        for (let r = 0; r < full - 1; r++)
            for (let k = 0; k < 4; k++) {
                const a = base + r * 4 + k;
                const b = base + r * 4 + ((k + 1) % 4);
                index.push(a, b + 4, b, a, a + 4, b + 4);
            }
        if (pointed) {
            const tip = base + full * 4;
            for (let k = 0; k < 4; k++)
                index.push(
                    base + (full - 1) * 4 + k,
                    tip,
                    base + (full - 1) * 4 + ((k + 1) % 4)
                );
        } else {
            const end = base + (full - 1) * 4;
            index.push(end, end + 2, end + 1, end, end + 3, end + 2);
        }
        // Its root is in the scalp, and closed.
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const lockVertices = position.length / 3;
    let cover = 0;
    if (options.cover !== false) {
        const line = options.hairline ?? HAIRLINE;
        const rows = coverRows(detail);
        const body = options.fill
            ? bodyOf(position, strand, scalp, options.fill)
            : null;
        // A lock lying on the hair has hair under all of it: its edges
        // come down onto the cover, so that no light shows under them
        // where the lock is seen against the sky. One that stands
        // clear of the hair under it by about its own thickness (a
        // flicked end, a spike) is left standing.
        for (const { vertex, facing, room } of edges) {
            const from: V3 = [
                position[vertex * 3] - scalp.centre[0],
                position[vertex * 3 + 1] - scalp.centre[1],
                position[vertex * 3 + 2] - scalp.centre[2],
            ];
            const d: V3 = [
                from[0] * scalp.left,
                from[1],
                from[2] * scalp.forward,
            ];
            const [round, up] = turnOf(d);
            const lowest = hairlineAt(line, round);
            if (up <= lowest) continue;
            const far = size(from);
            const under = Math.max(
                COVER_OFF,
                body
                    ? body(d) * coverShare(rows, (up - lowest) / (90 - lowest))
                    : 0
            );
            const drop = far - scalp.skin(d) - under;
            if (drop <= 0) continue;
            const down =
                (drop + 0.0005) *
                facing *
                (1 - smooth(room * 0.5, room * 1.2, drop));
            for (let k = 0; k < 3; k++)
                position[vertex * 3 + k] =
                    scalp.centre[k] + (from[k] * (far - down)) / far;
        }
        const before = index.length;
        coverScalp(scalp, line, detail, body, position, normal, strand, index);
        cover = (index.length - before) / 3;
    }
    const mesh: HairMesh = {
        position: Float32Array.from(position),
        normal: Float32Array.from(normal),
        strand: Float32Array.from(strand),
        index: Uint32Array.from(index),
        locks: laid.length,
        cover,
    };
    shadeHair(mesh, scalp, lockVertices);
    return mesh;
}

/** How far off the skin the cover lies, in metres. */
const COVER_OFF = 0.0012;

/** How many rings the cover has from the hairline to the top. */
const coverRows = (detail: number) =>
    detail >= 0.75 ? 8 : detail >= 0.35 ? 6 : 4;

/** How far up from the hairline to the top a ring of the cover is. */
const coverUp = (rows: number, row: number) => (row / rows) ** 0.85;

/**
 * How far out in the hair's body the cover is, so far up from the
 * hairline to the top (0 to 1): on the skin at the hairline whatever
 * the hair, rising into the body over its first two rings.
 */
function coverShare(rows: number, up: number) {
    const row = rows * clamp(up) ** (1 / 0.85);
    return row < 1 ? 0.6 * row : row < 2 ? mix(0.6, 1, row - 1) : 1;
}

/** How many times over the table of a head of hair's body is smoothed. */
const BODY_SMOOTH = 1;
/**
 * How far off the skin hair can be and still be part of the body of a
 * head of hair, in head sizes: further off it hangs or stands clear.
 */
const BODY_REACH = 0.6;

/**
 * How far off the skin a head of hair's body is, the way `d` looks:
 * `full` of the way out to where the edges of its locks lie there, taken
 * over the locks near by, so that it is one smooth shape under them.
 */
function bodyOf(
    position: number[],
    strand: number[],
    scalp: Scalp,
    full: number
): (d: V3) => number {
    // How far off the skin the locks' edges stand, the way each cell
    // of the table looks: the furthest of them. Up to its edges a lock
    // has hair under it; its ridge stands out of that.
    let heights = new Float64Array(SHADE_ROUND * SHADE_UP);
    for (let v = 0; v < position.length / 3; v++) {
        if (Math.abs(strand[v * 4 + 1]) !== 1 || strand[v * 4 + 3] !== 1)
            continue;
        const d: V3 = [
            (position[v * 3] - scalp.centre[0]) * scalp.left,
            position[v * 3 + 1] - scalp.centre[1],
            (position[v * 3 + 2] - scalp.centre[2]) * scalp.forward,
        ];
        // Hair that hangs or stands clear of the head is not part of
        // its body.
        const height = size(d) - scalp.skin(d);
        if (height > scalp.size * BODY_REACH) continue;
        const at = shadeCell(d);
        heights[at] = Math.max(heights[at], height);
    }
    const near = (from: Float64Array, row: number, k: number) => {
        const found: number[] = [];
        for (let dr = -1; dr <= 1; dr++)
            for (let dk = -1; dk <= 1; dk++)
                found.push(
                    from[
                        clamp(row + dr, 0, SHADE_UP - 1) * SHADE_ROUND +
                            ((k + dk + SHADE_ROUND) % SHADE_ROUND)
                    ]
                );
        return found;
    };
    // Between two locks the body is as the locks either side have it;
    // then all of it is smoothed, and falls away to the skin where the
    // hair ends.
    const filled = new Float64Array(heights.length);
    for (let row = 0; row < SHADE_UP; row++)
        for (let k = 0; k < SHADE_ROUND; k++) {
            const here = heights[row * SHADE_ROUND + k];
            filled[row * SHADE_ROUND + k] =
                here || Math.max(...near(heights, row, k)) * 0.8;
        }
    heights = filled;
    // Round the top of the head the table's cells are too small to
    // have a lock in each: there the body is as the furthest edge at
    // that height has it, all the way round.
    for (let row = Math.round(SHADE_UP * (165 / 180)); row < SHADE_UP; row++) {
        const ring = heights.subarray(
            row * SHADE_ROUND,
            (row + 1) * SHADE_ROUND
        );
        ring.fill(Math.max(...ring));
    }
    for (let pass = 0; pass < BODY_SMOOTH; pass++) {
        const next = new Float64Array(heights.length);
        for (let row = 0; row < SHADE_UP; row++)
            for (let k = 0; k < SHADE_ROUND; k++)
                next[row * SHADE_ROUND + k] =
                    near(heights, row, k).reduce((sum, h) => sum + h, 0) / 9;
        // On top of the head it is one height, whichever way round the
        // top is come to.
        const top = (SHADE_UP - 1) * SHADE_ROUND;
        const mean =
            next.subarray(top).reduce((sum, h) => sum + h, 0) / SHADE_ROUND;
        next.fill(mean, top);
        heights = next;
    }
    return (d) => {
        const [round, up] = turnOf(d);
        const column =
            ((((round % 360) + 360) % 360) / 360) * SHADE_ROUND - 0.5;
        const line = clamp(((up + 90) / 180) * SHADE_UP - 0.5, 0, SHADE_UP - 1);
        const [k, row] = [Math.floor(column), Math.floor(line)];
        const [fk, fr] = [column - k, line - row];
        const cell = (r: number, c: number) =>
            heights[
                clamp(r, 0, SHADE_UP - 1) * SHADE_ROUND +
                    ((c + SHADE_ROUND) % SHADE_ROUND)
            ];
        return (
            full *
            mix(
                mix(cell(row, k), cell(row, k + 1), fk),
                mix(cell(row + 1, k), cell(row + 1, k + 1), fk),
                fr
            )
        );
    };
}

/** Which cell of the table of hair's depth a way falls in. */
function shadeCell(d: V3) {
    const [round, up] = turnOf(d);
    const k =
        Math.floor((((round % 360) + 360) % 360) / (360 / SHADE_ROUND)) %
        SHADE_ROUND;
    const row = clamp(
        Math.floor((up + 90) / (180 / SHADE_UP)),
        0,
        SHADE_UP - 1
    );
    return row * SHADE_ROUND + k;
}

/**
 * The cover: the scalp itself above the hairline, a hair's breadth off
 * the skin, in rings from the hairline up to the top of the head.
 */
function coverScalp(
    scalp: Scalp,
    line: Hairline,
    detail: number,
    body: ((d: V3) => number) | null,
    position: number[],
    normal: number[],
    strand: number[],
    index: number[]
) {
    // Its columns: so many round the head, and twice as close round
    // the ears, where the hairline turns down to the sideburn, up over
    // the ear and down again behind it.
    const even = detail >= 0.75 ? 48 : detail >= 0.35 ? 32 : 20;
    const abouts: number[] = [];
    for (let k = 0; k < even * 2; k++) {
        const about = (k / (even * 2)) * 360;
        const aside = Math.abs(((about + 180) % 360) - 180);
        if (k % 2 === 0 || (detail >= 0.35 && aside > 54 && aside < 132))
            abouts.push(about);
    }
    const round = abouts.length;
    const rows = coverRows(detail);
    const base = position.length / 3;
    const ways: V3[] = [];
    for (let row = 0; row < rows; row++)
        for (const about of abouts) {
            const lowest = hairlineAt(line, about);
            // Rows closer together towards the hairline, where the
            // head turns under.
            ways.push(way(about, mix(lowest, 90, coverUp(rows, row))));
        }
    ways.push([0, 1, 0]);
    /** The skin a way lies, for the cover to lie on: not an ear. */
    const skinAt = (d: V3) => {
        const smoothed = scalp.skin(d);
        return Math.min(scalp.exactly(d) ?? smoothed, smoothed + PROUD * 2);
    };
    // On the skin; or, for a full head of hair, out in the hair's
    // body, so that what shows between two locks is hair.
    // At the hairline it is on the skin whatever the hair, and rises
    // into the body from there.
    const far = ways.map((d, i) => {
        const share = coverShare(rows, coverUp(rows, Math.floor(i / round)));
        return skinAt(d) + Math.max(COVER_OFF, body ? body(d) * share : 0);
    });
    // Its triangles, to be wound once it is known which way is out.
    const triangles: [number, number, number][] = [];
    for (let row = 0; row < rows - 1; row++)
        for (let k = 0; k < round; k++) {
            const a = row * round + k;
            const b = row * round + ((k + 1) % round);
            triangles.push([a, b + round, b], [a, a + round, b + round]);
        }
    for (let k = 0; k < round; k++)
        triangles.push([
            (rows - 1) * round + k,
            rows * round,
            (rows - 1) * round + ((k + 1) % round),
        ]);
    // A flat piece between places on a round head cuts under the skin
    // between them: wherever one would, its corners are lifted until it
    // clears.
    // (The skin is looked for under the middle of each edge and of each
    // piece, once: lifting a piece hardly changes which way its middle
    // lies. Between those the skin can be higher still, by about a
    // third as much again on a ball.)
    const under = new Map<number, number>();
    const skinUnder = (key: number, middle: V3) => {
        let skin = under.get(key);
        if (skin === undefined) {
            skin = skinAt(unit(middle));
            under.set(key, skin);
        }
        return skin;
    };
    const edges = ways.length * ways.length;
    for (let pass = 0; pass < 3; pass++) {
        const lift = new Float64Array(ways.length);
        const at = (v: number) => scaled(ways[v], far[v]);
        triangles.forEach((corners, t) => {
            const placed = corners.map(at);
            const centre = scaled(
                add(add(placed[0], placed[1]), placed[2]),
                1 / 3
            );
            let short =
                skinUnder(edges + t, centre) + COVER_OFF * 0.5 - size(centre);
            for (let k = 0; k < 3; k++) {
                const [a, b] = [corners[k], corners[(k + 1) % 3]];
                const middle = scaled(add(placed[k], placed[(k + 1) % 3]), 0.5);
                short = Math.max(
                    short,
                    skinUnder(
                        Math.min(a, b) * ways.length + Math.max(a, b),
                        middle
                    ) +
                        COVER_OFF * 0.5 -
                        size(middle)
                );
            }
            if (short > 0)
                for (const v of corners)
                    lift[v] = Math.max(lift[v], short * 1.34);
        });
        if (!lift.some((by) => by > 0)) break;
        for (let v = 0; v < far.length; v++) far[v] += lift[v];
    }
    const places = ways.map((d, i) => scalp.at(d, far[i]));
    places.forEach((p, i) => {
        position.push(...p);
        const d = scalp.out(ways[i]);
        normal.push(...d);
        // On the scalp it is root all over, the darkest of the hair;
        // out in the hair's body it is hair like any other, as it is
        // in the dip between two locks.
        const raised = smooth(0.003, 0.02, far[i] - skinAt(ways[i]));
        strand.push(raised * 0.5, raised, 0.5, mix(1, 1.6, raised));
    });
    const first = index.length;
    for (const corners of triangles)
        index.push(...corners.map((v) => base + v));
    // Each vertex faces as the cover's own surface does there.
    const count = places.length;
    const sums = new Float64Array(count * 3);
    // Wound so that its outside is outside, whichever way round the
    // head's own axes run.
    {
        const [a, b, c] = [0, 1, 2].map((k) => places[index[first + k] - base]);
        const outside = dot(cross(sub(b, a), sub(c, a)), sub(a, scalp.centre));
        if (outside < 0)
            for (let i = first; i < index.length; i += 3)
                [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    }
    for (let i = first; i < index.length; i += 3) {
        const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map(
            (v) => places[v - base]
        );
        const face = cross(sub(b, a), sub(c, a));
        for (const v of [index[i], index[i + 1], index[i + 2]])
            for (let k = 0; k < 3; k++) sums[(v - base) * 3 + k] += face[k];
    }
    for (let v = 0; v < count; v++) {
        let n = unit([sums[v * 3], sums[v * 3 + 1], sums[v * 3 + 2]]);
        // Outwards, whichever way its triangles were wound.
        if (dot(n, scalp.out(ways[v])) < 0) n = scaled(n, -1);
        for (let k = 0; k < 3; k++) normal[(base + v) * 3 + k] = n[k];
    }
}

/** Steps round and up of the table hair's depth is worked out in. */
const SHADE_ROUND = 72;
const SHADE_UP = 36;

/**
 * How open each vertex of a head of hair is to the light: less the
 * deeper it lies under the hair's outside, which is found by looking
 * out from the head's middle every five degrees. Under each lock, and at
 * its root, less again.
 */
function shadeHair(mesh: HairMesh, scalp: Scalp, lockVertices: number) {
    const count = mesh.position.length / 3;
    const far = new Float64Array(count);
    const cell = new Int32Array(count);
    const hull = new Float64Array(SHADE_ROUND * SHADE_UP);
    for (let v = 0; v < count; v++) {
        const d: V3 = [
            (mesh.position[v * 3] - scalp.centre[0]) * scalp.left,
            mesh.position[v * 3 + 1] - scalp.centre[1],
            (mesh.position[v * 3 + 2] - scalp.centre[2]) * scalp.forward,
        ];
        far[v] = size(d);
        cell[v] = shadeCell(d);
        if (v < lockVertices && far[v] > hull[cell[v]]) hull[cell[v]] = far[v];
    }
    // The outside is as far out as any lock near by.
    const spread = new Float64Array(hull.length);
    for (let row = 0; row < SHADE_UP; row++)
        for (let k = 0; k < SHADE_ROUND; k++) {
            let most = 0;
            for (let dr = -1; dr <= 1; dr++)
                for (let dk = -1; dk <= 1; dk++) {
                    const r = row + dr;
                    if (r < 0 || r >= SHADE_UP) continue;
                    most = Math.max(
                        most,
                        hull[
                            r * SHADE_ROUND +
                                ((k + dk + SHADE_ROUND) % SHADE_ROUND)
                        ]
                    );
                }
            spread[row * SHADE_ROUND + k] = most;
        }
    for (let v = 0; v < count; v++) {
        const under = Math.max(0, spread[cell[v]] - far[v]);
        const along = mesh.strand[v * 4];
        const open =
            mesh.strand[v * 4 + 3] *
            mix(1, 0.4, smooth(0.004, 0.035, under)) *
            mix(0.72, 1, smooth(0, 0.3, along));
        mesh.strand[v * 4 + 3] = Math.min(1, open);
    }
}

/** A head's hair, from a cut, as a mesh. */
export function growHair(
    cut: HairCut,
    scalp: Scalp,
    options: HairOptions = {}
): HairMesh {
    return buildHair(layLocks(locksOf(cut), scalp), scalp, {
        hairline: cut.hairline,
        cover: cut.cover,
        fill: cut.fill,
        ...options,
    });
}
