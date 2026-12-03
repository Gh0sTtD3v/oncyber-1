import assert from "node:assert/strict";
import test from "node:test";
import * as T from "three";
import { createAvatar } from "./avatar.js";
import { createGestures } from "./characters-gesture.js";

const DT = 1 / 120;
const FLOOR_ANKLE = 0.081 * 1.11;
const world = (node) => node.getWorldPosition(new T.Vector3());
const ankleTarget = (knee) => knee.localToWorld(new T.Vector3(0, -0.181, 0));
const distanceXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("all six toy rigs bind to one draw and both legs end at their shoes", () => {
    const names = new Set();
    for (let index = 0; index < 6; index++) {
        const avatar = createAvatar(T, undefined, index);
        names.add(avatar.root.name);
        const mesh = avatar.root.children[0];
        assert.equal(avatar.root.children.length, 1);
        assert.ok(mesh.isSkinnedMesh && mesh.skeleton.bones.length === 18);
        const shoes = [-1, 1].map((s) => mesh.getObjectByName("boot" + s));
        const knees = [-1, 1].map((s) => mesh.getObjectByName("knee" + s));
        for (const action of [
            "walk",
            "jump",
            "dash",
            "stumble",
            "catch",
            "celebrate",
            "strike",
        ]) {
            for (let frame = 0; frame < 48; frame++) {
                avatar.update(
                    {
                        vx: 2.3,
                        vz: 5.8,
                        facing: -0.4,
                        y: action === "jump" ? 0.9 : 0,
                        action,
                        actionTime: Math.max(0, 0.36 - frame * DT),
                    },
                    DT,
                    frame * DT
                );
                avatar.root.updateMatrixWorld(true);
                for (let i = 0; i < shoes.length; i++) {
                    const separation = world(shoes[i]).distanceTo(
                        ankleTarget(knees[i])
                    );
                    assert.ok(
                        separation < 0.0001,
                        avatar.root.name + " disconnected during " + action
                    );
                }
            }
        }
        avatar.dispose();
    }
    assert.equal(names.size, 6);
});

test("stance stays locked in world space from a slow walk to a sprint, including strafing", () => {
    for (const speed of [1, 2.5, 5, 8.4]) {
        const avatar = createAvatar(T, undefined, 0);
        const boots = [-1, 1].map((s) =>
            avatar.root.getObjectByName("boot" + s)
        );
        const last = [];
        let contacts = 0;
        for (let frame = 0; frame < 360; frame++) {
            const yaw = 0.32;
            avatar.root.position.z = speed * frame * DT;
            avatar.root.rotation.y = yaw;
            avatar.update(
                { vx: 0, vz: speed, facing: yaw, action: "walk" },
                DT,
                frame * DT
            );
            avatar.root.updateMatrixWorld(true);
            for (let i = 0; i < boots.length; i++) {
                const p = world(boots[i]),
                    prev = last[i];
                if (
                    frame > 30 &&
                    Math.abs(p.y - FLOOR_ANKLE) < 0.00001 &&
                    Math.abs(prev.y - FLOOR_ANKLE) < 0.00001
                ) {
                    contacts++;
                    assert.ok(
                        distanceXZ(p, prev) / DT < 0.01,
                        "planted foot slides at " + speed + " m/s"
                    );
                }
                last[i] = p;
            }
        }
        assert.ok(
            contacts > 50,
            "missing ground contacts at " + speed + " m/s"
        );
        avatar.dispose();
    }
});

test("the repeated strike reaches forward twice and its mallet clears the facial volume throughout", () => {
    const crew = [0, 1, 2, 3, 4, 5];
    for (const index of crew) {
        const avatar = createAvatar(T, undefined, index);
        const mallet = avatar.root.getObjectByName("carillon mallet");
        const head = avatar.root.getObjectByName("head");
        let reaches = 0,
            wasForward = false;
        for (let frame = 0; frame < 86; frame++) {
            avatar.update(
                {
                    action: "strike",
                    actionTime: 0.36 - (frame % 43) * DT,
                    vx: 0,
                    vz: 0,
                },
                DT,
                frame * DT
            );
            avatar.root.updateMatrixWorld(true);
            const center = mallet.localToWorld(new T.Vector3(0, 0, 0.294));
            const forward = center.z > 0.4;
            if (forward && !wasForward) reaches++;
            wasForward = forward;
            if (mallet.scale.x < 0.7) continue;
            // Sample the distal shaft and the corners of the mallet head against
            // the carved head's actual ellipsoid, expressed in its moving frame.
            for (const z of [0.12, 0.22, 0.29, 0.35]) {
                const width = z < 0.24 ? 0.02 : 0.1,
                    height = z < 0.24 ? 0.02 : 0.07;
                for (const x of [-width, 0, width])
                    for (const y of [-height, 0, height]) {
                        const p = head.worldToLocal(
                            mallet.localToWorld(new T.Vector3(x, y, z))
                        );
                        assert.ok(
                            Math.hypot(p.x / 0.319, p.y / 0.282, p.z / 0.257) >
                                1.01,
                            avatar.root.name + " bonks its own head"
                        );
                    }
            }
        }
        assert.equal(
            reaches,
            2,
            "second strike must play even without an idle packet"
        );
        for (let frame = 0; frame < 72; frame++)
            avatar.update({ action: "idle" }, DT, frame * DT);
        assert.ok(
            mallet.scale.x < 0.001,
            "mallet still visible after recovery"
        );
        avatar.dispose();
    }
});

test("a VRM strike follows the drawn heading and hand, then restores the animator pose", () => {
    const scene = new T.Scene(),
        pivot = new T.Group(),
        body = new T.Group(),
        tools = new T.Group();
    scene.add(pivot, tools);
    pivot.add(body);
    tools.position.set(2, 0.1, 1);
    tools.rotation.y = 0.41;
    const nodes = Object.fromEntries(
        [
            "spine",
            "head",
            "leftUpperArm",
            "rightUpperArm",
            "leftLowerArm",
            "rightLowerArm",
            "rightHand",
        ].map((name) => [name, new T.Bone()])
    );
    for (const bone of Object.values(nodes)) body.add(bone);
    nodes.rightHand.position.set(0.31, 1.1, 0.12);
    nodes.spine.rotation.x = 0.13;
    const baseline = nodes.spine.quaternion.clone();
    const humanoid = {
        getNormalizedBoneNode: (name) => nodes[name],
        getRawBoneNode: (name) => nodes[name],
    };
    const avatar = {
        root: body,
        vrm: { meta: { metaVersion: "1" }, humanoid },
    };
    const gestures = createGestures(T, tools);
    const directions = [];
    for (const yaw of [0, Math.PI / 2]) {
        pivot.rotation.y = yaw;
        gestures.update(avatar, { action: "strike", actionTime: 0.28 }, 0.08);
        scene.updateMatrixWorld(true);
        assert.ok(nodes.spine.quaternion.angleTo(baseline) > 0.05);
        const tool = tools.children[0];
        assert.ok(
            world(nodes.rightHand).distanceTo(world(tool)) < 0.00001,
            "grip left the hand"
        );
        directions.push(world(tool.children[1]).sub(world(tool)));
        gestures.restore();
        assert.ok(
            nodes.spine.quaternion.angleTo(baseline) < 0.00001,
            "overlay accumulated"
        );
        assert.equal(tool.visible, false);
    }
    assert.ok(
        directions[0]
            .applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2)
            .distanceTo(directions[1]) < 0.00001
    );
    gestures.dispose();
    assert.equal(tools.children.length, 0);
});
