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

/** A clip of the pack's in miniature: the bones a gait fills, and a thumb. */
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
                    "HandThumb1",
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
                : track.name.includes("Thumb")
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

/**
 * The left arm at a sample, as the chest sees it: which way the upper arm
 * and the forearm point (x to its left, y up, z ahead).
 */
function leftArm(clip: CC0AnimationClip, sample: number) {
    const at = (bone: string) =>
        clip.tracks
            .find((track) => track.name === `mixamorig${bone}.quaternion`)
            .values.slice(sample * 4, sample * 4 + 4);
    const upperTurn = mul(at("LeftShoulder"), at("LeftArm"));
    const upper = rotate(upperTurn, [1, 0, 0]);
    const fore = rotate(mul(upperTurn, at("LeftForeArm")), [1, 0, 0]);
    return { upper, fore, hand: add(upper, fore) };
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
            const thumb = clip.tracks.find((t) => t.name.includes("Thumb"));
            expect(thumb.values).toEqual([
                0.1, 0.1, -0.7, 0.7, 0.1, 0.1, -0.7, 0.7,
            ]);
        });

        test("swings each arm forward with the leg across from it, the elbow always bent", () => {
            let most = -Infinity,
                when = 0;
            for (let i = 0; i < samples; i++) {
                const { upper, fore } = leftArm(clip, i);
                if (upper[2] > most) [most, when] = [upper[2], i];
                // The forearm is the upper arm turned up to the front,
                // never straight and never folded shut.
                const bend =
                    Math.acos(
                        upper[0] * fore[0] +
                            upper[1] * fore[1] +
                            upper[2] * fore[2]
                    ) *
                    (180 / Math.PI);
                expect(bend).toBeGreaterThan(8);
                expect(bend).toBeLessThan(125);
            }
            // Furthest forward when the gait says: around the landing of
            // the right foot, half a cycle after the left's.
            const asked = (GAIT_RIG.LEFT_LANDS + 0.5 + shape.armLate + 1) % 1;
            const off = Math.abs(when / samples - asked);
            expect(Math.min(off, 1 - off)).toBeLessThan(1.5 / samples);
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

test("a runner's arms pump: hands higher and further in at the front, elbows out at the back", () => {
    const reach = (name: "WALK" | "RUN" | "SPRINT") => {
        const clip = proceduralGaitClip(name, GAIT_SHAPES[name], template);
        const samples = clip.tracks[0].times.length - 1;
        const arms = Array.from({ length: samples }, (_, i) =>
            leftArm(clip, i)
        );
        const front = arms.reduce((a, b) => (b.upper[2] > a.upper[2] ? b : a));
        const back = arms.reduce((a, b) => (b.upper[2] < a.upper[2] ? b : a));
        return { front, back };
    };
    const walk = reach("WALK");
    const run = reach("RUN");
    const sprint = reach("SPRINT");
    // In arm lengths from the shoulder: a walking hand hangs, a jogging
    // one rides at the waist, a sprinting one comes up to the chest.
    expect(walk.front.hand[1]).toBeLessThan(-1.25);
    expect(run.front.hand[1]).toBeGreaterThan(walk.front.hand[1] + 0.2);
    expect(sprint.front.hand[1]).toBeGreaterThan(run.front.hand[1] + 0.3);
    for (const gait of [run, sprint]) {
        // The hand comes in across the chest (the left's toward -x) ...
        expect(gait.front.hand[0]).toBeLessThan(gait.front.upper[0] - 0.1);
        // ... and the elbow goes out from the side as it goes back.
        expect(gait.back.upper[0]).toBeGreaterThan(gait.front.upper[0] + 0.1);
    }
    // The run's arm is at its furthest before the foot across from it
    // lands (as its own foot pushes off); the walk's, as that foot lands.
    expect(GAIT_SHAPES.RUN.armLate).toBeLessThan(0);
    expect(GAIT_SHAPES.SPRINT.armLate).toBeLessThan(0);
    expect(GAIT_SHAPES.WALK.armLate).toBeGreaterThanOrEqual(0);
});

test("a foot in the air hangs from its shin, and meets the ground as its step placed it", () => {
    const run = proceduralGaitClip("RUN", GAIT_SHAPES.RUN, template);
    const at = (bone: string, sample: number) =>
        run.tracks
            .find((track) => track.name === `mixamorig${bone}.quaternion`)
            .values.slice(sample * 4, sample * 4 + 4);
    const samples = run.tracks[0].times.length - 1;
    let hung = 0;
    for (let i = 0; i < samples; i++) {
        const foot = gaitFeet(GAIT_SHAPES.RUN, i / samples)[0];
        const local = at("LeftFoot", i);
        // How far the ankle is bent from its rest, in degrees.
        const bent =
            (2 * Math.acos(Math.min(1, Math.abs(local[3]))) * 180) / Math.PI;
        // Mid-air it is near square to the shin, wherever the shin points.
        if (!foot.planted && foot.swing > 0.3 && foot.swing < 0.75) {
            expect(bent).toBeLessThan(25);
            hung++;
        }
        // The toes never jump: at most a sixth of their bend a sample.
        const toes = at("LeftToeBase", i);
        const next = at("LeftToeBase", i + 1);
        expect(Math.abs(toes[0] - next[0])).toBeLessThan(0.09);
    }
    expect(hung).toBeGreaterThan(5);
});

test("a running foot follows through behind, then reaches past its landing and comes back to it", () => {
    for (const name of ["RUN", "SPRINT"] as const) {
        const shape = GAIT_SHAPES[name];
        const path = Array.from(
            { length: 200 },
            (_, i) => gaitFeet(shape, i / 200)[0]
        );
        const air = path.filter((foot) => !foot.planted);
        const ground = path.filter((foot) => foot.planted);
        const ahead = (feet: typeof path) =>
            Math.max(...feet.map((f) => f.ankle[2]));
        const behind = (feet: typeof path) =>
            Math.min(...feet.map((f) => f.ankle[2]));
        expect(behind(air)).toBeLessThan(behind(ground) - 5);
        expect(ahead(air)).toBeGreaterThan(ahead(ground) + 5);
        // No jump anywhere along it: under a twentieth of a cycle's
        // travel between two of two hundred samples.
        for (let i = 0; i < 200; i++) {
            const a = path[i].ankle,
                b = path[(i + 1) % 200].ankle;
            expect(Math.hypot(b[1] - a[1], b[2] - a[2])).toBeLessThan(
                (shape.speed * 100 * shape.cycle) / 20
            );
        }
    }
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
