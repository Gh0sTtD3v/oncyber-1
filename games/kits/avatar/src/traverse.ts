/**
 * Traversal on an avatar: where `createTraversal` puts the body, hands and
 * feet, this puts the avatar's root and asks its IK for the rest.
 *
 *     const out = update(seconds, controls); // walkTraversal(walker, traversal)
 *     applyTraversal(avatar, out);
 *     if (!out.driving) avatar.motion = walkerMotion(walker.state, controls);
 */
import * as THREE from "three";
import type { Avatar } from "./rig.ts";
import type { Side } from "./ik.ts";
import type { TraversalOutput } from "./traversal.ts";

interface Binding {
    hands: Record<Side, THREE.Vector3 | null>;
    feet: Record<Side, THREE.Vector3 | null>;
    look: THREE.Vector3 | null;
    before: unknown;
    crouch: number;
}
const bindings = new WeakMap<Avatar, Binding>();
const SIDES: Side[] = ["left", "right"];

export function applyTraversal(
    avatar: Avatar,
    out: TraversalOutput,
    seconds = 1 / 60,
    options: { look?: boolean } = {}
) {
    let b = bindings.get(avatar);
    if (!b) {
        b = {
            hands: { left: null, right: null },
            feet: { left: null, right: null },
            look: null,
            before: null,
            crouch: 0,
        };
        bindings.set(avatar, b);
    }
    avatar.root.position.set(out.position.x, out.position.y, out.position.z);
    // All three angles: a root turned through its quaternion can read back
    // a half turn as x and z, and setting y alone would undo it.
    avatar.root.rotation.set(0, out.heading, 0);
    for (const side of SIDES) {
        const hand = out.hands[side];
        if (hand) {
            if (!b.hands[side]) {
                b.hands[side] = new THREE.Vector3();
                avatar.reach(side, b.hands[side], { ease: 0.14 });
            }
            b.hands[side]!.set(hand.x, hand.y, hand.z);
        } else if (b.hands[side]) {
            b.hands[side] = null;
            avatar.reach(side, null, { ease: 0.2 });
        }
        const foot = out.feet[side];
        if (foot) {
            if (!b.feet[side]) {
                b.feet[side] = new THREE.Vector3();
                avatar.reachFoot(side, b.feet[side], { ease: 0.18 });
            }
            b.feet[side]!.set(foot.x, foot.y, foot.z);
        } else if (b.feet[side]) {
            b.feet[side] = null;
            avatar.reachFoot(side, null, { ease: 0.2 });
        }
    }
    if (options.look !== false) {
        if (out.look) {
            if (!b.look) {
                b.before = avatar.looking;
                b.look = new THREE.Vector3();
                avatar.lookAt(b.look, { weight: 0.8 });
            }
            b.look.set(out.look.x, out.look.y, out.look.z);
        } else if (b.look) {
            b.look = null;
            avatar.lookAt(b.before as any);
            b.before = null;
        }
    }
    b.crouch += (out.crouch - b.crouch) * Math.min(1, 14 * seconds);
    avatar.crouch = b.crouch < 0.005 ? 0 : b.crouch;
    // The clips under the IK: still while hanging or pulling up, the
    // jump's clip while flying over something.
    if (out.driving) {
        avatar.motion =
            out.motion === "air"
                ? { air: true, speed: 2 }
                : { speed: 0, stopping: true };
    }
}
