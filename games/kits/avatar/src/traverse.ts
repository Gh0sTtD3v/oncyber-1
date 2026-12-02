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
import type { ClipData } from "./rig.ts";
import type { TraversalMode, TraversalOutput } from "./traversal.ts";

/**
 * Made moves for the actions: given how long the action lasts in the
 * world, the clip to play through it (`fitMove(npz, { duration })`).
 */
export type TraversalMoves = Partial<
    Record<TraversalMode, (seconds: number) => ClipData | null>
>;

interface Binding {
    hands: Record<Side, THREE.Vector3 | null>;
    feet: Record<Side, THREE.Vector3 | null>;
    /** Where each foot's place is, in the root's space, as it is followed. */
    footLocal: Record<Side, THREE.Vector3>;
    look: THREE.Vector3 | null;
    before: unknown;
    crouch: number;
    /** The action a made move is playing for, and the clip's name. */
    acting: TraversalMode | null;
    emote: string | null;
    fitted: Map<string, Record<string, ClipData> | null>;
}
const bindings = new WeakMap<Avatar, Binding>();
const SIDES: Side[] = ["left", "right"];
/** How fast a foot goes to a new place (per second; a swing of ~0.2 s). */
const FOOT_RATE = 14;
const scratch = new THREE.Vector3();

export function applyTraversal(
    avatar: Avatar,
    out: TraversalOutput,
    seconds = 1 / 60,
    options: { look?: boolean; moves?: TraversalMoves } = {}
) {
    let b = bindings.get(avatar);
    if (!b) {
        b = {
            hands: { left: null, right: null },
            feet: { left: null, right: null },
            footLocal: {
                left: new THREE.Vector3(),
                right: new THREE.Vector3(),
            },
            look: null,
            before: null,
            crouch: 0,
            acting: null,
            emote: null,
            fitted: new Map(),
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
            // A foot's place is followed in the body's own space, from
            // where the foot is now: when the action moves it (onto the
            // wall, then under the body) the leg swings there instead of
            // being there the next frame.
            avatar.root.updateMatrixWorld(true);
            const wanted = avatar.root.worldToLocal(
                scratch.set(foot.x, foot.y, foot.z)
            );
            if (!b.feet[side]) {
                b.feet[side] = new THREE.Vector3();
                const bone = (avatar as any).vrm?.humanoid?.getRawBoneNode?.(
                    `${side}Foot`
                ) as THREE.Object3D | undefined;
                b.footLocal[side].copy(
                    bone
                        ? avatar.root.worldToLocal(
                              bone.getWorldPosition(new THREE.Vector3())
                          )
                        : wanted
                );
                avatar.reachFoot(side, b.feet[side], { ease: 0.18 });
            }
            b.footLocal[side].lerp(wanted, 1 - Math.exp(-FOOT_RATE * seconds));
            avatar.root.localToWorld(b.feet[side]!.copy(b.footLocal[side]));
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
    // A made move for this action: fitted to how long the action takes
    // here, it gives the body its shape while the traversal carries it and
    // the IK above keeps the hands on the real ledge.
    const acting = out.action ? out.mode : null;
    if (acting !== b.acting) {
        b.acting = acting;
        b.emote = null;
        const make = acting ? options.moves?.[acting] : null;
        if (acting && make) {
            // To the twentieth of a second: the same few clips come back.
            const seconds = Math.max(
                0.1,
                Math.round(out.action!.duration * 20) / 20
            );
            const name = `TRAVERSAL_${acting.toUpperCase()}`;
            const key = `${name}:${seconds}`;
            let data = b.fitted.get(key);
            if (data === undefined) {
                const clip = make(seconds);
                data = clip ? { [name]: { ...clip, name } } : null;
                b.fitted.set(key, data);
            }
            if (data) {
                b.emote = name;
                avatar.addClips(data);
            }
        }
    }
    if (b.emote) {
        // The move has its own tuck; the stand-in crouch would add to it.
        b.crouch += (0 - b.crouch) * Math.min(1, 14 * seconds);
        avatar.crouch = b.crouch < 0.005 ? 0 : b.crouch;
        avatar.motion = { emote: b.emote };
        return;
    }
    // A long fall's clip hangs straight as a pencil: the knees give a
    // little, ready for the ground.
    const ready =
        !out.driving && out.mode === "air" && avatar.playing === "FALLING"
            ? 0.14
            : 0;
    const crouch = Math.max(out.crouch, ready);
    b.crouch += (crouch - b.crouch) * Math.min(1, 14 * seconds);
    avatar.crouch = b.crouch < 0.005 ? 0 : b.crouch;
    // The clips under the IK: still while hanging or pulling up, the
    // jump's clip while flying over something.
    if (out.driving) {
        // Hanging is not landing: the body stays in its airborne pose, long
        // under the hands, until its feet are on something.
        avatar.motion =
            out.motion === "walk"
                ? { speed: 1.6, setDown: true }
                : out.motion === "ground"
                ? { speed: 0, stopping: true, setDown: true }
                : { air: true, speed: out.motion === "air" ? 2 : 0 };
    }
}
