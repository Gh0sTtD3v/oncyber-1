import type * as THREE from "three";
import type {
    LobbyMotionInput,
    LobbyClipMetadata,
    LobbyLocomotionPose,
} from "./locomotion";
import { createLobbyPosture } from "./lobbyPosture";

type MathLibrary = Pick<typeof THREE, "Vector3" | "Quaternion">;
type BoneLookup = (name: string) => THREE.Object3D | null;

/**
 * The height of the ground under a point of the world, looking down from
 * `top`, or null where there is none. In world units, like the avatar's
 * root. A game answers it with a physics ray; a space with its collider.
 */
export type GroundProbe = (x: number, z: number, top: number) => number | null;

export interface ProceduralRigOptions {
    /**
     * Where the ground is under each foot. Without it the rig takes the
     * floor to be flat at the root's height, as the lobby's floor is; with
     * it, feet stand on steps and slopes, the hips lower so the lower foot
     * reaches, and each sole tilts to the surface under it.
     */
    ground?: GroundProbe | null;
}

/** Small instance-transform offsets preserve the shared crowd atlas and draw calls. */
export function createCrowdPosture(math: MathLibrary, root: THREE.Object3D) {
    const posture = createLobbyPosture();
    const base = root.quaternion.clone();
    const rotation = new math.Quaternion();
    const x = new math.Vector3(1, 0, 0);
    const z = new math.Vector3(0, 0, 1);
    let adjusted = false;
    return (
        dt: number,
        motion?: LobbyMotionInput,
        sampled?: LobbyLocomotionPose
    ) => {
        const pose = posture.update(dt, motion);
        const moving = Math.abs(pose.pitch) + Math.abs(pose.roll) > 0.00001;
        if (!moving && !adjusted) return;
        adjusted = moving;
        root.quaternion.copy(base);
        if (!moving) return;
        // Full skeletons distribute these through hips/spine. Instances use a
        // smaller silhouette correction about their grounded origin instead.
        root.quaternion.multiply(
            rotation.setFromAxisAngle(x, pose.pitch * 0.3)
        );
        root.quaternion.multiply(
            rotation.setFromAxisAngle(
                z,
                pose.roll * 0.5 * (1 - (sampled?.turnWeight || 0))
            )
        );
    };
}

/**
 * Bounded two-bone IK on normalized VRM bones: flat floor by default, any
 * ground with `options.ground`. Constructor injection
 * keeps legacy and modern Three isolated. All scratch objects are allocated once.
 * Call restore BEFORE animation sampling; update AFTER sampling, BEFORE vrm.update.
 */
export function createProceduralRig(
    math: MathLibrary,
    root: THREE.Object3D,
    bone: BoneLookup,
    clips: Record<string, LobbyClipMetadata> = {},
    options: ProceduralRigOptions = {}
) {
    let ground = options.ground || null;
    const posture = createLobbyPosture();
    const hips = bone("hips");
    const chestCandidate = bone("chest") || bone("spine");
    const chest = chestCandidate !== hips ? chestCandidate : null;
    const v = () => new math.Vector3();
    const q = () => new math.Quaternion();
    const origin = v(),
        oldOrigin = v(),
        scale = v(),
        rootRotation = q();
    const hip = v(),
        knee = v(),
        foot = v(),
        target = v(),
        direction = v();
    const pole = v(),
        desiredKnee = v(),
        from = v(),
        to = v();
    const axis = v(),
        delta = q(),
        world = q(),
        parent = q(),
        footRotation = q();
    const legs = ["left", "right"].flatMap((side) => {
        const upper = bone(`${side}UpperLeg`);
        const lower = bone(`${side}LowerLeg`);
        const ankle = bone(`${side}Foot`);
        if (
            !upper ||
            !lower ||
            !ankle ||
            upper === lower ||
            lower === ankle ||
            upper === ankle
        )
            return [];
        // A malformed/custom rig degrades to posture rather than distorting limbs.
        if (!upper.children.includes(lower) || !lower.children.includes(ankle))
            return [];
        const ankleLocal = root.worldToLocal(ankle.getWorldPosition(v()));
        const sole = ankleLocal.y;
        const toes = bone(`${side}Toes`);
        const forward =
            toes && toes !== ankle
                ? root.worldToLocal(toes.getWorldPosition(v())).sub(ankleLocal)
                : v().set(0, 0, -1);
        forward.y = 0;
        if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
        forward.normalize();
        return [
            {
                side,
                upper,
                lower,
                ankle,
                sole,
                forward,
                anchor: v(),
                target: v(),
                orientation: q(),
                /** How the clip turns the foot this frame, before the lean. */
                authored: q(),
                animated: v(),
                previous: v(),
                weight: 0,
                locked: false,
                initialized: false,
                releaseTime: 0,
                /** Ground height under this foot over the root's, smoothed. */
                lift: 0,
                normal: v().set(0, 1, 0),
                tilt: q(),
                /** Walking: how far this step is steered along the way it faces. */
                plan: 0,
                /** Standing still: how far the foot moved to sit on one tread. */
                settle: 0,
                settleY: 0,
            },
        ];
    });
    const nodes = new Set<THREE.Object3D>();
    if (hips) nodes.add(hips);
    if (chest) nodes.add(chest);
    for (const leg of legs) {
        nodes.add(leg.upper);
        nodes.add(leg.lower);
        nodes.add(leg.ankle);
    }
    const bases = Array.from(nodes, (node) => ({ node, rotation: q() }));
    const up = v().set(0, 1, 0),
        probeAt = v(),
        side = v(),
        ahead = v();
    let hipsDrop = 0,
        loweredBy = 0;
    /**
     * The idle with its legs either way round: the idle clip stands with
     * one foot ahead, and the foot that was ahead when the walk stopped
     * stays ahead (the feet swap places when it isn't the clip's). On
     * stairs that puts the lead foot on the next step.
     */
    const stance = {
        lead: -1,
        weight: 0,
        swap: null as boolean | null,
        /** Which foot the idle clip stands with ahead, once seen (-1: not yet). */
        idleFront: -1,
        idleFor: 0,
    };
    let settleWeight = 0,
        stillFor = 0;
    /** Once the stop has played out, where the feet sit stays decided. */
    let seated: { wanted: number[]; heights: number[] } | null = null;
    const facing = v(),
        edge = v();
    let applied = false;
    let tracked = false;
    let strideNow = 1;
    let oldScale = 0;

    function restore() {
        if (!applied) return;
        for (const base of bases) base.node.quaternion.copy(base.rotation);
        if (hips && loweredBy) hips.position.y += loweredBy;
        loweredBy = 0;
        applied = false;
    }
    function release() {
        tracked = false;
        for (const leg of legs) {
            leg.locked = leg.initialized = false;
            leg.weight = leg.releaseTime = 0;
            leg.lift = 0;
            leg.normal.set(0, 1, 0);
            leg.tilt.identity();
        }
        hipsDrop = 0;
        strideNow = 1;
        stance.lead = -1;
        stance.weight = 0;
        stance.swap = null;
        stance.idleFor = 0;
        settleWeight = 0;
        stillFor = 0;
        seated = null;
        for (const leg of legs) leg.settle = leg.settleY = leg.plan = 0;
    }
    /**
     * How far along `dir` a foot at x, z must move to stand on one tread:
     * onto the next one when mostly over it, else back until the toe
     * clears the riser. 0 when heel and toe share a tread.
     */
    function seatShift(
        x: number,
        z: number,
        dir: THREE.Vector3,
        length: number,
        top: number
    ) {
        if (!ground) return 0;
        const at = (d: number) => {
            const y = ground!(x + dir.x * d, z + dir.z * d, top);
            return typeof y === "number" && Number.isFinite(y) ? y : null;
        };
        const heel = at(0);
        const toeReach = length * 0.25;
        const toe = at(toeReach);
        if (heel === null || toe === null) return 0;
        if (Math.abs(toe - heel) <= 0.05 * length) return 0;
        // A riser taller than a step is a wall or a drop: leave it.
        if (Math.abs(toe - heel) > 0.45 * length) return 0;
        let e = toeReach;
        for (let d = 0.02 * length; d < toeReach; d += 0.02 * length) {
            const g = at(d);
            if (g !== null && Math.abs(g - heel) > 0.05 * length) {
                e = d;
                break;
            }
        }
        const unit = length / 0.85;
        return e < toeReach * 0.5
            ? e + 0.03 * unit
            : -(toeReach - e) - 0.02 * unit;
    }
    function worldRotate(node: THREE.Object3D, rotation: THREE.Quaternion) {
        node.getWorldQuaternion(world);
        world.premultiply(rotation);
        if (node.parent) {
            node.parent.getWorldQuaternion(parent).invert();
            world.premultiply(parent);
        }
        node.quaternion.copy(world).normalize();
        node.updateWorldMatrix(false, true);
    }
    function rotate(
        node: THREE.Object3D,
        x: number,
        y: number,
        z: number,
        angle: number
    ) {
        if (Math.abs(angle) < 0.00001) return;
        axis.set(x, y, z).applyQuaternion(rootRotation);
        worldRotate(node, delta.setFromAxisAngle(axis, angle));
    }
    function pointBone(
        node: THREE.Object3D,
        oldDirection: THREE.Vector3,
        newDirection: THREE.Vector3
    ) {
        if (oldDirection.lengthSq() < 1e-10 || newDirection.lengthSq() < 1e-10)
            return;
        delta.setFromUnitVectors(
            oldDirection.normalize(),
            newDirection.normalize()
        );
        worldRotate(node, delta);
    }
    /**
     * The turn about straight up that takes a foot, as the clip has it
     * now, back to the way it pointed when it was planted.
     */
    function heldTurn(
        leg: (typeof legs)[number],
        now: THREE.Quaternion,
        out: THREE.Quaternion
    ) {
        out.copy(now).invert().premultiply(leg.orientation);
        // The part of that rotation about the vertical (its twist).
        out.set(0, out.y, 0, out.w);
        if (out.lengthSq() < 1e-10) return out.identity();
        return out.normalize();
    }
    function solve(leg: (typeof legs)[number]) {
        leg.upper.getWorldPosition(hip);
        leg.lower.getWorldPosition(knee);
        leg.ankle.getWorldPosition(foot);
        // A planted foot keeps the way it points while the hips turn over
        // it, and no more than that: it still rolls from heel to toe as
        // the clip has it. Held whole, it stayed as it landed, toes up.
        leg.ankle
            .getWorldQuaternion(footRotation)
            .slerp(
                delta
                    .copy(leg.authored)
                    .premultiply(heldTurn(leg, leg.authored, parent)),
                leg.weight
            )
            .premultiply(leg.tilt);
        const upperLength = hip.distanceTo(knee);
        const lowerLength = knee.distanceTo(foot);
        if (Math.min(upperLength, lowerLength) < 1e-5) return;
        target.copy(leg.target);
        direction.subVectors(target, hip);
        const distance = Math.max(
            Math.abs(upperLength - lowerLength) + 1e-5,
            Math.min(upperLength + lowerLength - 1e-5, direction.length())
        );
        if (direction.lengthSq() < 1e-10) return;
        direction.normalize();
        target.copy(hip).addScaledVector(direction, distance);
        // Infer bend from the AUTHORED hip-to-foot axis. Using the target axis
        // makes a straight leg bend sideways as soon as a contact moves laterally.
        to.subVectors(foot, hip).normalize();
        pole.subVectors(knee, hip).addScaledVector(to, -pole.dot(to));
        // A nearly straight leg says little about which way its knee
        // points, so the less it says the more the knee points ahead. One
        // into the other by degrees: switched at a threshold, a standing
        // leg that hovers at it flicks its knee from frame to frame.
        const said = pole.length() / ((upperLength + lowerLength) * 0.1);
        if (said < 1)
            pole.divideScalar(
                (upperLength + lowerLength) * 0.1
            ).addScaledVector(
                to.copy(leg.forward).applyQuaternion(rootRotation),
                1 - said
            );
        pole.addScaledVector(direction, -pole.dot(direction));
        if (pole.lengthSq() < 1e-8) return;
        pole.normalize();
        const along =
            (upperLength ** 2 - lowerLength ** 2 + distance ** 2) /
            (2 * distance);
        const bend = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
        desiredKnee
            .copy(hip)
            .addScaledVector(direction, along)
            .addScaledVector(pole, bend);
        pointBone(
            leg.upper,
            from.subVectors(knee, hip),
            to.subVectors(desiredKnee, hip)
        );
        leg.lower.getWorldPosition(knee);
        leg.ankle.getWorldPosition(foot);
        pointBone(
            leg.lower,
            from.subVectors(foot, knee),
            to.subVectors(target, knee)
        );
        // The contact foot keeps its world orientation while hips turn over it.
        leg.ankle.parent.getWorldQuaternion(parent).invert();
        leg.ankle.quaternion.copy(parent).multiply(footRotation).normalize();
        leg.ankle.updateWorldMatrix(false, true);
    }
    return {
        restore,
        reset: release,
        /** Swap the ground probe (null: a flat floor at the root's height). */
        setGround(probe: GroundProbe | null) {
            ground = probe || null;
            if (!ground) release();
        },
        update(
            dt: number,
            motion?: LobbyMotionInput,
            sampled?: LobbyLocomotionPose,
            /**
             * How much of this pass shows, 0 to 1: under 1 while another
             * clip (an emote) takes the body over or hands it back, so
             * the planted feet and the lowered hips ease instead of pop.
             */
            amount = 1
        ) {
            const step = Math.max(
                0,
                Math.min(Number.isFinite(dt) ? dt : 0, 0.1)
            );
            const pose = posture.update(step, motion);
            const rolling =
                sampled &&
                ((sampled.primary.name.endsWith("_ROLL") &&
                    sampled.blend < 1) ||
                    (sampled.secondary.name.endsWith("_ROLL") &&
                        sampled.blend > 0));
            const enabled =
                !rolling &&
                motion &&
                motion.procedural !== false &&
                motion.quality !== "crowd" &&
                motion.grounded;
            if (!enabled || step === 0) {
                release();
                return;
            }
            root.updateWorldMatrix(true, true);
            root.getWorldPosition(origin);
            root.getWorldScale(scale);
            root.getWorldQuaternion(rootRotation);
            const unit = Math.abs(scale.y);
            if (!Number.isFinite(unit) || unit < 1e-6) {
                release();
                return;
            }
            if (
                tracked &&
                (origin.distanceTo(oldOrigin) > unit * 0.5 ||
                    Math.abs(unit / oldScale - 1) > 0.05)
            )
                release();
            oldOrigin.copy(origin);
            oldScale = unit;
            tracked = true;
            for (const base of bases) base.rotation.copy(base.node.quaternion);
            applied = true;
            // The stride follows the speed by degrees: a walker that
            // brakes in a frame or two would otherwise pull both feet in
            // at once, and the knees with them.
            strideNow +=
                ((sampled?.strideScale || 1) - strideNow) *
                Math.min(1, 12 * step);
            // Detect contact in the authored pose, before adding torso movement.
            for (const leg of legs) {
                leg.ankle.getWorldPosition(leg.animated);
                leg.upper.getWorldPosition(hip);
                leg.lower.getWorldPosition(knee);
                const length =
                    hip.distanceTo(knee) + knee.distanceTo(leg.animated);
                if (ground) {
                    // The clip's foot moves with the ground under it: up a
                    // step, down a slope. Heel and toe both count, so a
                    // swinging foot rises before it reaches a step's edge.
                    const top = Math.max(origin.y, leg.animated.y) + length;
                    ahead
                        .copy(leg.forward)
                        .applyQuaternion(rootRotation)
                        .multiplyScalar(length * 0.3);
                    const heel = ground(leg.animated.x, leg.animated.z, top);
                    const toe = ground(
                        leg.animated.x + ahead.x,
                        leg.animated.z + ahead.z,
                        top
                    );
                    // Standing still, the foot stands where its heel is: a
                    // toe over the next step's edge mustn't float it up.
                    const still =
                        (motion.speed || 0) <= 0.04 &&
                        Math.abs(motion.turnRate || 0) <= 0.25;
                    const found = (still ? [heel] : [heel, toe]).filter(
                        (y) =>
                            typeof y === "number" &&
                            Number.isFinite(y) &&
                            Math.abs(y - origin.y) < length * 0.6
                    ) as number[];
                    const want = found.length
                        ? Math.max(...found) - origin.y
                        : 0;
                    // Rises fast (a toe must clear a step), settles slower.
                    const rate = want > leg.lift ? 30 : 16;
                    leg.lift += (want - leg.lift) * Math.min(1, rate * step);
                    // The surface's slope from two short probes across the foot.
                    side.set(-ahead.z, 0, ahead.x);
                    const across = ground(
                        leg.animated.x + side.x,
                        leg.animated.z + side.z,
                        top
                    );
                    // Halfway along: a slope is halfway up there, a step's
                    // riser is all or nothing, and a sole never tilts to a step.
                    const middle =
                        typeof heel === "number" && typeof toe === "number"
                            ? ground(
                                  leg.animated.x + ahead.x * 0.5,
                                  leg.animated.z + ahead.z * 0.5,
                                  top
                              )
                            : null;
                    const even =
                        typeof middle === "number" &&
                        Math.abs(
                            middle - ((heel as number) + (toe as number)) / 2
                        ) <
                            Math.max(
                                0.01,
                                Math.abs((toe as number) - (heel as number)) *
                                    0.25
                            );
                    if (
                        typeof heel === "number" &&
                        typeof toe === "number" &&
                        typeof across === "number" &&
                        even &&
                        Math.abs(toe - heel) < length * 0.25 &&
                        Math.abs(across - heel) < length * 0.25
                    ) {
                        from.set(ahead.x, toe - heel, ahead.z);
                        to.set(side.x, across - heel, side.z);
                        probeAt.crossVectors(to, from).normalize();
                        if (probeAt.y < 0) probeAt.negate();
                    } else probeAt.set(0, 1, 0);
                    leg.normal.lerp(probeAt, Math.min(1, 14 * step));
                    leg.normal.normalize();
                    leg.tilt.setFromUnitVectors(up, leg.normal);
                    // A sole tilts at most ~30 degrees; past that it's a wall.
                    if (leg.tilt.w < 0.966) leg.tilt.identity();
                    leg.animated.y += leg.lift;
                    // Footstep planning: as a swinging foot comes down it
                    // is steered onto one tread, never across a riser, so
                    // walking on stairs lands every step and a stop needs
                    // no correction afterwards.
                    if (!still && !leg.locked) {
                        const lifted =
                            leg.animated.y -
                            (origin.y + leg.lift + leg.sole * unit);
                        const near =
                            1 -
                            Math.min(
                                1,
                                Math.max(
                                    0,
                                    (lifted - 0.05 * length) / (0.12 * length)
                                )
                            );
                        edge.copy(ahead).setY(0).normalize();
                        const shift = seatShift(
                            leg.animated.x,
                            leg.animated.z,
                            edge,
                            length,
                            top
                        );
                        leg.plan +=
                            (shift * near - leg.plan) * Math.min(1, 30 * step);
                    } else if (still) leg.plan = 0;
                    if (Math.abs(leg.plan) > 1e-4) {
                        edge.copy(ahead).setY(0).normalize();
                        leg.animated.x += edge.x * leg.plan;
                        leg.animated.z += edge.z * leg.plan;
                        const there = ground(
                            leg.animated.x,
                            leg.animated.z,
                            top
                        );
                        if (
                            typeof there === "number" &&
                            Number.isFinite(there) &&
                            Math.abs(there - origin.y) < length * 0.6
                        ) {
                            // The planned spot's ground is this foot's ground.
                            const share = Math.min(
                                1,
                                Math.abs(leg.plan) / 0.03
                            );
                            const lift =
                                leg.lift +
                                (there - origin.y - leg.lift) * share;
                            leg.animated.y += lift - leg.lift;
                            leg.lift = lift;
                        }
                    }
                }
                const floor = origin.y + leg.lift + leg.sole * unit;
                const clearance = leg.animated.y - floor;
                const rising = leg.initialized
                    ? (leg.animated.y - leg.previous.y) / step
                    : 0;
                const drift = leg.locked
                    ? leg.animated.distanceTo(leg.anchor)
                    : 0;
                const turning = Math.abs(motion.turnRate || 0);
                const moving = motion.speed > 0.04 || turning > 0.25;
                const contact = (name: string, time: number) => {
                    const clip = clips[name],
                        samples = clip?.contacts?.[leg.side];
                    if (!samples?.length) return undefined;
                    const phase =
                        clip.loop === false
                            ? Math.max(0, Math.min(1, time / clip.duration))
                            : (((time / clip.duration) % 1) + 1) % 1;
                    const index = phase * (samples.length - 1),
                        lo = Math.floor(index);
                    return (
                        samples[lo] +
                        (samples[Math.min(samples.length - 1, lo + 1)] -
                            samples[lo]) *
                            (index - lo)
                    );
                };
                const first =
                    sampled &&
                    contact(sampled.primary.name, sampled.primary.time);
                const second =
                    sampled &&
                    contact(sampled.secondary.name, sampled.secondary.time);
                const confidence =
                    first === undefined || second === undefined
                        ? undefined
                        : first * (1 - sampled.blend) + second * sampled.blend;
                const eligible =
                    Number.isFinite(motion.speed) &&
                    (confidence === undefined
                        ? motion.speed < 1.8
                        : motion.speed < 6.5) &&
                    turning <= 3.5;
                leg.ankle.getWorldQuaternion(footRotation);
                leg.authored.copy(footRotation);
                const leaving =
                    !eligible ||
                    (confidence !== undefined && confidence < 0.25) ||
                    clearance > length * 0.085 ||
                    drift > length * 0.24 ||
                    (leg.locked &&
                        2 *
                            Math.acos(
                                Math.min(
                                    1,
                                    Math.abs(
                                        heldTurn(leg, footRotation, parent).w
                                    )
                                )
                            ) >
                            0.55);
                if (leg.locked && leaving) {
                    leg.locked = false;
                    leg.releaseTime = 0.12;
                }
                leg.releaseTime = Math.max(0, leg.releaseTime - step);
                if (
                    !leg.locked &&
                    leg.releaseTime === 0 &&
                    eligible &&
                    moving &&
                    (confidence === undefined || confidence > 0.65) &&
                    clearance < length * 0.045 &&
                    rising < length * 0.5
                ) {
                    leg.locked = true;
                    leg.anchor.copy(leg.animated);
                    leg.anchor.y = Math.max(floor, leg.anchor.y);
                    leg.ankle.getWorldQuaternion(leg.orientation);
                }
                leg.weight = Math.max(
                    0,
                    Math.min(
                        1,
                        leg.weight + (leg.locked ? step / 0.045 : -step / 0.2)
                    )
                );
                leg.target.copy(leg.animated);
                if (motion.warping && sampled && motion.speed > 0.04) {
                    // Warp the swing target about its own hip in avatar space.
                    // The controller divides cadence by this same stride scale.
                    from.subVectors(leg.animated, hip).applyQuaternion(
                        parent.copy(rootRotation).invert()
                    );
                    const stride = strideNow;
                    from.addScaledVector(
                        leg.forward,
                        from.dot(leg.forward) * (stride - 1)
                    );
                    const heading = Number.isFinite(motion.headingError)
                        ? Math.max(
                              -0.5,
                              Math.min(
                                  0.5,
                                  motion.headingError *
                                      0.65 *
                                      (1 - (sampled?.turnWeight || 0) * 0.6)
                              )
                          )
                        : 0;
                    from.applyQuaternion(
                        delta.setFromAxisAngle(axis.set(0, 1, 0), heading)
                    );
                    leg.target
                        .copy(hip)
                        .add(from.applyQuaternion(rootRotation));
                }
                // Planted is where on the ground, not how high: the ankle
                // comes down as the foot rolls flat and rises with the heel.
                if (leg.locked) leg.anchor.y = Math.max(floor, leg.animated.y);
                leg.target.lerp(leg.anchor, leg.weight);
                leg.previous.copy(leg.animated);
                leg.initialized = true;
            }
            if (ground && legs.length === 2) {
                // Which way the body faces, flat.
                facing.set(0, 0, 0);
                for (const leg of legs) facing.add(leg.forward);
                facing.y = 0;
                if (facing.lengthSq() < 1e-8) facing.set(0, 0, -1);
                facing.normalize().applyQuaternion(rootRotation);
                facing.y = 0;
                facing.normalize();
                const idle =
                    (motion.speed || 0) <= 0.04 &&
                    Math.abs(motion.turnRate || 0) <= 0.25;
                // How far the first foot is ahead of the second in the clip.
                const gap =
                    legs[0].animated.dot(facing) - legs[1].animated.dot(facing);
                // Stopping: the input let go, or already still.
                const halting = idle || motion.stopping === true;
                // The idle clip stands with one foot ahead; learn which.
                stance.idleFor = idle ? stance.idleFor + step : 0;
                if (stance.idleFor > 0.8 && Math.abs(gap) > 0.06 * unit)
                    stance.idleFront = gap > 0 ? 0 : 1;
                if (!halting) {
                    // The foot further ahead leads when the walk stops.
                    if (Math.abs(gap) > 0.02 * unit)
                        stance.lead = gap > 0 ? 0 : 1;
                    stance.swap = null;
                } else if (stance.swap === null && stance.lead >= 0) {
                    // Decided once per stop, as the stop begins when the
                    // idle's front foot is known: the swap then rides the
                    // clip's own stop step, one step, not a second one after.
                    if (stance.idleFront >= 0)
                        stance.swap = stance.idleFront !== stance.lead;
                    else if (idle && Math.abs(gap) > 0.06 * unit)
                        stance.swap = (gap > 0 ? 0 : 1) !== stance.lead;
                }
                const swap = halting && stance.swap === true;
                stance.weight = swap
                    ? Math.min(1, stance.weight + step / 0.3)
                    : Math.max(0, stance.weight - step / 0.2);
                if (stance.weight > 0) {
                    // The idle with its legs the other way round: each foot
                    // takes the other's place along the way the body faces,
                    // on whatever ground is there.
                    const w = stance.weight;
                    const t = w * w * (3 - 2 * w);
                    legs.forEach((leg, i) => {
                        const shift = (i === 0 ? -gap : gap) * t;
                        leg.upper.getWorldPosition(hip);
                        leg.lower.getWorldPosition(knee);
                        const length =
                            hip.distanceTo(knee) +
                            knee.distanceTo(leg.animated);
                        edge.copy(leg.target).addScaledVector(facing, shift);
                        const top = Math.max(origin.y, leg.target.y) + length;
                        const there = ground(edge.x, edge.z, top);
                        const rise =
                            typeof there === "number" &&
                            Number.isFinite(there) &&
                            Math.abs(there - origin.y) < length * 0.6
                                ? there - (origin.y + leg.lift)
                                : 0;
                        // On the step's top, and lifted on the way there.
                        edge.y +=
                            rise +
                            (w < 1
                                ? Math.sin(Math.PI * t) *
                                  (0.05 * unit + Math.max(0, rise))
                                : 0);
                        leg.target.copy(edge);
                    });
                }
                // Standing still, a foot sits on one tread, never across a
                // riser with its heel in the air, and the feet stand on
                // steps next to each other, not two apart.
                const sit = idle ? Math.min(1, settleWeight + step / 0.25) : 0;
                settleWeight = idle
                    ? sit
                    : Math.max(0, settleWeight - step / 0.12);
                const wanted = [0, 0],
                    wantedY = [0, 0],
                    heights = [0, 0];
                const lengthOf = (leg: (typeof legs)[number]) => {
                    leg.upper.getWorldPosition(hip);
                    leg.lower.getWorldPosition(knee);
                    return hip.distanceTo(knee) + knee.distanceTo(leg.animated);
                };
                const groundAt = (
                    leg: (typeof legs)[number],
                    along: number,
                    length: number
                ) => {
                    edge.copy(leg.target).addScaledVector(facing, along);
                    const y = ground(
                        edge.x,
                        edge.z,
                        Math.max(origin.y, leg.target.y) + length
                    );
                    return typeof y === "number" &&
                        Number.isFinite(y) &&
                        Math.abs(y - origin.y) < length * 0.6
                        ? y
                        : null;
                };
                stillFor = idle ? stillFor + step : 0;
                if (!idle) seated = null;
                if (settleWeight > 0 && seated) {
                    // Where along stays decided; the height is always the
                    // ground under where the foot is now.
                    legs.forEach((leg, i) => {
                        wanted[i] = seated!.wanted[i];
                        heights[i] =
                            groundAt(leg, wanted[i], lengthOf(leg)) ??
                            seated!.heights[i];
                    });
                } else if (settleWeight > 0) {
                    // A foot at `start` along the way it faces, moved off
                    // any riser it stands across: onto the step when mostly
                    // over it, else back until the toe clears it.
                    const seat = (
                        leg: (typeof legs)[number],
                        start: number,
                        length: number
                    ) => {
                        const heel = groundAt(leg, start, length);
                        const toeReach = length * 0.25;
                        const toe = groundAt(leg, start + toeReach, length);
                        if (
                            heel === null ||
                            toe === null ||
                            toe - heel <= 0.05 * length
                        )
                            return start;
                        let e = toeReach;
                        for (
                            let d = 0.02 * length;
                            d < toeReach;
                            d += 0.02 * length
                        ) {
                            const g = groundAt(leg, start + d, length);
                            if (g !== null && g - heel > 0.05 * length) {
                                e = d;
                                break;
                            }
                        }
                        return e < toeReach * 0.5
                            ? start + e + 0.03 * unit
                            : start - (toeReach - e) - 0.02 * unit;
                    };
                    legs.forEach((leg, i) => {
                        const length = lengthOf(leg);
                        wanted[i] = seat(leg, 0, length);
                        heights[i] =
                            groundAt(leg, wanted[i], length) ??
                            groundAt(leg, 0, length) ??
                            0;
                    });
                    // Two steps apart: the back foot comes up (or down) a step.
                    const back =
                        legs[0].target.dot(facing) < legs[1].target.dot(facing)
                            ? 0
                            : 1;
                    const front = 1 - back;
                    const length = lengthOf(legs[back]);
                    if (
                        Math.abs(heights[front] - heights[back]) >
                        0.3 * length
                    ) {
                        for (
                            let d = 0.04 * length;
                            d <= 0.5 * length;
                            d += 0.04 * length
                        ) {
                            const g = groundAt(
                                legs[back],
                                wanted[back] + d,
                                length
                            );
                            if (
                                g !== null &&
                                Math.abs(g - heights[front]) <= 0.3 * length &&
                                Math.abs(g - heights[back]) > 0.05 * length
                            ) {
                                // Past the edge by a heel's length, off any riser.
                                wanted[back] = seat(
                                    legs[back],
                                    wanted[back] + d + 0.06 * length,
                                    length
                                );
                                heights[back] =
                                    groundAt(
                                        legs[back],
                                        wanted[back],
                                        length
                                    ) ?? g;
                                break;
                            }
                        }
                    }
                    // Decided once the stop has played out, so the idle's
                    // sway can't flip a foot between two treads.
                    if (stillFor > 0.6)
                        seated = {
                            wanted: [...wanted],
                            heights: [...heights],
                        };
                }
                if (settleWeight > 0) {
                    legs.forEach((leg, i) => {
                        // On its tread as high as the clip holds the foot
                        // over its own ground: set outright, so a foot
                        // planted mid-stride (its toe over the next step)
                        // can't stay up where it was planted.
                        const clip = leg.animated.y - (origin.y + leg.lift);
                        wantedY[i] = heights[i] + clip - leg.target.y;
                    });
                }
                legs.forEach((leg, i) => {
                    const rate = Math.min(1, 10 * step);
                    leg.settle +=
                        (wanted[i] * settleWeight - leg.settle) * rate;
                    leg.settleY +=
                        (wantedY[i] * settleWeight - leg.settleY) * rate;
                    if (Math.abs(leg.settle) + Math.abs(leg.settleY) > 1e-5) {
                        leg.target.addScaledVector(facing, leg.settle);
                        leg.target.y += leg.settleY;
                    }
                });
            }
            // Lean first, so the hip drop below measures from where the
            // hip joints end up.
            const residualTurn = 1 - (sampled?.turnWeight || 0);
            if (hips) {
                rotate(hips, 1, 0, 0, pose.pitch * 0.3);
                rotate(hips, 0, 0, 1, pose.roll * 0.4 * residualTurn);
                rotate(hips, 0, 1, 0, -pose.twist * 0.3 * residualTurn);
            }
            if (chest) {
                rotate(chest, 1, 0, 0, pose.pitch * 0.7);
                rotate(chest, 0, 0, 1, pose.roll * 0.6 * residualTurn);
                rotate(chest, 0, 1, 0, pose.twist * 1.3 * residualTurn);
            }
            // The hips lower so the lower foot can reach its ground.
            let drop = 0,
                longest = 0;
            // On stairs a little margin, so a straight leg still reaches
            // the lower step after the lean; on level ground the clip's own.
            const uneven =
                legs.length === 2 &&
                Math.abs(legs[0].target.y - legs[1].target.y) > 0.05 * unit;
            if (ground && hips) {
                for (const leg of legs) {
                    leg.upper.getWorldPosition(hip);
                    leg.lower.getWorldPosition(knee);
                    leg.ankle.getWorldPosition(foot);
                    const reach =
                        (hip.distanceTo(knee) + knee.distanceTo(foot)) *
                        (uneven ? 0.97 : 0.985);
                    longest = Math.max(longest, reach);
                    const dx = leg.target.x - hip.x,
                        dz = leg.target.z - hip.z;
                    const level = -Math.sqrt(
                        Math.max(0, reach * reach - dx * dx - dz * dz)
                    );
                    drop = Math.max(drop, level - (leg.target.y - hip.y));
                }
                drop = Math.min(drop, longest * 0.4);
            }
            hipsDrop += (drop - hipsDrop) * Math.min(1, 14 * step);
            if (hips && hipsDrop > 1e-5) {
                const parentScale = hips.parent
                    ? hips.parent.getWorldScale(probeAt).y
                    : 1;
                loweredBy = hipsDrop / (parentScale || 1);
                hips.position.y -= loweredBy;
                hips.updateWorldMatrix(false, true);
            }
            for (const leg of legs)
                if (
                    leg.weight > 0 ||
                    ground ||
                    (motion.warping && sampled && motion.speed > 0.04)
                )
                    solve(leg);
            if (amount < 1) {
                const share = Math.max(0, amount);
                for (const base of bases)
                    base.node.quaternion.copy(
                        delta
                            .copy(base.rotation)
                            .slerp(base.node.quaternion, share)
                    );
                if (hips && loweredBy) {
                    hips.position.y += loweredBy * (1 - share);
                    loweredBy *= share;
                }
            }
        },
    };
}
