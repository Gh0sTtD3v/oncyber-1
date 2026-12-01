import {
    declaredPace,
    type CC0AnimationClip,
    type CC0AnimationTrack,
} from "./cc0LocomotionPack";

/**
 * The gaits the controller's two paces need, made from the clips there
 * are. The pack's run is an athletic one, made for 4.8 m/s (knees high,
 * heels to the hips), and its sprint a flat-out one at five steps a
 * second; the controller moves at 4 m/s, and 5.4 with Shift (it moved at
 * 3.2 until the recorded jog showed what pace it wants). So the
 * ordinary pace gets the recorded jog (or, without one, the run eased
 * toward the walk) and Shift gets the run with some of the sprint's lean,
 * every one of them begun on the walk's footfall. They keep the names RUN
 * and SPRINT: everything made from those clips downstream (contacts,
 * strides, turns, crowd bakes) is then made from these.
 */
export interface PacedGaits {
    /** How much of the pack's run the ordinary pace is; the rest is the walk. */
    runPose: number;
    /** How much of the pack's sprint a sprint is; the rest is the run. */
    sprintPose: number;
    /** Every gait begun on the walk's footfall (on unless false). */
    sync?: boolean;
    /** The recorded jog for the ordinary pace, where the clips have one
     * (on unless false), and how much of it: the rest is the walk. */
    jog?: boolean;
    jogPose?: number;
}
export const PACED_GAITS: PacedGaits = {
    runPose: 0.65,
    sprintPose: 0.3,
    // All of it: the controller's pace is the one it was recorded at.
    jogPose: 1,
};
/** The pack's own run and sprint, as they were. */
export const UNPACED_GAITS: PacedGaits = {
    runPose: 1,
    sprintPose: 1,
    sync: false,
    jog: false,
};
/** Metres the recorded jog covers in a cycle, on the reference rig. */
const JOG_STRIDE = 2.9;

const SAMPLES = 32;

/** A track's value at a share of its clip, between its keys. */
function sample(
    track: CC0AnimationTrack,
    duration: number,
    share: number,
    out: number[]
) {
    const width = track.type === "quaternion" ? 4 : 3;
    const { times, values } = track;
    const time = share * duration;
    let hi = 1;
    while (hi < times.length - 1 && times[hi] < time) hi++;
    const lo = Math.max(0, hi - 1);
    hi = Math.min(times.length - 1, hi);
    const span = times[hi] - times[lo];
    const t =
        span > 0 ? Math.min(1, Math.max(0, (time - times[lo]) / span)) : 0;
    mix(values, lo * width, values, hi * width, t, width, out);
}

/** Between two values: straight for a position, the short way round for a turn. */
function mix(
    a: ArrayLike<number>,
    ai: number,
    b: ArrayLike<number>,
    bi: number,
    t: number,
    width: number,
    out: number[]
) {
    let sign = 1;
    if (width === 4) {
        let dot = 0;
        for (let k = 0; k < 4; k++) dot += a[ai + k] * b[bi + k];
        if (dot < 0) sign = -1;
    }
    let length = 0;
    for (let k = 0; k < width; k++) {
        out[k] = a[ai + k] * (1 - t) + b[bi + k] * sign * t;
        length += out[k] * out[k];
    }
    if (width === 4) {
        length = Math.sqrt(length) || 1;
        for (let k = 0; k < 4; k++) out[k] /= length;
    }
}

/**
 * A gait between two, a share `weight` of the way from `from` to `to`:
 * each bone at the same point of the step, and a step that lasts as long
 * as the mix says. Both must be loops that start on the same foot.
 */
export function blendGaits(
    from: CC0AnimationClip,
    to: CC0AnimationClip,
    weight: number,
    name = to.name
): CC0AnimationClip {
    if (weight >= 1) return to.name === name ? to : { ...to, name };
    if (weight <= 0) return { ...from, name };
    const duration = from.duration + (to.duration - from.duration) * weight;
    const others = new Map(from.tracks.map((track) => [track.name, track]));
    const a: number[] = [];
    const b: number[] = [];
    const value: number[] = [];
    const tracks = to.tracks.map((track) => {
        const other = others.get(track.name);
        if (!other || other.type !== track.type) return track;
        const width = track.type === "quaternion" ? 4 : 3;
        const times: number[] = [];
        const values: number[] = [];
        for (let i = 0; i <= SAMPLES; i++) {
            const share = i / SAMPLES;
            sample(other, from.duration, share, a);
            sample(track, to.duration, share, b);
            mix(a, 0, b, 0, weight, width, value);
            // Keep each turn on the side of the one before it, so the
            // keys between them are joined the short way round.
            if (width === 4 && i) {
                let dot = 0;
                for (let k = 0; k < 4; k++)
                    dot += value[k] * values[(i - 1) * 4 + k];
                if (dot < 0) for (let k = 0; k < 4; k++) value[k] = -value[k];
            }
            times.push(share * duration);
            for (let k = 0; k < width; k++) values.push(value[k]);
        }
        return { ...track, times, values };
    });
    return {
        ...to,
        uuid: `${to.uuid}:${from.name}:${weight}`,
        name,
        duration,
        tracks,
    };
}

// The reference rig's left leg at rest, in its centimetres: the hip socket
// from the hips, the knee from the socket, the ankle from the knee.
const SOCKET = [11.14, -5.28, 0.1];
const THIGH = [0.24, -44.8, -0.9];
const SHIN = [-0.24, -37.23, -1.68];
const turned = (q: number[], v: number[]) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
        v[0] + w * tx + (y * tz - z * ty),
        v[1] + w * ty + (z * tx - x * tz),
        v[2] + w * tz + (x * ty - y * tx),
    ];
};
const after = (a: number[], b: number[]) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/**
 * Where in a loop (0 to 1) its left foot comes down: the first moment
 * after the foot is furthest ahead that its ankle is within a few
 * centimetres of as low as it gets. Undefined for a clip without legs.
 */
export function leftLanding(clip: CC0AnimationClip): number | undefined {
    const track = (bone: string, property: string) =>
        clip.tracks.find((t) => t.name === `mixamorig${bone}.${property}`);
    const bones = [
        track("Hips", "position"),
        track("Hips", "quaternion"),
        track("LeftUpLeg", "quaternion"),
        track("LeftLeg", "quaternion"),
    ];
    if (bones.some((bone) => !bone)) return undefined;
    const count = 120;
    const ahead: number[] = [];
    const height: number[] = [];
    const value: number[][] = [[], [], [], []];
    for (let i = 0; i < count; i++) {
        bones.forEach((bone, k) =>
            sample(bone, clip.duration, i / count, value[k])
        );
        const [place, hips] = value;
        const thigh = after(hips, value[2]);
        const shin = after(thigh, value[3]);
        const socket = turned(hips, SOCKET);
        const knee = turned(thigh, THIGH);
        const ankle = turned(shin, SHIN);
        ahead.push(place[2] + socket[2] + knee[2] + ankle[2]);
        height.push(place[1] + socket[1] + knee[1] + ankle[1]);
    }
    const low = Math.min(...height) + 2.5;
    const furthest = ahead.indexOf(Math.max(...ahead));
    for (let k = 0; k < count; k++) {
        const i = (furthest + k) % count;
        if (height[i] <= low) return i / count;
    }
    return undefined;
}

/** The same loop, begun a share of its cycle later. Its keys are kept. */
export function shiftLoop(
    clip: CC0AnimationClip,
    share: number
): CC0AnimationClip {
    share = ((share % 1) + 1) % 1;
    if (share < 1e-6 || share > 1 - 1e-6) return clip;
    const start = share * clip.duration;
    const first: number[] = [];
    const tracks = clip.tracks.map((track) => {
        const width = track.type === "quaternion" ? 4 : 3;
        const { times, values } = track;
        if (times.length < 2) return track;
        sample(track, clip.duration, share, first);
        const newTimes = [0];
        const newValues = first.slice(0, width);
        const push = (time: number, at: number) => {
            newTimes.push(time);
            for (let k = 0; k < width; k++) newValues.push(values[at + k]);
        };
        // What came after the new start, then what came before it. The
        // loop's last key is its first again, so one of the two goes.
        for (let i = 0; i < times.length; i++)
            if (times[i] > start + 1e-6) push(times[i] - start, i * width);
        for (let i = 1; i < times.length; i++)
            if (times[i] < start - 1e-6)
                push(times[i] + clip.duration - start, i * width);
        newTimes.push(clip.duration);
        newValues.push(...first.slice(0, width));
        // Each turn on the side of the one before it.
        if (width === 4)
            for (let i = 1; i < newTimes.length; i++) {
                let dot = 0;
                for (let k = 0; k < 4; k++)
                    dot += newValues[i * 4 + k] * newValues[(i - 1) * 4 + k];
                if (dot < 0)
                    for (let k = 0; k < 4; k++)
                        newValues[i * 4 + k] = -newValues[i * 4 + k];
            }
        return { ...track, times: newTimes, values: newValues };
    });
    return { ...clip, uuid: `${clip.uuid}:from:${share.toFixed(4)}`, tracks };
}

/**
 * `clip` begun so that its left foot comes down when `like`'s does. Gaits
 * are mixed and crossfaded at the same point of the cycle, so a run that
 * starts on the other foot from the walk mixes into neither.
 */
export function syncGait(
    clip: CC0AnimationClip,
    like: CC0AnimationClip
): CC0AnimationClip {
    const mine = leftLanding(clip);
    const theirs = leftLanding(like);
    if (mine === undefined || theirs === undefined) return clip;
    return shiftLoop(clip, mine - theirs);
}

/** `clip` with its fingers held as `from` holds them through its cycle. */
export function withHands(
    clip: CC0AnimationClip,
    from: CC0AnimationClip
): CC0AnimationClip {
    const finger = /Hand(Thumb|Index|Middle|Ring|Pinky)[123]\.quaternion$/;
    const hands = new Map(
        from.tracks
            .filter((track) => finger.test(track.name))
            .map((track) => [track.name, track])
    );
    const rate = clip.duration / from.duration;
    return {
        ...clip,
        uuid: `${clip.uuid}:hands:${from.uuid}`,
        tracks: clip.tracks.map((track) => {
            const hand = hands.get(track.name);
            return hand
                ? { ...hand, times: hand.times.map((time) => time * rate) }
                : track;
        }),
    };
}

/** The pack's clips with its run and sprint made into the paces' gaits. */
export function paceGaits<T extends Record<string, CC0AnimationClip>>(
    clips: T,
    gaits: PacedGaits = PACED_GAITS
): T {
    const { WALK } = clips;
    if (!WALK || !clips.RUN || !clips.SPRINT) return clips;
    // Every gait begun on the walk's footfall, so they mix and crossfade
    // step for step (the pack's run and sprint start on the other foot).
    const sync = (clip: CC0AnimationClip) =>
        gaits.sync === false ? clip : syncGait(clip, WALK);
    const RUN = sync(clips.RUN);
    const SPRINT = sync(clips.SPRINT);
    // The jog's own fists hold their thumbs up; it runs with the run's.
    const JOG =
        gaits.jog !== false && clips.JOG
            ? withHands(sync(clips.JOG), RUN)
            : undefined;
    const jog = JOG
        ? blendGaits(WALK, JOG, gaits.jogPose ?? PACED_GAITS.jogPose, "RUN")
        : blendGaits(WALK, RUN, gaits.runPose, "RUN");
    const run = blendGaits(RUN, SPRINT, gaits.sprintPose, "SPRINT");
    // The ground a mix covers in a cycle is the mix of what its two cover
    // (the pack's walk 2.06 m, run 2.57 m and sprint 1.95 m on the
    // reference rig, the jog 2.9 m); said outright, because measuring a
    // fast gait's pace from its feet misreads it.
    const stride = (from: number, to: number, weight: number) =>
        from + (to - from) * weight;
    const jogStride = JOG
        ? stride(2.06, JOG_STRIDE, gaits.jogPose ?? PACED_GAITS.jogPose)
        : stride(2.06, 2.57, gaits.runPose);
    // The jog is the ordinary pace's gait from here on, not a clip of
    // its own to retarget and bake.
    const { JOG: used, ...rest } = clips;
    return {
        ...(rest as unknown as T),
        RUN:
            jog === clips.RUN
                ? jog
                : { ...jog, userData: declaredPace(jogStride / jog.duration) },
        SPRINT:
            run === clips.SPRINT
                ? run
                : {
                      ...run,
                      userData: declaredPace(
                          stride(2.57, 1.95, gaits.sprintPose) / run.duration
                      ),
                  },
    };
}
