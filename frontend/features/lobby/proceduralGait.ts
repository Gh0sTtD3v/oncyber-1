import {
    declaredPace,
    type CC0AnimationClip,
    type CC0AnimationTrack,
} from "./cc0LocomotionPack";

/**
 * Gaits made in code, for the paces the controller moves at.
 *
 * A step clock sets each foot down, rolls it from heel to toe and carries it
 * through the air on a runner's path; the hips ride as high as the legs
 * under them reach; each leg is then solved from its hip to its ankle; and
 * the spine, head and arms move against the legs as a body's do. What comes
 * out is a clip in the pack's own form (rotations of the reference rig's
 * bones from their T-pose, hips in its centimetres), so contacts, strides,
 * turns and crowd bakes are made from it exactly as from a recorded one,
 * and drawing it costs the same.
 *
 * Lengths are centimetres of the reference rig; the figure faces +z, its
 * left is +x. No renderer imports.
 */

/** How a gait moves at one pace. Angles in degrees, lengths in cm. */
export interface GaitShape {
    /** Metres a second it is made for. */
    speed: number;
    /** Seconds for two steps. */
    cycle: number;
    /** Share of the cycle a foot is on the ground: under half, it flies. */
    duty: number;
    /** How far ahead of the hips a foot lands, as a share of its stance. */
    reach: number;
    /** Hips lowered from standing, and how they rise over a planted foot
     * (a walk) or fall onto it (a run: negative). */
    crouch: number;
    bob: number;
    /** Hips over the planted foot, sideways. */
    sway: number;
    /** Hips turned to carry the swinging leg forward, and tipped down on
     * its side. */
    twist: number;
    list: number;
    /** The whole trunk forward. */
    lean: number;
    /** Toes up at landing, heel up at push-off, and how far the foot is
     * pointed (negative) from square to the shin while it is in the air. */
    heel: number;
    toe: number;
    ankle: number;
    /** The foot through the air: how far on behind it goes after leaving
     * and how high there, how high it passes under the hips, and how far
     * past its landing place it reaches before coming back to it. */
    follow: number;
    kick: number;
    lift: number;
    over: number;
    /** Arms: the upper arm's swing each way and how far forward of
     * straight down it is held; the elbow's bend at the back of the swing and how
     * much it closes coming forward; how far out from the side the arm
     * hangs and how much further the elbow flares going back; how far the
     * forearm comes in across the chest at the front; the shoulder's lift
     * with it; and when the arm is furthest forward, in cycles after the
     * foot across from it lands (a run's arm leads its landing). */
    arm: number;
    armForward: number;
    elbow: number;
    elbowSwing: number;
    armOut: number;
    armFlare: number;
    armIn: number;
    shrug: number;
    armLate: number;
    /** Fingers curled, 0 an open hand. */
    fist: number;
    /** Shoulders turned against the hips, as a share of the hips' turn. */
    counter: number;
}

/** Walk, jog and run, as the controller's paces need them. */
export const GAIT_SHAPES: Record<"WALK" | "RUN" | "SPRINT", GaitShape> = {
    WALK: {
        speed: 1.6,
        cycle: 1.0,
        duty: 0.6,
        reach: 0.47,
        crouch: 2,
        bob: 0.8,
        sway: 3.5,
        twist: 6,
        list: 3,
        lean: 4,
        heel: 26,
        toe: 45,
        ankle: 0,
        follow: 3,
        kick: 20,
        lift: 4,
        over: 2,
        arm: 26,
        armForward: -7,
        elbow: 14,
        elbowSwing: 30,
        armOut: 9,
        armFlare: 8,
        armIn: 25,
        shrug: 0,
        armLate: 0.04,
        fist: 14,
        counter: 1.9,
    },
    RUN: {
        speed: 3.2,
        cycle: 0.68,
        duty: 0.34,
        reach: 0.34,
        crouch: 3,
        bob: -3.2,
        sway: 1.2,
        twist: 8,
        list: 3,
        lean: 16,
        heel: 8,
        toe: 48,
        ankle: -8,
        follow: 12,
        kick: 24,
        lift: 14,
        over: 12,
        arm: 24,
        armForward: -12,
        elbow: 62,
        elbowSwing: 16,
        armOut: 10,
        armFlare: 20,
        armIn: 24,
        shrug: 3,
        armLate: -0.08,
        fist: 45,
        counter: 1.1,
    },
    SPRINT: {
        speed: 5.4,
        cycle: 0.5,
        duty: 0.27,
        reach: 0.34,
        crouch: 3.5,
        bob: -3.6,
        sway: 0.8,
        twist: 10,
        list: 3,
        lean: 26,
        heel: 2,
        toe: 58,
        ankle: -12,
        follow: 24,
        kick: 44,
        lift: 26,
        over: 18,
        arm: 46,
        armForward: -18,
        elbow: 68,
        elbowSwing: 42,
        armOut: 11,
        armFlare: 28,
        armIn: 16,
        shrug: 6,
        armLate: -0.11,
        fist: 60,
        counter: 1.2,
    },
};

/** Where the phase puts the left foot down; the pack's clips agree. */
const LEFT_LANDS = 0.2;
const SAMPLES = 40;

// The reference rig at rest (baserig.json), left side.
const HIPS = 96.74;
const HIP: V3 = [11.14, 91.46 - HIPS, 0.1];
const KNEE: V3 = [11.38, 46.66, -0.8];
const ANKLE: V3 = [11.14, 9.43, -2.48];
const BALL: V3 = [10.98, 0.29, 11.75];
const HEEL: V3 = [11.14, 0, -7.5];
const THIGH = Math.hypot(
    KNEE[0] - HIP[0],
    KNEE[1] - (HIP[1] + HIPS),
    KNEE[2] - HIP[2]
);
const SHIN = Math.hypot(
    ANKLE[0] - KNEE[0],
    ANKLE[1] - KNEE[1],
    ANKLE[2] - KNEE[2]
);

type V3 = [number, number, number];
type Quat = [number, number, number, number];
type M3 = [V3, V3, V3]; // columns

const RAD = Math.PI / 180;
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const smooth = (t: number) => t * t * (3 - 2 * t);
const wrap = (n: number) => ((n % 1) + 1) % 1;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

const turn = (axis: V3, degrees: number): Quat => {
    const half = (degrees * RAD) / 2;
    const s = Math.sin(half);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(half)];
};
const X: V3 = [1, 0, 0];
const Y: V3 = [0, 1, 0];
const Z: V3 = [0, 0, 1];
/** `a` after `b`: what `b` turns, `a` then turns. */
const mul = (a: Quat, b: Quat): Quat => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inverse = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
const rotate = (q: Quat, v: V3): V3 => {
    const u: V3 = [q[0], q[1], q[2]];
    const t = scale(cross(u, v), 2);
    return add(add(v, scale(t, q[3])), cross(u, t));
};
/** The turn a frame of three axes is from the world's. */
function fromAxes([x, y, z]: M3): Quat {
    const trace = x[0] + y[1] + z[2];
    let q: Quat;
    if (trace > 0) {
        const s = Math.sqrt(trace + 1) * 2;
        q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
    } else if (x[0] > y[1] && x[0] > z[2]) {
        const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
        q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
    } else if (y[1] > z[2]) {
        const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
        q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
    } else {
        const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
        q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
    }
    return q;
}
/** A limb's frame: along it downward, hinged about `hinge`. */
function limbFrame(down: V3, hinge: V3): M3 {
    const y = scale(unit(down), -1);
    const z = unit(cross(hinge, y));
    return [cross(y, z), y, z];
}

/**
 * A smooth path through points given as [when, along, up], leaving the
 * first and reaching the last at the speeds given (per unit of `when`).
 */
function swingPath(
    points: [number, number, number][],
    leave: [number, number],
    arrive: [number, number]
) {
    const last = points.length - 1;
    const slope = (i: number, k: 1 | 2) =>
        i === 0
            ? leave[k - 1]
            : i === last
            ? arrive[k - 1]
            : (points[i + 1][k] - points[i - 1][k]) /
              (points[i + 1][0] - points[i - 1][0]);
    return (when: number): [number, number] => {
        let i = 0;
        while (i < last - 1 && when > points[i + 1][0]) i++;
        const span = points[i + 1][0] - points[i][0];
        const t = clamp((when - points[i][0]) / span);
        const at = (k: 1 | 2) =>
            (2 * t ** 3 - 3 * t * t + 1) * points[i][k] +
            (t ** 3 - 2 * t * t + t) * span * slope(i, k) +
            (-2 * t ** 3 + 3 * t * t) * points[i + 1][k] +
            (t ** 3 - t * t) * span * slope(i + 1, k);
        return [at(1), at(2)];
    };
}

/** One foot at a point of its own step (0 as it lands). */
function footAt(shape: GaitShape, u: number, side: number) {
    const stance = shape.speed * 100 * shape.duty * shape.cycle;
    const front = stance * shape.reach;
    const flip = (p: V3): V3 => [p[0] * side, p[1], p[2]];
    const ankle0 = flip(ANKLE);
    const heel = flip(HEEL);
    const ball = flip(BALL);
    // Toes up (positive) at landing, flat, then heel up to push off.
    const land = 0.16;
    const rise = 0.5;
    const pitchOn = (s: number) =>
        s < land
            ? shape.heel * (1 - smooth(s / land))
            : s < rise
            ? 0
            : -shape.toe * smooth((s - rise) / (1 - rise));
    /** The ankle with the foot's flat place at `z` and the foot pitched. */
    const ankleOn = (z: number, pitch: number): V3 => {
        const pivot = pitch >= 0 ? heel : ball;
        const q = turn(X, -pitch);
        const p = add(pivot, rotate(q, sub(ankle0, pivot)));
        return [p[0], p[1], p[2] + z];
    };
    if (u < shape.duty) {
        const s = u / shape.duty;
        const pitch = pitchOn(s);
        return {
            ankle: ankleOn(front - stance * s, pitch),
            pitch,
            planted: 1,
            swing: 0,
        };
    }
    const s = (u - shape.duty) / (1 - shape.duty);
    const from = ankleOn(front - stance, -shape.toe);
    const to = ankleOn(front, shape.heel);
    // Through the air as a runner's foot goes: on back and up behind as
    // it leaves, forward under the hips, out past where it will land,
    // then swept back to meet the ground at the ground's own speed.
    const ground = (-stance * (1 - shape.duty)) / shape.duty;
    const flat = ankle0[1];
    const path = swingPath(
        [
            [0, from[2], from[1]],
            [0.22, from[2] - shape.follow, flat + shape.kick],
            [0.62, 0, flat + shape.lift],
            [0.88, to[2] + shape.over, flat + shape.lift * 0.5 + 3],
            [1, to[2], to[1]],
        ],
        [ground, (flat + shape.kick - from[1]) * 3],
        [ground, -(shape.lift * 0.5 + 3) * 4]
    );
    const [z, y] = path(s);
    const ankle: V3 = [from[0] + (to[0] - from[0]) * smooth(s), y, z];
    // The foot lets go of its push-off, hangs, then readies its heel.
    const pitch =
        s < 0.35
            ? -shape.toe * (1 - 0.45 * smooth(s / 0.35))
            : -shape.toe * 0.55 +
              (shape.heel + shape.toe * 0.55) * smooth((s - 0.35) / 0.65);
    // Never through the floor, toes or heel.
    const q = turn(X, -pitch);
    const lowest = Math.min(
        ankle[1] + rotate(q, sub(ball, ankle0))[1],
        ankle[1] + rotate(q, sub(heel, ankle0))[1]
    );
    if (lowest < 0.6) ankle[1] += 0.6 - lowest;
    return { ankle, pitch, planted: 0, swing: s };
}

/** Everything about the body at one phase of the cycle. */
function poseAt(shape: GaitShape, phase: number, hipsY: number) {
    const uL = wrap(phase - LEFT_LANDS);
    const uR = wrap(uL + 0.5);
    const feet = [footAt(shape, uL, 1), footAt(shape, uR, -1)];
    // Left planted and upright under the body at this point of its step.
    const mid = shape.duty / 2;
    const overLeft = Math.cos(2 * Math.PI * (uL - mid));
    const twice = Math.cos(4 * Math.PI * (uL - mid));
    const yaw = -shape.twist * Math.cos(2 * Math.PI * uL);
    const hipsTurn = mul(
        mul(turn(Y, yaw), turn(Z, shape.list * overLeft)),
        turn(X, shape.lean * 0.65)
    );
    const hips: V3 = [shape.sway * overLeft, hipsY, 0];
    return { uL, uR, feet, hips, hipsTurn, yaw, overLeft, twice };
}

/** As high as the hips can ride with both legs reaching their feet. */
function hipsHeight(shape: GaitShape) {
    const reach = (THIGH + SHIN) * 0.992;
    const design = (phase: number) => {
        const uL = wrap(phase - LEFT_LANDS);
        return (
            HIPS -
            shape.crouch +
            shape.bob * Math.cos(4 * Math.PI * (uL - shape.duty / 2))
        );
    };
    const heights: number[] = [];
    for (let i = 0; i < SAMPLES; i++) {
        const phase = i / SAMPLES;
        let y = design(phase);
        const pose = poseAt(shape, phase, y);
        pose.feet.forEach((foot, f) => {
            // Only a planted leg holds the hips down; a swinging one bends.
            if (!foot.planted) return;
            const side = f ? -1 : 1;
            const socket = add(
                pose.hips,
                rotate(pose.hipsTurn, [HIP[0] * side, HIP[1], HIP[2]])
            );
            const flat = Math.hypot(
                foot.ankle[0] - socket[0],
                foot.ankle[2] - socket[2]
            );
            const limit =
                foot.ankle[1] +
                Math.sqrt(Math.max(0, reach * reach - flat * flat)) -
                (socket[1] - y);
            y = Math.min(y, limit);
        });
        heights.push(y);
    }
    // The hips cannot follow that curve's corners (a leg taking over
    // would jolt them down), so the corners are eased: evened out with
    // their neighbours, and brought back under what the legs reach, until
    // the two agree. Away from a corner the hips stay as high as they
    // were; nothing is lowered that did not need to be.
    const held = heights.slice();
    for (let pass = 0; pass < 10; pass++) {
        const before = heights.slice();
        for (let i = 0; i < SAMPLES; i++)
            heights[i] = Math.min(
                held[i],
                (before[(i + SAMPLES - 1) % SAMPLES] +
                    2 * before[i] +
                    before[(i + 1) % SAMPLES]) /
                    4
            );
    }
    return (phase: number) => {
        const at = wrap(phase) * SAMPLES;
        const lo = Math.floor(at) % SAMPLES;
        return (
            heights[lo] +
            (heights[(lo + 1) % SAMPLES] - heights[lo]) * (at - Math.floor(at))
        );
    };
}

/** Each bone's turn from its T-pose, and the hips' place, at one phase. */
function bonesAt(
    shape: GaitShape,
    phase: number,
    height: (phase: number) => number
) {
    const pose = poseAt(shape, phase, height(phase));
    const out: Record<string, number[]> = {};
    out["Hips.position"] = [pose.hips[0], pose.hips[1], pose.hips[2]];
    out.Hips = pose.hipsTurn;

    // Legs: thigh and shin from the socket to the ankle, knee forward.
    const restThigh = sub(KNEE, [HIP[0], HIP[1] + HIPS, HIP[2]]);
    const restShin = sub(ANKLE, KNEE);
    pose.feet.forEach((foot, f) => {
        const side = f ? -1 : 1;
        const name = f ? "Right" : "Left";
        const socket = add(
            pose.hips,
            rotate(pose.hipsTurn, [HIP[0] * side, HIP[1], HIP[2]])
        );
        let to = sub(foot.ankle, socket);
        const far = Math.hypot(to[0], to[1], to[2]);
        const most = (THIGH + SHIN) * 0.998;
        if (far > most) to = scale(to, most / far);
        const length = Math.min(far, most);
        // The knee's angle off the line to the ankle, bent forward.
        const along =
            (THIGH * THIGH + length * length - SHIN * SHIN) /
            (2 * THIGH * length);
        const off = Math.sqrt(Math.max(0, 1 - along * along));
        const line = unit(to);
        // Forward as the hips face, a little outward.
        const ahead = rotate(turn(Y, pose.yaw * 0.6), [0.06 * side, 0, 1]);
        const hinge = unit(cross(line, ahead));
        const bend = unit(cross(hinge, line));
        const knee = add(
            socket,
            add(scale(line, THIGH * along), scale(bend, THIGH * off))
        );
        const thighDown = sub(knee, socket);
        const shinDown = sub(add(socket, to), knee);
        const flipX = (v: V3): V3 => [v[0] * side, v[1], v[2]];
        const restHinge: V3 = [-1, 0, 0];
        // The hinge points the way the rest pose's does (to the right).
        const kneeAxis = hinge;
        const thighWorld = mul(
            fromAxes(limbFrame(thighDown, kneeAxis)),
            inverse(fromAxes(limbFrame(flipX(restThigh), restHinge)))
        );
        const shinWorld = mul(
            fromAxes(limbFrame(shinDown, kneeAxis)),
            inverse(fromAxes(limbFrame(flipX(restShin), restHinge)))
        );
        out[`${name}UpLeg`] = mul(inverse(pose.hipsTurn), thighWorld);
        out[`${name}Leg`] = mul(inverse(thighWorld), shinWorld);
        // In the air the foot hangs from the shin, square to it or a
        // little pointed, as an ankle left alone does: level with the
        // ground on a shin swung up behind, it looks broken. It leaves the
        // ground and comes back to it as its step placed it.
        let pitch = foot.pitch;
        if (!foot.planted) {
            const hung =
                Math.atan2(shinDown[2], -shinDown[1]) / RAD + shape.ankle;
            const loose =
                smooth(clamp(foot.swing / 0.25)) *
                (1 - smooth(clamp((foot.swing - 0.8) / 0.2)));
            const ankle = add(socket, to);
            const clear = (at: number) => {
                const q = turn(X, -at);
                return (
                    ankle[1] +
                    Math.min(
                        rotate(q, sub(BALL, ANKLE))[1],
                        rotate(q, sub(HEEL, ANKLE))[1]
                    )
                );
            };
            pitch += (hung - pitch) * loose;
            // Never through the floor: back toward the placed pitch.
            for (let k = 0; k < 6 && clear(pitch) < 0.6; k++)
                pitch = (pitch + foot.pitch) / 2;
            if (clear(pitch) < 0.6) pitch = foot.pitch;
        }
        // Toes a touch outward.
        const footWorld = mul(
            turn(Y, pose.yaw * 0.25 + 5 * side),
            turn(X, -pitch)
        );
        out[`${name}Foot`] = mul(inverse(shinWorld), footWorld);
        // Toes stay on the floor while the heel lifts, and straighten
        // again over the first of the swing.
        out[`${name}ToeBase`] = turn(
            X,
            foot.planted
                ? Math.min(0, foot.pitch)
                : -shape.toe * (1 - smooth(clamp(foot.swing / 0.25))) - 4
        );
    });

    // Trunk: forward, and turned and tipped against the hips.
    const against = -pose.yaw * (1 + shape.counter);
    // Tipped back level over the listing hips, and on past it toward the
    // planted foot the more the gait sways: the head rides over the foot.
    const level = -shape.list * pose.overLeft * (0.8 + shape.sway * 0.25);
    const spine = (share: number) =>
        mul(
            mul(turn(Y, against * share), turn(Z, level * share)),
            // Forward, and a little more as each foot takes the weight.
            turn(X, (shape.lean * 0.35 - shape.lean * 0.1 * pose.twice) * share)
        );
    out.Spine = spine(0.3);
    out.Spine1 = spine(0.3);
    out.Spine2 = spine(0.4);
    // Head: facing where the body goes, and carried forward with it
    // (held upright over a leaning trunk, a runner looks to be braking).
    const shouldersYaw = pose.yaw + against;
    out.Neck = mul(turn(Y, -shouldersYaw * 0.45), turn(X, -shape.lean * 0.15));
    out.Head = mul(
        mul(turn(Y, -shouldersYaw * 0.45), turn(Z, -level * 0.2)),
        turn(X, -shape.lean * 0.25 + shape.lean * 0.08 * pose.twice)
    );

    // Arms: each forward with the leg across from it, at its furthest as
    // its own side's foot leaves the ground.
    for (const side of [1, -1]) {
        const name = side > 0 ? "Left" : "Right";
        const u = side > 0 ? pose.uR : pose.uL;
        const beatAt = (late: number) =>
            Math.cos(2 * Math.PI * (u - shape.armLate - late));
        const beat = beatAt(0);
        // The forearm and hand follow the upper arm, a little behind it.
        const after = beatAt(0.04);
        const front = 0.5 + 0.5 * beat;
        // The upper arm from the shoulder: swung forward and back of
        // straight down (the chest it hangs from leans, so that is added
        // back), and out from the side as it goes back.
        const pitch =
            (shape.armForward + shape.arm * beat + shape.lean * 0.9) * RAD;
        const out_ = (shape.armOut + shape.armFlare * (1 - front)) * RAD;
        const upper: V3 = [
            side * Math.sin(out_),
            -Math.cos(out_) * Math.cos(pitch),
            Math.cos(out_) * Math.sin(pitch),
        ];
        // The elbow's hinge: across the body, then turned about the upper
        // arm so the forearm comes in toward the chest as it comes up.
        const across = side * (shape.armIn * (0.5 + 0.5 * after));
        const about = turn(upper, across);
        const hinge = rotate(
            about,
            unit(sub([-1, 0, 0], scale(upper, dot([-1, 0, 0], upper))))
        );
        const bend = shape.elbow + shape.elbowSwing * (0.5 + 0.5 * after);
        const fore = rotate(turn(hinge, bend), upper);
        const rest = inverse(fromAxes(limbFrame([side, 0, 0], [0, -side, 0])));
        const upperTurn = mul(fromAxes(limbFrame(upper, hinge)), rest);
        const foreTurn = mul(fromAxes(limbFrame(fore, hinge)), rest);
        // The shoulder itself: dropped from the T-pose, carried forward
        // and up with the arm, back and down against it.
        const girdle = mul(
            turn(Y, -side * beat * shape.arm * 0.16),
            turn(Z, -side * (9 - shape.shrug * front))
        );
        out[`${name}Shoulder`] = girdle;
        out[`${name}Arm`] = mul(inverse(girdle), upperTurn);
        out[`${name}ForeArm`] = mul(inverse(upperTurn), foreTurn);
        // The wrist loose, trailing the swing; fingers curled as the
        // gait asks (an open hand walks, a loose fist runs).
        const drag = Math.sin(2 * Math.PI * (u - shape.armLate - 0.04));
        out[`${name}Hand`] = mul(
            turn(Z, -side * (4 + shape.fist * 0.08)),
            turn(Y, side * drag * 6)
        );
        for (const finger of ["Index", "Middle", "Ring", "Pinky"])
            for (const joint of [1, 2, 3])
                out[`${name}Hand${finger}${joint}`] = turn(
                    Z,
                    -side * shape.fist * (joint === 1 ? 0.75 : 1)
                );
    }
    return out;
}

/**
 * A gait as a clip. `template` gives the tracks to fill (a clip of the
 * pack's): bones the gait does not move keep the pose it starts in, which
 * is how the thumbs get theirs.
 */
export function proceduralGaitClip(
    name: string,
    shape: GaitShape,
    template: CC0AnimationClip
): CC0AnimationClip {
    const height = hipsHeight(shape);
    const frames: Record<string, number[]>[] = [];
    for (let i = 0; i <= SAMPLES; i++)
        frames.push(bonesAt(shape, i / SAMPLES, height));
    const times = frames.map((_, i) => (i / SAMPLES) * shape.cycle);
    const tracks: CC0AnimationTrack[] = template.tracks.map((track) => {
        const [bone, property] = track.name
            .replace(/^mixamorig/, "")
            .split(".");
        const key = property === "position" ? `${bone}.position` : bone;
        const width = track.type === "quaternion" ? 4 : 3;
        if (!frames[0][key])
            return {
                ...track,
                times: [0, shape.cycle],
                values: [
                    ...track.values.slice(0, width),
                    ...track.values.slice(0, width),
                ],
            };
        const values: number[] = [];
        frames.forEach((frame, i) => {
            const value = frame[key].slice();
            // Each turn on the side of the one before it.
            if (width === 4 && i) {
                let d = 0;
                for (let k = 0; k < 4; k++)
                    d += value[k] * values[(i - 1) * 4 + k];
                if (d < 0) for (let k = 0; k < 4; k++) value[k] = -value[k];
            }
            values.push(...value);
        });
        return { ...track, times, values };
    });
    return {
        ...template,
        uuid: `${template.uuid}:procedural:${name}`,
        name,
        duration: shape.cycle,
        tracks,
        // Its planted feet pass under it at exactly this.
        userData: declaredPace(shape.speed),
    };
}

/** The pack's clips with its walk, run and sprint made in code. */
export function proceduralGaits<T extends Record<string, CC0AnimationClip>>(
    clips: T,
    shapes: Record<string, GaitShape> = GAIT_SHAPES
): T {
    if (!clips.WALK) return clips;
    const made: Record<string, CC0AnimationClip> = {};
    for (const [name, shape] of Object.entries(shapes))
        if (clips[name])
            made[name] = proceduralGaitClip(name, shape, clips.WALK);
    return { ...clips, ...made };
}

/** For checking a gait against the feet it was solved from. */
export const GAIT_RIG = { HIPS, HIP, KNEE, ANKLE, THIGH, SHIN, LEFT_LANDS };
/** Where each ankle is asked to be at a phase, left then right. */
export function gaitFeet(shape: GaitShape, phase: number) {
    const uL = wrap(phase - LEFT_LANDS);
    return [footAt(shape, uL, 1), footAt(shape, wrap(uL + 0.5), -1)];
}
