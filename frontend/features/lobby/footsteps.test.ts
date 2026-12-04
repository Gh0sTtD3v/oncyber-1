import * as THREE from "three";
import { readFileSync } from "fs";
import { join } from "path";
import mixamoRigMap from "@components/_3DExhibit-v2/three/factory/player/instanceavatarvrm/baker/rigmap";
import { decodeCC0LocomotionPack } from "./cc0LocomotionPack";
import { createFootsteps } from "./footsteps";
import type { LobbyMotionInput } from "./locomotion";

// A normalized humanoid (identity rest, facing +z like a VRM 1 model) with
// the lobby's own clips on it, as the avatar adapter retargets them.
function avatar() {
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
        bone.position.set(x, y, z);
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
    const clipFor = (name: string) => {
        if (!raw[name]) return undefined;
        const clip = THREE.AnimationClip.parse(raw[name]);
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
                        Array.from(track.values, (v, i) =>
                            i % 3 === 1 ? 0.95 : 0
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
        // the lobby's velocity: eased at 12/s, at most 6.4 m/s^2 faster;
        // released, it eases out at 28/s
        const goal = new THREE.Vector2(velocity.x, velocity.z);
        const before = a.vel.length();
        a.vel.lerp(goal, 1 - Math.exp(-(goal.length() ? 12 : 28) * dt));
        if (a.vel.length() > before + 6.4 * dt)
            a.vel.setLength(before + 6.4 * dt);
        if (!goal.length() && a.vel.length() < 0.004) a.vel.set(0, 0);
        a.world.position.x += a.vel.x * dt;
        a.world.position.z += a.vel.y * dt;
        const speed = a.vel.length();
        if (speed > 0.1) a.world.rotation.y = Math.atan2(a.vel.x, a.vel.y);
        a.world.updateMatrixWorld(true);
        const motion: LobbyMotionInput = {
            speed,
            stopping: !goal.length(),
            grounded: true,
            turnIntent: 0,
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

test.each([
    ["walking", 1.6],
    ["running", 3.2],
])(
    "turning round while %s never winds the legs round each other",
    (_, speed) => {
        const a = avatar();
        drive(a, 0.5, { x: 0, z: 0 });
        let crossed = 0;
        let twist = 0;
        const check = () => {
            // a swinging foot passing the planted one stays on its own side, in
            // the planted foot's frame (it arcs round, never through the leg)
            const prints = a.steps.feet();
            const at = (n: string) =>
                a.bones[n].getWorldPosition(new THREE.Vector3());
            for (const [swing, stand, sign] of [
                ["left", "right", 1],
                ["right", "left", -1],
            ] as const) {
                if (prints[swing].planted || !prints[stand].planted) continue;
                const q = a.bones[`${stand}Foot`].getWorldQuaternion(
                    new THREE.Quaternion()
                );
                const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0);
                const yaw = Math.atan2(f.x, f.z);
                const leftOf = new THREE.Vector3(
                    Math.cos(yaw),
                    0,
                    -Math.sin(yaw)
                );
                const rel = at(`${swing}Foot`)
                    .sub(at(`${stand}Foot`))
                    .setY(0);
                const beside = Math.abs(rel.dot(f.normalize())) < 0.25;
                if (beside && rel.dot(leftOf) * sign < 0.02) crossed++;
            }
            // and no leg turns far from the pelvis (the knee points where the
            // foot points)
            const hips = a.bones.hips.getWorldQuaternion(
                new THREE.Quaternion()
            );
            for (const s of ["left", "right"]) {
                const thigh = a.bones[`${s}Foot`].getWorldQuaternion(
                    new THREE.Quaternion()
                );
                const fwd = (q: THREE.Quaternion) => {
                    const v = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
                    return Math.atan2(v.x, v.z);
                };
                const t = Math.abs(
                    Math.atan2(
                        Math.sin(fwd(thigh) - fwd(hips)),
                        Math.cos(fwd(thigh) - fwd(hips))
                    )
                );
                twist = Math.max(twist, t);
            }
        };
        drive(a, 1.5, { x: 0, z: speed }, check);
        drive(a, 2.5, { x: 0, z: -speed }, check);
        drive(a, 1.5, { x: 0, z: 0 }, check);
        expect(crossed).toBe(0);
        expect(twist).toBeLessThan(1.05);
        const [l, r] = feetOf(a.bones);
        // ends facing the new way (-z): the left foot on -x
        expect(l.x).toBeLessThan(r.x);
    }
);
