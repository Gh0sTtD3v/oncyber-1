/**
 * The upper body over the clips: where the head looks, where each hand
 * reaches, what each hand holds and how tightly the fingers close. It runs
 * after the clips (and the lobby's planted feet) and before the avatar's
 * meshes follow its bones, so a game says what the body should do, never
 * how each bone turns:
 *
 *     avatar.lookAt(ball);
 *     avatar.hold("right", racket);
 *     avatar.reach("left", handle);
 *
 * Everything eases in and out. Bones it turns are put back before the next
 * frame's clips, so nothing accumulates.
 */
import * as THREE from "three";
import { HIPS_TO_HEAD, headCapsule, type Capsule } from "./clearance.ts";

export type Side = "left" | "right";
/** A point to aim at: a world position, an object (its world position), or nothing. */
export type Aim = THREE.Vector3 | THREE.Object3D | null | undefined;

export interface ReachOptions {
    /** How much of the arm the reach takes, 0..1. Default 1. */
    weight?: number;
    /** Seconds to ease in. Default 0.25. */
    ease?: number;
    /**
     * Which way the palm faces at the reach, in the world: `up` to carry
     * something on the hand or get under a ball, `down` to rest on a
     * table, or any direction. Without it the hand keeps the clip's turn.
     */
    palm?: "up" | "down" | THREE.Vector3;
}
export interface HoldOptions {
    /**
     * How the object sits in the hand. `handle` (default): the object's +y
     * runs out of the fist on the thumb side, its origin in the palm, like
     * a racket, a sword or a torch modelled standing up. `palm`: resting on
     * the open palm, +y out of the palm, like a tray. `ball`: a round thing
     * of `radius`, its surface against the palm and the fingers closed
     * just far enough to lie on it, whatever the hand's size: a bowling
     * ball barely curls them, a tennis ball nearly makes a fist.
     */
    grip?: "handle" | "palm" | "ball";
    /**
     * The ball's radius in world metres (`grip: "ball"`, default 0.05), or
     * the handle's (`grip: "handle"`): given one, the handle lies against
     * the palm and each finger wraps it until it touches, so a thick bat
     * and a thin racket handle are both held, not passed through. Without
     * it a handle is held in a plain fist.
     */
    radius?: number;
    /**
     * How far a handle leans from straight across the fist toward the
     * fingers (radians). A racket or a bat lies diagonally across the
     * palm, about 0.9; a sword or a torch straight across, 0 (default).
     * Held straight across, a racket stands up in front of the face.
     */
    lean?: number;
    /** Extra placement in the grip's frame (metres, radians). */
    offset?: THREE.Vector3;
    rotation?: THREE.Euler;
    /** Where the object goes when it is let go. Default: where it came from. */
    home?: THREE.Object3D | null;
}
export interface LookOptions {
    /** 0..1. Default 1. */
    weight?: number;
    /** Use the eyes too, when the avatar has them. Default true. */
    eyes?: boolean;
}

export interface UpperBodyState {
    look: THREE.Vector3 | null;
    reach: Record<Side, THREE.Vector3 | null>;
    foot: Record<Side, THREE.Vector3 | null>;
    hold: Record<Side, THREE.Object3D | null>;
    /** Finger closure, 0 open to 1 a fist. */
    grip: Record<Side, number>;
}

type Lookup = (name: string) => THREE.Object3D | null;

const FINGERS = ["Index", "Middle", "Ring", "Little"] as const;
const PHALANGES = ["Proximal", "Intermediate", "Distal"] as const;

const v = () => new THREE.Vector3();
const q = () => new THREE.Quaternion();
const approach = (a: number, b: number, rate: number, s: number) =>
    a + (b - a) * Math.min(1, rate * s);
const clamp = (x: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, x));
/** Steady progress toward a goal, then eased: starts and lands softly. */
const toward = (a: number, b: number, by: number) =>
    a < b ? Math.min(b, a + by) : Math.max(b, a - by);
const smooth = (x: number) => x * x * (3 - 2 * x);

const pointAt = (aim: Aim, out: THREE.Vector3) => {
    if (!aim) return null;
    if ((aim as THREE.Object3D).isObject3D)
        return (aim as THREE.Object3D).getWorldPosition(out);
    return out.copy(aim as THREE.Vector3);
};

/** Scratch for the world-space bone helpers. */
const world = q(),
    parentWorld = q(),
    delta = q();

/** Turn a bone by a rotation given in world space. */
export function worldRotate(node: THREE.Object3D, rotation: THREE.Quaternion) {
    node.getWorldQuaternion(world);
    world.premultiply(rotation);
    if (node.parent) {
        node.parent.getWorldQuaternion(parentWorld).invert();
        world.premultiply(parentWorld);
    }
    node.quaternion.copy(world).normalize();
    node.updateWorldMatrix(false, true);
}

/** Give a bone this world rotation. */
export function setWorldRotation(
    node: THREE.Object3D,
    rotation: THREE.Quaternion
) {
    if (node.parent) node.parent.getWorldQuaternion(parentWorld).invert();
    else parentWorld.identity();
    node.quaternion.copy(parentWorld).multiply(rotation).normalize();
    node.updateWorldMatrix(false, true);
}

const a = v(),
    b = v(),
    c = v(),
    t = v(),
    dir = v(),
    pole = v(),
    knee = v(),
    from = v(),
    to = v(),
    endRotation = q();

/**
 * Two bones (upper, lower, end) reach for `target`, bending toward `hint`
 * (a world direction). Bone lengths never change; a target out of reach
 * gets the arm pointing at it. `weight` blends from the pose as it was.
 * The end keeps its world rotation.
 */
export function solveTwoBone(
    upper: THREE.Object3D,
    lower: THREE.Object3D,
    end: THREE.Object3D,
    target: THREE.Vector3,
    hint: THREE.Vector3,
    weight = 1
) {
    if (weight <= 0) return;
    upper.getWorldPosition(a);
    lower.getWorldPosition(b);
    end.getWorldPosition(c);
    end.getWorldQuaternion(endRotation);
    const l1 = a.distanceTo(b),
        l2 = b.distanceTo(c);
    if (Math.min(l1, l2) < 1e-6) return;
    // Blend the goal from where the end is now.
    t.copy(c).lerp(target, clamp(weight, 0, 1));
    dir.subVectors(t, a);
    const length = dir.length();
    if (length < 1e-6) return;
    dir.divideScalar(length);
    const d = clamp(length, Math.abs(l1 - l2) + 1e-5, l1 + l2 - 1e-5);
    // Bend in the plane of the current elbow, or the hint when straight.
    pole.subVectors(b, a);
    pole.addScaledVector(dir, -pole.dot(dir));
    const hintPlane = from.copy(hint).addScaledVector(dir, -hint.dot(dir));
    if (hintPlane.lengthSq() > 1e-8) {
        hintPlane.normalize();
        if (pole.lengthSq() < (l1 + l2) * (l1 + l2) * 0.0025)
            pole.copy(hintPlane);
        else pole.normalize().lerp(hintPlane, 0.6);
    }
    if (pole.lengthSq() < 1e-8) return;
    pole.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const bend = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    knee.copy(a).addScaledVector(dir, along).addScaledVector(pole, bend);
    delta.setFromUnitVectors(
        from.subVectors(b, a).normalize(),
        to.subVectors(knee, a).normalize()
    );
    worldRotate(upper, delta);
    lower.getWorldPosition(b);
    end.getWorldPosition(c);
    const goal = v().copy(a).addScaledVector(dir, d);
    delta.setFromUnitVectors(
        from.subVectors(c, b).normalize(),
        to.subVectors(goal, b).normalize()
    );
    worldRotate(lower, delta);
    setWorldRotation(end, endRotation);
}

interface Effector {
    weight: number;
    goal: number;
    ease: number;
    point: THREE.Vector3;
    aim: Aim;
    /** Where the palm should face (world), if anywhere. */
    palm: THREE.Vector3 | null;
}
const effector = (): Effector => ({
    weight: 0,
    goal: 0,
    ease: 0.25,
    point: v(),
    aim: null,
    palm: null,
});

/**
 * The upper body layer for one avatar. `bone` finds normalized humanoid
 * bones (identity rest, facing +z in a T-pose). `root` is the avatar's
 * root: its world rotation is the body's facing.
 */
export function createUpperBody(options: {
    bone: Lookup;
    root: THREE.Object3D;
    /** A VRM 0 rig is turned half a turn; its local x and z flip. */
    vrm0?: boolean;
    /** The avatar's own eyes (three-vrm's `vrm.lookAt`), when it has them. */
    eyes?: { target?: THREE.Object3D | null } | null;
}) {
    const { bone, root } = options;
    const flip = options.vrm0 ? -1 : 1;
    const head = bone("head"),
        neck = bone("neck"),
        chest = bone("upperChest") || bone("chest"),
        spine = bone("spine");
    const arms = {} as Record<
        Side,
        {
            upper: THREE.Object3D | null;
            lower: THREE.Object3D | null;
            hand: THREE.Object3D | null;
            fingers: THREE.Object3D[][];
            thumb: THREE.Object3D[];
            grip: THREE.Object3D | null;
            held: THREE.Object3D | null;
            heldFrom: THREE.Object3D | null;
            heldScale: THREE.Vector3;
            reach: Effector;
            closure: number;
            closureGoal: number;
            /** A held ball's radius in world metres (0: not a ball). */
            ball: number;
            /** True when that radius is a handle's: a cylinder along the grip. */
            handle: boolean;
            /**
             * Set on the hand that helps the other hold its handle: the
             * holder's grip, and how far up it this hand takes it.
             */
            supporting: { grip: THREE.Object3D; at: number } | null;
            /** How far a held handle reaches up its +y (metres), once read. */
            length: number | null;
        }
    >;
    for (const side of ["left", "right"] as Side[]) {
        const fingers = FINGERS.map((f) =>
            PHALANGES.map((p) => bone(`${side}${f}${p}`)).filter(Boolean)
        ) as THREE.Object3D[][];
        const thumb = ["Metacarpal", "Proximal", "Distal"]
            .map((p) => bone(`${side}Thumb${p}`))
            .filter(Boolean) as THREE.Object3D[];
        arms[side] = {
            upper: bone(`${side}UpperArm`),
            lower: bone(`${side}LowerArm`),
            hand: bone(`${side}Hand`),
            fingers,
            thumb,
            grip: null,
            held: null,
            heldFrom: null,
            heldScale: new THREE.Vector3(1, 1, 1),
            reach: effector(),
            closure: 0,
            closureGoal: 0,
            ball: 0,
            handle: false,
            supporting: null,
            length: null,
        };
    }
    const legs = {} as Record<
        Side,
        {
            upper: THREE.Object3D | null;
            lower: THREE.Object3D | null;
            foot: THREE.Object3D | null;
            reach: Effector;
        }
    >;
    for (const side of ["left", "right"] as Side[])
        legs[side] = {
            upper: bone(`${side}UpperLeg`),
            lower: bone(`${side}LowerLeg`),
            foot: bone(`${side}Foot`),
            reach: effector(),
        };
    /** A hand carried off the clip's path (world metres), and how much. */
    const nudges = {
        left: { offset: new THREE.Vector3(), weight: 0 },
        right: { offset: new THREE.Vector3(), weight: 0 },
    } as Record<Side, { offset: THREE.Vector3; weight: number }>;
    /** The trunk turned about the vertical on top of the clip (radians). */
    let bodyTurn = 0;
    const look = effector();
    look.ease = 0.3;
    let lookYaw = 0,
        lookPitch = 0,
        useEyes = true;
    const eyeTarget = new THREE.Object3D();
    eyeTarget.name = "look-target";

    // Every bone this layer turns, with its pose before the layer.
    const touched = new Set<THREE.Object3D>();
    for (const node of [head, neck, chest, spine]) if (node) touched.add(node);
    for (const leg of Object.values(legs))
        for (const node of [leg.upper, leg.lower, leg.foot])
            if (node) touched.add(node);
    for (const arm of Object.values(arms)) {
        for (const node of [arm.upper, arm.lower, arm.hand])
            if (node) touched.add(node);
        for (const chain of arm.fingers) for (const n of chain) touched.add(n);
        for (const n of arm.thumb) touched.add(n);
    }
    const saved = Array.from(touched, (node) => ({ node, rotation: q() }));
    let applied = false;

    const rootRotation = q(),
        inverseRoot = q(),
        headAt = v(),
        local = v(),
        axis = v(),
        turn = q(),
        hint = v();

    // How far each joint of a finger (and of the thumb) turns in a fist.
    const FINGER_CURL = [1.25, 1.35, 0.9],
        THUMB_CURL = [0.35, 0.45, 0.4],
        CURL_Z = new THREE.Vector3(0, 0, 1),
        CURL_Y = new THREE.Vector3(0, 1, 0);
    /** Skin over the bone: a fingertip's bone stops this far off a surface. */
    const SKIN = 0.008;
    /** How far a thumb turns toward a ball to lie on it. */
    const THUMB_REACH = 1.0;
    const palmTurn = q(),
        palmNone = q(),
        palmParent = q();
    const handleAxis = v(),
        ballCentre = v(),
        joint = v(),
        step3 = v(),
        chainTurn = q(),
        thumbBone = q();
    /** A held ball in its hand's own space: centre and radius (with skin). */
    const ballInHand = (arm: (typeof arms)[Side]) => {
        if (!arm.grip || !arm.held || arm.held.parent !== arm.grip) return null;
        ballCentre
            .copy(arm.held.position)
            .multiply(arm.grip.scale)
            .applyQuaternion(arm.grip.quaternion)
            .add(arm.grip.position);
        // The grip's scale is one over the hand's world scale.
        return {
            centre: ballCentre,
            radius: (arm.ball + SKIN) * arm.grip.scale.x,
            // A handle runs along the grip's +y.
            along: arm.handle
                ? handleAxis.set(0, 1, 0).applyQuaternion(arm.grip.quaternion)
                : null,
        };
    };
    /**
     * How far a finger closes (0 open .. 1 a fist) before any of it would
     * be inside the ball: the furthest curl that leaves every joint and
     * the tip on or outside the surface.
     */
    const touch = (
        chain: THREE.Object3D[],
        ball: {
            centre: THREE.Vector3;
            radius: number;
            along: THREE.Vector3 | null;
        },
        curl: number[],
        about: THREE.Vector3,
        sign: number,
        /** A turn of the whole chain in the hand's space, before the curl. */
        lifted: THREE.Quaternion | null = null
    ) => {
        if (
            !chain.length ||
            (chain[0].parent !== arms.left.hand &&
                chain[0].parent !== arms.right.hand)
        )
            return 1;
        const clear = (k: number) => {
            joint.copy(chain[0].position);
            if (lifted) chainTurn.copy(lifted);
            else chainTurn.identity();
            let nearest = Infinity;
            for (let i = 0; i < chain.length; i++) {
                chainTurn
                    .multiply(chain[i].quaternion)
                    .multiply(
                        turn.setFromAxisAngle(about, sign * k * (curl[i] ?? 0))
                    );
                // The next joint, or past the last bone, the fingertip.
                const next = chain[i + 1] ?? chain[i].children[0];
                if (next) step3.copy(next.position);
                else step3.copy(chain[i].position).multiplyScalar(0.8);
                joint.add(step3.applyQuaternion(chainTurn));
                step3.copy(joint).sub(ball.centre);
                if (ball.along)
                    step3.addScaledVector(ball.along, -step3.dot(ball.along));
                nearest = Math.min(nearest, step3.length());
            }
            return nearest - ball.radius;
        };
        // `lo` is clear of the ball, `hi` is not.
        let lo = 0,
            hi = 1;
        if (clear(0) <= 0) return 0;
        if (clear(1) >= 0) return 1;
        for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2;
            if (clear(mid) > 0) lo = mid;
            else hi = mid;
        }
        return lo;
    };

    /**
     * A thumb round a ball: each bone in turn swings across itself, toward
     * the ball or away from it, until its far end lies on the surface.
     */
    const wrapThumb = (
        chain: THREE.Object3D[],
        ball: { centre: THREE.Vector3; radius: number },
        weight: number
    ) => {
        joint.copy(chain[0].position);
        chainTurn.identity();
        for (let i = 0; i < chain.length; i++) {
            const next = chain[i + 1] ?? chain[i].children[0];
            if (next) step3.copy(next.position);
            else step3.copy(chain[i].position).multiplyScalar(0.8);
            // The bone as the clips left it, in the hand's space.
            thumbBone.copy(chainTurn).multiply(chain[i].quaternion);
            local.copy(step3).applyQuaternion(thumbBone);
            hint.copy(joint).sub(ball.centre);
            axis.crossVectors(local, hint);
            let angle = 0;
            if (axis.lengthSq() > 1e-10) {
                axis.normalize();
                const clear = (a: number) =>
                    local
                        .copy(step3)
                        .applyQuaternion(
                            turn.setFromAxisAngle(axis, a).multiply(thumbBone)
                        )
                        .add(joint)
                        .distanceTo(ball.centre) - ball.radius;
                let lo = -THUMB_REACH,
                    hi = 1.4;
                if (clear(lo) > 0) hi = lo;
                else
                    for (let n = 0; n < 9; n++) {
                        const mid = (lo + hi) / 2;
                        if (clear(mid) > 0) hi = mid;
                        else lo = mid;
                    }
                angle = hi * weight;
            }
            turn.setFromAxisAngle(axis, angle).multiply(thumbBone);
            joint.add(local.copy(step3).applyQuaternion(turn));
            chain[i].quaternion.copy(chainTurn.invert().multiply(turn));
            chainTurn.copy(turn);
        }
    };

    const hips = bone("hips");
    const heldAt = v(),
        pushed = v(),
        partA = v(),
        partB = v(),
        nearestOn = v();
    /**
     * How far a ball at a point (world) must move to be out of the trunk
     * and the thighs. Returns false when it already is.
     */
    const outOfBody = (
        at: THREE.Vector3,
        radius: number,
        out: THREE.Vector3
    ) => {
        const l = legs.left.upper,
            r = legs.right.upper;
        if (!hips || !l || !r) return false;
        l.getWorldPosition(partA);
        r.getWorldPosition(partB);
        // Half the width between the hip joints sizes the body.
        const half = partA.distanceTo(partB) / 2;
        out.set(0, 0, 0);
        const part = (
            from: THREE.Object3D | null,
            to: THREE.Object3D | null,
            thick: number
        ) => {
            if (!from || !to) return;
            from.getWorldPosition(partA);
            to.getWorldPosition(partB).sub(partA);
            const along = clamp(
                nearestOn.copy(at).add(out).sub(partA).dot(partB) /
                    Math.max(1e-8, partB.lengthSq()),
                0,
                1
            );
            nearestOn
                .copy(at)
                .add(out)
                .sub(partA)
                .addScaledVector(partB, -along);
            const gap = nearestOn.length();
            const inside = thick + radius - gap;
            if (inside > 0 && gap > 1e-5)
                out.addScaledVector(nearestOn, inside / gap);
        };
        part(hips, chest ?? neck ?? head, half * 1.9);
        part(l, legs.left.lower, half * 1.1);
        part(r, legs.right.lower, half * 1.1);
        return out.lengthSq() > 1e-10;
    };

    const tip = v(),
        pivot = v(),
        headAt2 = v(),
        closest = v(),
        away = v(),
        box = new THREE.Box3(),
        boxPart = new THREE.Box3(),
        inverseHeld = new THREE.Matrix4(),
        skull: Capsule = {
            name: "head",
            a: v(),
            b: v(),
            radius: 0,
        };
    /** Most the wrist turns a held handle toward where it was sent (radians). */
    const WRIST_TAKES = 0.5;
    /** Most a wrist turns a handle out of the head in one frame (radians). */
    const KEEP_OUT_MOST = 1.2;
    /**
     * Turn a held handle out of the head. Returns true when it turned.
     * The head is a ball above the head bone, sized from the shoulders.
     */
    /** A held thing's length along its own +y, from the grip (metres). */
    const heldLength = (arm: (typeof arms)[Side]) => {
        const held = arm.held!;
        if (arm.length === null) {
            held.updateWorldMatrix(true, true);
            inverseHeld.copy(held.matrixWorld).invert();
            box.makeEmpty();
            held.traverse((o) => {
                const mesh = o as THREE.Mesh;
                if (!mesh.geometry) return;
                if (!mesh.geometry.boundingBox)
                    mesh.geometry.computeBoundingBox();
                boxPart
                    .copy(mesh.geometry.boundingBox!)
                    .applyMatrix4(mesh.matrixWorld)
                    .applyMatrix4(inverseHeld);
                box.union(boxPart);
            });
            arm.length = box.isEmpty() ? 0 : Math.max(0, box.max.y);
        }
        return arm.length;
    };
    const keepOut = (arm: (typeof arms)[Side]) => {
        const held = arm.held!;
        if (!head || !neck || (arm.ball && !arm.handle)) return false;
        if (heldLength(arm) < 0.25) return false;
        if (!hips) return false;
        hips.getWorldPosition(partA);
        head.getWorldPosition(headAt2);
        neck.getWorldPosition(local);
        const k = partA.distanceTo(headAt2) / HIPS_TO_HEAD;
        headCapsule(headAt2, local, k, skull);
        // The handle's own thickness and a little air.
        const room = skull.radius + 0.04 * k;
        let turned = false;
        let total = 0;
        for (let pass = 0; pass < 4; pass++) {
            held.updateWorldMatrix(true, false);
            held.localToWorld(pivot.set(0, 0, 0));
            held.localToWorld(tip.set(0, arm.length, 0));
            away.subVectors(tip, pivot);
            // The point of the handle (past the hand) nearest the skull,
            // and the skull's axis point nearest it.
            let gap = Infinity,
                reach = 0;
            // From 12 cm up the handle (the hand's own width), as the
            // check measures it.
            const from = Math.min(0.25, 0.12 / arm.length);
            for (let i = 0; i <= 16; i++) {
                const u = from + ((1 - from) * i) / 16;
                local.copy(pivot).addScaledVector(away, u);
                partB.subVectors(skull.b, skull.a);
                const w = clamp(
                    nearestOn.subVectors(local, skull.a).dot(partB) /
                        Math.max(1e-8, partB.lengthSq()),
                    0,
                    1
                );
                nearestOn.copy(skull.a).addScaledVector(partB, w);
                const g = local.distanceTo(nearestOn) - room;
                if (g < gap) {
                    gap = g;
                    reach = away.length() * u;
                    closest.copy(local);
                    headAt2.copy(nearestOn);
                }
            }
            if (gap >= 0 || reach < 1e-3 || total >= KEEP_OUT_MOST) break;
            // Turn about the axis that swings that point straight away
            // from the skull.
            local.subVectors(closest, headAt2);
            if (local.lengthSq() < 1e-8) local.set(0, 1, 0);
            axis.crossVectors(away, local);
            if (axis.lengthSq() < 1e-10) break;
            axis.normalize();
            const angle = Math.min(KEEP_OUT_MOST - total, -gap / reach + 0.02);
            // About the wrist, a hand's width behind the grip: the next
            // pass measures again and turns the rest.
            worldRotate(arm.hand!, turn.setFromAxisAngle(axis, angle));
            total += angle;
            turned = true;
        }
        return turned;
    };

    /** Most a held handle carries its hand off the body in one frame (metres, 1.75 m body). */
    const KEEP_OFF_MOST = 0.3;
    const offFrom = v(),
        offTo = v(),
        offAt = v(),
        offOn = v(),
        offAxis = v();
    /**
     * Carry the hand so a held handle stays out of the trunk, the neck and
     * the other arm (the head turns it instead: `keepOut`). The hand moves
     * straight away from the part by as much as the handle would be in,
     * keeping its turn, so the racket goes by in front of the body. A
     * softer, shorter swing draws the racket in across the body; this
     * keeps it outside. Returns true when it moved.
     */
    const pushOff = (arm: (typeof arms)[Side], side: Side) => {
        const held = arm.held!;
        if (!arm.hand || !arm.upper || !arm.lower || !hips || !head)
            return false;
        if (arm.ball && !arm.handle) return false;
        const length = heldLength(arm);
        if (length < 0.25) return false;
        hips.getWorldPosition(offFrom);
        head.getWorldPosition(offTo);
        const k = offFrom.distanceTo(offTo) / HIPS_TO_HEAD;
        const other = arms[side === "left" ? "right" : "left"];
        const parts: Array<
            [THREE.Object3D | null, THREE.Object3D | null, number]
        > = [
            [hips, chest ?? neck, 0.13],
            [chest, head, 0.06],
        ];
        if (!other.supporting) parts.push([other.upper, other.lower, 0.045]);
        // The handle's own thickness (as the racket atelier measures it)
        // and a little air.
        const room = 0.03 + 0.015 * k;
        const from = Math.min(0.25, 0.12 / length);
        let moved = false,
            total = 0;
        for (let pass = 0; pass < 3; pass++) {
            held.updateWorldMatrix(true, false);
            held.localToWorld(pivot.set(0, 0, 0));
            held.localToWorld(tip.set(0, length, 0));
            away.subVectors(tip, pivot);
            let gap = Infinity;
            for (const [a, b, radius] of parts) {
                if (!a || !b) continue;
                a.getWorldPosition(offFrom);
                b.getWorldPosition(offTo);
                offAxis.subVectors(offTo, offFrom);
                for (let i = 0; i <= 16; i++) {
                    const u = from + ((1 - from) * i) / 16;
                    local.copy(pivot).addScaledVector(away, u);
                    const w = clamp(
                        partB.subVectors(local, offFrom).dot(offAxis) /
                            Math.max(1e-8, offAxis.lengthSq()),
                        0,
                        1
                    );
                    partB.copy(offFrom).addScaledVector(offAxis, w);
                    const g = local.distanceTo(partB) - radius * k - room;
                    if (g < gap) {
                        gap = g;
                        offAt.copy(local);
                        offOn.copy(partB);
                    }
                }
            }
            const most = KEEP_OFF_MOST * k - total;
            if (gap >= 0 || most <= 1e-4) break;
            // Straight away from the part; through its middle, forward.
            local.subVectors(offAt, offOn);
            if (local.lengthSq() < 1e-8)
                local.set(0, 0, 1).applyQuaternion(rootRotation);
            local.normalize();
            const by = Math.min(most, -gap + 0.005 * k);
            arm.upper.getWorldPosition(partA);
            arm.hand.getWorldPosition(offTo);
            arm.lower.getWorldPosition(hint);
            hint.sub(partA.add(offTo).multiplyScalar(0.5));
            if (hint.lengthSq() < 1e-8)
                hint.set(
                    side === "left" ? 0.45 : -0.45,
                    -1,
                    -0.35
                ).applyQuaternion(rootRotation);
            hint.normalize();
            offTo.addScaledVector(local, by);
            solveTwoBone(arm.upper, arm.lower, arm.hand, offTo, hint, 1);
            arm.hand.updateWorldMatrix(false, true);
            total += by;
            moved = true;
        }
        return moved;
    };
    /** Slowest a held handle's push off the body may grow or let go (m/s, 1.75 m body); faster when the racket itself moves faster. */
    const KEEP_OFF_SPEED = 3;
    const offBy = { left: v(), right: v() },
        offLast = { left: v(), right: v() },
        offSeen = { left: false, right: false },
        offStart = v(),
        offTip = v(),
        offWant = v();
    /**
     * `pushOff`, eased over frames: a racket swept into the body in one
     * frame (a finish handed back to standing) moved the hand 25 cm at
     * once. The push follows what is wanted at up to `KEEP_OFF_SPEED`,
     * and lets go the same way.
     */
    const keepOff = (arm: (typeof arms)[Side], side: Side, seconds: number) => {
        if (!arm.hand || !arm.upper || !arm.lower) return false;
        const had = offBy[side];
        arm.hand.getWorldPosition(offStart);
        // Where the held thing's far end is before the push: how fast the
        // racket itself is moving.
        const long = arm.held ? heldLength(arm) : 0;
        if (arm.held && long > 0) {
            arm.held.updateWorldMatrix(true, false);
            arm.held.localToWorld(offTip.set(0, long, 0));
        } else offTip.copy(offStart);
        pushOff(arm, side);
        arm.hand.getWorldPosition(offWant).sub(offStart);
        const k =
            hips && head
                ? hips
                      .getWorldPosition(offFrom)
                      .distanceTo(head.getWorldPosition(offTo)) / HIPS_TO_HEAD
                : 1;
        // As fast as the racket itself moves, though: a push no faster than
        // the racket already sweeps can't be seen as a snap, and a fast
        // finish (the head whipping round on the wrist) needs it at once.
        const dt = Math.max(seconds, 1 / 240);
        const swing = offSeen[side] ? offTip.distanceTo(offLast[side]) / dt : 0;
        offLast[side].copy(offTip);
        offSeen[side] = true;
        const most = Math.max(KEEP_OFF_SPEED * k, 1.5 * swing) * dt;
        local.subVectors(offWant, had);
        if (local.length() > most) local.setLength(most);
        had.add(local);
        if (had.distanceToSquared(offWant) > 1e-8) {
            arm.upper.getWorldPosition(partA);
            arm.hand.getWorldPosition(offTo);
            arm.lower.getWorldPosition(hint);
            hint.sub(partA.add(offTo).multiplyScalar(0.5));
            if (hint.lengthSq() < 1e-8)
                hint.set(
                    side === "left" ? 0.45 : -0.45,
                    -1,
                    -0.35
                ).applyQuaternion(rootRotation);
            hint.normalize();
            offTo.copy(offStart).add(had);
            solveTwoBone(arm.upper, arm.lower, arm.hand, offTo, hint, 1);
            arm.hand.updateWorldMatrix(false, true);
        }
        return had.lengthSq() > 1e-10;
    };

    const gripFrame = (side: Side, kind: "handle" | "palm" | "ball") => {
        const arm = arms[side];
        if (!arm.hand) return null;
        if (!arm.grip) {
            arm.grip = new THREE.Object3D();
            arm.grip.name = `${side}-grip`;
            arm.hand.add(arm.grip);
        }
        // The palm's middle, from the hand's own proportions: most of the
        // way to the knuckles, a little under.
        const knuckle = bone(`${side}MiddleProximal`);
        const s = side === "left" ? 1 : -1;
        if (knuckle && knuckle.parent === arm.hand)
            arm.grip.position
                .copy(knuckle.position)
                .multiplyScalar(0.75)
                .add(
                    local.set(
                        0,
                        -Math.abs(knuckle.position.x || 0.08) * 0.35,
                        0
                    )
                );
        else arm.grip.position.set(s * flip * 0.07, -0.025, 0);
        // In a T-pose the fingers point out along x, the palm faces down
        // and the thumb forward (+z). A handle runs along the thumb side.
        arm.grip.quaternion.setFromEuler(
            kind === "handle"
                ? new THREE.Euler(Math.PI / 2, 0, 0)
                : new THREE.Euler(Math.PI, 0, 0)
        );
        if (flip < 0)
            arm.grip.quaternion.premultiply(
                turn.setFromAxisAngle(axis.set(0, 1, 0), Math.PI)
            );
        return arm.grip;
    };

    const gripAt = v(),
        gripTurn = q(),
        handTurn = q(),
        wrist = v();
    /**
     * Put a hand on the other's handle: its grip lined up with the
     * holder's, `at` up the handle, the wrist where that grip needs it.
     */
    const support = (arm: (typeof arms)[Side], side: Side, weight: number) => {
        const { grip: holder, at } = arm.supporting!;
        const own = gripFrame(side, "handle");
        if (!own || !arm.upper || !arm.lower || !arm.hand) return;
        holder.updateWorldMatrix(true, false);
        holder.localToWorld(gripAt.set(0, at, 0));
        holder.getWorldQuaternion(gripTurn);
        // The hand turned so its grip faces as the holder's does.
        handTurn.copy(gripTurn).multiply(turn.copy(own.quaternion).invert());
        // The elbow bends the way the clip bends it: a fixed hint swung it
        // out sideways on the way to the handle.
        arm.upper.getWorldPosition(partA);
        arm.hand.getWorldPosition(local);
        arm.lower.getWorldPosition(hint);
        hint.sub(partA.add(local).multiplyScalar(0.5));
        if (hint.lengthSq() < 1e-6)
            hint.set(side === "left" ? 0.45 : -0.45, -1, -0.35).applyQuaternion(
                rootRotation
            );
        hint.normalize();
        for (let pass = 0; pass < 2; pass++) {
            // Where the wrist goes for the grip to land on the handle.
            arm.hand.updateWorldMatrix(true, false);
            arm.hand.getWorldScale(local);
            wrist
                .copy(own.position)
                .multiply(local)
                .applyQuaternion(handTurn)
                .negate()
                .add(gripAt);
            solveTwoBone(arm.upper, arm.lower, arm.hand, wrist, hint, weight);
            arm.hand.parent!.getWorldQuaternion(palmParent);
            arm.hand.getWorldQuaternion(turn);
            turn.slerp(handTurn, weight);
            arm.hand.quaternion.copy(palmParent.invert().multiply(turn));
        }
        // Let go, the hand eases back to its clip from the handle, not
        // from wherever it last reached.
        arm.reach.point.copy(wrist);
    };

    const layer = {
        /** Look at a point or an object (null: look where the clips look). */
        lookAt(aim: Aim, opts: LookOptions = {}) {
            look.aim = aim ?? null;
            look.goal = aim ? clamp(opts.weight ?? 1, 0, 1) : 0;
            useEyes = opts.eyes !== false;
            if (aim) pointAt(aim, look.point);
        },
        /** A foot goes to a point (a wall, a rung, a pedal); null lets go. */
        reachFoot(side: Side, aim: Aim, opts: ReachOptions = {}) {
            const r = legs[side].reach;
            r.aim = aim ?? null;
            r.goal = aim ? clamp(opts.weight ?? 1, 0, 1) : 0;
            r.ease = opts.ease ?? 0.25;
            if (aim) pointAt(aim, r.point);
        },
        /** A hand reaches for a point or an object (null: let go of the reach). */
        reach(side: Side, aim: Aim, opts: ReachOptions = {}) {
            const r = arms[side].reach;
            r.aim = aim ?? null;
            r.goal = aim ? clamp(opts.weight ?? 1, 0, 1) : 0;
            r.ease = opts.ease ?? 0.25;
            if (aim)
                r.palm =
                    opts.palm === "up"
                        ? new THREE.Vector3(0, 1, 0)
                        : opts.palm === "down"
                        ? new THREE.Vector3(0, -1, 0)
                        : opts.palm
                        ? opts.palm.clone().normalize()
                        : null;
            if (aim) pointAt(aim, r.point);
        },
        /**
         * Put an object in a hand (null: let go; the object stays where it
         * is in the world, in the parent it came from). The fingers close
         * on it.
         */
        hold(
            side: Side,
            object: THREE.Object3D | null,
            opts: HoldOptions = {}
        ) {
            const arm = arms[side];
            if (arm.held !== object) layer.support(side, null);
            if (arm.held && arm.held !== object) {
                const was = arm.held;
                (arm.heldFrom ?? root.parent ?? root).attach(was);
                // Its own size again, whatever the avatar's scale became
                // while it was held.
                was.scale.copy(arm.heldScale);
                arm.held = arm.heldFrom = null;
                arm.closureGoal = 0;
                arm.ball = 0;
            }
            if (!object || arm.held === object) return;
            const grip = gripFrame(side, opts.grip ?? "handle");
            if (!grip) return;
            arm.heldFrom = opts.home ?? object.parent;
            arm.held = object;
            arm.heldScale.copy(object.scale);
            grip.add(object);
            object.position.copy(opts.offset ?? local.set(0, 0, 0));
            if (opts.rotation) object.quaternion.setFromEuler(opts.rotation);
            else object.quaternion.identity();
            if (opts.lean && arm.hand) {
                // Toward the fingers, in the grip's own plane: the
                // knuckles' direction seen from the grip.
                const knuckle = bone(`${side}MiddleProximal`);
                if (knuckle && knuckle.parent === arm.hand)
                    local.copy(knuckle.position);
                else local.set((side === "left" ? 1 : -1) * flip, 0, 0);
                local.applyQuaternion(turn.copy(grip.quaternion).invert());
                local.z = 0;
                if (local.lengthSq() > 1e-10) {
                    local.normalize();
                    // +y turns about the palm's normal toward the fingers.
                    const angle = -Math.sign(local.x || 1) * opts.lean;
                    object.quaternion.premultiply(
                        turn.setFromAxisAngle(axis.set(0, 0, 1), angle)
                    );
                }
            }
            arm.closureGoal = opts.grip === "palm" ? 0.25 : 1;
            arm.ball = 0;
            arm.length = null;
            if (opts.grip === "ball") {
                // The grip frame is in world metres (it undoes the
                // avatar's scale each frame): the centre sits one radius
                // out of the palm, so the surface touches the skin. Each
                // finger then closes until it lies on the ball (update).
                arm.ball = Math.max(0.005, opts.radius ?? 0.05);
                object.position.y += arm.ball;
            }
            arm.handle = false;
            if ((opts.grip ?? "handle") === "handle" && opts.radius) {
                // The handle's side on the palm (the grip's +z is out of
                // the palm), the fingers wrapped round it.
                arm.ball = Math.max(0.004, opts.radius);
                arm.handle = true;
                object.position.z += arm.ball;
            }
        },
        /** Close (1) or open (0) a hand, holding nothing. */
        grip(side: Side, amount: number) {
            arms[side].closureGoal = clamp(amount, 0, 1);
        },
        /**
         * The other hand takes the handle that `side` holds too, `at`
         * metres up it (a two-handed backhand, a bat, an axe); null lets
         * go. It lines up with the holding hand's grip and closes on the
         * handle, wherever the clip took the holding hand.
         */
        support(side: Side, at: number | null, opts: { ease?: number } = {}) {
            const other = arms[side === "left" ? "right" : "left"];
            const r = other.reach;
            if (at === null || at === undefined || !arms[side].held) {
                if (other.supporting) {
                    other.supporting = null;
                    r.goal = 0;
                    if (opts.ease !== undefined) r.ease = opts.ease;
                    other.closureGoal = 0;
                }
                return;
            }
            const grip = arms[side].grip;
            if (!grip) return;
            other.supporting = { grip, at };
            r.aim = null;
            r.palm = null;
            r.goal = 1;
            r.ease = opts.ease ?? 0.15;
            other.closureGoal = 0.9;
        },
        held(side: Side) {
            return arms[side].held;
        },
        /** What the layer is doing, for sending to other players. */
        state(): UpperBodyState {
            const pick = (e: Effector) => (e.goal > 0 ? e.point.clone() : null);
            return {
                look: pick(look),
                reach: {
                    left: pick(arms.left.reach),
                    right: pick(arms.right.reach),
                },
                foot: {
                    left: pick(legs.left.reach),
                    right: pick(legs.right.reach),
                },
                hold: { left: arms.left.held, right: arms.right.held },
                grip: {
                    left: arms.left.closureGoal,
                    right: arms.right.closureGoal,
                },
            };
        },
        /** True when nothing is asked of the layer and it has eased out. */
        get idle() {
            return (
                look.weight + look.goal < 1e-4 &&
                Object.values(arms).every(
                    (arm) =>
                        arm.reach.weight + arm.reach.goal < 1e-4 &&
                        arm.closure + arm.closureGoal < 1e-4
                ) &&
                Object.values(legs).every(
                    (leg) => leg.reach.weight + leg.reach.goal < 1e-4
                ) &&
                nudges.left.weight < 1e-4 &&
                nudges.right.weight < 1e-4 &&
                Math.abs(bodyTurn) < 1e-4
            );
        },
        /**
         * Carry a hand off the path its clip gives it, by `offset` (world
         * metres), `weight` of the way (0..1). Set each frame: a stroke
         * bent to a ball (`planStrike`). What the hand holds goes with it.
         */
        nudge(side: Side, offset: THREE.Vector3 | null, weight = 1) {
            const n = nudges[side];
            if (!offset || !(weight > 0)) n.weight = 0;
            else {
                n.offset.copy(offset);
                n.weight = clamp(weight, 0, 1);
            }
        },
        /**
         * Turn the trunk about the vertical on top of the clip, shared
         * between the spine and the chest (radians, + to the left). Set
         * each frame; 0 lets go.
         */
        turnBody(radians: number) {
            bodyTurn = Number.isFinite(radians) ? radians : 0;
        },
        /** Before the clips are sampled: undo last frame's layer. */
        restore() {
            if (!applied) return;
            for (const s of saved) s.node.quaternion.copy(s.rotation);
            applied = false;
        },
        /** After the clips (and the legs), before the meshes follow the bones. */
        update(seconds: number) {
            const step = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 0.1);
            // Ease every effector toward its goal.
            look.weight = toward(look.weight, look.goal, step / look.ease);
            for (const arm of Object.values(arms)) {
                const r = arm.reach;
                r.weight = toward(r.weight, r.goal, step / r.ease);
                arm.closure = approach(arm.closure, arm.closureGoal, 12, step);
            }
            for (const leg of Object.values(legs))
                leg.reach.weight = toward(
                    leg.reach.weight,
                    leg.reach.goal,
                    step / leg.reach.ease
                );
            if (layer.idle) {
                if (options.eyes && options.eyes.target === eyeTarget)
                    options.eyes.target = null;
                return;
            }
            for (const s of saved) s.rotation.copy(s.node.quaternion);
            applied = true;
            root.updateWorldMatrix(true, true);
            root.getWorldQuaternion(rootRotation);
            inverseRoot.copy(rootRotation).invert();

            // Head, neck and chest share the turn toward what it looks at.
            if (look.aim) pointAt(look.aim, look.point);
            let yaw = 0,
                pitch = 0;
            if (head && look.weight > 1e-4) {
                head.getWorldPosition(headAt);
                local
                    .subVectors(look.point, headAt)
                    .applyQuaternion(inverseRoot);
                const flat = Math.hypot(local.x, local.z);
                yaw = Math.atan2(local.x, local.z);
                pitch = Math.atan2(-local.y, Math.max(1e-4, flat));
                // Behind the shoulder: the head stops turning, it doesn't spin.
                const behind = clamp((Math.abs(yaw) - 1.75) / 0.6, 0, 1);
                yaw = clamp(yaw, -1.3, 1.3) * (1 - behind);
                pitch = clamp(pitch, -0.6, 0.75) * (1 - behind);
            }
            lookYaw = approach(lookYaw, yaw * smooth(look.weight), 10, step);
            lookPitch = approach(
                lookPitch,
                pitch * smooth(look.weight),
                10,
                step
            );
            const share = (
                node: THREE.Object3D | null,
                y: number,
                p: number
            ) => {
                if (!node) return;
                if (Math.abs(y) > 1e-5) {
                    axis.set(0, 1, 0).applyQuaternion(rootRotation);
                    worldRotate(node, turn.setFromAxisAngle(axis, y));
                }
                if (Math.abs(p) > 1e-5) {
                    // Pitch about the axis across the face after the turn.
                    axis.set(1, 0, 0)
                        .applyQuaternion(
                            turn.setFromAxisAngle(local.set(0, 1, 0), lookYaw)
                        )
                        .applyQuaternion(rootRotation);
                    worldRotate(node, turn.setFromAxisAngle(axis, p));
                }
            };
            share(chest, lookYaw * 0.2, lookPitch * 0.1);
            share(neck, lookYaw * 0.35, lookPitch * 0.35);
            share(head, lookYaw * 0.45, lookPitch * 0.55);
            if (options.eyes) {
                if (look.weight > 0.5 && useEyes && look.aim) {
                    eyeTarget.position.copy(look.point);
                    eyeTarget.updateMatrixWorld();
                    options.eyes.target = eyeTarget;
                } else if (options.eyes.target === eyeTarget)
                    options.eyes.target = null;
            }

            // The trunk turned toward where a shot goes: arms and head
            // turn with it.
            if (Math.abs(bodyTurn) > 1e-4) {
                axis.set(0, 1, 0).applyQuaternion(rootRotation);
                const parts = [spine, chest].filter(Boolean);
                for (const node of parts)
                    worldRotate(
                        node!,
                        turn.setFromAxisAngle(axis, bodyTurn / parts.length)
                    );
            }

            // Feet go where they are sent; knees bend forward.
            for (const side of ["left", "right"] as Side[]) {
                const leg = legs[side];
                const r = leg.reach;
                if (r.aim) pointAt(r.aim, r.point);
                if (r.weight > 1e-4 && leg.upper && leg.lower && leg.foot) {
                    hint.set(side === "left" ? 0.15 : -0.15, 0, 1)
                        .applyQuaternion(rootRotation)
                        .normalize();
                    solveTwoBone(
                        leg.upper,
                        leg.lower,
                        leg.foot,
                        r.point,
                        hint,
                        smooth(r.weight)
                    );
                }
            }

            // Arms reach; the elbow bends down and out. A hand that helps
            // hold the other's handle goes last, once the handle is where
            // the holding hand put it.
            for (const side of (arms.left.supporting
                ? ["right", "left"]
                : ["left", "right"]) as Side[]) {
                const arm = arms[side];
                const r = arm.reach;
                if (r.aim) pointAt(r.aim, r.point);
                if (
                    arm.supporting &&
                    r.weight > 1e-4 &&
                    arm.upper &&
                    arm.lower &&
                    arm.hand
                )
                    support(arm, side, smooth(r.weight));
                else if (
                    nudges[side].weight > 1e-4 &&
                    arm.upper &&
                    arm.lower &&
                    arm.hand
                ) {
                    // Off the clip's own path by the nudge, the elbow bent
                    // the way the clip bends it (up on a take-back).
                    arm.upper.getWorldPosition(partA);
                    arm.hand.getWorldPosition(local);
                    arm.lower.getWorldPosition(hint);
                    hint.sub(partA.add(local).multiplyScalar(0.5));
                    if (hint.lengthSq() < 1e-8)
                        hint.set(
                            side === "left" ? 0.45 : -0.45,
                            -1,
                            -0.35
                        ).applyQuaternion(rootRotation);
                    hint.normalize();
                    // A reach still letting go shares the hand with the
                    // nudge: the nudge grows as the reach fades. Waiting
                    // for the reach to end, the nudge came in all at once.
                    const reaching = r.weight > 1e-4 ? smooth(r.weight) : 0;
                    const nudged = nudges[side].weight * (1 - reaching);
                    local.addScaledVector(nudges[side].offset, nudged);
                    if (reaching > 0) local.lerp(r.point, reaching);
                    // Where a held handle's tip is meant to end up: moved
                    // with the hand.
                    const long =
                        arm.held && !(arm.ball && !arm.handle)
                            ? heldLength(arm)
                            : 0;
                    if (long >= 0.25) {
                        arm.held!.updateWorldMatrix(true, false);
                        arm.held!.localToWorld(tip.set(0, long, 0));
                        tip.addScaledVector(nudges[side].offset, nudged);
                    }
                    solveTwoBone(
                        arm.upper,
                        arm.lower,
                        arm.hand,
                        local,
                        hint,
                        1
                    );
                    // What the arm can't reach, the wrist takes: the
                    // racket's head tips toward where it was sent (a low
                    // ball, a wide one).
                    const wrist = WRIST_TAKES * (1 - reaching);
                    if (long >= 0.25 && wrist > 1e-3) {
                        arm.hand.updateWorldMatrix(false, true);
                        arm.held!.updateWorldMatrix(true, false);
                        arm.hand.getWorldPosition(pivot);
                        arm.held!.localToWorld(away.set(0, long, 0));
                        if (away.distanceToSquared(tip) > 1e-4) {
                            away.sub(pivot).normalize();
                            closest.subVectors(tip, pivot).normalize();
                            turn.setFromUnitVectors(away, closest);
                            const angle = 2 * Math.acos(clamp(turn.w, -1, 1));
                            if (angle > wrist)
                                turn.slerp(palmNone, 1 - wrist / angle);
                            worldRotate(arm.hand, turn);
                            arm.hand.updateWorldMatrix(false, true);
                        }
                    }
                } else if (
                    r.weight > 1e-4 &&
                    arm.upper &&
                    arm.lower &&
                    arm.hand
                ) {
                    hint.set(side === "left" ? 0.45 : -0.45, -1, -0.35)
                        .applyQuaternion(rootRotation)
                        .normalize();
                    solveTwoBone(
                        arm.upper,
                        arm.lower,
                        arm.hand,
                        r.point,
                        hint,
                        smooth(r.weight)
                    );
                    // The palm turned to face where the game said. In a
                    // T-pose the palm faces down, whichever hand it is.
                    if (r.palm) {
                        arm.hand.updateWorldMatrix(true, false);
                        arm.hand.getWorldQuaternion(turn);
                        local.set(0, -1, 0).applyQuaternion(turn);
                        palmTurn.setFromUnitVectors(local, r.palm);
                        palmTurn.slerp(palmNone, 1 - smooth(r.weight));
                        turn.premultiply(palmTurn);
                        arm.hand.parent!.getWorldQuaternion(palmParent);
                        arm.hand.quaternion.copy(
                            palmParent.invert().multiply(turn)
                        );
                    }
                }
                // A held handle (a racket, a bat) keeps out of the head:
                // the wrist turns it away by as much as it would be in.
                // Clips taken from a person without the racket swing it
                // through the face on the finish.
                if (arm.held && arm.hand && !arm.supporting) {
                    keepOff(arm, side, step);
                    if (keepOut(arm)) arm.hand.updateWorldMatrix(false, true);
                } else {
                    offBy[side].set(0, 0, 0);
                    offSeen[side] = false;
                }
                // A held ball stays out of the body: the hand moves out
                // by as much as the ball would be inside.
                if (
                    arm.ball &&
                    !arm.handle &&
                    arm.held &&
                    arm.upper &&
                    arm.lower &&
                    arm.hand
                )
                    for (let pass = 0; pass < 2; pass++) {
                        arm.held.updateWorldMatrix(true, false);
                        arm.held.getWorldPosition(heldAt);
                        if (!outOfBody(heldAt, arm.ball, pushed)) break;
                        arm.hand.getWorldPosition(local).add(pushed);
                        hint.set(side === "left" ? 0.45 : -0.45, -1, -0.35)
                            .applyQuaternion(rootRotation)
                            .normalize();
                        solveTwoBone(
                            arm.upper,
                            arm.lower,
                            arm.hand,
                            local,
                            hint,
                            1
                        );
                    }
                // Fingers curl toward the palm; round a ball, each one
                // only until it touches.
                if (arm.closure > 1e-4) {
                    const s = (side === "left" ? -1 : 1) * flip;
                    const ball = arm.ball && arm.held && ballInHand(arm);
                    arm.fingers.forEach((chain) => {
                        const k =
                            arm.closure *
                            (ball
                                ? touch(chain, ball, FINGER_CURL, CURL_Z, s)
                                : 1);
                        chain.forEach((node, i) => {
                            node.quaternion.multiply(
                                turn.setFromAxisAngle(
                                    CURL_Z,
                                    s * k * FINGER_CURL[i]
                                )
                            );
                        });
                    });
                    if (
                        ball &&
                        !ball.along &&
                        arm.thumb[0]?.parent === arm.hand
                    )
                        wrapThumb(arm.thumb, ball, arm.closure);
                    else {
                        const k =
                            arm.closure *
                            (ball
                                ? touch(arm.thumb, ball, THUMB_CURL, CURL_Y, -s)
                                : 1);
                        arm.thumb.forEach((node, i) => {
                            node.quaternion.multiply(
                                turn.setFromAxisAngle(
                                    CURL_Y,
                                    -s * k * THUMB_CURL[i]
                                )
                            );
                        });
                    }
                }
                // A held object keeps its own size, whatever the avatar's scale.
                if (arm.grip && arm.held) {
                    arm.grip.parent?.updateWorldMatrix(true, false);
                    arm.grip.parent?.getWorldScale(local);
                    arm.grip.scale.set(1 / local.x, 1 / local.y, 1 / local.z);
                }
            }
        },
        dispose() {
            layer.restore();
            for (const side of ["left", "right"] as Side[])
                layer.hold(side, null);
            if (options.eyes?.target === eyeTarget) options.eyes.target = null;
            for (const arm of Object.values(arms))
                arm.grip?.parent?.remove(arm.grip);
        },
    };
    return layer;
}

export type UpperBody = ReturnType<typeof createUpperBody>;
