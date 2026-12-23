// A townsperson in conversation, layered on whatever their clips (or held
// seat) left: the head turns to whoever they talk with, the jaw opens and
// closes with the words, the hands move as people's do when they speak, and
// they nod while they listen. Applied to the VRM's raw bones after
// vrm.update, so it is redone from the clean pose every frame.
import * as THREE from "three/webgpu";

export type Conversation = {
    /** Saying a line now. */
    speaking: boolean;
    /** Who they are talking with, in world space; null when nobody. */
    look: THREE.Vector3 | null;
};

const LOOK_LIMIT = 1.1; // radians either side of straight ahead
const EASE = 0.3; // seconds to settle into, or out of, the conversation

export function createConversationPose(vrm: any, root: THREE.Object3D) {
    const raw = (name: string): THREE.Object3D | null =>
        vrm.humanoid?.getRawBoneNode?.(name) ?? null;
    const bones = {
        head: raw("head"),
        neck: raw("neck"),
        chest: raw("chest") || raw("spine"),
        jaw: raw("jaw"),
        rightUpperArm: raw("rightUpperArm"),
        rightLowerArm: raw("rightLowerArm"),
        leftUpperArm: raw("leftUpperArm"),
        leftLowerArm: raw("leftLowerArm"),
    };
    const jawRest = bones.jaw?.scale.clone();
    const state: Conversation = { speaking: false, look: null };
    let engaged = 0;
    let talking = 0;
    let clock = Math.random() * 10;
    const axis = new THREE.Vector3();
    const left = new THREE.Vector3();
    const front = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const turn = new THREE.Quaternion();
    const parent = new THREE.Quaternion();
    const at = new THREE.Vector3();
    const facing = new THREE.Quaternion();

    /** Turn a bone about a world axis, whatever its rig's rest axes. */
    const rotate = (
        node: THREE.Object3D | null,
        worldAxis: THREE.Vector3,
        angle: number
    ) => {
        if (!node?.parent || !angle) return;
        node.parent.getWorldQuaternion(parent).invert();
        axis.copy(worldAxis).applyQuaternion(parent).normalize();
        node.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
        node.updateMatrixWorld(true);
    };

    return {
        state,
        /** True while there is anything to draw: keeps far figures updating. */
        get active() {
            return engaged > 0.001 || !!state.look;
        },
        apply(dt: number) {
            clock += dt;
            engaged +=
                ((state.look ? 1 : 0) - engaged) * Math.min(1, dt / EASE);
            talking +=
                ((state.speaking ? 1 : 0) - talking) * Math.min(1, dt / 0.15);
            if (engaged < 0.001 && talking < 0.001) {
                if (jawRest) bones.jaw.scale.copy(jawRest);
                return;
            }
            root.updateMatrixWorld(true);
            root.getWorldQuaternion(facing);
            // The body's left and front in the world (its rest faces +z).
            front.set(0, 0, 1).applyQuaternion(facing).setY(0).normalize();
            left.crossVectors(up, front).normalize();
            // ---- look at them: mostly the head, some of it the neck ----
            if (state.look && bones.head) {
                bones.head.getWorldPosition(at);
                const dx = state.look.x - at.x;
                const dz = state.look.z - at.z;
                const ahead = dx * front.x + dz * front.z;
                const side = dx * left.x + dz * left.z;
                const yaw = THREE.MathUtils.clamp(
                    Math.atan2(side, ahead),
                    -LOOK_LIMIT,
                    LOOK_LIMIT
                );
                const pitch = THREE.MathUtils.clamp(
                    Math.atan2(
                        at.y - state.look.y,
                        Math.max(0.3, Math.hypot(dx, dz))
                    ),
                    -0.4,
                    0.4
                );
                rotate(bones.neck, up, yaw * 0.4 * engaged);
                rotate(bones.head, up, yaw * 0.6 * engaged);
                rotate(bones.head, left, pitch * 0.7 * engaged);
            }
            // ---- nod: small while listening, livelier while speaking ----
            const nod =
                Math.sin(clock * (state.speaking ? 2.6 : 1.3)) *
                (0.025 + 0.04 * talking) *
                engaged;
            rotate(bones.head, left, nod);
            // ---- hands: one explains, the other follows a little ----
            const g = talking * engaged;
            if (g > 0.001) {
                const lift = 0.45 + 0.18 * Math.sin(clock * 1.7);
                const open = 0.15 + 0.12 * Math.sin(clock * 2.3 + 1);
                rotate(bones.rightUpperArm, left, -lift * g);
                rotate(bones.rightUpperArm, front, -open * g);
                rotate(
                    bones.rightLowerArm,
                    left,
                    -(0.7 + 0.25 * Math.sin(clock * 3.1)) * g
                );
                rotate(
                    bones.leftUpperArm,
                    left,
                    -(0.15 + 0.08 * Math.sin(clock * 1.3 + 2)) * g
                );
                rotate(bones.leftLowerArm, left, -0.35 * g);
                rotate(bones.chest, up, 0.06 * Math.sin(clock * 0.9) * g);
            }
            // ---- the mouth: open and shut with the syllables ----
            if (jawRest) {
                const syllables =
                    Math.max(0, Math.sin(clock * 15)) *
                    (0.6 + 0.4 * Math.sin(clock * 3.7));
                bones.jaw.scale.set(
                    jawRest.x * (1 - 0.15 * syllables * talking),
                    jawRest.y * (1 + 2.4 * syllables * talking),
                    jawRest.z
                );
            }
        },
    };
}
