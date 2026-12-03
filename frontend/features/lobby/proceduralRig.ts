import type * as THREE from "three";
import type {
    LobbyMotionInput,
    LobbyClipMetadata,
    LobbyLocomotionPose,
} from "./locomotion";
import { createLobbyPosture } from "./lobbyPosture";

type MathLibrary = Pick<typeof THREE, "Vector3" | "Quaternion">;
type BoneLookup = (name: string) => THREE.Object3D | null;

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
 * Flat-floor, bounded two-bone IK on normalized VRM bones. Constructor injection
 * keeps legacy and modern Three isolated. All scratch objects are allocated once.
 * Call restore BEFORE animation sampling; update AFTER sampling, BEFORE vrm.update.
 */
export function createProceduralRig(
    math: MathLibrary,
    root: THREE.Object3D,
    bone: BoneLookup,
    clips: Record<string, LobbyClipMetadata> = {}
) {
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
                /** How the foot last showed while standing (world). */
                shown: q(),
                /** Where it showed last frame, in the world. */
                seen: v(),
                animated: v(),
                previous: v(),
                weight: 0,
                locked: false,
                initialized: false,
                releaseTime: 0,
                /** Placed away from the clip, 0 to 1: the knee bends the way the body faces. */
                bendForward: 0,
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
    const turned = q();
    const facing = v(),
        center = v(),
        spot = v(),
        there = v();
    /**
     * Coming to a stop, the feet stand still and step, one at a time, as
     * a person's do: the foot that is in front stays where it landed, and
     * the back foot steps up into the idle stance, with either foot ahead.
     * The idle clip on its own always stands with the same foot ahead, so
     * every stop would end with one leg sliding back.
     */
    const stance = {
        idleFor: 0,
        /** Standing: the feet are placed here, not by the clip. */
        active: false,
        /** How much of that shows, 0 to 1. */
        weight: 0,
        /** The foot that was in front as the stop began. */
        front: 0,
        /** Seconds since the stop began. */
        since: 0,
        /** The foot stepping (-1: none), how far along, and from where. */
        stepping: -1,
        t: 0,
        from: v(),
        /** Where each foot stands, and whether it has come down yet. */
        planted: [v(), v()],
        down: [false, false],
        /** Handed to the walk's own planting as walking began. */
        handed: [false, false],
        /** Where the body stood and faced last frame, and how it moves. */
        origin: v(),
        rotation: q(),
        velocity: v(),
        tracked: false,
        /** The idle clip's feet in root space, once seen. */
        idle: [v(), v()],
        /** And how they turn, in root space. */
        idleTurn: [q(), q()],
        idleKnown: false,
        /** How long the key has been pressed. */
        movingFor: 0,
        /** Which way the body last moved (flat, unit length, or zero). */
        heading: v(),
        /** Whether the feet's last shown places are known. */
        seen: false,
        /** A leg's length, per unit of scale. */
        leg: 0.9,
        /** Seconds standing still with no step. */
        rest: 0,
        /** Where the stepping foot lands, in root space. */
        land: v(),
        /** Whether that puts a foot anywhere the clip doesn't. */
        moved: false,
    };
    const leaning = v(),
        hipsBase = v(),
        hipsWorld = v(),
        hipsScale = v();
    let hipsMoved = false;
    let applied = false;
    let tracked = false;
    let oldScale = 0;

    function restore() {
        if (!applied) return;
        for (const base of bases) base.node.quaternion.copy(base.rotation);
        if (hips && hipsMoved) hips.position.copy(hipsBase);
        hipsMoved = false;
        applied = false;
    }
    function release() {
        tracked = false;
        for (const leg of legs) {
            leg.locked = leg.initialized = false;
            leg.weight = leg.releaseTime = 0;
        }
        stance.active = stance.tracked = stance.seen = false;
        stance.weight = stance.idleFor = stance.movingFor = 0;
        stance.stepping = -1;
        stance.handed[0] = stance.handed[1] = false;
        leaning.set(0, 0, 0);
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
    function solve(leg: (typeof legs)[number]) {
        leg.upper.getWorldPosition(hip);
        leg.lower.getWorldPosition(knee);
        leg.ankle.getWorldPosition(foot);
        leg.ankle
            .getWorldQuaternion(footRotation)
            .slerp(leg.orientation, leg.weight);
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
        // A foot placed away from the clip's has no authored bend to keep:
        // the knee goes the way the body faces, never across the other leg.
        if (pole.length() < (upperLength + lowerLength) * 0.05)
            pole.copy(leg.forward).applyQuaternion(rootRotation);
        else if (leg.bendForward > 0)
            pole.normalize().lerp(
                from.copy(leg.forward).applyQuaternion(rootRotation),
                leg.bendForward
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
    const smooth = (x: number) => x * x * (3 - 2 * x);
    const unrotate = q(),
        fwd = v(),
        ahead2 = v();
    /** Root space (per unit of scale) from world, and back. */
    const toLocal = (world: THREE.Vector3, unit: number, out: THREE.Vector3) =>
        out
            .copy(world)
            .sub(origin)
            .applyQuaternion(unrotate)
            .multiplyScalar(1 / unit);
    const toWorld = (local: THREE.Vector3, unit: number, out: THREE.Vector3) =>
        out
            .copy(local)
            .multiplyScalar(unit)
            .applyQuaternion(rootRotation)
            .add(origin);
    /**
     * Where foot `i` stands in the idle as the front (or back) foot, in
     * the world, with the body `lead` seconds further along.
     */
    function spotOf(
        i: number,
        front: boolean,
        unit: number,
        lead: number,
        out: THREE.Vector3
    ) {
        const f0 = stance.idle[0].dot(fwd),
            f1 = stance.idle[1].dot(fwd);
        out.copy(stance.idle[i]).addScaledVector(
            fwd,
            (front ? Math.max(f0, f1) : Math.min(f0, f1)) - (i === 0 ? f0 : f1)
        );
        toWorld(out, unit, out);
        return out.addScaledVector(stance.velocity, lead);
    }
    const flat = (a: THREE.Vector3, b: THREE.Vector3) =>
        Math.hypot(a.x - b.x, a.z - b.z);
    const side = v(),
        up = v().set(0, 1, 0);
    /** Foot `i`'s planted spot in root space, the body `lead` seconds on. */
    const footAt = (
        i: number,
        unit: number,
        lead: number,
        out: THREE.Vector3
    ) =>
        toLocal(
            out.copy(stance.planted[i]).addScaledVector(stance.velocity, -lead),
            unit,
            out
        );
    /** How far a stance (root space, foot 0 then 1) is off the idle's. */
    function offness(a: THREE.Vector3, b: THREE.Vector3) {
        const i0 = stance.idle[0],
            i1 = stance.idle[1];
        const middle = Math.abs(
            (a.dot(fwd) + b.dot(fwd) - i0.dot(fwd) - i1.dot(fwd)) / 2
        );
        // A foot off its own side is closer to crossing: it counts more.
        const sides =
            1.5 *
            Math.max(
                Math.abs(a.dot(side) - i0.dot(side)),
                Math.abs(b.dot(side) - i1.dot(side))
            );
        // Wider than a stride reads as a lunge: it counts double.
        const apart = 2 * (Math.abs(a.dot(fwd) - b.dot(fwd)) - stride());
        return Math.max(middle, sides, apart);
    }
    /** How far apart, front to back, the idle's feet stand. */
    const gap = () =>
        Math.abs(stance.idle[0].dot(fwd) - stance.idle[1].dot(fwd));
    /** The furthest apart, front to back, the feet stand: a stride. */
    const stride = () => Math.max(1.3 * gap(), 0.35 * stance.leg);
    /**
     * Where foot `i` steps (root space) beside the other, at `other`: on
     * its own side, with the feet's middle where the idle's is, no
     * further than a stride from the other foot.
     */
    function landing(i: number, other: THREE.Vector3, out: THREE.Vector3) {
        const idle = stance.idle[i];
        const middle =
            stance.idle[0].dot(fwd) + stance.idle[1].dot(fwd) - other.dot(fwd);
        const most = stride(),
            ahead = other.dot(fwd);
        const along = Math.min(ahead + most, Math.max(ahead - most, middle));
        return out
            .copy(fwd)
            .multiplyScalar(along)
            .addScaledVector(side, idle.dot(side))
            .addScaledVector(up, idle.dot(up));
    }
    /** The feet: see `stance`. */
    function settle(step: number, unit: number, motion: LobbyMotionInput) {
        unrotate.copy(rootRotation).invert();
        fwd.set(0, 0, 0);
        for (const leg of legs) fwd.add(leg.forward);
        fwd.y = 0;
        // The body faces along one of its root's axes: the toes only say
        // which. Splayed or odd toe bones would turn "forward" sideways.
        if (Math.abs(fwd.z) >= Math.abs(fwd.x))
            fwd.set(0, 0, fwd.z > 0 ? 1 : -1);
        else fwd.set(fwd.x > 0 ? 1 : -1, 0, 0);
        side.crossVectors(up, fwd).normalize();
        facing.copy(fwd).applyQuaternion(rootRotation).setY(0).normalize();
        const speed = motion.speed || 0;
        const turning = Math.abs(motion.turnRate || 0) > 0.25;
        const spinning = Math.abs(motion.turnRate || 0) > 3.5;
        const idle = speed <= 0.04 && !turning;
        // The body's velocity, smoothed, to place a step where it will be.
        if (stance.tracked && step > 0) {
            ahead2.subVectors(origin, stance.origin).multiplyScalar(1 / step);
            ahead2.y = 0;
            stance.velocity.lerp(ahead2, Math.min(1, 12 * step));
        } else stance.velocity.set(0, 0, 0);
        if (idle) stance.velocity.set(0, 0, 0);
        // Which way the body last went, until it has stood a while.
        if (stance.velocity.lengthSq() > 0.04 * unit * unit)
            stance.heading.copy(stance.velocity).setY(0).normalize();
        else if (stance.rest > 0.4) stance.heading.set(0, 0, 0);
        stance.tracked = true;
        // The idle clip's own stance, learned once it has played a while.
        stance.idleFor = idle ? stance.idleFor + step : 0;
        if (stance.idleFor > 0.8 || !stance.idleKnown) {
            toLocal(legs[0].animated, unit, stance.idle[0]);
            toLocal(legs[1].animated, unit, stance.idle[1]);
            legs.forEach((leg, i) =>
                leg.ankle
                    .getWorldQuaternion(stance.idleTurn[i])
                    .premultiply(unrotate)
            );
            stance.idleKnown = stance.idleFor > 0.8;
        }
        // A press of the key that lasts a step or so moves the feet by
        // steps of their own; a walk hands them to the clip's stride.
        const pressing = speed > 0.04 && motion.stopping !== true;
        stance.movingFor = pressing ? stance.movingFor + step : 0;
        const standing =
            !turning && speed < 2.5 && (!pressing || stance.movingFor < 0.45);
        // Where the feet were placed moves and turns with the body while
        // the clip takes them back: they come from under the body, never
        // from a spot the body has turned away from.
        turned.copy(rootRotation).multiply(stance.rotation.invert());
        if (stance.weight > 0 && !stance.active) {
            for (const planted of stance.planted)
                planted.sub(stance.origin).applyQuaternion(turned).add(origin);
        }
        stance.origin.copy(origin);
        stance.rotation.copy(rootRotation);
        if (!standing) {
            if (stance.active && !spinning) {
                // Walking (or turning): a foot standing on the ground is
                // planted where it stands, as the walk plants its own, so
                // it stays until the clip lifts it and never slides back.
                // Spinning round, the walk would let go of it at once: the
                // feet turn with the body instead, as the clip has them.
                legs.forEach((leg, i) => {
                    if (!stance.down[i] || stance.stepping === i) return;
                    leg.locked = true;
                    leg.releaseTime = 0;
                    leg.weight = 1;
                    // Turned as it showed while standing.
                    leg.orientation.copy(leg.shown);
                    leg.anchor.copy(stance.planted[i]);
                    leg.target.copy(stance.planted[i]);
                    stance.handed[i] = true;
                });
            }
            // A foot still in the air goes back to the clip quickly.
            stance.active = false;
            stance.stepping = -1;
            stance.weight = Math.max(0, stance.weight - step / 0.12);
        } else if (!stance.active) {
            // Standing begins: each foot stands where it shows now (still
            // partly where the last stand put it when a press was shorter
            // than the hand-back), and the one further ahead is in front.
            stance.active = true;
            stance.since = 0;
            stance.stepping = -1;
            const shown = smooth(stance.weight);
            legs.forEach((leg, i) => {
                if (stance.seen) stance.planted[i].copy(leg.seen);
                else
                    stance.planted[i].lerpVectors(
                        leg.target,
                        stance.planted[i],
                        stance.handed[i] ? 0 : shown
                    );
                // A foot the walk has on the ground stays there.
                stance.down[i] =
                    leg.locked ||
                    stance.planted[i].y - (origin.y + leg.sole * unit) <
                        0.03 * unit;
                stance.handed[i] = false;
            });
            stance.front =
                stance.planted[0].dot(facing) >= stance.planted[1].dot(facing)
                    ? 0
                    : 1;
            stance.weight = 1;
        }
        if (stance.active) {
            stance.since += step;
            legs.forEach((leg, i) => {
                if (stance.down[i] || stance.stepping === i) return;
                // A foot still in the air comes down as the clip has it,
                // from where it shows, eased: never a snap after a turn.
                const floor = origin.y + leg.sole * unit;
                stance.planted[i].lerp(
                    leg.target,
                    stance.since > 0.3 ? 1 : Math.min(1, 12 * step)
                );
                if (
                    (leg.target.y - floor < 0.03 * unit &&
                        stance.planted[i].distanceTo(leg.target) <
                            0.02 * unit) ||
                    stance.since > 0.3
                )
                    stance.down[i] = true;
            });
            const lead = pressing ? 0.3 : 0;
            stance.rest =
                pressing || stance.stepping >= 0 ? 0 : stance.rest + step;
            if (stance.stepping < 0 && stance.down[0] && stance.down[1]) {
                // One step at a time, and only while the stance is off:
                // the feet's middle away from the idle's, a foot off its
                // own side, or the feet further apart than a stride.
                // Settled a moment, a stance a little off stays: no
                // shuffle long after the stop.
                const tolerance = pressing
                    ? 0.07
                    : stance.rest > 0.4
                    ? 0.15
                    : 0.1;
                footAt(0, unit, 0, ahead2);
                footAt(1, unit, 0, there);
                if (offness(ahead2, there) > tolerance) {
                    // The foot whose step leaves the stance nearest right,
                    // judged where the body will be. Moving on, that is
                    // the foot behind: it steps through and leads, or, on
                    // a move shorter than a stride, up beside the other.
                    let best = -1,
                        bestCost = Infinity;
                    for (let i = 0; i < 2; i++) {
                        footAt(1 - i, unit, lead, there);
                        landing(i, there, spot);
                        const left =
                            i === 0
                                ? offness(spot, there)
                                : offness(there, spot);
                        toWorld(spot, unit, hipsWorld).addScaledVector(
                            stance.velocity,
                            lead
                        );
                        // Kept to the idle's shape where it can be: the
                        // foot behind passes rather than the stance
                        // stretching.
                        const shape = Math.abs(
                            Math.abs(spot.dot(fwd) - there.dot(fwd)) - gap()
                        );
                        // Never back against the way the body went.
                        const back = Math.max(
                            0,
                            -center
                                .subVectors(hipsWorld, stance.planted[i])
                                .setY(0)
                                .dot(stance.heading) /
                                unit -
                                0.03
                        );
                        const cost =
                            left +
                            0.3 * shape +
                            2 * back +
                            (0.25 * flat(stance.planted[i], hipsWorld)) / unit;
                        if (cost < bestCost) {
                            bestCost = cost;
                            best = i;
                            stance.land.copy(spot);
                        }
                    }
                    stance.stepping = best;
                    footAt(1 - best, unit, lead, there);
                    stance.front =
                        stance.land.dot(fwd) > there.dot(fwd) ? best : 1 - best;
                    stance.from.copy(stance.planted[best]);
                    stance.t = 0;
                }
            }
            if (stance.stepping >= 0) {
                const i = stance.stepping;
                // Landed beside where the other foot stands from the body
                // as it goes: a press that ends early lands short.
                const ahead = lead * (1 - stance.t);
                footAt(1 - i, unit, ahead, there);
                landing(i, there, stance.land);
                toWorld(stance.land, unit, spot).addScaledVector(
                    stance.velocity,
                    ahead
                );
                const far = flat(spot, stance.from);
                stance.t = Math.min(
                    1,
                    stance.t + step / Math.min(0.4, 0.24 + (0.5 * far) / unit)
                );
                const t = smooth(stance.t);
                stance.planted[i].lerpVectors(stance.from, spot, t);
                stance.planted[i].y +=
                    Math.sin(Math.PI * stance.t) *
                    Math.min(0.07 * unit, 0.4 * far + 0.02 * unit);
                if (stance.t >= 1) {
                    stance.planted[i].copy(spot);
                    stance.down[i] = true;
                    stance.stepping = -1;
                }
            }
        }
        if (stance.weight <= 0) {
            stance.moved = false;
            lean(step, null);
            return;
        }
        const k = smooth(stance.weight);
        stance.moved = false;
        legs.forEach((leg, i) => {
            if (stance.handed[i]) return;
            leg.target.lerp(stance.planted[i], k);
            leg.bendForward = k;
            if (leg.target.distanceToSquared(leg.animated) > 1e-8)
                stance.moved = true;
            // Placed here, a foot stands flat as it does in the idle,
            // turned with the body: never as the walk had it mid-stride,
            // toes up.
            if (stance.active) leg.locked = false;
            if (!leg.locked) {
                leg.orientation.copy(rootRotation).multiply(stance.idleTurn[i]);
                const turns =
                    leg.ankle
                        .getWorldQuaternion(turned)
                        .angleTo(leg.orientation) > 1e-3;
                leg.weight = turns ? k : 0;
                if (turns) stance.moved = true;
            }
        });
        // The weight over the feet: the hips follow the stance's middle
        // a little, and lean onto the standing foot while one steps.
        center
            .addVectors(stance.planted[0], stance.planted[1])
            .multiplyScalar(0.5)
            .sub(
                hipsWorld
                    .addVectors(
                        spotOf(0, stance.front === 0, unit, 0, spot),
                        spotOf(1, stance.front === 1, unit, 0, there)
                    )
                    .multiplyScalar(0.5)
            )
            .multiplyScalar(0.5);
        if (stance.stepping >= 0) {
            const standing = stance.planted[1 - stance.stepping];
            hipsWorld.subVectors(standing, stance.planted[stance.stepping]);
            center.addScaledVector(
                hipsWorld,
                0.12 * Math.sin(Math.PI * stance.t)
            );
        }
        center.setY(0);
        const most = 0.08 * unit;
        if (center.length() > most) center.setLength(most);
        lean(step, center.multiplyScalar(k));
    }
    /** Moves the hips by `want` (world, flat), eased so they never jump. */
    function lean(step: number, want: THREE.Vector3 | null) {
        if (!hips?.parent) return;
        if (want) leaning.lerp(want, Math.min(1, 10 * step));
        else leaning.multiplyScalar(1 - Math.min(1, 10 * step));
        if (leaning.lengthSq() < 1e-10) return;
        // World offset into the hips' parent space.
        hipsBase.copy(hips.position);
        hipsMoved = true;
        hips.parent.getWorldQuaternion(parent).invert();
        hips.parent.getWorldScale(hipsScale);
        hipsWorld.copy(leaning).applyQuaternion(parent).divide(hipsScale);
        hips.position.add(hipsWorld);
        hips.updateWorldMatrix(false, true);
    }
    return {
        restore,
        reset: release,
        update(
            dt: number,
            motion?: LobbyMotionInput,
            sampled?: LobbyLocomotionPose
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
            // Detect contact in the authored pose, before adding torso movement.
            for (const leg of legs) {
                leg.ankle.getWorldPosition(leg.animated);
                leg.upper.getWorldPosition(hip);
                leg.lower.getWorldPosition(knee);
                const length =
                    hip.distanceTo(knee) + knee.distanceTo(leg.animated);
                stance.leg = length / unit;
                const floor = origin.y + leg.sole * unit;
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
                const leaving =
                    !eligible ||
                    (confidence !== undefined && confidence < 0.25) ||
                    clearance > length * 0.085 ||
                    drift > length * 0.24 ||
                    (leg.locked &&
                        footRotation.angleTo(leg.orientation) > 0.55);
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
                        leg.weight + (leg.locked ? step / 0.045 : -step / 0.07)
                    )
                );
                leg.target.copy(leg.animated);
                leg.bendForward = 0;
                if (motion.warping && sampled && motion.speed > 0.04) {
                    // Warp the swing target about its own hip in avatar space.
                    // The controller divides cadence by this same stride scale.
                    from.subVectors(leg.animated, hip).applyQuaternion(
                        parent.copy(rootRotation).invert()
                    );
                    const stride = sampled.strideScale || 1;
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
                leg.target.lerp(leg.anchor, leg.weight);
                leg.previous.copy(leg.animated);
                leg.initialized = true;
            }
            if (legs.length === 2) settle(step, unit, motion);
            // TEMPORARY (preview measuring only, remove before review).
            const probe = (globalThis as { __rigDebug?: Function }).__rigDebug;
            if (typeof probe === "function")
                probe({ stance, motion, unit, fwd, origin, legs });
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
            for (const leg of legs)
                if (
                    leg.weight > 0 ||
                    stance.moved ||
                    leaning.lengthSq() > 1e-10 ||
                    (motion.warping && sampled && motion.speed > 0.04)
                )
                    solve(leg);
            // A foot placed while standing keeps how it last showed, for
            // the walk's planting to hold when it takes the foot over.
            if (stance.active)
                for (const leg of legs) leg.ankle.getWorldQuaternion(leg.shown);
            for (const leg of legs) leg.ankle.getWorldPosition(leg.seen);
            stance.seen = true;
        },
    };
}
