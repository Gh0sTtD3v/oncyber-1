import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import {
    bodyCapsules,
    clearance,
    heldSegment,
    segmentDistance,
} from "../src/clearance.ts";

const v = (x, y, z) => new THREE.Vector3(x, y, z);

test("segment distance: crossing, parallel, and end to end", () => {
    assert.ok(
        segmentDistance(v(-1, 0, 0), v(1, 0, 0), v(0, -1, 1), v(0, 1, 1)) - 1 <
            1e-9
    );
    assert.ok(
        Math.abs(
            segmentDistance(
                v(0, 0, 0),
                v(1, 0, 0),
                v(0, 0.5, 0),
                v(1, 0.5, 0)
            ) - 0.5
        ) < 1e-9
    );
    assert.ok(
        Math.abs(
            segmentDistance(v(0, 0, 0), v(1, 0, 0), v(2, 0, 0), v(3, 0, 0)) - 1
        ) < 1e-9
    );
    assert.ok(
        segmentDistance(v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)) < 1e-9
    );
});

// A standing body, facing +z.
function body() {
    const root = new THREE.Group();
    const bones = {};
    const add = (name, parent, x, y, z = 0) => {
        const b = new THREE.Bone();
        b.position.set(x, y, z);
        parent.add(b);
        return (bones[name] = b);
    };
    const hips = add("hips", root, 0, 1);
    const chest = add("upperChest", hips, 0, 0.45);
    const neck = add("neck", chest, 0, 0.12);
    add("head", neck, 0, 0.08);
    for (const [side, s] of [
        ["left", 1],
        ["right", -1],
    ]) {
        const leg = add(`${side}UpperLeg`, hips, s * 0.1, -0.05);
        const knee = add(`${side}LowerLeg`, leg, 0, -0.45);
        add(`${side}Foot`, knee, 0, -0.42);
        const arm = add(`${side}UpperArm`, chest, s * 0.18, 0.05);
        add(`${side}LowerArm`, arm, s * 0.28, 0);
    }
    root.updateMatrixWorld(true);
    return bodyCapsules((n) => bones[n] ?? null);
}

test("a racket through the head is inside it; held out in front it is clear", () => {
    const capsules = body();
    const through = clearance(
        v(-0.4, 1.72, 0),
        v(0.4, 1.72, 0),
        0.02,
        capsules
    );
    assert.equal(through.part, "head");
    assert.ok(through.gap < -0.05, `gap ${through.gap}`);
    const out = clearance(v(-0.2, 1.3, 0.5), v(-0.2, 1.9, 0.5), 0.02, capsules);
    assert.ok(out.gap > 0.2, `gap ${out.gap} at ${out.part}`);
    const thigh = clearance(
        v(0.1, 0.6, -0.3),
        v(0.1, 0.6, 0.3),
        0.02,
        capsules
    );
    assert.equal(thigh.part, "left thigh");
    assert.ok(thigh.gap < 0);
});

test("a held object's length is read along its own +y, from past the hand to its tip", () => {
    const racket = new THREE.Group();
    const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.24),
        new THREE.MeshBasicMaterial()
    );
    handle.position.y = 0.04;
    const head = new THREE.Mesh(
        new THREE.TorusGeometry(0.13, 0.012),
        new THREE.MeshBasicMaterial()
    );
    head.position.y = 0.42;
    racket.add(handle, head);
    racket.position.set(1, 2, 3);
    racket.rotation.z = Math.PI / 2;
    const [a, b] = heldSegment(racket);
    // Turned a quarter about z: +y now points along -x.
    assert.ok(a.distanceTo(v(1 - 0.12, 2, 3)) < 1e-6, a.toArray());
    assert.ok(b.distanceTo(v(1 - 0.562, 2, 3)) < 1e-3, b.toArray());
});
