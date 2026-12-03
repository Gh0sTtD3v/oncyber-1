import * as THREE from "three";
import { crouchPose } from "./arrival.ts";
import { clipRate, clipWeights, type Motion } from "./motion.ts";
import { drawProbe } from "./probe.js";
import { createLobbyDriver, isLobbyMotion, type LobbyDriver } from "./lobby.ts";
import {
    createUpperBody,
    solveTwoBone,
    type Aim,
    type HoldOptions,
    type LookOptions,
    type ReachOptions,
    type Side,
    type UpperBody,
} from "./ik.ts";
import { applyStyle, type AvatarStyle } from "./style.ts";
import type { GroundProbe } from "../../../../frontend/features/lobby/proceduralRig.ts";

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
        // Named the way the lobby's clips name their tracks, so both sets
        // meet in one mixer slot per bone. Two slots for one bone each
        // write it, and the one with no weight wrote the rest pose over a
        // made move. A name another node shares falls back to the id.
        const key =
            node.name && vrm.scene.getObjectByName(node.name) === node
                ? node.name
                : node.uuid;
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
                    `${key}.quaternion`,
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
                    `${key}.position`,
                    track.times,
                    values
                )
            );
        }
    }
    return new THREE.AnimationClip(data.name, data.duration, tracks);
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
    /** How fast the weight is changing (an emote's blend eases, never jolts). */
    rate?: number;
    /** How fast an emote's playback is slowing to a hold. */
    slowing?: number;
    /** The data it was made from: the same name with other data replaces it. */
    source?: ClipData;
}
interface Rig {
    vrm: VrmLike;
    holder: THREE.Group;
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
    sourceKnown: boolean;
    /** The lobby's own motion clock, once the lobby's clips are added. */
    lobby: LobbyDriver | null;
    /** Head, hands and grip over the clips. */
    upper: UpperBody | null;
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
    /** True once the lobby's own motion clock drives the body (lobby clips added and prepared). */
    readonly lobbyMotion: boolean;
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
    /**
     * Where the ground is under the feet: `(x, z, top) => y | null` in
     * world metres. With it, feet stand on steps and slopes and the hips
     * lower to reach (a physics ray answers it: `groundFromPhysics`).
     */
    setGround(probe: GroundProbe | null): void;
    /** What the head is turned toward now (as given to `lookAt`), or null. */
    readonly looking: Aim;
    /** Turn the head (and eyes) toward a point or object; null lets go. */
    lookAt(aim: Aim, options?: LookOptions): void;
    /** A foot goes to a point (a wall, a rung); null lets go. */
    reachFoot(side: Side, aim: Aim, options?: ReachOptions): void;
    /** Tuck the body: 0 standing .. 1 crouched. Added to the arrival's crouch. */
    crouch: number;
    /**
     * Bend the knees and lower the hips, the upper body as its clip has
     * it: 0 standing .. 1 a deep knee bend (a low ball). Set each frame.
     */
    kneel: number;
    /** A hand reaches for a point or object; null lets go. */
    reach(side: Side, aim: Aim, options?: ReachOptions): void;
    /** Put an object in a hand, the fingers closed on it; null lets go. */
    hold(
        side: Side,
        object: THREE.Object3D | null,
        options?: HoldOptions
    ): void;
    /** Close (1) or open (0) a hand that holds nothing. */
    grip(side: Side, amount: number): void;
    /**
     * The other hand takes the handle `side` holds too, `at` metres up it
     * (a two-handed backhand, a bat); null lets go. `ease`: seconds to
     * take it or let it go (a finish lets go slowly, not in a flick).
     */
    support(side: Side, at: number | null, options?: { ease?: number }): void;
    /**
     * Carry a hand off its clip's path by `offset` (world metres),
     * `weight` of the way; set each frame (a stroke bent to the ball,
     * `planStrike`). null lets go.
     */
    nudge(side: Side, offset: THREE.Vector3 | null, weight?: number): void;
    /** Turn the trunk on top of the clip (radians, + to the left); set each frame. */
    turnBody(radians: number): void;
    held(side: Side): THREE.Object3D | null;
    /** The upper body layer itself, once an avatar is attached. */
    readonly upper: UpperBody | null;
    /** A game's look on this body (toon, outline, tint, glow, scale); null undoes it. */
    setStyle(style: AvatarStyle | null): void;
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
/**
 * A blend that starts and stops gently: critically damped toward `target`
 * (`omega` per second), from where it is and how fast it is already
 * going. An exponential step changes most on its first frame: every
 * joint jolts as an emote begins or hands the body back.
 */
export function easeToward(
    state: { x: number; v: number },
    target: number,
    omega: number,
    seconds: number
) {
    const dt = Math.max(
        0,
        Math.min(Number.isFinite(seconds) ? seconds : 0, 0.1)
    );
    const d = state.x - target;
    const c = state.v + omega * d;
    const e = Math.exp(-omega * dt);
    state.x = target + (d + c * dt) * e;
    state.v = (state.v - omega * c * dt) * e;
    if (Math.abs(state.x - target) < 1e-4 && Math.abs(state.v) < 1e-3) {
        state.x = target;
        state.v = 0;
    }
    return state;
}
/** Into an emote: settled in about a third of a second. */
const EMOTE_IN_EASE = 16;
/** Out of one: about three quarters of a second, so a low finish rises. */
const EMOTE_OUT_EASE = 7;
/** A let-go emote's playback slows to a hold over about a fifth of a second. */
const EMOTE_HOLD_EASE = 12;
const q = new THREE.Quaternion();
const euler = new THREE.Euler();
const box = new THREE.Box3();
const v = new THREE.Vector3();
const w = new THREE.Vector3();

/** How fast an emote hands the body back (per second). */
const EMOTE_OUT = 4;

export function createAvatar(
    options: { height?: number; standIn?: boolean; color?: number } = {}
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
    // Every set of clips this avatar was given: a body attached later, or
    // in place of another, plays the same ones.
    const given: Array<Record<string, ClipData>> = [];
    let lastEmote = "";
    let emote = "",
        wasAir = false,
        bob = 0,
        playing = "",
        lobbyShare = 0,
        handingBack = false;
    const share = { x: 0, v: 0 },
        blend = { x: 0, v: 0 };

    const addTo = (r: Rig, data: Record<string, ClipData>) => {
        // The first idle says how tall the clips' skeleton is. Clips that
        // came before it (a made move added ahead of the motion set) were
        // sized without knowing, so they are made again.
        const early: Record<string, ClipData> = {};
        if (data.IDLE && !r.sourceKnown) {
            r.sourceKnown = true;
            const height = sourceHipsHeight(data.IDLE);
            if (height !== r.sourceHeight)
                for (const [name, clip] of r.clips) {
                    if (!clip.source) continue;
                    clip.action.stop();
                    r.mixer.uncacheAction(clip.action.getClip());
                    r.clips.delete(name);
                    early[name] = clip.source;
                }
            r.sourceHeight = height;
        }
        // The lobby's set drives the body with the lobby's own clock. Its
        // clips also join the basic blend below, which plays until the clock
        // has prepared this rig.
        const hips = r.bones.hips;
        if (
            !r.lobby &&
            isLobbyMotion(data) &&
            hips &&
            r.vrm.scene.getObjectByName(hips.name) === hips
        ) {
            const driver = createLobbyDriver({
                vrm: r.vrm,
                root,
                mixer: r.mixer,
                clips: data,
                hipsScale: r.ref.height / sourceHipsHeight(data.IDLE),
                ground,
            });
            r.lobby = driver;
            driver.prepare().catch((error) => {
                console.warn("[avatar kit] lobby motion unavailable", error);
                if (rig?.lobby === driver) rig.lobby = null;
                driver.dispose();
            });
        }
        for (const [name, clip] of [
            ...Object.entries(data),
            ...Object.entries(early),
        ]) {
            if (!clip?.tracks) continue;
            // The same name again with other data replaces the clip (a
            // move made for the game takes over from the borrowed one, a
            // shot is played at another pace) and keeps its weight.
            const had = r.clips.get(name);
            if (had && had.source === clip) continue;
            if (had) {
                had.action.stop();
                r.mixer.uncacheAction(had.action.getClip());
            }
            const action = r.mixer.clipAction(
                retargetClip(clip, r.vrm, r.ref, r.sourceHeight)
            );
            action.play();
            const weight =
                had?.weight ?? (name === "IDLE" && r.clips.size === 0 ? 1 : 0);
            action.setEffectiveWeight(weight);
            r.clips.set(name, { action, weight, source: clip });
        }
    };

    // The crouch sits on top of whatever the clips did this frame.
    const applyCrouch = (r: Rig, amount: number, upperBody = true) => {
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
        if (r.bones.hips) {
            r.bones.hips.position.x +=
                (r.hipsRest.x - r.bones.hips.position.x) * legs;
            r.bones.hips.position.z +=
                (r.hipsRest.z - r.bones.hips.position.z) * legs;
            r.bones.hips.position.y -= pose.drop;
        }
        if (!upperBody) return;
        const full = crouchPose(1, r.upperLeg, r.lowerLeg);
        blend(r.bones.spine, full.spine, 0, 0, amount);
        blend(r.bones.head, full.head, 0, 0, amount);
        blend(r.bones.leftUpperArm, 0, -full.armForward, full.armDown, amount);
        blend(r.bones.rightUpperArm, 0, full.armForward, -full.armDown, amount);
        blend(r.bones.leftLowerArm, 0, -full.elbow, 0, amount);
        blend(r.bones.rightLowerArm, 0, full.elbow, 0, amount);
    };

    // A stroke's knees for a low ball: the hips go down and each foot stays
    // where the clip put it (a step, a hop, a slide of its own), the legs
    // folding to keep it there. The crouch's own legs would set the feet
    // back under the hips and drag them across the ground.
    const kneelFoot = [new THREE.Vector3(), new THREE.Vector3()];
    const kneelHint = new THREE.Vector3(),
        kneelA = new THREE.Vector3(),
        kneelB = new THREE.Vector3(),
        kneelTurn = new THREE.Quaternion();
    const applyKneel = (r: Rig, amount: number) => {
        const hips = r.bones.hips;
        const sides = (["left", "right"] as const).map((side) => ({
            upper: r.bones[`${side}UpperLeg`],
            lower: r.bones[`${side}LowerLeg`],
            foot: r.bones[`${side}Foot`],
        }));
        if (!hips || sides.some((l) => !l.upper || !l.lower || !l.foot)) {
            applyCrouch(r, amount, false);
            return;
        }
        hips.updateWorldMatrix(true, true);
        sides.forEach((l, i) => l.foot!.getWorldPosition(kneelFoot[i]));
        hips.position.y -= crouchPose(amount, r.upperLeg, r.lowerLeg).drop;
        hips.updateWorldMatrix(false, true);
        hips.getWorldQuaternion(kneelTurn);
        sides.forEach((l, i) => {
            // Bend the way the knee already bends; straight, forward.
            l.upper!.getWorldPosition(kneelA);
            l.lower!.getWorldPosition(kneelHint);
            kneelB.copy(kneelFoot[i]).add(kneelA).multiplyScalar(0.5);
            kneelHint.sub(kneelB);
            if (kneelHint.lengthSq() < 1e-6)
                kneelHint.set(0, 0, r.vrm0 ? -1 : 1).applyQuaternion(kneelTurn);
            kneelHint.normalize();
            solveTwoBone(l.upper!, l.lower!, l.foot!, kneelFoot[i], kneelHint);
            l.upper!.updateWorldMatrix(false, true);
        });
    };

    // Takes the worn avatar off: out of the scene, its clips stopped, its
    // meshes freed. What plays next starts from its beginning.
    // What the game asked of the upper body, kept so a body attached later
    // (or in place of another) does the same.
    const wish = {
        look: null as null | [Aim, LookOptions | undefined],
        reach: { left: null, right: null } as Record<
            Side,
            null | [Aim, ReachOptions | undefined]
        >,
        foot: { left: null, right: null } as Record<
            Side,
            null | [Aim, ReachOptions | undefined]
        >,
        hold: { left: null, right: null } as Record<
            Side,
            null | [THREE.Object3D, HoldOptions | undefined]
        >,
        grip: { left: 0, right: 0 } as Record<Side, number>,
        support: null as null | [Side, number],
    };
    let ground: GroundProbe | null = null;
    let style: AvatarStyle | null = null,
        unstyle = () => {};
    const restyle = () => {
        unstyle();
        unstyle = () => {};
        const k = Math.max(0.2, Math.min(5, style?.scale ?? 1));
        root.scale.setScalar(k);
        if (rig) {
            rig.holder.updateMatrixWorld(true);
            unstyle = applyStyle(rig.vrm.scene, style);
        }
    };
    const replay = (upper: UpperBody) => {
        if (wish.look) upper.lookAt(...wish.look);
        for (const side of ["left", "right"] as Side[]) {
            const reach = wish.reach[side],
                hold = wish.hold[side];
            if (reach) upper.reach(side, ...reach);
            const foot = wish.foot[side];
            if (foot) upper.reachFoot(side, ...foot);
            if (hold) upper.hold(side, ...hold);
            else upper.grip(side, wish.grip[side]);
        }
        if (wish.support) upper.support(...wish.support);
    };
    const release = () => {
        if (!rig) return;
        rig.lobby?.dispose();
        rig.upper?.dispose();
        unstyle();
        unstyle = () => {};
        rig.mixer.stopAllAction();
        root.remove(rig.holder);
        rig.holder.remove(rig.vrm.scene);
        if (rig.vrm.proxyRoot) root.remove(rig.vrm.proxyRoot);
        if (rig.vrm.dispose) rig.vrm.dispose();
        else disposeMeshes(rig.vrm.scene);
        rig = null;
        emote = "";
        wasAir = false;
        playing = "";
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
        get lobbyMotion() {
            return !!rig?.lobby?.ready;
        },
        attach(vrm) {
            release();
            const holder = new THREE.Group();
            holder.name = "vrm";
            holder.add(vrm.scene);
            root.add(holder);
            if (vrm.proxyRoot) root.add(vrm.proxyRoot);
            root.updateMatrixWorld(true);
            box.setFromObject(vrm.scene);
            const unit = Math.abs(root.getWorldScale(w).y) || 1;
            const size = (box.max.y - box.min.y) / unit;
            const scale = Math.max(0.3, Math.min(3, height / (size || height)));
            holder.scale.setScalar(scale);
            // The box is in the world's space: an avatar put on while its
            // root stands on a platform must not sink by the platform's height.
            const base = root.getWorldPosition(v).y;
            holder.position.y = (-(box.min.y - base) / unit) * scale;
            root.updateMatrixWorld(true);
            const bones: Rig["bones"] = {};
            for (const name of HUMAN_BONES)
                bones[name] = vrm.humanoid.getNormalizedBoneNode(name);
            const hips = bones.hips!;
            const raw = vrm.humanoid.getRawBoneNode?.("hips") ?? hips;
            const hipsLocal = vrm.scene.worldToLocal(raw.getWorldPosition(v));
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
                scale,
                bones,
                vrm0: vrm.meta?.metaVersion === "0",
                hipsRest: hips.position.clone(),
                ref: {
                    x: hips.position.x,
                    z: hips.position.z,
                    height: Math.abs(hipsLocal.y) || hips.position.y || 1,
                },
                upperLeg: length("leftUpperLeg", "leftLowerLeg"),
                lowerLeg: length("leftLowerLeg", "leftFoot"),
                mixer: new THREE.AnimationMixer(vrm.proxyRoot ?? vrm.scene),
                clips: new Map(),
                sourceHeight: 1,
                sourceKnown: false,
                lobby: null,
                upper: null,
            };
            rig.upper = createUpperBody({
                bone: (name) => vrm.humanoid.getNormalizedBoneNode(name),
                root,
                vrm0: rig.vrm0,
                eyes: (vrm as any).lookAt ?? null,
            });
            replay(rig.upper);
            // The set with the idle first: it says how tall the clips'
            // skeleton is, whatever order the game gave them in.
            for (const data of given) if (data.IDLE) addTo(rig, data);
            for (const data of given) if (!data.IDLE) addTo(rig, data);
            if (standIn) {
                root.remove(standIn);
                disposeMeshes(standIn);
                standIn = null;
            }
            watch(vrm.scene);
            restyle();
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
        drive(seconds, given = 0) {
            // A paused game passes no time: the pose stays as it is. Posing
            // again with none would add the hips' lowering each call.
            if (!(seconds > 0)) return;
            const motion = avatar.motion;
            const crouch = Math.min(
                1,
                Math.max(given, 0) + Math.max(0, avatar.crouch || 0)
            );
            if (!rig) {
                // The stand-in bobs when it moves and sinks when it crouches.
                if (!standIn) return;
                bob += seconds * (4 + (motion.speed ?? 0) * 2);
                standIn.position.y =
                    ((motion.speed ?? 0) > 0.3
                        ? Math.abs(Math.sin(bob)) * 0.05
                        : 0) -
                    crouch * 0.42 * height * 0.5;
                standIn.scale.y = 1 - crouch * 0.25;
                playing = Object.entries(clipWeights(motion)).sort(
                    (a, b) => b[1] - a[1]
                )[0][0];
                return;
            }
            if (avatar.manual) return;
            const r = rig;
            const hasEmote = Boolean(motion.emote && r.clips.has(motion.emote));
            const lobby = r.lobby?.ready ? r.lobby : null;
            // The lobby's clock owns walking, running, jumping and standing;
            // an emote or a wave hands the body to the kit's own clips.
            const clock = !!lobby && !hasEmote && !motion.wave;
            // Into an emote quickly; out of one slowly enough that a
            // move that ends low (a lunge, a crouch) rises instead of pops.
            share.x = lobbyShare;
            lobbyShare = lobby
                ? easeToward(
                      share,
                      clock ? 1 : 0,
                      clock ? EMOTE_OUT_EASE : EMOTE_IN_EASE,
                      seconds
                  ).x
                : 0;
            if (!lobby) share.v = 0;
            if (lobbyShare > 0.999) lobbyShare = 1;
            lobbyShare = Math.max(0, Math.min(1, lobbyShare));
            const want = clock ? {} : clipWeights(motion, hasEmote);
            const speed = motion.speed ?? 0;
            let top = 0;
            handingBack =
                !hasEmote &&
                !!lastEmote &&
                (r.clips.get(lastEmote)?.weight ?? 0) > 0.001;
            const emoteBlending =
                hasEmote ||
                (!!lastEmote && (r.clips.get(lastEmote)?.weight ?? 0) > 0.001);
            for (const [name, clip] of r.clips) {
                const isEmote = name === lastEmote || name === motion.emote;
                const out = name === lastEmote && !want[name];
                if (isEmote) {
                    // Eased both ways: in and out without a jolt.
                    blend.x = clip.weight;
                    blend.v = clip.rate ?? 0;
                    easeToward(
                        blend,
                        want[name] ?? 0,
                        out ? EMOTE_OUT_EASE : EMOTE_IN_EASE,
                        seconds
                    );
                    clip.weight = Math.max(0, Math.min(1, blend.x));
                    clip.rate = blend.v;
                } else if (emoteBlending && name !== "JUMP") {
                    // The clips under an emote ease with it, the same
                    // curve the other way: a fixed-rate step put the idle
                    // in at 15% on the frame the emote let go.
                    blend.x = clip.weight;
                    blend.v = clip.rate ?? 0;
                    easeToward(
                        blend,
                        want[name] ?? 0,
                        hasEmote ? EMOTE_IN_EASE : EMOTE_OUT_EASE,
                        seconds
                    );
                    clip.weight = Math.max(0, Math.min(1, blend.x));
                    clip.rate = blend.v;
                } else {
                    clip.rate = 0;
                    clip.weight = approach(
                        clip.weight,
                        want[name] ?? 0,
                        name === "JUMP" ? 14 : out ? EMOTE_OUT : 9,
                        seconds
                    );
                }
                clip.action.setEffectiveWeight(clip.weight);
                // An emote that is handing the body back slows to a hold
                // on its pose: stopped at once, every joint jolts; played
                // on, it would run off its end and start again.
                if (out) {
                    blend.x = clip.action.timeScale;
                    blend.v = clip.slowing ?? 0;
                    easeToward(blend, 0, EMOTE_HOLD_EASE, seconds);
                    clip.slowing = blend.v;
                    const end = clip.action.getClip().duration;
                    // Never past its last frame this step.
                    const left = Math.max(0, end - 0.02 - clip.action.time);
                    clip.action.timeScale =
                        seconds > 0
                            ? Math.max(0, Math.min(blend.x, left / seconds))
                            : 0;
                } else {
                    clip.slowing = 0;
                    clip.action.timeScale = clipRate(name, speed);
                }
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
            if (nextEmote) lastEmote = nextEmote;
            const air = Boolean(motion.air);
            if (air && !wasAir && r.clips.has("JUMP"))
                r.clips.get("JUMP")!.action.time = 0.35;
            wasAir = air;
            r.upper?.restore();
            r.lobby?.restore();
            if (lobby) {
                lobby.sample(
                    seconds,
                    // Under an emote the lobby's clock stands still, as it
                    // stood before: an emote says no speed and no stop, and
                    // the clock's legs left their rest pose on its first
                    // frame while still most of the body.
                    hasEmote
                        ? {
                              speed: 0,
                              grounded: !motion.air,
                              stopping: true,
                          }
                        : {
                              speed,
                              grounded: !motion.air,
                              verticalVelocity: motion.verticalVelocity,
                              jumpCount: motion.jumpCount,
                              setDown: motion.setDown,
                              stopping: motion.stopping,
                              headingError: motion.headingError,
                              turnIntent: motion.turnIntent,
                          },
                    lobbyShare
                );
                if (lobbyShare >= 0.5 && lobby.playing) playing = lobby.playing;
            }
            if (r.clips.size) r.mixer.update(seconds);
            else
                for (const bone of Object.values(r.bones))
                    bone?.quaternion.identity();
            // The lobby's lean, torso lead and planted feet, over the clips.
            lobby?.finish(seconds);
            if (!r.clips.size) r.bones.hips?.position.copy(r.hipsRest);
            if (crouch > 0) applyCrouch(r, crouch);
            const kneel = Math.min(1, Math.max(0, avatar.kneel || 0));
            if (kneel > 0) applyKneel(r, kneel);
            // Head, hands and grip over everything the clips did.
            // A racket swept through the body as an emote hands it back is
            // eased out of it, not snapped.
            r.upper?.easeKeepOff(handingBack);
            r.upper?.update(seconds);
            r.vrm.update(seconds);
        },
        rest() {
            if (!rig) return;
            for (const bone of Object.values(rig.bones))
                bone?.quaternion.identity();
            rig.bones.hips?.position.copy(rig.hipsRest);
        },
        takeDrawn() {
            return probe.take();
        },
        get upper() {
            return rig?.upper ?? null;
        },
        setStyle(next) {
            style = next ?? null;
            restyle();
        },
        setGround(probe) {
            ground = typeof probe === "function" ? probe : null;
            rig?.lobby?.setGround(ground);
        },
        lookAt(aim, opts) {
            wish.look = aim ? [aim, opts] : null;
            rig?.upper?.lookAt(aim, opts);
        },
        crouch: 0,
        kneel: 0,
        get looking() {
            return wish.look?.[0] ?? null;
        },
        reachFoot(side, aim, opts) {
            wish.foot[side] = aim ? [aim, opts] : null;
            rig?.upper?.reachFoot(side, aim, opts);
        },
        reach(side, aim, opts) {
            wish.reach[side] = aim ? [aim, opts] : null;
            rig?.upper?.reach(side, aim, opts);
        },
        hold(side, object, opts) {
            const before = wish.hold[side];
            if (before && before[0] !== object && !rig?.upper) {
                // Held by the stand-in: back where it came from.
                (before[1]?.home ?? root.parent ?? root).attach(before[0]);
            }
            if (!object) {
                wish.hold[side] = null;
                rig?.upper?.hold(side, null);
                return;
            }
            const home =
                before?.[0] === object
                    ? before[1]?.home
                    : opts?.home ?? object.parent;
            const given = { ...opts, home };
            wish.hold[side] = [object, given];
            if (rig?.upper) rig.upper.hold(side, object, given);
            else {
                // The stand-in carries it at its side until the avatar loads.
                root.add(object);
                object.position.set(
                    (side === "left" ? 0.3 : -0.3) * (height / 1.75),
                    height * 0.5,
                    0.1
                );
                object.quaternion.identity();
            }
        },
        grip(side, amount) {
            wish.grip[side] = amount;
            rig?.upper?.grip(side, amount);
        },
        nudge(side, offset, weight) {
            rig?.upper?.nudge(side, offset, weight);
        },
        turnBody(radians) {
            rig?.upper?.turnBody(radians);
        },
        support(side, at, options) {
            wish.support = at === null ? null : [side, at];
            rig?.upper?.support(side, at, options);
        },
        held(side) {
            return rig?.upper?.held(side) ?? wish.hold[side]?.[0] ?? null;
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
