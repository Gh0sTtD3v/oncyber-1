import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { createUpperBody, solveTwoBone } from "../src/ik.ts";
import { bodyCapsules, clearance, heldSegment } from "../src/clearance.ts";

// A small normalized humanoid: identity rest, facing +z, left arm along +x.
function body(more) {
    const root = new THREE.Group();
    const bones = {};
    const add = (name, parent, x, y, z = 0) => {
        const b = new THREE.Bone();
        b.name = name;
        b.position.set(x, y, z);
        parent.add(b);
        return (bones[name] = b);
    };
    const hips = add("hips", root, 0, 1);
    const chest = add("chest", hips, 0, 0.3);
    const upperChest = add("upperChest", chest, 0, 0.15);
    const neck = add("neck", upperChest, 0, 0.15);
    add("head", neck, 0, 0.1);
    for (const [side, s] of [
        ["left", 1],
        ["right", -1],
    ]) {
        const upper = add(`${side}UpperArm`, upperChest, s * 0.18, 0.1);
        const lower = add(`${side}LowerArm`, upper, s * 0.28, 0);
        const hand = add(`${side}Hand`, lower, s * 0.26, 0);
        for (const f of ["Index", "Middle", "Ring", "Little"]) {
            const p = add(`${side}${f}Proximal`, hand, s * 0.08, 0);
            const i = add(`${side}${f}Intermediate`, p, s * 0.03, 0);
            add(`${side}${f}Distal`, i, s * 0.02, 0);
        }
    }
    more?.(add, bones);
    root.updateMatrixWorld(true);
    const upper = createUpperBody({ bone: (n) => bones[n] ?? null, root });
    const frame = (n = 60) => {
        for (let i = 0; i < n; i++) {
            upper.restore();
            upper.update(1 / 60);
        }
        root.updateMatrixWorld(true);
    };
    return { root, bones, upper, frame };
}
const at = (o) => o.getWorldPosition(new THREE.Vector3());

test("solveTwoBone reaches a point in range and keeps both lengths", () => {
    const { bones } = body();
    const u = bones.rightUpperArm,
        l = bones.rightLowerArm,
        h = bones.rightHand;
    const l1 = at(u).distanceTo(at(l)),
        l2 = at(l).distanceTo(at(h));
    const target = at(u).add(new THREE.Vector3(-0.2, -0.25, 0.25));
    solveTwoBone(u, l, h, target, new THREE.Vector3(0, -1, 0));
    assert.ok(at(h).distanceTo(target) < 1e-4);
    assert.ok(Math.abs(at(u).distanceTo(at(l)) - l1) < 1e-6);
    assert.ok(Math.abs(at(l).distanceTo(at(h)) - l2) < 1e-6);
    // The elbow bends toward the hint, below the shoulder-hand line.
    assert.ok(at(l).y < (at(u).y + at(h).y) / 2);
});

test("an out-of-reach target gets a straight arm pointing at it", () => {
    const { bones } = body();
    const u = bones.leftUpperArm;
    const target = at(u).add(new THREE.Vector3(0, 0, 3));
    solveTwoBone(
        u,
        bones.leftLowerArm,
        bones.leftHand,
        target,
        new THREE.Vector3(0, -1, 0)
    );
    const dir = at(bones.leftHand).sub(at(u)).normalize();
    assert.ok(dir.z > 0.999);
});

test("reach eases in, follows a moving object and lets go", () => {
    const { bones, upper, frame, root } = body();
    const handle = new THREE.Object3D();
    handle.position.set(0.25, 1.2, 0.35);
    root.add(handle);
    root.updateMatrixWorld(true);
    upper.reach("left", handle);
    upper.restore();
    upper.update(1 / 60);
    root.updateMatrixWorld(true);
    assert.ok(at(bones.leftHand).distanceTo(at(handle)) > 0.05, "eases in");
    frame(60);
    assert.ok(at(bones.leftHand).distanceTo(at(handle)) < 0.01);
    handle.position.x += 0.05;
    root.updateMatrixWorld(true);
    frame(2);
    assert.ok(at(bones.leftHand).distanceTo(at(handle)) < 0.01, "follows");
    upper.reach("left", null);
    frame(90);
    assert.ok(upper.idle);
    upper.restore();
    assert.ok(
        bones.leftUpperArm.quaternion.angleTo(new THREE.Quaternion()) < 1e-9
    );
});

test("look-at turns the head toward the target, shared down the neck", () => {
    const { bones, upper, frame } = body();
    upper.lookAt(new THREE.Vector3(3, 1.7, 3)); // 45 degrees to the left
    frame(120);
    const face = new THREE.Vector3(0, 0, 1).applyQuaternion(
        bones.head.getWorldQuaternion(new THREE.Quaternion())
    );
    const yaw = Math.atan2(face.x, face.z);
    assert.ok(Math.abs(yaw - Math.PI / 4) < 0.05, `yaw ${yaw}`);
    assert.ok(bones.neck.quaternion.angleTo(new THREE.Quaternion()) > 0.1);
});

test("look-at doesn't spin to look straight behind", () => {
    const { bones, upper, frame } = body();
    upper.lookAt(new THREE.Vector3(0, 1.7, -3));
    frame(120);
    assert.ok(bones.head.quaternion.angleTo(new THREE.Quaternion()) < 0.05);
});

test("look-at follows the body's facing", () => {
    const { bones, upper, frame, root } = body();
    root.rotation.y = Math.PI / 2; // facing +x
    root.updateMatrixWorld(true);
    upper.lookAt(new THREE.Vector3(5, 1.7, 0)); // straight ahead
    frame(60);
    assert.ok(bones.head.quaternion.angleTo(new THREE.Quaternion()) < 0.02);
});

test("hold puts the object in the palm at its own size, fingers closed; letting go returns it", () => {
    const { bones, upper, frame, root } = body();
    root.scale.setScalar(2);
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Object3D();
    scene.add(racket);
    upper.hold("right", racket);
    frame(30);
    const hand = at(bones.rightHand);
    assert.ok(at(racket).distanceTo(hand) < 0.25);
    const scale = racket.getWorldScale(new THREE.Vector3());
    assert.ok(Math.abs(scale.x - 1) < 1e-6 && Math.abs(scale.y - 1) < 1e-6);
    // The handle runs out of the fist toward the thumb side (+z in a T-pose).
    const handle = new THREE.Vector3(0, 1, 0).applyQuaternion(
        racket.getWorldQuaternion(new THREE.Quaternion())
    );
    assert.ok(handle.z > 0.99, `handle ${handle.toArray()}`);
    assert.ok(
        bones.rightIndexProximal.quaternion.angleTo(new THREE.Quaternion()) >
            0.8
    );
    const world = at(racket);
    upper.hold("right", null);
    assert.equal(racket.parent, scene);
    assert.ok(at(racket).distanceTo(world) < 1e-6);
    frame(60);
    assert.ok(upper.idle);
});

test("a racket lies diagonally across the palm: leaning toward the fingers, not straight up out of the fist", () => {
    const { upper, frame, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Object3D();
    scene.add(racket);
    upper.hold("right", racket, { radius: 0.017, lean: 0.7 });
    frame(30);
    const handle = new THREE.Vector3(0, 1, 0).applyQuaternion(
        racket.getWorldQuaternion(new THREE.Quaternion())
    );
    // T-pose: the right hand's fingers point along -x, the thumb +z.
    assert.ok(handle.x < -0.55 && handle.z > 0.7, `handle ${handle.toArray()}`);
    assert.ok(Math.abs(handle.y) < 0.05, `handle ${handle.toArray()}`);
});

test("a held racket is turned out of the head, wherever the clip swings it", () => {
    const { bones, upper, frame, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Group();
    const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.6),
        new THREE.MeshBasicMaterial()
    );
    stick.position.y = 0.3;
    racket.add(stick);
    scene.add(racket);
    // The hand beside the head, the racket across the face.
    upper.reach("right", new THREE.Vector3(-0.3, 1.8, 0));
    upper.hold("right", racket, { radius: 0.017 });
    // Measured as the racket atelier measures it.
    const gap = () =>
        clearance(
            ...heldSegment(racket),
            0.03,
            bodyCapsules((n) => bones[n] ?? null).filter(
                (c) => c.name === "head"
            )
        ).gap;
    // Turned so the racket points across, through the head.
    for (let i = 0; i < 60; i++) {
        upper.restore();
        bones.rightHand.quaternion.setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            Math.PI / 2
        );
        upper.update(1 / 60);
    }
    root.updateMatrixWorld(true);
    assert.ok(gap() > 0, `racket ${gap()} m from the head`);
});

test("a held racket drawn in across the body goes by in front of the trunk, not through it", () => {
    const { bones, upper, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Group();
    const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.6),
        new THREE.MeshBasicMaterial()
    );
    stick.position.y = 0.3;
    racket.add(stick);
    scene.add(racket);
    // A short swing: the hand close in front of the belly, the racket
    // lying across it, into the trunk.
    upper.reach("right", new THREE.Vector3(0.05, 1.2, 0.15));
    upper.hold("right", racket, { radius: 0.017 });
    const gap = () =>
        clearance(
            ...heldSegment(racket),
            0.03,
            bodyCapsules((n) => bones[n] ?? null, { skip: ["right"] })
        );
    for (let i = 0; i < 60; i++) {
        upper.restore();
        bones.rightHand.quaternion.setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            -Math.PI / 2
        );
        upper.update(1 / 60);
    }
    root.updateMatrixWorld(true);
    const c = gap();
    assert.ok(c.gap > -0.005, `racket ${c.gap} m into the ${c.part}`);
    // Moved out, not turned: it still lies across.
    const [a, b] = heldSegment(racket);
    assert.ok(Math.abs(b.z - a.z) < 0.05, `${a.z} ${b.z}`);
});

test("a racket swept into the trunk is pushed out no faster than it sweeps, then eased out of it", () => {
    const { bones, upper, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Group();
    const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.6),
        new THREE.MeshBasicMaterial()
    );
    stick.position.y = 0.3;
    racket.add(stick);
    scene.add(racket);
    upper.reach("right", new THREE.Vector3(0.05, 1.2, 0.06));
    upper.hold("right", racket, { radius: 0.017 });
    const tipAt = () => racket.localToWorld(new THREE.Vector3(0, 0.6, 0));
    const frame = (turn) => {
        upper.restore();
        // Pointing ahead, then swept across the belly, into it.
        bones.rightHand.quaternion.setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            -turn
        );
        upper.update(1 / 60);
        root.updateMatrixWorld(true);
        return [at(bones.rightHand), tipAt()];
    };
    for (let i = 0; i < 60; i++) frame(0);
    let [hand, tip] = frame(0),
        worst = 0;
    for (let i = 1; i <= 40; i++) {
        const [h, t] = frame((Math.PI / 2) * Math.min(1, i / 12));
        // Never faster than the racket itself sweeps (plus a slow ease).
        worst = Math.max(
            worst,
            h.distanceTo(hand) - Math.max(0.06, 1.5 * t.distanceTo(tip))
        );
        hand = h;
        tip = t;
    }
    assert.ok(
        worst < 0.01,
        `the hand outran the racket by ${worst.toFixed(3)} m`
    );
    const c = clearance(
        ...heldSegment(racket),
        0.03,
        bodyCapsules((n) => bones[n] ?? null, { skip: ["right"] })
    );
    assert.ok(c.gap > -0.005, `still ${c.gap} m into the ${c.part}`);
});

test("a fast swing into the trunk is kept out as fast as it swings", () => {
    const { bones, upper, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Group();
    const stick = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 0.6),
        new THREE.MeshBasicMaterial()
    );
    stick.position.y = 0.3;
    racket.add(stick);
    scene.add(racket);
    upper.hold("right", racket, { radius: 0.017 });
    const target = new THREE.Vector3(-0.45, 1.2, 0.55);
    upper.reach("right", target, { ease: 0.001 });
    const frame = () => {
        upper.restore();
        bones.rightHand.quaternion.setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            -Math.PI / 2
        );
        upper.update(1 / 60);
        root.updateMatrixWorld(true);
    };
    for (let i = 0; i < 30; i++) frame();
    let worst = Infinity;
    // The hand sweeps in to the belly in a few frames, as a finish does.
    for (let i = 1; i <= 20; i++) {
        target.lerpVectors(
            new THREE.Vector3(-0.45, 1.2, 0.55),
            new THREE.Vector3(0.05, 1.2, 0.15),
            Math.min(1, i / 5)
        );
        frame();
        worst = Math.min(
            worst,
            clearance(
                ...heldSegment(racket),
                0.03,
                bodyCapsules((n) => bones[n] ?? null, { skip: ["right"] })
            ).gap
        );
    }
    assert.ok(worst > -0.008, `${worst} m into the body`);
});

test("keep-off: whole at once mid-swing; eased while the body is handed back", () => {
    const run = (ease) => {
        const { bones, upper, root } = body();
        const scene = new THREE.Scene();
        scene.add(root);
        const racket = new THREE.Group();
        const stick = new THREE.Mesh(
            new THREE.CylinderGeometry(0.02, 0.02, 0.6),
            new THREE.MeshBasicMaterial()
        );
        stick.position.y = 0.3;
        racket.add(stick);
        scene.add(racket);
        upper.reach("right", new THREE.Vector3(0.05, 1.2, 0.15));
        upper.hold("right", racket, { radius: 0.017 });
        upper.easeKeepOff(ease);
        const frame = (across) => {
            upper.restore();
            bones.rightHand.quaternion.setFromAxisAngle(
                new THREE.Vector3(0, 1, 0),
                across ? -Math.PI / 2 : 0
            );
            upper.update(1 / 60);
            root.updateMatrixWorld(true);
            return at(bones.rightHand);
        };
        for (let i = 0; i < 60; i++) frame(false);
        let last = frame(false),
            worst = 0;
        const gaps = [];
        for (let i = 0; i < 40; i++) {
            const now = frame(true);
            worst = Math.max(worst, now.distanceTo(last));
            last = now;
            gaps.push(
                clearance(
                    ...heldSegment(racket),
                    0.03,
                    bodyCapsules((n) => bones[n] ?? null, { skip: ["right"] })
                ).gap
            );
        }
        return { worst, first: gaps[0], end: gaps[gaps.length - 1] };
    };
    const swing = run(false);
    assert.ok(swing.first > -0.005, `mid-swing, ${swing.first} m in`);
    const back = run(true);
    assert.ok(
        back.worst < 0.075,
        `handing back, the hand jumped ${back.worst}`
    );
    assert.ok(back.end > -0.005, `and ends ${back.end} m in`);
});

test("a nudge carries the hand off its clip's path; the trunk turns on top of the clip; both let go", () => {
    const { bones, upper, frame, root } = body();
    const before = at(bones.rightHand);
    const offset = new THREE.Vector3(0.15, -0.15, 0.2);
    upper.nudge("right", offset, 1);
    frame(1);
    assert.ok(
        at(bones.rightHand).distanceTo(before.clone().add(offset)) < 0.01,
        `hand off by ${at(bones.rightHand).distanceTo(
            before.clone().add(offset)
        )}`
    );
    upper.nudge("right", null);
    frame(1);
    assert.ok(at(bones.rightHand).distanceTo(before) < 1e-6);
    const shoulder = at(bones.leftUpperArm);
    upper.turnBody(0.5);
    frame(1);
    const turned = at(bones.leftUpperArm);
    // Turned to the left about the vertical: the left shoulder goes back.
    assert.ok(turned.z < shoulder.z - 0.05, `${turned.z} ${shoulder.z}`);
    upper.turnBody(0);
    frame(1);
    assert.ok(at(bones.leftUpperArm).distanceTo(shoulder) < 1e-6);
    assert.ok(upper.idle);
});

test("what the arm can't reach of a nudge, the wrist takes: the racket's head tips toward it", () => {
    const run = (offset) => {
        const { bones, upper, root, frame } = body();
        const scene = new THREE.Scene();
        scene.add(root);
        const racket = new THREE.Group();
        const stick = new THREE.Mesh(
            new THREE.CylinderGeometry(0.02, 0.02, 0.6),
            new THREE.MeshBasicMaterial()
        );
        stick.position.y = 0.3;
        racket.add(stick);
        scene.add(racket);
        upper.hold("right", racket, { radius: 0.017 });
        frame(30);
        const tipAt = () => racket.localToWorld(new THREE.Vector3(0, 0.6, 0));
        const goal = tipAt().add(offset);
        upper.nudge("right", offset, 1);
        frame(1);
        return tipAt().distanceTo(goal);
    };
    // The arm hangs straight out to the side: down and further out is
    // past its reach.
    const off = run(new THREE.Vector3(-0.3, -0.35, 0));
    assert.ok(off < 0.2, `racket head ${off} m from where it was sent`);
    // In reach, the head goes where it was sent.
    assert.ok(run(new THREE.Vector3(0.1, -0.1, 0.15)) < 0.02);
});

test("a nudge set while a reach is still letting go grows as the reach fades, never all at once", () => {
    const { bones, upper, root } = body();
    upper.reach("right", new THREE.Vector3(-0.5, 1.2, 0.3));
    for (let i = 0; i < 60; i++) {
        upper.restore();
        upper.update(1 / 60);
    }
    upper.reach("right", null, { ease: 0.5 });
    let last = at(bones.rightHand),
        worst = 0;
    for (let i = 0; i < 60; i++) {
        upper.nudge("right", new THREE.Vector3(0, 0.3, 0.2), 1);
        upper.restore();
        upper.update(1 / 60);
        root.updateMatrixWorld(true);
        const now = at(bones.rightHand);
        worst = Math.max(worst, now.distanceTo(last));
        last = now;
    }
    assert.ok(worst < 0.06, `the hand jumped ${worst.toFixed(3)} m in a frame`);
});

test("the other hand takes the handle too, lined up with the holding hand, and lets go", () => {
    const { bones, upper, frame, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const racket = new THREE.Object3D();
    scene.add(racket);
    // The holding hand somewhere in front, as a clip would put it.
    upper.reach("right", new THREE.Vector3(0.02, 1.3, 0.3));
    upper.hold("right", racket, { radius: 0.017 });
    upper.support("right", 0.1);
    frame(60);
    const grip = racket.parent;
    const want = grip.localToWorld(new THREE.Vector3(0, 0.1, 0));
    const left = root.getObjectByName("left-grip");
    assert.ok(left, "a grip frame on the left hand");
    const got = at(left);
    assert.ok(
        got.distanceTo(want) < 0.01,
        `left grip ${got.distanceTo(want)} off the handle`
    );
    // Facing as the holding grip does: the same way up the handle.
    const up = (o) =>
        new THREE.Vector3(0, 1, 0).applyQuaternion(
            o.getWorldQuaternion(new THREE.Quaternion())
        );
    assert.ok(up(left).dot(up(grip)) > 0.98);
    assert.ok(
        bones.leftIndexProximal.quaternion.angleTo(new THREE.Quaternion()) > 0.6
    );
    // Let go slowly, the hand leaves the handle a little at a time.
    const onHandle = at(bones.leftHand);
    upper.support("right", null, { ease: 0.3 });
    frame(1);
    assert.ok(
        at(bones.leftHand).distanceTo(onHandle) < 0.03,
        `left hand jumped ${at(bones.leftHand).distanceTo(onHandle)} m`
    );
    frame(60);
    upper.reach("right", null);
    upper.hold("right", null);
    frame(60);
    assert.ok(upper.idle);
});

test("a ball sits on the palm, not in the hand, and each finger closes until it touches", () => {
    const hold = (radius, scale = 1) => {
        const { bones, upper, frame, root } = body();
        root.scale.setScalar(scale);
        const scene = new THREE.Scene();
        scene.add(root);
        const ball = new THREE.Object3D();
        scene.add(ball);
        upper.hold("right", ball, { grip: "ball", radius });
        frame(60);
        // Palm to the ball's centre is its radius: the surface on the skin.
        const gap = at(ball).distanceTo(at(ball.parent));
        assert.ok(Math.abs(gap - radius) < 1e-4, `gap ${gap} for ${radius}`);
        // No part of the hand is inside the ball, and each fingertip lies
        // on it (a skin's thickness off the bone).
        const centre = at(ball);
        for (const f of ["Index", "Middle", "Ring", "Little"]) {
            const joints = ["Proximal", "Intermediate", "Distal"].map((p) =>
                at(bones[`right${f}${p}`]).distanceTo(centre)
            );
            for (const d of joints)
                assert.ok(d >= radius, `${f} ${d} inside ${radius}`);
        }
        assert.ok(at(bones.rightHand).distanceTo(centre) >= radius);
        return bones.rightIndexProximal.quaternion.angleTo(
            new THREE.Quaternion()
        );
    };
    const bowling = hold(0.108),
        tennis = hold(0.033);
    // A big ball barely curls the fingers; a small one closes them further.
    assert.ok(bowling > 0.05 && bowling < 0.8, `bowling ${bowling}`);
    assert.ok(tennis > bowling + 0.2, `tennis ${tennis}`);
    // A bigger avatar's longer fingers wrap further round the same ball.
    assert.ok(hold(0.108, 2) > bowling + 0.1);
});

test("a thumb lies on a held ball: not inside it, not standing off it", () => {
    for (const radius of [0.033, 0.108, 0.12]) {
        const { bones, upper, frame, root } = body((add, bones) => {
            // The thumb runs forward out of the palm's edge.
            const m = add(
                "rightThumbMetacarpal",
                bones.rightHand,
                -0.03,
                0,
                0.02
            );
            const p = add("rightThumbProximal", m, 0, 0, 0.035);
            const d = add("rightThumbDistal", p, 0, 0, 0.03);
            add("rightThumbTip", d, 0, 0, 0.025);
        });
        const scene = new THREE.Scene();
        scene.add(root);
        const ball = new THREE.Object3D();
        scene.add(ball);
        upper.hold("right", ball, { grip: "ball", radius });
        frame(60);
        const centre = at(ball);
        for (const name of ["Proximal", "Distal", "Tip"]) {
            const off = at(bones[`rightThumb${name}`]).distanceTo(centre);
            assert.ok(off >= radius, `${name} ${off} inside ${radius}`);
            // A small ball can be out of a joint's reach; a big one never.
            if (radius > 0.1)
                assert.ok(off < radius + 0.012, `${name} ${off} off`);
        }
    }
});

test("a held ball stays out of the trunk and the thighs", () => {
    const { bones, upper, frame, root } = body((add, bones) => {
        for (const [side, s] of [
            ["left", 1],
            ["right", -1],
        ]) {
            const leg = add(`${side}UpperLeg`, bones.hips, s * 0.09, -0.05);
            const shin = add(`${side}LowerLeg`, leg, 0, -0.45);
            add(`${side}Foot`, shin, 0, -0.45);
        }
    });
    const scene = new THREE.Scene();
    scene.add(root);
    const ball = new THREE.Object3D();
    scene.add(ball);
    const radius = 0.108;
    upper.hold("right", ball, { grip: "ball", radius });
    const line = new THREE.Line3();
    const near = new THREE.Vector3();
    const gap = (from, to) => {
        line.set(at(bones[from]), at(bones[to]));
        return line
            .closestPointToPoint(at(ball), true, near)
            .distanceTo(at(ball));
    };
    // The hand sent into the belly, then into the thigh.
    for (const aim of [
        new THREE.Vector3(-0.05, 1.15, 0.05),
        new THREE.Vector3(-0.09, 0.75, 0.02),
    ]) {
        upper.reach("right", aim);
        frame(60);
        assert.ok(
            gap("hips", "upperChest") >= 0.09 * 1.9 + radius - 0.01,
            `trunk ${gap("hips", "upperChest")}`
        );
        assert.ok(
            gap("rightUpperLeg", "rightLowerLeg") >= 0.09 * 1.1 + radius - 0.01,
            `thigh ${gap("rightUpperLeg", "rightLowerLeg")}`
        );
    }
});

test("a held object is its own size again after the avatar changes size", () => {
    const { upper, frame, root } = body();
    const scene = new THREE.Scene();
    scene.add(root);
    const ball = new THREE.Object3D();
    scene.add(ball);
    upper.hold("right", ball, { grip: "ball", radius: 0.1 });
    frame(10);
    root.scale.setScalar(0.6);
    root.updateMatrixWorld(true);
    upper.hold("right", null);
    assert.ok(Math.abs(ball.scale.x - 1) < 1e-6, `scale ${ball.scale.x}`);
    upper.hold("right", ball, { grip: "ball", radius: 0.1 });
    frame(10);
    const scale = ball.getWorldScale(new THREE.Vector3());
    assert.ok(Math.abs(scale.x - 1) < 1e-6, `world ${scale.x}`);
});

test("a handle with a radius lies on the palm and the fingers wrap it without going through", () => {
    const wrap = (radius) => {
        const { bones, upper, frame, root } = body();
        const scene = new THREE.Scene();
        scene.add(root);
        const bat = new THREE.Object3D();
        scene.add(bat);
        upper.hold("right", bat, { radius });
        frame(60);
        const origin = at(bat);
        const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(
            bat.getWorldQuaternion(new THREE.Quaternion())
        );
        const off = (o) => {
            const d = at(o).sub(origin);
            return d.addScaledVector(axis, -d.dot(axis)).length();
        };
        for (const f of ["Index", "Middle", "Ring", "Little"])
            for (const p of ["Proximal", "Intermediate", "Distal"])
                assert.ok(
                    off(bones[`right${f}${p}`]) >= radius,
                    `${f}${p} inside a ${radius} handle`
                );
        return bones.rightIndexProximal.quaternion.angleTo(
            new THREE.Quaternion()
        );
    };
    // A thin racket handle closes the hand further than a thick bat.
    assert.ok(wrap(0.016) > wrap(0.035) + 0.1);
});

test("a reach can turn the palm up, to carry or to get under a ball", () => {
    const { bones, upper, frame } = body();
    const palm = () =>
        new THREE.Vector3(0, -1, 0).applyQuaternion(
            bones.rightHand.getWorldQuaternion(new THREE.Quaternion())
        );
    const target = at(bones.rightUpperArm).add(
        new THREE.Vector3(-0.1, -0.3, 0.3)
    );
    upper.reach("right", target);
    frame(60);
    assert.ok(palm().y < 0.9, "left to the clip, the palm is not up");
    upper.reach("right", target, { palm: "up" });
    frame(60);
    assert.ok(palm().y > 0.99, `palm ${palm().toArray()}`);
    assert.ok(at(bones.rightHand).distanceTo(target) < 0.01);
    upper.reach("right", null);
    frame(90);
    assert.ok(upper.idle);
});

test("groundFromPhysics looks past bodies it is told to skip", async () => {
    const { groundFromPhysics } = await import("../src/ground.ts");
    // A ball at 1 m over a floor at 0.2 m.
    const world = {
        ray(origin, _down, length) {
            if (origin[1] > 1 && origin[1] - 1 <= length)
                return { point: [origin[0], 1, origin[2]], handle: 7 };
            if (origin[1] > 0.2 && origin[1] - 0.2 <= length)
                return { point: [origin[0], 0.2, origin[2]], handle: 1 };
            return null;
        },
    };
    assert.equal(groundFromPhysics(world)(0, 0, 2), 1);
    assert.equal(
        groundFromPhysics(world, { skip: (h) => h === 7 })(0, 0, 2),
        0.2
    );
    assert.equal(groundFromPhysics(world, { depth: 0.3 })(0, 0, 0.6), null);
});

test("traversal: a foot's place that jumps is followed over a few frames, not in one", async () => {
    const { applyTraversal } = await import("../src/traverse.ts");
    const seen = {};
    const avatar = {
        root: new THREE.Group(),
        reach() {},
        reachFoot(side, target) {
            seen[side] = target;
        },
        lookAt() {},
        addClips() {},
        looking: null,
        crouch: 0,
        motion: null,
    };
    const out = (y) => ({
        position: { x: 0, y: 0, z: 0 },
        heading: 0,
        hands: { left: null, right: null },
        feet: { left: { x: 0.1, y, z: 0.2 }, right: null },
        look: null,
        action: null,
        mode: "climb",
        crouch: 0,
        driving: true,
        motion: "ground",
    });
    for (let i = 0; i < 30; i++) applyTraversal(avatar, out(0.35), 1 / 60);
    assert.ok(Math.abs(seen.left.y - 0.35) < 0.01, "it gets there");
    applyTraversal(avatar, out(0), 1 / 60);
    assert.ok(
        seen.left.y > 0.25,
        `one frame later the foot is still on its way (${seen.left.y})`
    );
    for (let i = 0; i < 30; i++) applyTraversal(avatar, out(0), 1 / 60);
    assert.ok(Math.abs(seen.left.y) < 0.01, "and arrives");
});
