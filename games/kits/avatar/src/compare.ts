// Comparing a made move with a move we trust.
//
// Generation is tuned against the library: the same move is made several
// ways and each is held up to the library's version of it. The scorer
// says how close it came, as a number to rank by and in words to act on
// ("the knees bend 30° less", "it takes twice as long").

import { somaNames, type NpyArray } from "./kimodo.ts";

/** The joints a move is judged on. */
export const TRACK_JOINTS = [
    "hips",
    "chest",
    "head",
    "leftShoulder",
    "rightShoulder",
    "leftElbow",
    "rightElbow",
    "leftHand",
    "rightHand",
    "leftHip",
    "rightHip",
    "leftKnee",
    "rightKnee",
    "leftFoot",
    "rightFoot",
] as const;
export type TrackJoint = (typeof TRACK_JOINTS)[number];

/**
 * A move as joint positions over time: metres, y up, the floor at 0.
 * Each joint holds `frames * 3` numbers.
 */
export interface MotionTrack {
    fps: number;
    frames: number;
    joints: Record<TrackJoint, Float32Array>;
}

const SOMA_JOINT: Record<TrackJoint, string> = {
    hips: "Hips",
    chest: "Chest",
    head: "Head",
    leftShoulder: "LeftArm",
    rightShoulder: "RightArm",
    leftElbow: "LeftForeArm",
    rightElbow: "RightForeArm",
    leftHand: "LeftHand",
    rightHand: "RightHand",
    leftHip: "LeftLeg",
    rightHip: "RightLeg",
    leftKnee: "LeftShin",
    rightKnee: "RightShin",
    leftFoot: "LeftFoot",
    rightFoot: "RightFoot",
};

/** A generated (or video-taken) move's joints as a track. */
export function trackFromKimodo(
    npz: Record<string, NpyArray>,
    fps = 30
): MotionTrack {
    const pos = npz.posed_joints;
    if (!pos) throw new Error("Needs posed_joints");
    const [frames, count] = pos.shape;
    const names = somaNames(count);
    const P = pos.data as Float32Array;
    const joints = {} as Record<TrackJoint, Float32Array>;
    for (const joint of TRACK_JOINTS) {
        const j = names.indexOf(SOMA_JOINT[joint]);
        if (j < 0) throw new Error(`No ${SOMA_JOINT[joint]} joint`);
        const out = new Float32Array(frames * 3);
        for (let f = 0; f < frames; f++)
            for (let c = 0; c < 3; c++)
                out[f * 3 + c] = P[(f * count + j) * 3 + c];
        joints[joint] = out;
    }
    return { fps, frames, joints };
}

type V = [number, number, number];
const get = (t: MotionTrack, joint: TrackJoint, f: number): V => {
    const a = t.joints[joint];
    return [a[f * 3], a[f * 3 + 1], a[f * 3 + 2]];
};
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const DEG = 180 / Math.PI;

/** Resampled to `fps`, so two moves are compared frame for frame. */
function resample(t: MotionTrack, fps: number): MotionTrack {
    if (Math.abs(t.fps - fps) < 1e-6) return t;
    const seconds = (t.frames - 1) / t.fps;
    const frames = Math.max(2, Math.round(seconds * fps) + 1);
    const joints = {} as Record<TrackJoint, Float32Array>;
    for (const joint of TRACK_JOINTS) {
        const a = t.joints[joint];
        const out = new Float32Array(frames * 3);
        for (let f = 0; f < frames; f++) {
            const x = Math.min(t.frames - 1, (f / fps) * t.fps);
            const i = Math.min(t.frames - 2, Math.floor(x)),
                u = x - i;
            for (let c = 0; c < 3; c++)
                out[f * 3 + c] =
                    a[i * 3 + c] * (1 - u) + a[(i + 1) * 3 + c] * u;
        }
        joints[joint] = out;
    }
    return { fps, frames, joints };
}

/**
 * The same move seen from a standard place: hips over the origin at the
 * start, facing +z, lengths in leg lengths. Mirrored swaps left and right
 * (a left-hander's stroke against a right-hander's).
 */
function standard(t: MotionTrack, mirrored: boolean): MotionTrack {
    let leg = 0;
    for (let f = 0; f < t.frames; f++)
        for (const s of ["left", "right"] as const)
            leg +=
                len(sub(get(t, `${s}Hip`, f), get(t, `${s}Knee`, f))) +
                len(sub(get(t, `${s}Knee`, f), get(t, `${s}Foot`, f)));
    leg /= 2 * t.frames;
    const across = sub(get(t, "rightHip", 0), get(t, "leftHip", 0));
    // Facing is perpendicular to the hip line, on the floor.
    const fx = -across[2],
        fz = across[0];
    const turn = Math.atan2(fx, fz);
    const c = Math.cos(-turn),
        s = Math.sin(-turn);
    const o = get(t, "hips", 0);
    const joints = {} as Record<TrackJoint, Float32Array>;
    for (const joint of TRACK_JOINTS) {
        const from = mirrored
            ? ((joint.startsWith("left")
                  ? joint.replace("left", "right")
                  : joint.replace("right", "left")) as TrackJoint)
            : joint;
        const out = new Float32Array(t.frames * 3);
        for (let f = 0; f < t.frames; f++) {
            const p = get(t, from, f);
            const x = p[0] - o[0],
                z = p[2] - o[2];
            let rx = x * c + z * s;
            const rz = -x * s + z * c;
            // Mirrored about the facing plane after turning to face +z.
            if (mirrored) rx = -rx;
            out[f * 3] = rx / leg;
            out[f * 3 + 1] = p[1] / leg;
            out[f * 3 + 2] = rz / leg;
        }
        joints[joint] = out;
    }
    return { fps: t.fps, frames: t.frames, joints };
}

/** Mean distance of the joints, each taken from its own hips (leg lengths). */
function poseDistance(a: MotionTrack, fa: number, b: MotionTrack, fb: number) {
    const ha = get(a, "hips", fa),
        hb = get(b, "hips", fb);
    let sum = 0;
    for (const joint of TRACK_JOINTS) {
        const pa = sub(get(a, joint, fa), ha),
            pb = sub(get(b, joint, fb), hb);
        if (joint === "hips") {
            // The hips' own height counts: a crouch is part of the pose.
            sum += Math.abs(ha[1] - hb[1]);
            continue;
        }
        sum += len(sub(pa, pb));
    }
    return sum / TRACK_JOINTS.length;
}

/** Dynamic time warping: the cheapest pairing of frames, in order. */
function align(a: MotionTrack, b: MotionTrack) {
    const n = a.frames,
        m = b.frames;
    const cost = new Float64Array(n * m);
    for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++) cost[i * m + j] = poseDistance(a, i, b, j);
    const acc = new Float64Array(n * m).fill(Infinity);
    acc[0] = cost[0];
    for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++) {
            if (!i && !j) continue;
            const best = Math.min(
                i && j ? acc[(i - 1) * m + j - 1] : Infinity,
                i ? acc[(i - 1) * m + j] : Infinity,
                j ? acc[i * m + j - 1] : Infinity
            );
            acc[i * m + j] = best + cost[i * m + j];
        }
    // Walk back to read the pairs.
    const pairs: Array<[number, number]> = [];
    let i = n - 1,
        j = m - 1;
    pairs.push([i, j]);
    while (i || j) {
        const options: Array<[number, number]> = [];
        if (i && j) options.push([i - 1, j - 1]);
        if (i) options.push([i - 1, j]);
        if (j) options.push([i, j - 1]);
        let best = options[0];
        for (const o of options)
            if (acc[o[0] * m + o[1]] < acc[best[0] * m + best[1]]) best = o;
        [i, j] = best;
        pairs.push([i, j]);
    }
    pairs.reverse();
    let total = 0;
    for (const [pi, pj] of pairs) total += cost[pi * m + pj];
    return { pairs, error: total / pairs.length };
}

/** What a move does, read on its own (for saying how two differ). */
export interface MoveTraits {
    seconds: number;
    /** Most each knee bends (degrees from straight). */
    kneeBend: { left: number; right: number };
    /** How far the shoulders turn against the hips, end to end (degrees). */
    coil: number;
    /** How far the hips turn over the move (degrees). */
    hipTurn: number;
    /** How far the hips drop under where they started (leg lengths). */
    crouch: number;
    /** How high the hips rise over where they started (leg lengths). */
    rise: number;
    /** Fastest each hand moves (leg lengths per second). */
    handSpeed: { left: number; right: number };
    /** Highest each hand goes (leg lengths over the floor). */
    handHeight: { left: number; right: number };
    /** How far each foot moves over the ground (leg lengths). */
    footTravel: { left: number; right: number };
    /** How far the hips end from where they began, over the ground. */
    travel: number;
}

const yawOf = (a: V, b: V) => Math.atan2(b[0] - a[0], b[2] - a[2]);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A standardised track's traits. */
function traits(t: MotionTrack): MoveTraits {
    const knee = (s: "left" | "right") => {
        let most = 0;
        for (let f = 0; f < t.frames; f++) {
            const up = sub(get(t, `${s}Hip`, f), get(t, `${s}Knee`, f));
            const down = sub(get(t, `${s}Foot`, f), get(t, `${s}Knee`, f));
            const cos =
                (up[0] * down[0] + up[1] * down[1] + up[2] * down[2]) /
                Math.max(1e-9, len(up) * len(down));
            most = Math.max(
                most,
                180 - Math.acos(Math.max(-1, Math.min(1, cos))) * DEG
            );
        }
        return most;
    };
    let coilLow = Infinity,
        coilHigh = -Infinity,
        hipLow = Infinity,
        hipHigh = -Infinity;
    let hipPrev = 0,
        hipSum = 0,
        coilPrev = 0,
        coilSum = 0;
    const start = get(t, "hips", 0)[1];
    let low = start,
        high = start;
    const speed = { left: 0, right: 0 },
        height = { left: 0, right: 0 },
        travel = { left: 0, right: 0 };
    for (let f = 0; f < t.frames; f++) {
        const hips = yawOf(get(t, "leftHip", f), get(t, "rightHip", f));
        const shoulders = yawOf(
            get(t, "leftShoulder", f),
            get(t, "rightShoulder", f)
        );
        const coil = wrap(shoulders - hips);
        // Unwrapped, so a full turn reads as one.
        if (f) {
            hipSum += wrap(hips - hipPrev);
            coilSum += wrap(coil - coilPrev);
        } else {
            hipSum = hips;
            coilSum = coil;
        }
        hipPrev = hips;
        coilPrev = coil;
        hipLow = Math.min(hipLow, hipSum);
        hipHigh = Math.max(hipHigh, hipSum);
        coilLow = Math.min(coilLow, coilSum);
        coilHigh = Math.max(coilHigh, coilSum);
        const y = get(t, "hips", f)[1];
        low = Math.min(low, y);
        high = Math.max(high, y);
        for (const s of ["left", "right"] as const) {
            const hand = get(t, `${s}Hand`, f);
            height[s] = Math.max(height[s], hand[1]);
            if (f) {
                speed[s] = Math.max(
                    speed[s],
                    len(sub(hand, get(t, `${s}Hand`, f - 1))) * t.fps
                );
                const a = get(t, `${s}Foot`, f),
                    b = get(t, `${s}Foot`, f - 1);
                travel[s] += Math.hypot(a[0] - b[0], a[2] - b[2]);
            }
        }
    }
    const end = get(t, "hips", t.frames - 1);
    return {
        seconds: (t.frames - 1) / t.fps,
        kneeBend: { left: knee("left"), right: knee("right") },
        coil: (coilHigh - coilLow) * DEG,
        hipTurn: (hipHigh - hipLow) * DEG,
        crouch: start - low,
        rise: high - start,
        handSpeed: speed,
        handHeight: height,
        footTravel: travel,
        travel: Math.hypot(end[0], end[2]),
    };
}

export interface MoveComparison {
    /** 0 (nothing alike) .. 1 (the same move). Rank tunings by this. */
    score: number;
    /** Mean distance of the joints once both are aligned in time (leg lengths). */
    pose: number;
    /** The same, in centimetres for a 1.75 m person. */
    poseCm: number;
    /** The made move was a mirror of the library's (other hand). */
    mirrored: boolean;
    /** The made move's length over the library's. */
    timing: number;
    /** The joint that differs most, and by how much (leg lengths). */
    worst: { joint: TrackJoint; error: number };
    made: MoveTraits;
    library: MoveTraits;
    /** How the made move differs, biggest first, in words to act on. */
    differences: string[];
}

/** A person 1.75 m tall has legs about this long (metres). */
const LEG_M = 0.88;

/**
 * Hold a made move up to the library's version. Both are put in the same
 * place facing the same way at the same size, matched in time (a slower
 * move is the same move), and tried mirrored too.
 */
export function compareMoves(
    made: MotionTrack,
    library: MotionTrack,
    options: { mirror?: boolean } = {}
): MoveComparison {
    const fps = Math.min(30, made.fps, library.fps);
    const a0 = resample(made, fps),
        b = standard(resample(library, fps), false);
    const tries = [false, ...(options.mirror === false ? [] : [true])].map(
        (mirrored) => {
            const a = standard(a0, mirrored);
            return { mirrored, a, ...align(a, b) };
        }
    );
    tries.sort((x, y) => x.error - y.error);
    const { a, pairs, error, mirrored } = tries[0];

    const per = {} as Record<TrackJoint, number>;
    for (const joint of TRACK_JOINTS) {
        let sum = 0;
        for (const [i, j] of pairs) {
            const pa = sub(get(a, joint, i), get(a, "hips", i));
            const pb = sub(get(b, joint, j), get(b, "hips", j));
            sum += len(sub(pa, pb));
        }
        per[joint] = joint === "hips" ? 0 : sum / pairs.length;
    }
    let worst: TrackJoint = "head";
    for (const joint of TRACK_JOINTS)
        if (per[joint] > per[worst]) worst = joint;

    const ta = traits(a),
        tb = traits(b);
    const found: Array<{ weight: number; text: string }> = [];
    const say = (weight: number, text: string) => found.push({ weight, text });
    const timing = ta.seconds / Math.max(1e-6, tb.seconds);
    if (timing > 1.3 || timing < 0.77)
        say(
            Math.abs(Math.log(timing)) * 2,
            `it takes ${timing.toFixed(1)}× as long (${ta.seconds.toFixed(
                2
            )} s against ${tb.seconds.toFixed(2)} s)`
        );
    for (const s of ["left", "right"] as const) {
        const d = ta.kneeBend[s] - tb.kneeBend[s];
        if (Math.abs(d) > 15)
            say(
                Math.abs(d) / 30,
                `the ${s} knee bends ${Math.abs(d).toFixed(0)}° ${
                    d < 0 ? "less" : "more"
                } (${ta.kneeBend[s].toFixed(0)}° against ${tb.kneeBend[
                    s
                ].toFixed(0)}°)`
            );
    }
    const coil = ta.coil - tb.coil;
    if (Math.abs(coil) > 20)
        say(
            Math.abs(coil) / 30,
            `the shoulders turn against the hips ${Math.abs(coil).toFixed(
                0
            )}° ${coil < 0 ? "less" : "more"} (${ta.coil.toFixed(
                0
            )}° against ${tb.coil.toFixed(0)}°)`
        );
    const turn = ta.hipTurn - tb.hipTurn;
    if (Math.abs(turn) > 25)
        say(
            Math.abs(turn) / 40,
            `the hips turn ${Math.abs(turn).toFixed(0)}° ${
                turn < 0 ? "less" : "more"
            } (${ta.hipTurn.toFixed(0)}° against ${tb.hipTurn.toFixed(0)}°)`
        );
    const cm = (x: number) => `${(x * LEG_M * 100).toFixed(0)} cm`;
    const crouch = ta.crouch - tb.crouch;
    if (Math.abs(crouch) > 0.08)
        say(
            Math.abs(crouch) / 0.1,
            `the body sinks ${cm(Math.abs(crouch))} ${
                crouch < 0 ? "less" : "more"
            } (${cm(ta.crouch)} against ${cm(tb.crouch)})`
        );
    const rise = ta.rise - tb.rise;
    if (Math.abs(rise) > 0.08)
        say(
            Math.abs(rise) / 0.1,
            `the body rises ${cm(Math.abs(rise))} ${
                rise < 0 ? "less" : "more"
            } (${cm(ta.rise)} against ${cm(tb.rise)})`
        );
    for (const s of ["left", "right"] as const) {
        const ratio = ta.handSpeed[s] / Math.max(1e-6, tb.handSpeed[s]);
        if (tb.handSpeed[s] > 2 && (ratio < 0.7 || ratio > 1.4))
            say(
                Math.abs(Math.log(ratio)) * 2,
                `the ${s} hand peaks ${
                    ratio < 1
                        ? `${((1 - ratio) * 100).toFixed(0)}% slower`
                        : `${((ratio - 1) * 100).toFixed(0)}% faster`
                }`
            );
        const high = ta.handHeight[s] - tb.handHeight[s];
        if (Math.abs(high) > 0.15)
            say(
                Math.abs(high) / 0.15,
                `the ${s} hand reaches ${cm(Math.abs(high))} ${
                    high < 0 ? "lower" : "higher"
                }`
            );
        const step = ta.footTravel[s] - tb.footTravel[s];
        if (Math.abs(step) > 0.2)
            say(
                Math.abs(step) / 0.25,
                step < 0
                    ? `the ${s} foot moves ${cm(
                          Math.abs(step)
                      )} less: it stays planted where the library steps`
                    : `the ${s} foot moves ${cm(step)} more than the library's`
            );
    }
    const travel = ta.travel - tb.travel;
    if (Math.abs(travel) > 0.3)
        say(
            Math.abs(travel) / 0.4,
            `the body ends ${cm(Math.abs(travel))} ${
                travel < 0 ? "nearer its start" : "further from its start"
            }`
        );
    if (per[worst] > 0.15)
        say(
            per[worst] / 0.2,
            `the ${worst
                .replace(/([A-Z])/g, " $1")
                .toLowerCase()} is furthest off: ${cm(per[worst])} on average`
        );
    found.sort((x, y) => y.weight - x.weight);
    return {
        score: Math.exp(-error / 0.12),
        pose: error,
        poseCm: error * LEG_M * 100,
        mirrored,
        timing,
        worst: { joint: worst, error: per[worst] },
        made: ta,
        library: tb,
        differences: found.map((f) => f.text),
    };
}
