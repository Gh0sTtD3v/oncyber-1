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

test("standing still before a step, one foot steps up onto it and the other stays", () => {
    // A step 0.17 m up starting 0.15 m ahead of the feet (+z is forward).
    const r = rig((_x, z) => (z > 0.15 ? 0.17 : 0));
    const before = {
        left: at(r.bones.leftFoot),
        right: at(r.bones.rightFoot),
    };
    r.settle(60);
    const left = at(r.bones.leftFoot),
        right = at(r.bones.rightFoot);
    // With no walk before it, the left foot leads.
    expect(left.y - before.left.y).toBeCloseTo(0.17, 2);
    expect(left.z).toBeGreaterThan(0.15);
    expect(right.distanceTo(before.right)).toBeLessThan(0.01);
    // Walking again hands the foot back to the clip (its toe is over
    // the step, so it stays up for the next stride).
    for (let i = 0; i < 30; i++) {
        r.controller.restore();
        r.controller.update(1 / 60, { ...still, speed: 1 });
    }
    r.root.updateMatrixWorld(true);
    expect(Math.abs(at(r.bones.leftFoot).z - before.left.z)).toBeLessThan(0.02);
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
