import type { CC0AnimationClip } from "./cc0LocomotionPack";
import {
    GAIT_RIG,
    GAIT_SHAPES,
    gaitFeet,
    proceduralGaitClip,
    proceduralGaits,
} from "./proceduralGait";

type V3 = [number, number, number];
type Quat = number[];
const rotate = (q: Quat, v: V3): V3 => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]),
        ty = 2 * (z * v[0] - x * v[2]),
        tz = 2 * (x * v[1] - y * v[0]);
    return [
        v[0] + w * tx + (y * tz - z * ty),
        v[1] + w * ty + (z * tx - x * tz),
        v[2] + w * tz + (x * ty - y * tx),
    ];
};
const mul = (a: Quat, b: Quat): Quat => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** A clip of the pack's in miniature: the bones a gait fills, and a finger. */
const template: CC0AnimationClip = {
    uuid: "pack",
    blendMode: 2500,
    name: "WALK",
    duration: 1,
    tracks: [
        { name: "mixamorigHips.position", type: "vector" as const },
        ...[
            "Hips",
            "Spine",
            "Spine1",
            "Spine2",
            "Neck",
            "Head",
            ...["Left", "Right"].flatMap((side) =>
                [
                    "Shoulder",
                    "Arm",
                    "ForeArm",
                    "Hand",
                    "HandIndex1",
                    "UpLeg",
                    "Leg",
                    "Foot",
                    "ToeBase",
                ].map((bone) => side + bone)
            ),
        ].map((bone) => ({
            name: `mixamorig${bone}.quaternion`,
            type: "quaternion" as const,
        })),
    ].map((track) => ({
        ...track,
        times: [0, 1],
        values:
            track.type === "vector"
                ? [0, 96, 0, 0, 96, 0]
                : track.name.includes("Index")
                ? [0.1, 0.1, -0.7, 0.7, 0.5, 0.5, 0.5, 0.5]
                : [0, 0, 0, 1, 0, 0, 0, 1],
    })),
};

/** The clip's own bones at a sample, and each ankle they put where. */
function ankles(clip: CC0AnimationClip, sample: number) {
    const at = (bone: string, width = 4) =>
        clip.tracks
            .find(
                (track) =>
                    track.name ===
                    `mixamorig${bone}.${
                        width === 4 ? "quaternion" : "position"
                    }`
            )
            .values.slice(sample * width, sample * width + width);
    const hips = at("Hips", 3) as V3;
    const turned = at("Hips");
    return [1, -1].map((side) => {
        const name = side > 0 ? "Left" : "Right";
        const flip = (v: V3): V3 => [v[0] * side, v[1], v[2]];
        const socket0: V3 = [
            GAIT_RIG.HIP[0],
            GAIT_RIG.HIP[1] + GAIT_RIG.HIPS,
            GAIT_RIG.HIP[2],
        ];
        const socket = add(hips, rotate(turned, flip(GAIT_RIG.HIP as V3)));
        const thigh = mul(turned, at(`${name}UpLeg`));
        const knee = add(
            socket,
            rotate(thigh, flip(sub(GAIT_RIG.KNEE as V3, socket0)))
        );
        const shin = mul(thigh, at(`${name}Leg`));
        return add(
            knee,
            rotate(shin, flip(sub(GAIT_RIG.ANKLE as V3, GAIT_RIG.KNEE as V3)))
        );
    });
}

describe.each(Object.entries(GAIT_SHAPES))(
    "the %s made in code",
    (name, shape) => {
        const clip = proceduralGaitClip(name, shape, template);
        const samples = clip.tracks[0].times.length - 1;

        test("is a loop of unit turns, the length of its cycle, saying its pace", () => {
            expect(clip.name).toBe(name);
            expect(clip.duration).toBe(shape.cycle);
            expect(JSON.parse(clip.userData)).toEqual({ pace: shape.speed });
            for (const track of clip.tracks) {
                const width = track.type === "quaternion" ? 4 : 3;
                expect(track.values).toHaveLength(track.times.length * width);
                expect(track.values.every(Number.isFinite)).toBe(true);
                // Ends where it began.
                for (let k = 0; k < width; k++)
                    expect(track.values.at(k - width)).toBeCloseTo(
                        track.values[k],
                        5
                    );
                if (width === 3) continue;
                for (let i = 0; i < track.times.length; i++) {
                    const q = track.values.slice(i * 4, i * 4 + 4);
                    expect(Math.hypot(...q)).toBeCloseTo(1, 5);
                    // Each on the side of the one before: no long way round.
                    if (i)
                        expect(
                            q.reduce(
                                (n, v, k) =>
                                    n + v * track.values[(i - 1) * 4 + k],
                                0
                            )
                        ).toBeGreaterThan(0.9);
                }
            }
        });

        test("leaves the bones it does not move as the pack has them", () => {
            const finger = clip.tracks.find((t) => t.name.includes("Index"));
            expect(finger.values).toEqual([
                0.1, 0.1, -0.7, 0.7, 0.1, 0.1, -0.7, 0.7,
            ]);
        });

        test("puts each ankle where its step asks, within the legs' reach", () => {
            for (let i = 0; i <= samples; i++) {
                const asked = gaitFeet(shape, i / samples);
                ankles(clip, i).forEach((ankle, f) => {
                    const miss = Math.hypot(
                        ...sub(ankle, asked[f].ankle as V3)
                    );
                    // A planted foot is where it was put, to the millimetre;
                    // one swinging high behind may be out of reach by a little.
                    expect(miss).toBeLessThan(asked[f].planted ? 0.1 : 6);
                });
            }
        });

        test("plants a foot that passes under the body at the gait's pace, and never sinks", () => {
            const perSample = (shape.speed * 100 * shape.cycle) / samples;
            let planted = 0;
            for (let i = 0; i < samples; i++) {
                const now = gaitFeet(shape, i / samples);
                const next = gaitFeet(shape, (i + 1) / samples);
                now.forEach((foot, f) => {
                    // The ankle joint is 9.4 cm up when the foot is flat.
                    expect(foot.ankle[1]).toBeGreaterThan(9.3);
                    if (!foot.planted || !next[f].planted) return;
                    planted++;
                    // Flat on the floor it goes back exactly as fast as the
                    // body goes forward; rolling on the heel or toe, the ankle
                    // itself moves a little differently.
                    if (foot.pitch === 0 && next[f].pitch === 0)
                        expect(foot.ankle[2] - next[f].ankle[2]).toBeCloseTo(
                            perSample,
                            6
                        );
                });
            }
            // On the ground for its share of the cycle, both feet counted.
            expect(planted / samples / 2).toBeCloseTo(shape.duty, 1);
        });

        test("keeps the hips where both legs reach, without a jolt", () => {
            const hips = clip.tracks.find((t) =>
                t.name.endsWith("Hips.position")
            );
            let low = Infinity,
                high = -Infinity;
            for (let i = 0; i < samples; i++) {
                const y = hips.values[i * 3 + 1];
                low = Math.min(low, y);
                high = Math.max(high, y);
                // Never faster up or down than a metre and a half a
                // second, about what a running body lands at.
                expect(
                    Math.abs(hips.values[(i + 1) * 3 + 1] - y) /
                        (shape.cycle / samples)
                ).toBeLessThan(150);
            }
            expect(high).toBeLessThan(GAIT_RIG.HIPS);
            expect(low).toBeGreaterThan(GAIT_RIG.HIPS - 16);
            expect(high - low).toBeGreaterThan(1);
        });
    }
);

test("a walk keeps a foot down, a run and a sprint fly", () => {
    expect(GAIT_SHAPES.WALK.duty).toBeGreaterThan(0.5);
    expect(GAIT_SHAPES.RUN.duty).toBeLessThan(0.5);
    expect(GAIT_SHAPES.SPRINT.duty).toBeLessThan(GAIT_SHAPES.RUN.duty);
    // Faster is a quicker step and a longer one.
    const stride = (s: typeof GAIT_SHAPES.WALK) => s.speed * s.cycle;
    expect(GAIT_SHAPES.RUN.cycle).toBeLessThan(GAIT_SHAPES.WALK.cycle);
    expect(GAIT_SHAPES.SPRINT.cycle).toBeLessThan(GAIT_SHAPES.RUN.cycle);
    expect(stride(GAIT_SHAPES.RUN)).toBeGreaterThan(stride(GAIT_SHAPES.WALK));
    expect(stride(GAIT_SHAPES.SPRINT)).toBeGreaterThan(stride(GAIT_SHAPES.RUN));
});

test("a pack's three gaits are made in code, its other clips left alone", () => {
    const idle = { ...template, name: "IDLE" };
    const clips = {
        WALK: template,
        RUN: template,
        SPRINT: template,
        IDLE: idle,
    };
    const made = proceduralGaits(clips);
    expect(made.IDLE).toBe(idle);
    expect(made.WALK.duration).toBe(GAIT_SHAPES.WALK.cycle);
    expect(made.RUN.duration).toBe(GAIT_SHAPES.RUN.cycle);
    expect(made.SPRINT.duration).toBe(GAIT_SHAPES.SPRINT.cycle);
    expect(proceduralGaits({ IDLE: idle })).toEqual({ IDLE: idle });
});
