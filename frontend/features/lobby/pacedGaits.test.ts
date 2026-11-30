import type { CC0AnimationClip } from "./cc0LocomotionPack";
import {
    blendGaits,
    leftLanding,
    PACED_GAITS,
    paceGaits,
    shiftLoop,
    syncGait,
    UNPACED_GAITS,
    withHands,
} from "./pacedGaits";

const turn = (angle: number) => [
    0,
    Math.sin(angle / 2),
    0,
    Math.cos(angle / 2),
];
/** A loop that swings one bone to `swing` and back, and bobs the hips. */
const gait = (name: string, duration: number, swing: number, bob: number) =>
    ({
        uuid: name,
        blendMode: 2500,
        name,
        duration,
        tracks: [
            {
                name: "leg.quaternion",
                type: "quaternion",
                times: [0, duration / 2, duration],
                values: [...turn(0), ...turn(swing), ...turn(0)],
            },
            {
                name: "hips.position",
                type: "vector",
                times: [0, duration / 2, duration],
                values: [0, 1, 0, 0, 1 + bob, 0, 0, 1, 0],
            },
        ],
    } as CC0AnimationClip);

const walk = gait("WALK", 1, 0.4, 0.02);
const run = gait("RUN", 0.5, 1.2, 0.1);

test("a gait between two lasts, swings and bobs as the mix says", () => {
    const jog = blendGaits(walk, run, 0.5, "RUN");
    expect(jog.name).toBe("RUN");
    expect(jog.duration).toBeCloseTo(0.75);
    const [leg, hips] = jog.tracks;
    const mid = (leg.times.length - 1) / 2;
    expect(leg.times[mid]).toBeCloseTo(0.375);
    expect(leg.times.at(-1)).toBeCloseTo(0.75);
    // Half way through the step: half way between the two swings.
    const q = leg.values.slice(mid * 4, mid * 4 + 4);
    expect(2 * Math.atan2(q[1], q[3])).toBeCloseTo(0.8, 2);
    expect(hips.values[mid * 3 + 1]).toBeCloseTo(1.06);
    // Unit turns throughout, each on the side of the one before it.
    for (let i = 0; i < leg.times.length; i++) {
        const k = leg.values.slice(i * 4, i * 4 + 4);
        expect(Math.hypot(...k)).toBeCloseTo(1);
        if (i)
            expect(
                k.reduce((n, v, j) => n + v * leg.values[(i - 1) * 4 + j], 0)
            ).toBeGreaterThan(0);
    }
    // The loop closes.
    expect(leg.values.slice(-4)).toEqual(leg.values.slice(0, 4));
});

test("all of one gait is that gait, and the sources are left as they were", () => {
    const before = JSON.stringify([walk, run]);
    expect(blendGaits(walk, run, 1, "RUN")).toBe(run);
    expect(blendGaits(walk, run, 0, "RUN")).toEqual({ ...walk, name: "RUN" });
    blendGaits(walk, run, 0.3);
    expect(JSON.stringify([walk, run])).toBe(before);
});

test("a pack's run and sprint are refitted, its other clips untouched", () => {
    const sprint = gait("SPRINT", 0.4, 1.6, 0.14);
    const idle = gait("IDLE", 4, 0, 0.01);
    const clips = { WALK: walk, RUN: run, SPRINT: sprint, IDLE: idle };
    const paced = paceGaits(clips, { runPose: 0.65, sprintPose: 0.3 });
    expect(paced.WALK).toBe(walk);
    expect(paced.IDLE).toBe(idle);
    expect(paced.RUN.duration).toBeCloseTo(1 + (0.5 - 1) * 0.65);
    // The sprint is made from the pack's run, not from the jog.
    expect(paced.SPRINT.duration).toBeCloseTo(0.5 + (0.4 - 0.5) * 0.3);
    expect(paceGaits(clips, UNPACED_GAITS).RUN).toBe(run);
    // A set without all three is left alone.
    expect(paceGaits({ WALK: walk })).toEqual({ WALK: walk });
});

/** Legs enough to find a footfall by: the left thigh swung to and fro. */
const stepping = (name: string, duration: number, lands: number) => {
    const count = 24;
    const times = Array.from(
        { length: count + 1 },
        (_, i) => (i / count) * duration
    );
    const still = times.flatMap(() => [0, 0, 0, 1]);
    // Forward most a quarter of a cycle before it comes down flat.
    const thigh = times.flatMap((time) => {
        const angle =
            -0.5 * Math.cos(2 * Math.PI * (time / duration - lands + 0.2));
        return [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
    });
    return {
        uuid: name,
        blendMode: 2500,
        name,
        duration,
        tracks: [
            {
                name: "mixamorigHips.position",
                type: "vector",
                times,
                values: times.flatMap(() => [0, 96, 0]),
            },
            {
                name: "mixamorigHips.quaternion",
                type: "quaternion",
                times,
                values: still,
            },
            {
                name: "mixamorigLeftUpLeg.quaternion",
                type: "quaternion",
                times,
                values: thigh,
            },
            {
                name: "mixamorigLeftLeg.quaternion",
                type: "quaternion",
                times,
                values: still,
            },
        ],
    } as CC0AnimationClip;
};
const apart = (a: number, b: number) =>
    Math.min((a - b + 1) % 1, (b - a + 1) % 1);

test("a loop begun later is the same loop: its keys kept, its ends meeting", () => {
    const loop = stepping("RUN", 0.6, 0.3);
    const later = shiftLoop(loop, 0.4);
    expect(later.duration).toBe(loop.duration);
    expect(shiftLoop(loop, 0)).toBe(loop);
    expect(shiftLoop(loop, 1)).toBe(loop);
    const [, , thigh] = loop.tracks;
    const [, , shifted] = later.tracks;
    // Starts where the old one was at 0.4 of its cycle, and ends there.
    expect(shifted.times[0]).toBe(0);
    expect(shifted.times.at(-1)).toBeCloseTo(0.6);
    expect(shifted.values.slice(0, 4)).toEqual(shifted.values.slice(-4));
    // Every old key is still a key, 0.4 of a cycle earlier.
    for (let i = 1; i < thigh.times.length - 1; i++) {
        const when = (thigh.times[i] - 0.24 + 0.6) % 0.6;
        const at = shifted.times.findIndex((t) => Math.abs(t - when) < 1e-6);
        expect(at).toBeGreaterThan(-1);
        for (let k = 0; k < 4; k++)
            expect(Math.abs(shifted.values[at * 4 + k])).toBeCloseTo(
                Math.abs(thigh.values[i * 4 + k])
            );
    }
    for (let i = 1; i < shifted.times.length; i++)
        expect(shifted.times[i]).toBeGreaterThan(shifted.times[i - 1]);
    // The footfall moved with it.
    expect(apart(leftLanding(later), leftLanding(loop) - 0.4 + 1)).toBeLessThan(
        0.02
    );
});

test("a gait is begun on another's footfall, and one without legs is left alone", () => {
    const walking = stepping("WALK", 1, 0.25);
    const running = stepping("RUN", 0.5, 0.7);
    expect(apart(leftLanding(running), leftLanding(walking))).toBeGreaterThan(
        0.4
    );
    const synced = syncGait(running, walking);
    expect(apart(leftLanding(synced), leftLanding(walking))).toBeLessThan(0.02);
    expect(synced.duration).toBe(running.duration);
    expect(leftLanding(run)).toBeUndefined();
    expect(syncGait(run, walking)).toBe(run);
});

test("the paces' gaits are begun on the walk's footfall, and a recorded jog is the ordinary pace's", () => {
    const WALK = stepping("WALK", 1, 0.25);
    const RUN = stepping("RUN", 0.5, 0.7);
    const SPRINT = stepping("SPRINT", 0.4, 0.6);
    const JOG = stepping("JOG", 0.7, 0.9);
    const paced = paceGaits({ WALK, RUN, SPRINT, JOG });
    expect(paced.JOG).toBeUndefined();
    expect(paced.RUN.name).toBe("RUN");
    // The jog's own cycle: all of it, none of the walk.
    expect(paced.RUN.duration).toBeCloseTo(0.7);
    expect(
        paceGaits({ WALK, RUN, SPRINT, JOG }, { ...PACED_GAITS, jogPose: 0.5 })
            .RUN.duration
    ).toBeCloseTo(0.85);
    for (const clip of [paced.RUN, paced.SPRINT])
        expect(apart(leftLanding(clip), leftLanding(WALK))).toBeLessThan(0.03);
    // Without a jog, or asked not to use it: the walk and run, mixed.
    expect(paceGaits({ WALK, RUN, SPRINT }).RUN.duration).toBeCloseTo(
        1 + (0.5 - 1) * 0.65
    );
    expect(
        paceGaits({ WALK, RUN, SPRINT, JOG }, { ...UNPACED_GAITS }).RUN
    ).toBe(RUN);
});

test("a gait can hold its fingers as another does, over its own cycle", () => {
    const finger = (name: string, duration: number, curl: number) =>
        ({
            ...stepping(name, duration, 0.2),
            tracks: [
                ...stepping(name, duration, 0.2).tracks,
                {
                    name: "mixamorigLeftHandIndex1.quaternion",
                    type: "quaternion",
                    times: [0, duration / 2, duration],
                    values: [...turn(curl), ...turn(curl * 2), ...turn(curl)],
                },
            ],
        } as CC0AnimationClip);
    const jog = finger("JOG", 0.7, 0.1);
    const held = withHands(jog, finger("RUN", 0.5, 0.6));
    const index = held.tracks.at(-1);
    expect(index.values).toEqual([...turn(0.6), ...turn(1.2), ...turn(0.6)]);
    expect(index.times).toEqual([0, 0.35, 0.7]);
    // Everything but the fingers is the jog's own.
    expect(held.tracks.slice(0, -1)).toEqual(jog.tracks.slice(0, -1));
    expect(held.duration).toBe(0.7);
});
