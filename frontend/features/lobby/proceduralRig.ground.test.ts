import * as THREE from "three";
import { createProceduralRig, type GroundProbe } from "./proceduralRig";

const still = { speed: 0, grounded: true, quality: "full" as const };

function rig(ground: GroundProbe | null) {
    const root = new THREE.Group();
    const bones: Record<string, THREE.Bone> = {};
    function add(
        name: string,
        parent: THREE.Object3D,
        x: number,
        y: number,
        z = 0
    ) {
        const bone = new THREE.Bone();
        bone.name = name;
        bone.position.set(x, y, z);
        parent.add(bone);
        return (bones[name] = bone);
    }
    const hips = add("hips", root, 0, 0.95);
    add("chest", hips, 0, 0.3);
    for (const [side, x] of [
        ["left", -0.12],
        ["right", 0.12],
    ] as const) {
        const upper = add(`${side}UpperLeg`, hips, x, 0);
        const lower = add(`${side}LowerLeg`, upper, 0, -0.43, -0.08);
        const foot = add(`${side}Foot`, lower, 0, -0.42, 0.08);
        add(`${side}Toes`, foot, 0, -0.05, 0.12);
    }
    root.updateMatrixWorld(true);
    const controller = createProceduralRig(
        THREE,
        root,
        (name) => bones[name],
        {},
        { ground }
    );
    const settle = (frames = 90) => {
        for (let i = 0; i < frames; i++) {
            controller.restore();
            controller.update(1 / 60, still);
        }
        root.updateMatrixWorld(true);
    };
    return { root, bones, controller, settle };
}
const at = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());
const lengths = (bones: Record<string, THREE.Bone>, side: string) => [
    at(bones[`${side}UpperLeg`]).distanceTo(at(bones[`${side}LowerLeg`])),
    at(bones[`${side}LowerLeg`]).distanceTo(at(bones[`${side}Foot`])),
];

test("with a flat ground at the root, feet stay where the flat-floor rig puts them", () => {
    const flat = rig(null);
    const probed = rig(() => 0);
    flat.settle();
    probed.settle();
    for (const side of ["left", "right"])
        expect(
            at(probed.bones[`${side}Foot`]).distanceTo(
                at(flat.bones[`${side}Foot`])
            )
        ).toBeLessThan(0.002);
});

test("a foot over a higher step stands on it, the other stays, bones keep their length", () => {
    const r = rig((x) => (x < 0 ? 0.15 : 0));
    const before = {
        left: at(r.bones.leftFoot).y,
        right: at(r.bones.rightFoot).y,
    };
    const rest = lengths(r.bones, "left");
    r.settle();
    expect(at(r.bones.leftFoot).y - before.left).toBeCloseTo(0.15, 2);
    expect(Math.abs(at(r.bones.rightFoot).y - before.right)).toBeLessThan(
        0.005
    );
    const now = lengths(r.bones, "left");
    expect(now[0]).toBeCloseTo(rest[0], 5);
    expect(now[1]).toBeCloseTo(rest[1], 5);
});

test("a foot over a lower step reaches it: the hips lower, the other foot stays planted", () => {
    const r = rig((x) => (x < 0 ? -0.18 : 0));
    const before = {
        left: at(r.bones.leftFoot).y,
        right: at(r.bones.rightFoot).y,
        hips: at(r.bones.hips).y,
    };
    r.settle();
    expect(at(r.bones.leftFoot).y - before.left).toBeCloseTo(-0.18, 2);
    expect(Math.abs(at(r.bones.rightFoot).y - before.right)).toBeLessThan(
        0.005
    );
    expect(at(r.bones.hips).y).toBeLessThan(before.hips - 0.05);
});

test("restore puts the hips back where the clip had them", () => {
    const r = rig((x) => (x < 0 ? -0.18 : 0));
    const authored = r.bones.hips.position.clone();
    r.settle();
    expect(r.bones.hips.position.y).toBeLessThan(authored.y);
    r.controller.restore();
    expect(r.bones.hips.position.distanceTo(authored)).toBeLessThan(1e-9);
});

test("a sole tilts to a slope and stays flat on level ground", () => {
    const slope = 0.25; // about 14 degrees, rising toward +z
    const r = rig((_x, z) => z * slope);
    r.settle();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
        r.bones.leftFoot.getWorldQuaternion(new THREE.Quaternion())
    );
    const normal = new THREE.Vector3(0, 1, -slope).normalize();
    expect(up.angleTo(normal)).toBeLessThan(0.05);
});

test("ground too far away, or none, falls back to the flat floor", () => {
    const flat = rig(null);
    const far = rig(() => -5);
    const none = rig(() => null);
    flat.settle();
    far.settle();
    none.settle();
    expect(
        at(far.bones.leftFoot).distanceTo(at(flat.bones.leftFoot))
    ).toBeLessThan(0.002);
    expect(
        at(none.bones.leftFoot).distanceTo(at(flat.bones.leftFoot))
    ).toBeLessThan(0.002);
});

test("setGround(null) returns to the flat floor", () => {
    const r = rig((x) => (x < 0 ? 0.15 : 0));
    const base = at(r.bones.leftFoot).y;
    r.settle();
    r.controller.setGround(null);
    r.settle();
    expect(Math.abs(at(r.bones.leftFoot).y - base)).toBeLessThan(0.005);
});

test("the foot that was ahead when the walk stopped stays ahead, on its step", () => {
    // A step 0.17 m up from z = 0.05 (+z is forward).
    const r = rig((_x, z) => (z > 0.05 ? 0.17 : 0));
    const stagger = (left: number) => {
        r.bones.leftUpperLeg.position.z = left;
        r.bones.rightUpperLeg.position.z = -left;
        r.root.updateMatrixWorld(true);
    };
    // Walking with the right foot ahead...
    stagger(-0.15);
    for (let i = 0; i < 20; i++) {
        r.controller.restore();
        r.controller.update(1 / 60, { ...still, speed: 1 });
    }
    // ...then an idle that stands with the left foot ahead.
    stagger(0.15);
    r.settle(60);
    const left = at(r.bones.leftFoot),
        right = at(r.bones.rightFoot);
    expect(right.z).toBeGreaterThan(0.1);
    expect(left.z).toBeLessThan(-0.1);
    // Each on its own ground: the right up on the step.
    expect(right.y).toBeCloseTo(0.1 + 0.17, 2);
    expect(left.y).toBeCloseTo(0.1, 2);
});

test("on flat ground, standing still keeps both feet where the clip has them", () => {
    const flat = rig(null);
    const probed = rig(() => 0);
    flat.settle(60);
    probed.settle(60);
    expect(
        at(probed.bones.leftFoot).distanceTo(at(flat.bones.leftFoot))
    ).toBeLessThan(0.002);
});

test("standing still across a riser, the foot moves to sit on one tread", () => {
    // Even feet at z = 0 (toes reach about 0.2 m ahead).
    for (const [riser, onto] of [
        [0.15, false],
        [0.04, true],
    ] as const) {
        const r = rig((_x, z) => (z > riser ? 0.17 : 0));
        r.settle(90);
        for (const side of ["left", "right"]) {
            const foot = at(r.bones[`${side}Foot`]);
            if (onto) {
                expect(foot.z).toBeGreaterThan(riser);
                expect(foot.y).toBeCloseTo(0.27, 2);
            } else {
                expect(foot.z).toBeLessThan(riser - 0.18);
                expect(foot.y).toBeCloseTo(0.1, 2);
            }
        }
    }
});

test("standing still, the feet stand on steps next to each other, not two apart", () => {
    // Steps 0.17 m high and 0.25 m deep, rising toward +z.
    const r = rig((_x, z) => (z > 0.1 ? 0.34 : z > -0.15 ? 0.17 : 0));
    r.bones.leftUpperLeg.position.z = 0.2;
    r.bones.rightUpperLeg.position.z = -0.2;
    r.root.position.y = 0.17;
    r.root.updateMatrixWorld(true);
    r.settle(120);
    const left = at(r.bones.leftFoot),
        right = at(r.bones.rightFoot);
    expect(left.y).toBeCloseTo(0.44, 2);
    expect(right.y).toBeCloseTo(0.27, 2);
});

test("an idle's sway doesn't flip a still foot between two treads", () => {
    // A riser right where the choice between onto it and back off it lies.
    const r = rig((_x, z) => (z > 0.105 ? 0.17 : 0));
    const zs: number[] = [];
    for (let i = 0; i < 240; i++) {
        const sway = Math.sin(i / 9) * 0.03;
        r.bones.leftUpperLeg.position.z = r.bones.rightUpperLeg.position.z =
            sway;
        r.root.updateMatrixWorld(true);
        r.controller.restore();
        r.controller.update(1 / 60, still);
        r.root.updateMatrixWorld(true);
        if (i >= 120) zs.push(at(r.bones.leftFoot).z - sway);
    }
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.02);
});

test("a foot planted mid-walk with its toe on the next step comes down onto its tread", () => {
    const r = rig((_x, z) => (z > 0.15 ? 0.17 : 0));
    for (let i = 0; i < 30; i++) {
        r.controller.restore();
        r.controller.update(1 / 60, { ...still, speed: 0.5 });
    }
    r.settle(120);
    for (const side of ["left", "right"])
        expect(at(r.bones[`${side}Foot`]).y).toBeCloseTo(0.1, 2);
});

test("once the idle's front foot is known, the swap rides the stop step instead of following it", () => {
    const r = rig(() => 0);
    const stagger = (left: number) => {
        r.bones.leftUpperLeg.position.z = left;
        r.bones.rightUpperLeg.position.z = -left;
        r.root.updateMatrixWorld(true);
    };
    const frames = (n: number, motion: object) => {
        for (let i = 0; i < n; i++) {
            r.controller.restore();
            r.controller.update(1 / 60, { ...still, ...motion });
        }
        r.root.updateMatrixWorld(true);
    };
    // The idle stands left foot ahead.
    stagger(0.15);
    frames(90, {});
    // Walking with the right foot ahead, then the input lets go: still
    // moving, the clip already easing toward its idle stance.
    stagger(-0.15);
    frames(20, { speed: 1 });
    stagger(0.1);
    frames(12, { speed: 0.6, stopping: true });
    // The right foot is already on its way to the front.
    expect(at(r.bones.rightFoot).z).toBeGreaterThan(-0.05);
});

test("walking, a foot coming down across a riser is steered onto one tread", () => {
    const r = rig((_x, z) => (z > 0.15 ? 0.17 : 0));
    // Swing the left foot down from 0.2 m up while walking.
    for (let i = 0; i <= 30; i++) {
        r.bones.leftUpperLeg.position.y = Math.max(0, 0.2 - i * 0.01);
        r.root.updateMatrixWorld(true);
        r.controller.restore();
        r.controller.update(1 / 60, { ...still, speed: 1 });
    }
    r.root.updateMatrixWorld(true);
    const left = at(r.bones.leftFoot);
    // Back off the riser: the toe clears it, the heel on the lower tread.
    expect(left.z).toBeLessThan(-0.04);
    expect(left.y).toBeCloseTo(0.1, 1);
});
