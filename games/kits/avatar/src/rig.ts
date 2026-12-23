import * as THREE from "three";
import { crouchPose } from "./arrival.ts";
import {
    clipRate,
    clipWeights,
    createMotionPlayer,
    type Motion,
} from "./motion.ts";
import { drawProbe } from "./probe.js";

/** What the kit needs from a loaded avatar; @pixiv/three-vrm's VRM fits, and so does a game's own reader. */
export interface VrmLike {
    scene: THREE.Object3D;
    /** A separate normalized rig, when the reader keeps one outside `scene`. */
    proxyRoot?: THREE.Object3D;
    humanoid: {
        /** Bones with an identity rest pose, facing +z in a T-pose. */
        getNormalizedBoneNode(name: string): THREE.Object3D | null;
        getRawBoneNode?(name: string): THREE.Object3D | null;
    };
    meta?: { metaVersion?: string };
    expressionManager?: any;
    update(seconds: number): void;
    dispose?(): void;
}

// The lobby's clips are authored on this skeleton.
const SOURCE_BONES: Record<string, string> = {
    mixamorigHips: "hips",
    mixamorigSpine: "spine",
    mixamorigSpine1: "chest",
    mixamorigSpine2: "upperChest",
    mixamorigNeck: "neck",
    mixamorigHead: "head",
    mixamorigLeftShoulder: "leftShoulder",
    mixamorigLeftArm: "leftUpperArm",
    mixamorigLeftForeArm: "leftLowerArm",
    mixamorigLeftHand: "leftHand",
    mixamorigRightShoulder: "rightShoulder",
    mixamorigRightArm: "rightUpperArm",
    mixamorigRightForeArm: "rightLowerArm",
    mixamorigRightHand: "rightHand",
    mixamorigLeftUpLeg: "leftUpperLeg",
    mixamorigLeftLeg: "leftLowerLeg",
    mixamorigLeftFoot: "leftFoot",
    mixamorigLeftToeBase: "leftToes",
    mixamorigRightUpLeg: "rightUpperLeg",
    mixamorigRightLeg: "rightLowerLeg",
    mixamorigRightFoot: "rightFoot",
    mixamorigRightToeBase: "rightToes",
};
// The lobby's ready and relaxed poses include thirty finger tracks.
for (const side of ["Left", "Right"]) {
    for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
        const segments =
            finger === "Thumb"
                ? ["Metacarpal", "Proximal", "Distal"]
                : ["Proximal", "Intermediate", "Distal"];
        const target = finger === "Pinky" ? "Little" : finger;
        segments.forEach((joint, i) => {
            SOURCE_BONES[`mixamorig${side}Hand${finger}${i + 1}`] =
                side.toLowerCase() + target + joint;
        });
    }
}
export const HUMAN_BONES = Object.values(SOURCE_BONES);

export interface ClipData {
    name: string;
    duration: number;
    tracks: Array<{ name: string; times: number[]; values: number[] }>;
}

function sourceHipsHeight(clip: ClipData | undefined) {
    const track = clip?.tracks.find((t) => t.name === "mixamorigHips.position");
    return track ? Math.abs(track.values[1]) || 1 : 1;
}

/** A lobby clip on this avatar's normalized bones. The hips keep their place and only bob. */
export function retargetClip(
    data: ClipData,
    vrm: VrmLike,
    ref: { x: number; z: number; height: number },
    sourceHeight: number
): THREE.AnimationClip {
    const tracks: THREE.KeyframeTrack[] = [];
    const vrm0 = vrm.meta?.metaVersion === "0";
    for (const track of data.tracks) {
        const [bone, property] = track.name.split(".");
        const node = vrm.humanoid.getNormalizedBoneNode(SOURCE_BONES[bone]);
        if (!node) continue;
        const values = Float32Array.from(track.values);
        if (property === "quaternion") {
            // A VRM 0 avatar is turned half a turn to face +z.
            if (vrm0)
                for (let i = 0; i < values.length; i += 4) {
                    values[i] *= -1;
                    values[i + 2] *= -1;
                }
            tracks.push(
                new THREE.QuaternionKeyframeTrack(
                    `${node.uuid}.quaternion`,
                    track.times,
                    values
                )
            );
        } else if (property === "position" && bone === "mixamorigHips") {
            for (let i = 0; i < values.length; i += 3) {
                values[i] = ref.x;
                values[i + 1] *= ref.height / sourceHeight;
                values[i + 2] = ref.z;
            }
            tracks.push(
                new THREE.VectorKeyframeTrack(
                    `${node.uuid}.position`,
                    track.times,
                    values
                )
            );
        }
    }
    return new THREE.AnimationClip(data.name, data.duration, tracks);
}

/**
 * One somersault for a stand-in or an older rig without the lobby clip.
 * Pass a feet-anchored, +z facing model (not the group used for movement).
 * Keep its midpoint in place. The walker owns elevation and landing.
 */
export function createJumpTurn(height: number) {
    let elapsed = 0;
    return (
        body: THREE.Object3D,
        motion: Motion,
        seconds: number,
        baseY = 0
    ) => {
        const turning = motion.air && (motion.jumps ?? 0) >= 2;
        elapsed = turning ? elapsed + Math.max(0, seconds) : 0;
        // The lobby's JUMP_DOUBLE lasts 19 frames at 30 Hz.
        const t = Math.min(1, (elapsed * 30) / 19);
        const angle = t === 1 ? 0 : 2 * Math.PI * t * t * (3 - 2 * t);
        const pivot = height / 2 - baseY;
        body.rotation.x = angle;
        body.position.y = baseY + (1 - Math.cos(angle)) * pivot;
        body.position.z = -Math.sin(angle) * pivot;
    };
}

/** A plain figure for while an avatar loads, or when a player has none. */
function standInBody(height: number, color: number) {
    const group = new THREE.Group();
    group.name = "stand-in";
    const k = height / 1.75;
    const part = (
        geometry: THREE.BufferGeometry,
        tint: number,
        y: number,
        x = 0
    ) => {
        const mesh = new THREE.Mesh(
            geometry,
            new THREE.MeshLambertMaterial({ color: tint })
        );
        mesh.position.set(x * k, y * k, 0);
        mesh.castShadow = true;
        group.add(mesh);
    };
    part(new THREE.CapsuleGeometry(0.24 * k, 0.5 * k, 6, 12), color, 1.05);
    part(new THREE.SphereGeometry(0.2 * k, 16, 12), 0xf1d2b6, 1.58);
    for (const side of [-1, 1])
        part(
            new THREE.CapsuleGeometry(0.085 * k, 0.5 * k, 4, 8),
            0x2a2f45,
            0.34,
            side * 0.12
        );
    return group;
}

interface Clip {
    action: THREE.AnimationAction;
    weight: number;
}
interface Rig {
    vrm: VrmLike;
    holder: THREE.Group;
    floor: ReturnType<typeof idleFloor>;
    scale: number;
    vrm0: boolean;
    bones: Record<string, THREE.Object3D | null>;
    hipsRest: THREE.Vector3;
    ref: { x: number; z: number; height: number };
    upperLeg: number;
    lowerLeg: number;
    mixer: THREE.AnimationMixer;
    clips: Map<string, Clip>;
    sourceHeight: number;
}

export interface Avatar {
    /** Position and turn this. The body faces +z. */
    readonly root: THREE.Group;
    readonly height: number;
    readonly kind: "vrm" | "stand-in" | "none";
    readonly vrm: VrmLike | null;
    /** The scaled group the VRM sits in, for a game that poses the rig itself. */
    readonly holder: THREE.Group | null;
    /** What the body is doing; `drive` reads it. */
    motion: Motion;
    /** True while the game poses the bones itself; `drive` then leaves them alone. */
    manual: boolean;
    /** The clip that carries the most weight right now. */
    readonly playing: string;
    /**
     * Swap the stand-in for a loaded avatar, or the avatar worn until now
     * for another: the body keeps its place, its motion and its clips, and
     * the old one is disposed.
     */
    attach(vrm: VrmLike): void;
    /** Add lobby clips (`{ IDLE: {...}, ... }`). Safe before `attach`. */
    addClips(data: Record<string, ClipData> | null | undefined): void;
    hasClip(name: string): boolean;
    /** One frame: blend clips for `motion`, then the crouch (0 standing, 1 crouched). */
    drive(seconds: number, crouch?: number): void;
    /** Put every bone back to its rest pose, e.g. before the game poses the rig itself. */
    rest(): void;
    /** True when a mesh of this avatar was submitted to the renderer since the last call. */
    takeDrawn(): boolean;
    dispose(): void;
}

const approach = (
    current: number,
    target: number,
    rate: number,
    seconds: number
) => current + (target - current) * Math.min(1, rate * seconds);
const q = new THREE.Quaternion();
const euler = new THREE.Euler();
const box = new THREE.Box3();
const v = new THREE.Vector3();
const w = new THREE.Vector3();

// Ankle and toe heights vary between models. Measure displacement from
// the fitted T-pose in holder space, never from world zero or the last
// rendered frame. Keep the player's root and network position untouched.
function idleFloor(vrm: VrmLike, holder: THREE.Group, hips: THREE.Object3D) {
    const base = holder.position.y;
    // A static export can include a skeleton that drives no visible
    // geometry. Keep the fitted floor in that case. Rigid parts parented
    // to the skeleton still follow their bones without a skin.
    if (
        !vrm.scene.getObjectByProperty("isSkinnedMesh", true) &&
        !hips.getObjectByProperty("isMesh", true)
    )
        return (_weight: number) => {
            holder.position.y = base;
        };
    const inverse = new THREE.Matrix4().copy(holder.matrixWorld).invert();
    const anchors: { bone: THREE.Object3D; y: number }[] = [];
    for (const name of ["leftFoot", "rightFoot", "leftToes", "rightToes"]) {
        const bone =
            vrm.humanoid.getRawBoneNode?.(name) ??
            vrm.humanoid.getNormalizedBoneNode(name);
        if (!bone) continue;
        const y = bone.getWorldPosition(v).applyMatrix4(inverse).y;
        anchors.push({ bone, y });
    }
    return (weight: number) => {
        holder.position.y = base;
        if (!weight || !anchors.length) return;
        holder.updateWorldMatrix(true, false);
        inverse.copy(holder.matrixWorld).invert();
        let gap = Infinity;
        for (const { bone, y } of anchors) {
            const current = bone.getWorldPosition(v).applyMatrix4(inverse).y;
            gap = Math.min(gap, current - y);
        }
        // A custom idle can deliberately raise both feet. Limit the
        // adjustment to retargeting drift on a standing pose.
        const offset = gap * holder.scale.y;
        if (Number.isFinite(offset) && Math.abs(offset) < 0.12)
            holder.position.y -= weight * offset;
    };
}

export function createAvatar(
    options: {
        height?: number;
        standIn?: boolean;
        color?: number;
        phase?: number;
    } = {}
): Avatar {
    const height = options.height ?? 1.75;
    const root = new THREE.Group();
    root.name = "avatar";
    const probe = drawProbe();
    const watch = (object: THREE.Object3D) => probe.watch(object);
    let standIn: THREE.Group | null =
        options.standIn === false
            ? null
            : standInBody(height, options.color ?? 0x2f7bff);
    if (standIn) {
        root.add(standIn);
        watch(standIn);
    }
    let rig: Rig | null = null;
    const turn = createJumpTurn(height);
    let turnBase: number | null = null;
    // Every set of clips this avatar was given: a body attached later, or
    // in place of another, plays the same ones.
    const given: Array<Record<string, ClipData>> = [];
    const phase = options.phase ?? 0;
    const play = createMotionPlayer(phase);
    const duration = (name: string) =>
        rig?.clips.get(name)?.action.getClip().duration ?? 0;
    let emote = "",
        bob = 0,
        playing = "";

    const addTo = (r: Rig, data: Record<string, ClipData>) => {
        if (data.IDLE && r.clips.size === 0)
            r.sourceHeight = sourceHipsHeight(data.IDLE);
        for (const [name, clip] of Object.entries(data)) {
            if (!clip?.tracks || r.clips.has(name)) continue;
            const action = r.mixer.clipAction(
                retargetClip(clip, r.vrm, r.ref, r.sourceHeight)
            );
            if (
                name.startsWith("JUMP") ||
                name === "DOUBLE_JUMP" ||
                name.startsWith("DROP_")
            ) {
                action.setLoop(THREE.LoopOnce, 1);
                action.clampWhenFinished = true;
            }
            action.play();
            const initial = data.IDLE_CC0 ? "IDLE_CC0" : "IDLE";
            const weight = name === initial && !playing ? 1 : 0;
            if (name.startsWith("IDLE")) action.time = phase * clip.duration;
            action.enabled = weight > 0;
            action.setEffectiveWeight(weight);
            r.clips.set(name, { action, weight });
        }
    };

    // The crouch sits on top of whatever the clips did this frame.
    const applyCrouch = (r: Rig, amount: number) => {
        const pose = crouchPose(amount, r.upperLeg, r.lowerLeg);
        const flip = r.vrm0 ? -1 : 1;
        const blend = (
            bone: THREE.Object3D | null,
            x: number,
            y: number,
            z: number,
            weight: number
        ) => {
            if (!bone) return;
            q.setFromEuler(euler.set(x, y, z, "YZX"));
            q.x *= flip;
            q.z *= flip;
            bone.quaternion.slerp(q, weight);
        };
        // Legs take the exact knee bend at once so the feet stay planted.
        const legs = Math.min(1, amount * 4);
        for (const side of ["left", "right"]) {
            blend(r.bones[`${side}UpperLeg`], pose.upperLeg, 0, 0, legs);
            blend(r.bones[`${side}LowerLeg`], pose.lowerLeg, 0, 0, legs);
            blend(r.bones[`${side}Foot`], pose.foot, 0, 0, legs);
        }
        const full = crouchPose(1, r.upperLeg, r.lowerLeg);
        blend(r.bones.spine, full.spine, 0, 0, amount);
        blend(r.bones.head, full.head, 0, 0, amount);
        blend(r.bones.leftUpperArm, 0, -full.armForward, full.armDown, amount);
        blend(r.bones.rightUpperArm, 0, full.armForward, -full.armDown, amount);
        blend(r.bones.leftLowerArm, 0, -full.elbow, 0, amount);
        blend(r.bones.rightLowerArm, 0, full.elbow, 0, amount);
        if (r.bones.hips) {
            r.bones.hips.position.x +=
                (r.hipsRest.x - r.bones.hips.position.x) * legs;
            r.bones.hips.position.z +=
                (r.hipsRest.z - r.bones.hips.position.z) * legs;
            r.bones.hips.position.y -= pose.drop;
        }
    };

    // The mixer belongs to the model. Motion clocks belong to the player
    // and keep their place through a swap, including while paused.
    const release = () => {
        if (!rig) return;
        rig.mixer.stopAllAction();
        root.remove(rig.holder);
        rig.holder.remove(rig.vrm.scene);
        if (rig.vrm.proxyRoot) root.remove(rig.vrm.proxyRoot);
        if (rig.vrm.dispose) rig.vrm.dispose();
        else disposeMeshes(rig.vrm.scene);
        rig = null;
        turnBase = null;
    };

    const avatar: Avatar = {
        root,
        height,
        motion: {},
        manual: false,
        get kind() {
            return rig ? "vrm" : standIn ? "stand-in" : "none";
        },
        get vrm() {
            return rig?.vrm ?? null;
        },
        get holder() {
            return rig?.holder ?? null;
        },
        get playing() {
            return playing;
        },
        attach(vrm) {
            const pose = [];
            if (rig) {
                for (const [name, { action, weight }] of rig.clips)
                    if (weight > 0)
                        pose.push({
                            name,
                            weight,
                            time: action.time,
                            paused: action.paused,
                        });
            }
            if (!pose.length) playing = "";
            release();
            const holder = new THREE.Group();
            holder.name = "vrm";
            holder.add(vrm.scene);
            // Measure in model space before parenting. The visitor may be on
            // a tower or a ride when choosing a replacement.
            holder.updateMatrixWorld(true);
            box.setFromObject(vrm.scene);
            const size = box.max.y - box.min.y;
            const scale = Math.max(0.3, Math.min(3, height / (size || height)));
            holder.scale.setScalar(scale);
            holder.position.y = -box.min.y * scale;
            root.add(holder);
            if (vrm.proxyRoot) root.add(vrm.proxyRoot);
            root.updateWorldMatrix(true, true);
            const bones: Rig["bones"] = {};
            for (const name of HUMAN_BONES)
                bones[name] = vrm.humanoid.getNormalizedBoneNode(name);
            const hips = bones.hips!;
            const raw = vrm.humanoid.getRawBoneNode?.("hips") ?? hips;
            const hipsY = vrm.scene.worldToLocal(raw.getWorldPosition(v)).y;
            // Leg lengths in the rig's own units, measured on the real bones.
            const worldScale = vrm.scene.getWorldScale(w).y || 1;
            const joint = (name: string) =>
                (
                    vrm.humanoid.getRawBoneNode?.(name) ?? bones[name]
                )?.getWorldPosition(new THREE.Vector3());
            const length = (a: string, b: string) => {
                const p = joint(a),
                    n = joint(b);
                return p && n ? p.distanceTo(n) / worldScale : 0;
            };
            rig = {
                vrm,
                holder,
                floor: idleFloor(vrm, holder, raw),
                scale,
                bones,
                vrm0: vrm.meta?.metaVersion === "0",
                hipsRest: hips.position.clone(),
                ref: {
                    x: hips.position.x,
                    z: hips.position.z,
                    // Some VRMs designate their ground-level root as hips
                    // and put the pelvis above it. Zero is a valid origin.
                    height: Math.abs(hipsY) || hips.position.y,
                },
                upperLeg: length("leftUpperLeg", "leftLowerLeg"),
                lowerLeg: length("leftLowerLeg", "leftFoot"),
                mixer: new THREE.AnimationMixer(vrm.proxyRoot ?? vrm.scene),
                clips: new Map(),
                sourceHeight: 1,
            };
            for (const data of given) addTo(rig, data);
            for (const sample of pose) {
                const clip = rig.clips.get(sample.name);
                if (!clip) continue;
                clip.weight = sample.weight;
                clip.action.time = sample.time;
                clip.action.paused = sample.paused;
                clip.action.enabled = true;
                clip.action.setEffectiveWeight(sample.weight);
            }
            if (standIn) {
                root.remove(standIn);
                disposeMeshes(standIn);
                standIn = null;
            }
            watch(vrm.scene);
        },
        addClips(data) {
            if (!data || typeof data !== "object") return;
            if (!given.includes(data)) given.push(data);
            if (rig) addTo(rig, data);
        },
        hasClip(name) {
            return rig
                ? rig.clips.has(name)
                : given.some((data) => name in data);
        },
        drive(seconds, crouch = 0) {
            const motion = avatar.motion;
            if (!rig) {
                // The stand-in bobs when it moves and sinks when it crouches.
                if (!standIn) return;
                bob += seconds * (4 + (motion.speed ?? 0) * 2);
                turn(
                    standIn,
                    motion,
                    seconds,
                    ((motion.speed ?? 0) > 0.3
                        ? Math.abs(Math.sin(bob)) * 0.05
                        : 0) -
                        crouch * 0.42 * height * 0.5
                );
                standIn.scale.y = 1 - crouch * 0.25;
                playing = Object.entries(clipWeights(motion)).sort(
                    (a, b) => b[1] - a[1]
                )[0][0];
                return;
            }
            if (avatar.manual) return;
            const r = rig;
            const {
                weights: want,
                restart,
                direct,
                gaitPhase,
            } = play(motion, seconds, duration, playing, crouch);
            if (restart) {
                const action = r.clips.get(restart)?.action;
                if (action) {
                    action.reset().play();
                    if (restart.startsWith("IDLE"))
                        action.time = phase * action.getClip().duration;
                }
            }
            const flip = r.clips.has("DOUBLE_JUMP");
            const double = !!motion.air && (motion.jumps ?? 0) >= 2;
            // Older hosts may supply only JUMP. Turn its holder once, then
            // restore it on landing or when the authored clip takes over.
            if (double && !flip && turnBase === null) {
                r.floor(0);
                turnBase = r.holder.position.y;
            }
            if (turnBase !== null) {
                const active = double && !flip;
                turn(r.holder, active ? motion : {}, seconds, turnBase);
                if (!active) turnBase = null;
            }
            const speed = motion.speed ?? 0;
            let top = 0,
                idleWeight = 0;
            for (const [name, clip] of r.clips) {
                const target = want[name] ?? 0;
                if (!target && !clip.weight) continue;
                const timed =
                    name.startsWith("JUMP") ||
                    name.startsWith("DROP_") ||
                    name === "DOUBLE_JUMP";
                clip.weight = direct
                    ? target
                    : approach(clip.weight, target, timed ? 14 : 9, seconds);
                if (clip.weight < 0.0001 && !target) clip.weight = 0;
                if (name.startsWith("IDLE")) idleWeight += clip.weight;
                const action = clip.action;
                action.enabled = clip.weight > 0;
                action.setEffectiveWeight(clip.weight);
                if (
                    gaitPhase !== null &&
                    (name === "WALK" || name === "RUN" || name === "SPRINT")
                ) {
                    action.timeScale = 0;
                    action.time = gaitPhase * action.getClip().duration;
                } else action.timeScale = clipRate(name, speed);
                if (clip.weight > top) {
                    top = clip.weight;
                    playing = name;
                }
            }
            // An emote and a jump start from their beginning each time.
            const nextEmote =
                motion.emote && r.clips.has(motion.emote) ? motion.emote : "";
            if (nextEmote && nextEmote !== emote)
                r.clips.get(nextEmote)!.action.time = 0;
            emote = nextEmote;
            if (r.clips.size) r.mixer.update(seconds);
            else
                for (const bone of Object.values(r.bones))
                    bone?.quaternion.identity();
            if (!r.clips.size) r.bones.hips?.position.copy(r.hipsRest);
            if (crouch > 0) applyCrouch(r, crouch);
            r.vrm.update(seconds);
            if (turnBase === null)
                r.floor(
                    motion.air || crouch
                        ? 0
                        : THREE.MathUtils.smoothstep(idleWeight, 0.65, 1)
                );
        },
        rest() {
            if (!rig) return;
            rig.floor(0);
            for (const bone of Object.values(rig.bones))
                bone?.quaternion.identity();
            rig.bones.hips?.position.copy(rig.hipsRest);
        },
        takeDrawn() {
            return probe.take();
        },
        dispose() {
            root.parent?.remove(root);
            if (standIn) disposeMeshes(standIn);
            release();
        },
    };
    return avatar;
}

function disposeMeshes(object: THREE.Object3D) {
    object.traverse((o: any) => {
        if (!o.isMesh) return;
        o.geometry?.dispose();
        for (const material of [].concat(o.material)) {
            (material as any)?.map?.dispose();
            (material as any)?.dispose();
        }
    });
}
