// The track generator: a seed in, a closed racing line out, with hills,
// banked curves and loop-the-loops, sampled every half metre with a frame
// (forward, up, right) at each sample. Everything else (the road mesh, the
// supports, the cars' physics, the CPU's racing line, the minimap) reads
// these samples, so a new seed is a new circuit with no other change.
//
// How a course is made:
//   1. A ring of control points around the city, each at its own radius
//      and height, joined by a closed Catmull-Rom curve. The points go round
//      in angle order, so the course never crosses itself in plan.
//   2. Sampled every metre and smoothed, so curves are wide and hills roll.
//   3. Banks: the road tilts into each curve, by how tight it is.
//   4. Loops: on the flattest, straightest stretches, the road climbs a
//      vertical circle and comes out beside where it went in; the course
//      after it eases back over the next stretch.
//   5. Resampled evenly, the frames built, the start put on a straight.
import * as THREE from "three/webgpu";
import { createRandom } from "./rng.js";

export const TRACK_WIDTH = 14;
/** Distance between samples, in metres. */
export const STEP = 0.5;
export const FLAG_LOOP = 1;
export const FLAG_BOOST = 2;

const UP = new THREE.Vector3(0, 1, 0);
const smooth01 = (t) => {
    const x = Math.min(1, Math.max(0, t));
    return x * x * (3 - 2 * x);
};

/** Average each value with its neighbours, around a closed list. */
function smoothClosed(values, radius, passes) {
    const n = values.length;
    let src = values.slice();
    for (let p = 0; p < passes; p++) {
        const out = new Array(n);
        for (let i = 0; i < n; i++) {
            let sum = 0;
            for (let k = -radius; k <= radius; k++) sum += src[(i + k + n) % n];
            out[i] = sum / (2 * radius + 1);
        }
        src = out;
    }
    return src;
}

/**
 * Build a course. Options: `seed`, `size` (the ring's radius in metres),
 * `loops` (how many loop-the-loops, 0 to 3), `hills` (0 flat to 1 tall),
 * `width` (the road).
 */
export function generateTrack({
    seed = 1,
    size = 165,
    loops = 2,
    hills = 1,
    width = TRACK_WIDTH,
} = {}) {
    const rng = createRandom(seed);

    // 1. The ring of control points.
    const count = rng.int(9, 12);
    const aspect = rng.range(1.15, 1.45);
    const control = [];
    for (let i = 0; i < count; i++) {
        const angle = ((i + rng.range(-0.22, 0.22)) / count) * Math.PI * 2;
        const radius = size * rng.range(0.62, 1.08);
        const lift = 7 + Math.pow(rng.next(), 1.6) * 24 * hills;
        control.push(
            new THREE.Vector3(
                Math.cos(angle) * radius * aspect,
                lift,
                Math.sin(angle) * radius,
            ),
        );
    }
    const curve = new THREE.CatmullRomCurve3(control, true, "centripetal");

    // 2. Dense samples, about one a metre, smoothed.
    const roughLength = curve.getLength();
    const dense = Math.max(400, Math.round(roughLength));
    const raw = curve.getSpacedPoints(dense).slice(0, dense);
    const xs = smoothClosed(
        raw.map((p) => p.x),
        12,
        3,
    );
    const zs = smoothClosed(
        raw.map((p) => p.z),
        12,
        3,
    );
    let ys = smoothClosed(
        raw.map((p) => p.y),
        22,
        4,
    );
    const base = xs.map((x, i) => new THREE.Vector3(x, ys[i], zs[i]));
    const n = base.length;
    const baseDist = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++)
        baseDist[i] = baseDist[i - 1] + base[i % n].distanceTo(base[i - 1]);
    const metre = baseDist[n] / n;

    // Plan curvature (signed: positive turns left) and slope, per sample.
    const planCurve = new Float64Array(n);
    const slope = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const a = base[(i - 3 + n) % n],
            b = base[i],
            c = base[(i + 3) % n];
        const h1 = Math.atan2(b.z - a.z, b.x - a.x);
        const h2 = Math.atan2(c.z - b.z, c.x - b.x);
        let turn = h2 - h1;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        const run = Math.hypot(c.x - a.x, c.z - a.z) || 1;
        // atan2 in x/z: a positive turn is clockwise seen from above, which
        // is a right turn for a car heading along the course.
        planCurve[i] = -turn / (run / 2);
        slope[i] = (c.y - a.y) / run;
    }

    // 4a. Where the loops go: the straightest, flattest stretches, spread out.
    const loopRadius = 11.5;
    const loopPlaces = [];
    const window = Math.round(90 / metre);
    const score = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = -Math.round(30 / metre); k < window; k++) {
            const j = (i + k + n) % n;
            sum += Math.abs(planCurve[j]) * 40 + Math.abs(slope[j]) * 2;
        }
        score[i] = sum;
    }
    const spread = n / Math.max(1, loops + 1);
    for (let l = 0; l < loops; l++) {
        let best = -1;
        for (let i = 0; i < n; i++) {
            if (
                loopPlaces.some(
                    (p) =>
                        Math.abs(((i - p + n / 2 + n) % n) - n / 2) <
                        spread * 0.8,
                )
            )
                continue;
            if (best < 0 || score[i] < score[best]) best = i;
        }
        if (best >= 0 && score[best] < 60) loopPlaces.push(best);
    }
    loopPlaces.sort((a, b) => a - b);

    // Flatten the ground before and after each loop, so it starts level.
    if (loopPlaces.length) {
        const flat = ys.slice();
        for (let i = 0; i < n; i++) {
            let weight = 0,
                target = 0;
            for (const p of loopPlaces) {
                const d = ((i - p + n / 2 + n) % n) - n / 2; // samples from p
                const metres = d * metre;
                const w =
                    1 -
                    smooth01((Math.abs(metres) - (metres < 0 ? 25 : 60)) / 45);
                if (w > weight) {
                    weight = w;
                    target = ys[p];
                }
            }
            flat[i] = ys[i] + (target - ys[i]) * weight;
        }
        ys = flat;
        for (let i = 0; i < n; i++) base[i].y = ys[i];
    }

    // 3. Banks, into each curve, by how tight it is; none near a loop.
    let bank = Array.from(planCurve, (k) =>
        Math.max(-0.62, Math.min(0.62, k * 22)),
    );
    bank = smoothClosed(bank, 14, 3);
    for (let i = 0; i < n; i++)
        for (const p of loopPlaces) {
            const metres = Math.abs(((i - p + n / 2 + n) % n) - n / 2) * metre;
            bank[i] *= smooth01((metres - 20) / 40);
        }

    const horizontalAt = (i) => {
        const a = base[(i - 1 + n) % n],
            c = base[(i + 1) % n];
        return new THREE.Vector3(c.x - a.x, 0, c.z - a.z).normalize();
    };
    const baseUp = (i) => {
        const t = horizontalAt(i);
        return UP.clone().applyAxisAngle(t, -bank[i]);
    };

    // 4b. Emit the course: base points, with each loop spliced in.
    const points = [];
    const ups = [];
    const flags = [];
    const sideShift = width + 3;
    let shift = null; // { from: base index, right, amount } after a loop
    let emitted = 0;
    let last = null;
    const emit = (p, up, flag) => {
        if (last) emitted += p.distanceTo(last);
        points.push(p);
        ups.push(up);
        flags.push(flag);
        last = p;
    };
    const loopInfo = [];
    for (let i = 0; i < n; i++) {
        let p = base[i].clone();
        if (shift) {
            const along =
                (baseDist[i] - baseDist[shift.from] + baseDist[n]) %
                baseDist[n];
            const k = 1 - smooth01(along / 70);
            p.addScaledVector(shift.right, shift.amount * k);
            if (k <= 0) shift = null;
        }
        emit(p, baseUp(i), 0);
        const loopAt = loopPlaces.indexOf(i);
        if (loopAt < 0) continue;
        // A vertical circle, stepping sideways as it goes round.
        const t = horizontalAt(i);
        const right = new THREE.Vector3().crossVectors(t, UP).normalize();
        const sign = loopAt % 2 ? -1 : 1;
        const startP = p.clone();
        const circumference = Math.PI * 2 * loopRadius;
        const steps = Math.ceil(circumference / 0.5);
        const enterS = emitted;
        for (let k = 1; k <= steps; k++) {
            const theta = (k / steps) * Math.PI * 2;
            const lateral = sideShift * sign * smooth01(k / steps);
            const q = startP
                .clone()
                .addScaledVector(t, Math.sin(theta) * loopRadius)
                .addScaledVector(UP, (1 - Math.cos(theta)) * loopRadius)
                .addScaledVector(right, lateral);
            const centre = startP
                .clone()
                .addScaledVector(UP, loopRadius)
                .addScaledVector(right, lateral);
            emit(q, centre.sub(q).normalize(), FLAG_LOOP);
        }
        loopInfo.push({ enterS, exitS: emitted, radius: loopRadius });
        shift = { from: i, right, amount: sideShift * sign };
    }

    // 5. Even samples every STEP metres.
    const total = emitted + points[0].distanceTo(points[points.length - 1]);
    const samples = Math.floor(total / STEP);
    const length = samples * STEP;
    const cum = [0];
    for (let i = 1; i < points.length; i++)
        cum.push(cum[i - 1] + points[i].distanceTo(points[i - 1]));
    cum.push(total);
    const P = [],
        U = [],
        F = [];
    let j = 0;
    for (let k = 0; k < samples; k++) {
        const d = (k / samples) * total;
        while (cum[j + 1] < d) j++;
        const a = j % points.length,
            b = (j + 1) % points.length;
        const span = cum[j + 1] - cum[j] || 1;
        const f = (d - cum[j]) / span;
        P.push(points[a].clone().lerp(points[b], f));
        U.push(ups[a].clone().lerp(ups[b], f).normalize());
        F.push(f < 0.5 ? flags[a] : flags[b]);
    }

    // The start: a level, straight stretch away from the loops.
    const scale = total / length;
    let start = 0,
        startScore = Infinity;
    for (let k = 0; k < samples; k += 4) {
        const s = (k / samples) * total;
        if (F[k] & FLAG_LOOP) continue;
        let near = false;
        for (const l of loopInfo) {
            const d = (((s - l.enterS) % total) + total) % total;
            const back = (((l.enterS - s) % total) + total) % total;
            if (d < l.exitS - l.enterS + 120 || back < 160) near = true;
        }
        if (near) continue;
        let sc = 0;
        for (let m = -80; m <= 160; m += 4) {
            const idx = (k + m + samples) % samples;
            const a = P[(idx - 2 + samples) % samples],
                c = P[(idx + 2) % samples];
            const b = P[idx];
            const v1 = b.clone().sub(a).normalize(),
                v2 = c.clone().sub(b).normalize();
            sc += (1 - v1.dot(v2)) * 4000 + Math.abs(c.y - a.y);
        }
        if (sc < startScore) {
            startScore = sc;
            start = k;
        }
    }
    const rot = (list) => list.slice(start).concat(list.slice(0, start));
    const pos = rot(P),
        upHint = rot(U),
        flag = rot(F);
    const shiftS = (start / samples) * total;
    const loopsOut = loopInfo.map((l) => {
        const enter = ((((l.enterS - shiftS) % total) + total) % total) / scale;
        return {
            enter,
            exit: enter + (l.exitS - l.enterS) / scale,
            radius: l.radius,
        };
    });

    return buildTrack({ pos, upHint, flag, width, loops: loopsOut, seed, rng });
}

/** Frames, curvatures and features from even samples. */
function buildTrack({ pos, upHint, flag, width, loops, seed, rng }) {
    const n = pos.length;
    const length = n * STEP;
    const data = {
        p: new Float32Array(n * 3),
        t: new Float32Array(n * 3),
        u: new Float32Array(n * 3),
        r: new Float32Array(n * 3),
        kg: new Float32Array(n), // turning in the road's own plane (+ left)
        kn: new Float32Array(n), // bending toward the road's up (loops, dips)
        flag: new Uint8Array(n),
    };
    const T = [],
        Uv = [],
        R = [];
    for (let i = 0; i < n; i++) {
        const a = pos[(i - 1 + n) % n],
            c = pos[(i + 1) % n];
        const t = c.clone().sub(a).normalize();
        const up = upHint[i].clone();
        up.addScaledVector(t, -up.dot(t)).normalize();
        const right = new THREE.Vector3().crossVectors(t, up).normalize();
        T.push(t);
        Uv.push(up);
        R.push(right);
    }
    for (let i = 0; i < n; i++) {
        const dt = T[(i + 1) % n]
            .clone()
            .sub(T[(i - 1 + n) % n])
            .divideScalar(2 * STEP);
        data.kg[i] = -dt.dot(R[i]);
        data.kn[i] = dt.dot(Uv[i]);
        pos[i].toArray(data.p, i * 3);
        T[i].toArray(data.t, i * 3);
        Uv[i].toArray(data.u, i * 3);
        R[i].toArray(data.r, i * 3);
        data.flag[i] = flag[i];
    }
    // Smooth the curvatures a little: they come from second differences.
    for (const key of ["kg", "kn"]) {
        const sm = smoothClosed(Array.from(data[key]), 3, 2);
        data[key].set(sm);
    }

    // Boost pads: before each loop (it needs speed), and on a few straights.
    const boosts = [];
    const addBoost = (s) => {
        s = ((s % length) + length) % length;
        if (boosts.some((b) => Math.abs(b - s) < 60)) return;
        boosts.push(s);
    };
    for (const l of loops) addBoost(l.enter - 70);
    const extra = rng.int(2, 3);
    for (
        let tries = 0;
        tries < 200 && boosts.length < loops.length + extra;
        tries++
    ) {
        const s = rng.range(80, length - 60);
        const i = Math.floor(s / STEP);
        let straight = true;
        for (let k = 0; k < 40; k++) {
            const j = (i + k) % n;
            if (Math.abs(data.kg[j]) > 0.01 || data.flag[j] & FLAG_LOOP)
                straight = false;
        }
        if (straight && !loops.some((l) => s > l.enter - 90 && s < l.exit + 30))
            addBoost(s);
    }
    boosts.sort((a, b) => a - b);
    for (const b of boosts)
        for (let k = 0; k < 10 / STEP; k++)
            data.flag[(Math.floor(b / STEP) + k) % n] |= FLAG_BOOST;

    return createTrackView({ data, n, length, width, loops, boosts, seed });
}

/** Reading a track: frames at any distance, and the nearest distance to a point. */
export function createTrackView({
    data,
    n,
    length,
    width,
    loops,
    boosts,
    seed,
}) {
    const wrap = (s) => ((s % length) + length) % length;
    const read = (arr, i, f, out) => {
        const a = i * 3,
            b = ((i + 1) % n) * 3;
        return out.set(
            arr[a] + (arr[b] - arr[a]) * f,
            arr[a + 1] + (arr[b + 1] - arr[a + 1]) * f,
            arr[a + 2] + (arr[b + 2] - arr[a + 2]) * f,
        );
    };
    /** A frame at distance s: position, tangent, up, right, curvatures. */
    function frame(s, out = makeFrame()) {
        const x = wrap(s) / STEP;
        const i = Math.floor(x) % n;
        const f = x - Math.floor(x);
        read(data.p, i, f, out.pos);
        read(data.t, i, f, out.tangent).normalize();
        read(data.u, i, f, out.up);
        out.up
            .addScaledVector(out.tangent, -out.up.dot(out.tangent))
            .normalize();
        out.right.crossVectors(out.tangent, out.up).normalize();
        const j = (i + 1) % n;
        out.kg = data.kg[i] + (data.kg[j] - data.kg[i]) * f;
        out.kn = data.kn[i] + (data.kn[j] - data.kn[i]) * f;
        out.flag = data.flag[f < 0.5 ? i : j];
        out.s = wrap(s);
        return out;
    }
    const tmp = new THREE.Vector3();
    /**
     * The distance along the track nearest to `point`, searched around
     * `guess` (within `range` metres), with the point's offsets from it.
     */
    function nearest(point, guess, range = 30, out = {}) {
        const g = Math.floor(wrap(guess) / STEP);
        const span = Math.ceil(range / STEP);
        let best = g,
            bestD = Infinity;
        for (let k = -span; k <= span; k++) {
            const i = (g + k + n) % n;
            tmp.set(data.p[i * 3], data.p[i * 3 + 1], data.p[i * 3 + 2]);
            const d = tmp.distanceToSquared(point);
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        }
        // Refine along the tangent.
        const i = best * 3;
        tmp.set(
            point.x - data.p[i],
            point.y - data.p[i + 1],
            point.z - data.p[i + 2],
        );
        const along =
            tmp.x * data.t[i] + tmp.y * data.t[i + 1] + tmp.z * data.t[i + 2];
        out.s = wrap(best * STEP + along);
        out.lateral =
            tmp.x * data.r[i] + tmp.y * data.r[i + 1] + tmp.z * data.r[i + 2];
        out.height =
            tmp.x * data.u[i] + tmp.y * data.u[i + 1] + tmp.z * data.u[i + 2];
        out.distance = Math.sqrt(bestD);
        return out;
    }
    /** Signed distance from a to b along the track, the short way. */
    function delta(a, b) {
        let d = wrap(b) - wrap(a);
        if (d > length / 2) d -= length;
        if (d < -length / 2) d += length;
        return d;
    }
    const inLoop = (s) => loops.some((l) => s >= l.enter && s <= l.exit);
    return {
        seed,
        data,
        count: n,
        length,
        width,
        loops,
        boosts,
        step: STEP,
        wrap,
        frame,
        nearest,
        delta,
        inLoop,
    };
}

export function makeFrame() {
    return {
        pos: new THREE.Vector3(),
        tangent: new THREE.Vector3(),
        up: new THREE.Vector3(),
        right: new THREE.Vector3(),
        kg: 0,
        kn: 0,
        flag: 0,
        s: 0,
    };
}
