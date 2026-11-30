import {
    declaredPace,
    type CC0AnimationClip,
    type CC0AnimationTrack,
} from "./cc0LocomotionPack";

/**
 * The gaits the controller's two paces need, made from the three the pack
 * has. The pack's run is an athletic one, made for 4.8 m/s (knees high,
 * heels to the hips), and its sprint a flat-out one at five steps a
 * second; the controller moves at 3.2 m/s, and 5.4 with Shift. So the
 * ordinary pace gets a jog (the run eased toward the walk at the same
 * step) and Shift gets the run with some of the sprint's lean. They keep
 * the names RUN and SPRINT: everything made from those clips downstream
 * (contacts, strides, turns, crowd bakes) is then made from these.
 */
export interface PacedGaits {
    /** How much of the pack's run the ordinary pace is; the rest is the walk. */
    runPose: number;
    /** How much of the pack's sprint a sprint is; the rest is the run. */
    sprintPose: number;
}
export const PACED_GAITS: PacedGaits = { runPose: 0.65, sprintPose: 0.3 };
/** The pack's own run and sprint, as they were. */
export const UNPACED_GAITS: PacedGaits = { runPose: 1, sprintPose: 1 };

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

/** The pack's clips with its run and sprint made into the paces' gaits. */
export function paceGaits<T extends Record<string, CC0AnimationClip>>(
    clips: T,
    gaits: PacedGaits = PACED_GAITS
): T {
    const { WALK, RUN, SPRINT } = clips;
    if (!WALK || !RUN || !SPRINT) return clips;
    const jog = blendGaits(WALK, RUN, gaits.runPose, "RUN");
    const run = blendGaits(RUN, SPRINT, gaits.sprintPose, "SPRINT");
    // The ground a mix covers in a cycle is the mix of what its two cover
    // (the pack's walk 2.06 m, run 2.57 m and sprint 1.95 m on the
    // reference rig); said outright, because measuring a fast gait's pace
    // from its feet misreads it.
    const stride = (from: number, to: number, weight: number) =>
        from + (to - from) * weight;
    return {
        ...clips,
        RUN:
            jog === RUN
                ? jog
                : {
                      ...jog,
                      userData: declaredPace(
                          stride(2.06, 2.57, gaits.runPose) / jog.duration
                      ),
                  },
        SPRINT:
            run === SPRINT
                ? run
                : {
                      ...run,
                      userData: declaredPace(
                          stride(2.57, 1.95, gaits.sprintPose) / run.duration
                      ),
                  },
    };
}
