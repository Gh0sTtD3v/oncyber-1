import * as THREE from "three";
import { readFileSync } from "fs";
import { join } from "path";
import mixamoRigMap from "@components/_3DExhibit-v2/three/factory/player/instanceavatarvrm/baker/rigmap";
import { decodeCC0LocomotionPack } from "./cc0LocomotionPack";
import { createFootsteps } from "./footsteps";
import { sanitizeLobbyAnimation, type LobbyMotionInput } from "./locomotion";
import { advanceVelocity } from "../../../multiplayer/protocol/movement";

// A normalized humanoid (identity rest, facing +z like a VRM 1 model) with
// the lobby's own clips on it, as the avatar adapter retargets them.
function avatar(k = 1, flatHips = false) {
    const root = new THREE.Group();
    const bones: Record<string, THREE.Object3D> = {};
    const add = (
        name: string,
        parent: THREE.Object3D,
        x: number,
        y: number,
        z = 0
    ) => {
        const bone = new THREE.Object3D();
        bone.name = `n_${name}`;
        bone.position.set(x * k, y * k, z * k);
        parent.add(bone);
        return (bones[name] = bone);
    };
    const hips = add("hips", root, 0, 0.95);
    const spine = add("spine", hips, 0, 0.1);
    const chest = add("chest", spine, 0, 0.15);
    const upper = add("upperChest", chest, 0, 0.15);
    const neck = add("neck", upper, 0, 0.15);
    add("head", neck, 0, 0.1);
    for (const [side, x] of [
        ["left", 1],
        ["right", -1],
    ] as const) {
        const shoulder = add(`${side}Shoulder`, upper, 0.05 * x, 0.1);
        const arm = add(`${side}UpperArm`, shoulder, 0.1 * x, 0);
        const fore = add(`${side}LowerArm`, arm, 0.27 * x, 0);
        add(`${side}Hand`, fore, 0.25 * x, 0);
        const thigh = add(`${side}UpperLeg`, hips, 0.09 * x, -0.05);
        const shin = add(`${side}LowerLeg`, thigh, 0, -0.42);
        const foot = add(`${side}Foot`, shin, 0, -0.4);
        add(`${side}Toes`, foot, 0, -0.06, 0.13);
    }
    const world = new THREE.Group();
    world.add(root);
    root.updateMatrixWorld(true);
    const pack = readFileSync(
        join(__dirname, "../../public/lobby/locomotion/core.0e2fa3a1be67.lcp")
    );
    const raw = decodeCC0LocomotionPack(
        pack.buffer.slice(pack.byteOffset, pack.byteOffset + pack.byteLength)
    ).clips as Record<string, any>;
    const restY = (
        THREE.AnimationClip.parse(raw.IDLE).tracks.find(
            (t) => t.name === "mixamorigHips.position"
        ) as THREE.KeyframeTrack
    ).values[1];
    const clipFor = (name: string) => {
        if (!raw[name]) return undefined;
        const clip = THREE.AnimationClip.parse(
            sanitizeLobbyAnimation(raw[name], name) as any
        );
        const tracks: THREE.KeyframeTrack[] = [];
        for (const track of clip.tracks) {
            const [source, property] = track.name.split(".");
            const bone = bones[(mixamoRigMap as any)[source]];
            if (!bone) continue;
            if (property === "quaternion")
                tracks.push(
                    new THREE.QuaternionKeyframeTrack(
                        `${bone.name}.quaternion`,
                        track.times as any,
                        track.values as any
                    )
                );
            else if (property === "position" && bone === hips)
                tracks.push(
                    new THREE.VectorKeyframeTrack(
                        `${bone.name}.position`,
                        track.times as any,
                        // the clip's own hips (bob and sway), at this size
                        Array.from(track.values, (v, i) =>
                            flatHips
                                ? i % 3 === 1
                                    ? 0.95 * k
                                    : 0
                                : (v * 0.95 * k) / restY
                        )
                    )
                );
        }
        return new THREE.AnimationClip(name, clip.duration, tracks);
    };
    const steps = createFootsteps(THREE, root, (n) => bones[n], clipFor);
    return { world, root, bones, steps, vel: new THREE.Vector2() };
}

const feetOf = (bones: Record<string, THREE.Object3D>) =>
    (["left", "right"] as const).map((s) =>
        bones[`${s}Foot`].getWorldPosition(new THREE.Vector3())
    );

function drive(
    a: ReturnType<typeof avatar>,
    seconds: number,
    velocity: { x: number; z: number },
    each?: (t: number) => void
) {
    const dt = 1 / 60;
    for (let i = 0; i < seconds * 60; i++) {
        // the lobby's own velocity model (stick deflection sets the speed)
        const goal = new THREE.Vector2(velocity.x, velocity.z);
        const top = goal.length() > 3.21 ? 5.4 : 3.2;
        const v = { vx: a.vel.x, vz: a.vel.y };
        advanceVelocity(v, goal.x / top, goal.y / top, top > 3.2, dt);
        a.vel.set(v.vx, v.vz);
        a.world.position.x += a.vel.x * dt;
        a.world.position.z += a.vel.y * dt;
        // the lobby turns the body towards the velocity at 12/s, and says
        // where the keys point relative to it
        const speed = a.vel.length();
        const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
        if (speed > 0.1)
            a.world.rotation.y +=
                wrap(Math.atan2(a.vel.x, a.vel.y) - a.world.rotation.y) *
                (1 - Math.exp(-12 * dt));
        a.world.updateMatrixWorld(true);
        const motion: LobbyMotionInput = {
            speed,
            stopping: !goal.length(),
            grounded: true,
            turnIntent: goal.length()
                ? wrap(Math.atan2(goal.x, goal.y) - a.world.rotation.y)
                : 0,
        };
        a.steps.restore();
        a.steps.update(dt, motion);
        a.root.updateMatrixWorld(true);
        each?.(i * dt);
    }
}

test("reads our clips and stands on two feet, apart, under the body", () => {
    const a = avatar();
    expect(a.steps).not.toBeNull();
    drive(a, 1, { x: 0, z: 0 });
    const [l, r] = feetOf(a.bones);
    expect(l.y).toBeLessThan(0.2);
    expect(l.x).toBeGreaterThan(r.x + 0.1);
    expect(Math.abs(l.z - r.z)).toBeLessThan(0.2);
});

test("walks, runs and stops with planted feet that never slide or cross", () => {
    const a = avatar();
    drive(a, 0.5, { x: 0, z: 0 });
    let slide = 0,
        crossed = 0,
        steps = 0;
    let lastPrints = a.steps.feet();
    const check = () => {
        const now = feetOf(a.bones);
        const prints = a.steps.feet();
        for (const s of ["left", "right"] as const) {
            const p = prints[s],
                q = lastPrints[s];
            // a planted foot that stayed planted: how far it moved
            if (p.planted && q.planted)
                slide += Math.hypot(p.x - q.x, p.z - q.z);
            if (!p.planted && q.planted) steps++;
        }
        lastPrints = prints;
        // facing +z, the left foot stays on +x
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(
            a.world.quaternion
        );
        if (now[0].clone().sub(now[1]).dot(side) < 0.02) crossed++;
    };
    drive(a, 2, { x: 0, z: 1.6 }, check);
    drive(a, 2, { x: 0, z: 3.2 }, check);
    drive(a, 1.5, { x: 0, z: 0 }, check);
    expect(crossed).toBe(0);
    // planted feet never move (no turns here, so no ball pivots)
    expect(slide).toBeLessThan(1e-6);
    // about 1.6-2 steps a second walking, ~3.5 running, a couple to stop
    expect(steps).toBeGreaterThan(10);
    expect(steps).toBeLessThan(30);
    const [l, r] = feetOf(a.bones);
    // stopped under the body, feet together
    expect(Math.abs((l.z + r.z) / 2 - a.world.position.z)).toBeLessThan(0.3);
    for (const b of Object.values(a.bones))
        expect(Number.isFinite(b.quaternion.w)).toBe(true);
});

// A swinging foot passing the planted one stays on its own side, in the
// planted foot's frame (it arcs round, never through the leg), and no foot
// turns far from the pelvis (the knee points where the foot points).
function legWatch(a: ReturnType<typeof avatar>, k = 1) {
    const out = {
        crossed: 0,
        twist: 0,
        longest: 0,
        skim: 0,
        apart: 1,
        reach: 0,
    };
    const prevAnkle: Record<string, THREE.Vector3 | null> = {
        left: null,
        right: null,
    };
    let last = a.steps.feet();
    const lifted: Record<string, { x: number; z: number } | null> = {
        left: null,
        right: null,
    };
    const at = (n: string) => a.bones[n].getWorldPosition(new THREE.Vector3());
    const yawOf = (q: THREE.Quaternion) => {
        const v = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
        return Math.atan2(v.x, v.z);
    };
    // each foot's toe-out while standing: "beside" is judged in the frame
    // the foot faces, not the way its toes point
    const toeOut: Record<string, number> = {};
    for (const s of ["left", "right"])
        toeOut[s] =
            yawOf(
                a.bones[`${s}Foot`].getWorldQuaternion(new THREE.Quaternion())
            ) - yawOf(a.bones.hips.getWorldQuaternion(new THREE.Quaternion()));
    const check = () => {
        const prints = a.steps.feet();
        for (const [swing, stand, sign] of [
            ["left", "right", 1],
            ["right", "left", -1],
        ] as const) {
            // steps begun near standing (a running step is long)
            if (last[swing].planted && !prints[swing].planted)
                lifted[swing] = a.vel.length() < 1 ? { ...last[swing] } : null;
            if (
                !last[swing].planted &&
                prints[swing].planted &&
                lifted[swing]
            ) {
                // how far it lands from the other foot
                const o = prints[stand];
                out.longest = Math.max(
                    out.longest,
                    Math.hypot(prints[swing].x - o.x, prints[swing].z - o.z)
                );
            }
            if (prints[swing].planted || !prints[stand].planted) continue;
            const yaw =
                yawOf(
                    a.bones[`${stand}Foot`].getWorldQuaternion(
                        new THREE.Quaternion()
                    )
                ) - toeOut[stand];
            const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            const leftOf = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
            const rel = at(`${swing}Foot`)
                .sub(at(`${stand}Foot`))
                .setY(0);
            const beside = Math.abs(rel.dot(f)) < 0.25;
            if (beside && rel.dot(leftOf) * sign < 0.02) out.crossed++;
        }
        last = prints;
        // and the feet stay on their own sides of the pelvis, in the air too
        // (left minus right along the hip axis)
        // (level: a leaning pelvis would mix in the feet's heights)
        const hipAxis = new THREE.Vector3(1, 0, 0)
            .applyQuaternion(
                a.bones.hips.getWorldQuaternion(new THREE.Quaternion())
            )
            .setY(0)
            .normalize();
        const apNow = at("leftFoot").sub(at("rightFoot")).dot(hipAxis);
        out.apart = Math.min(out.apart, apNow);
        // a swinging foot rushing along the ground (it should lift)
        for (const sd of ["left", "right"] as const) {
            const p = at(`${sd}Foot`);
            const q = prevAnkle[sd];
            prevAnkle[sd] = p;
            if (prints[sd].planted) {
                const h = at(`${sd}UpperLeg`);
                out.reach = Math.max(
                    out.reach,
                    Math.hypot(p.x - h.x, p.z - h.z) / (0.82 * k)
                );
            }
            if (prints[sd].planted || !q) continue;
            const v = Math.hypot(p.x - q.x, p.z - q.z) * 60;
            if (v > 6 && p.y < 0.08 * k + 0.02) out.skim++;
        }
        const hips = yawOf(
            a.bones.hips.getWorldQuaternion(new THREE.Quaternion())
        );
        for (const s of ["left", "right"]) {
            const d =
                yawOf(
                    a.bones[`${s}Foot`].getWorldQuaternion(
                        new THREE.Quaternion()
                    )
                ) -
                toeOut[s] -
                hips;
            out.twist = Math.max(
                out.twist,
                Math.abs(Math.atan2(Math.sin(d), Math.cos(d)))
            );
        }
    };
    return { out, check };
}

test.each([
    ["walking", 1.6],
    ["running", 3.2],
])(
    "turning round while %s never winds the legs round each other",
    (_, speed) => {
        const a = avatar();
        drive(a, 0.5, { x: 0, z: 0 });
        const { out, check } = legWatch(a);
        drive(a, 1.5, { x: 0, z: speed }, check);
        drive(a, 2.5, { x: 0, z: -speed }, check);
        drive(a, 1.5, { x: 0, z: 0 }, check);
        expect(out.crossed).toBe(0);
        expect(out.twist).toBeLessThan(1.05);
        const [l, r] = feetOf(a.bones);
        // ends facing the new way (-z): the left foot on -x
        expect(l.x).toBeLessThan(r.x);
    }
);

// W and A in turn at the lobby's run speed (forward is +z, left is +x):
// taps with gaps, taps with none, and holds.
test.each([
    ["slow taps", 1.2, 0.3],
    ["quick taps", 0.25, 0.15],
    ["a chain", 0, 0.35],
    ["a slower chain", 0, 0.5],
    ["holds", 0.5, 1.0],
])("W and A in turn (%s) step cleanly, without lunges", (_, gap, len) => {
    const a = avatar();
    drive(a, 0.5, { x: 0, z: 0 });
    const { out, check } = legWatch(a);
    for (let i = 0; i < 8; i++) {
        drive(a, len, i % 2 ? { x: 3.2, z: 0 } : { x: 0, z: 3.2 }, check);
        if (gap) drive(a, gap, { x: 0, z: 0 }, check);
    }
    drive(a, 1.6, { x: 0, z: 0 }, check);

    expect(out.crossed).toBe(0);
    // the body leads the feet by a bounded amount: no thigh wound round
    expect(out.twist).toBeLessThan(0.8);
    // a step from standing lands near the other foot, never a lunge
    expect(out.longest).toBeLessThan(0.75);
    // and no foot in the air passes to the other side of the pelvis
    expect(out.apart).toBeGreaterThan(0);
    for (const b of Object.values(a.bones))
        expect(Number.isFinite(b.quaternion.w)).toBe(true);
});

// A short avatar (legs 0.66 m, like the lobby's default at 1.45 m): hard
// starts and reversals at speed. The hips never sink into a sit.
test.each([
    [
        "sprint from standing",
        [
            [0.5, 0],
            [2, 5.4],
            [1.5, 0],
        ],
    ],
    [
        "reverse at a run",
        [
            [1.5, 3.2],
            [2, -3.2],
            [1.5, 0],
        ],
    ],
    [
        "sprint, then back",
        [
            [1.5, 5.4],
            [2, -3.2],
            [1.5, 0],
        ],
    ],
    [
        "run, stop, run",
        [
            [1, 3.2],
            [0.2, 0],
            [1, 3.2],
            [1.5, 0],
        ],
    ],
] as const)("a short avatar: %s keeps its hips up", (_, legs) => {
    const k = 0.8;
    const a = avatar(k);
    drive(a, 0.5, { x: 0, z: 0 });
    const { out, check } = legWatch(a);
    let lowest = Infinity;
    for (const [t, z] of legs)
        drive(a, t, { x: 0, z }, () => {
            check();
            lowest = Math.min(
                lowest,
                a.bones.hips.getWorldPosition(new THREE.Vector3()).y
            );
        });
    expect(lowest).toBeGreaterThan(0.95 * k * 0.8);
    expect(out.crossed).toBe(0);
    for (const b of Object.values(a.bones))
        expect(Number.isFinite(b.quaternion.w)).toBe(true);
});

test("a short avatar sprinting lifts its feet", () => {
    const k = 0.8;
    const a = avatar(k);
    drive(a, 0.5, { x: 0, z: 0 });
    const { out, check } = legWatch(a, k);
    // every sprint step is a real step, not a foot slid along in a frame
    let shortest = Infinity;
    drive(a, 4, { x: 0, z: 5.4 }, () => {
        check();
        for (const sd of ["left", "right"]) {
            const sw = a.steps.debug().feet[sd].swing;
            if (sw) shortest = Math.min(shortest, sw.T);
        }
    });
    expect(shortest).toBeGreaterThan(0.12);
    expect(out.skim).toBeLessThan(10);
    // planted feet stay within reach (the clip's own sprint: under 0.46 leg)
    expect(out.reach).toBeLessThan(0.5);
});

// Sprinting while the camera turns: the feet stay near one line with full
// strides, as in a straight sprint, not side by side and short (ski legs).
test("sprinting round a curve keeps a running stance", () => {
    const k = 0.91;
    const stance = (rate: number) => {
        const a = avatar(k);
        drive(a, 0.5, { x: 0, z: 0 });
        const side: number[] = [],
            fwd: number[] = [];
        let h = 0;
        for (let f = 0; f < 240; f++) {
            h += rate / 60;
            drive(
                a,
                1 / 60,
                { x: Math.sin(h) * 5.4, z: Math.cos(h) * 5.4 },
                () => {
                    if (f < 90) return;
                    const hq = a.bones.hips.getWorldQuaternion(
                        new THREE.Quaternion()
                    );
                    const across = new THREE.Vector3(1, 0, 0)
                        .applyQuaternion(hq)
                        .setY(0)
                        .normalize();
                    const ahead = new THREE.Vector3(0, 0, 1)
                        .applyQuaternion(hq)
                        .setY(0)
                        .normalize();
                    const d = a.bones.leftFoot
                        .getWorldPosition(new THREE.Vector3())
                        .sub(
                            a.bones.rightFoot.getWorldPosition(
                                new THREE.Vector3()
                            )
                        );
                    side.push(Math.abs(d.dot(across)));
                    fwd.push(Math.abs(d.dot(ahead)));
                }
            );
        }
        const at = (x: number[], q: number) =>
            [...x].sort((m, n) => m - n)[Math.floor(x.length * q)];
        return { side: at(side, 0.5), wide: at(side, 0.95), fwd: at(fwd, 0.5) };
    };
    const straight = stance(0);
    for (const rate of [1.8, -1.8]) {
        const turn = stance(rate);
        expect(turn.side).toBeLessThan(straight.side * 1.4);
        expect(turn.fwd).toBeGreaterThan(straight.fwd * 0.8);
        // and no swinging foot kicks out (it follows the curve, not the
        // straight line between its prints)
        expect(turn.wide).toBeLessThan(straight.wide * 1.5);
    }
});

// Turning round at speed: the lobby (and a space) turns the travel round in
// a few frames, faster than feet can step. No foot may be left stretched
// out from its hip (the clip alone leaves one for under 0.1 s).
test.each([
    ["a jog into a jog", 3.2, 3.2, 0],
    ["a jog into a run", 3.2, 5.4, 0],
    ["a run into a run", 5.4, 5.4, 0],
    ["a camera flick at a run", 5.4, 5.4, 6],
])(
    "turning round from %s keeps both legs under the body",
    (_, from, to, flick) => {
        for (const k of [1, 0.91]) {
            const a = avatar(k);
            drive(a, 0.5, { x: 0, z: 0 });
            drive(a, 1.5, { x: 0, z: from });
            const { out, check } = legWatch(a, k);
            const far = { left: 0, right: 0 };
            let longest = 0;
            const each = () => {
                check();
                for (const s of ["left", "right"] as const) {
                    const d =
                        a.bones[`${s}Foot`]
                            .getWorldPosition(new THREE.Vector3())
                            .sub(
                                a.bones[`${s}UpperLeg`].getWorldPosition(
                                    new THREE.Vector3()
                                )
                            )
                            .setY(0)
                            .length() /
                        (0.82 * k);
                    far[s] = d > 0.6 ? far[s] + 1 : 0;
                    longest = Math.max(longest, far[s]);
                }
            };
            for (let i = 0; i < flick; i++) {
                const h = (Math.PI * (i + 1)) / flick;
                drive(
                    a,
                    1 / 60,
                    { x: Math.sin(h) * to, z: Math.cos(h) * to },
                    each
                );
            }
            drive(a, 2, { x: 0, z: -to }, each);
            expect(out.crossed).toBe(0);
            expect(longest / 60).toBeLessThan(0.12);
        }
    }
);

// Some avatars' walks never come quite flat (here: hips held still, so the
// standing foot rises at both ends of its stance). The walk must still read
// as a walk, not a swing of nearly the whole cycle (every step in slow
// motion, the feet trailing far behind).
test.each([
    ["hips that move", false],
    ["hips held still", true],
])("reads a walk's swing with %s", (_, flat) => {
    const a = avatar(1, flat);
    const walk = a.steps.debug().GAITS.WALK;
    for (const s of ["left", "right"]) {
        expect(walk.feet[s].dur / walk.T).toBeGreaterThan(0.3);
        expect(walk.feet[s].dur / walk.T).toBeLessThan(0.65);
    }
});

test("after a gap with no updates it stands where the body is", () => {
    const a = avatar();
    drive(a, 1, { x: 0, z: 2 });
    // hidden while it slid along a wall: no updates
    a.world.position.x += 1;
    a.world.updateMatrixWorld(true);
    a.steps.reset();
    drive(a, 2 / 60, { x: 0, z: 0 });
    const body = a.world.position;
    for (const foot of feetOf(a.bones))
        expect(Math.hypot(foot.x - body.x, foot.z - body.z)).toBeLessThan(0.2);
});
