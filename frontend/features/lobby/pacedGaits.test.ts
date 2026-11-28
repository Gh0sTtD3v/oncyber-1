import type { CC0AnimationClip } from "./cc0LocomotionPack";
import { blendGaits, paceGaits, UNPACED_GAITS } from "./pacedGaits";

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
