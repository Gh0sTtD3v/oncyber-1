// VRM bodies for the painting. The loader and the retargeted motion clips
// follow the lobby's avatar pipeline (features/lobby/webgpu/avatarAdapter.ts);
// what is new is the material: every avatar, whatever it was authored with,
// is re-painted in the picture's hand (see paintAvatar below).
// @ts-nocheck
import * as THREE from "three/webgpu";
import {
    abs,
    attribute,
    cameraPosition,
    dot,
    Fn,
    materialColor,
    max,
    mix,
    normalGeometry,
    normalView,
    normalWorld,
    positionGeometry,
    positionView,
    positionWorld,
    smoothstep,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { MOON, surfacePlane, type Paint } from "./paint";
import { loadDefaultMotion } from "@features/lobby/optionalMotionPack";
import { LOBBY_GAIT_SPEEDS } from "@features/lobby/locomotion";
import {
    loadTravelAnimationPack,
    TRAVEL_ANIMATION_SPEED,
} from "@features/lobby/travelAnimationPack";

/** What an avatar asks of the look it stands in. */
export type AvatarPaint = Pick<Paint, "warmth" | "shade" | "relief" | "haze">;
export { ANIM } from "./controls";
import type { SeatKind } from "./controls";
import { createConversationPose, type Conversation } from "./conversation";
import type { LobbyMotionInput } from "@features/lobby/locomotion";
import { ANIM } from "./controls";

export const AVATAR_HEIGHT = 1.8;
// Served by the Oncyber frontend (public/lobby): the lobby's own locomotion
// (features/lobby/optionalMotionPack.ts) for standing, walking, running and
// jumping, and the native wave.
const WAVE_URL = "/lobby/native-avatar-motion.json";
// Height of the Mixamo reference rig's hips, in the clips' centimetres.
const SOURCE_HIPS_HEIGHT = 96.74480000054845;

/** The clip each ANIM plays (idle is picked per body, as in the lobby). */
const CLIP_FOR = ["IDLE", "WALK", "RUN", "JUMP_IDLE", "WAVING"];
const IDLES = ["IDLE", "IDLE_ONCYBER"];
// Ground speed (m/s) at which the walk and run clips play at their authored
// rate: the lobby's calibration (LOBBY_GAIT_SPEEDS).
const WALK_RATE = LOBBY_GAIT_SPEEDS.WALK;
const RUN_RATE = LOBBY_GAIT_SPEEDS.RUN;

const RIG_MAP = {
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
for (const side of ["Left", "Right"]) {
    const s = side.toLowerCase();
    const fingers = {
        Thumb: "Thumb",
        Index: "Index",
        Middle: "Middle",
        Ring: "Ring",
        Pinky: "Little",
    };
    for (const [mixamo, vrm] of Object.entries(fingers)) {
        const joints =
            mixamo === "Thumb"
                ? ["Metacarpal", "Proximal", "Distal"]
                : ["Proximal", "Intermediate", "Distal"];
        joints.forEach((joint, i) => {
            RIG_MAP[
                `mixamorig${side}Hand${mixamo}${i + 1}`
            ] = `${s}${vrm}${joint}`;
        });
    }
}

let motionPack;
function loadMotionPack() {
    motionPack ||= Promise.all([
        loadDefaultMotion(async (url) => {
            const response = await fetch(url);
            if (!response.ok)
                throw new Error(`Motion pack: ${response.status}`);
            return response.arrayBuffer();
        }),
        fetch(WAVE_URL)
            .then((response) => (response.ok ? response.json() : {}))
            .catch(() => ({})),
    ]).then(([locomotion, native]) => ({
        ...locomotion,
        ...(native.WAVING ? { WAVING: native.WAVING } : {}),
    }));
    motionPack.catch(() => (motionPack = null));
    return motionPack;
}

const avatarBytes = new Map();
function fetchBytes(url) {
    if (!avatarBytes.has(url)) {
        const request = (async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 15000);
            try {
                const response = await fetch(url, {
                    signal: controller.signal,
                });
                if (!response.ok) throw new Error(`Avatar: ${response.status}`);
                return await response.arrayBuffer();
            } finally {
                clearTimeout(timer);
            }
        })();
        avatarBytes.set(url, request);
        request.catch(() => avatarBytes.delete(url));
        if (avatarBytes.size > 16)
            avatarBytes.delete(avatarBytes.keys().next().value);
    }
    return avatarBytes.get(url);
}

/**
 * Re-paint a VRM in the picture's hand. The avatar keeps its own colours and
 * textures as the albedo; the night and the gaslight decide the palette
 * (ultramarine and viridian in shadow, chrome yellow under a lamp), dabs
 * anchored to the body break the surface up, and a Prussian-blue contour is
 * drawn where the form turns away, the way Van Gogh outlined his figures.
 */
export function paintAvatar(root, paint: AvatarPaint) {
    const replacements = new Map();
    const convert = (source) => {
        if (!source) return source;
        if (replacements.has(source)) return replacements.get(source);
        const material = new THREE.MeshBasicNodeMaterial();
        material.name = source.name;
        material.map = source.map || null;
        if (source.color?.isColor) material.color.copy(source.color);
        material.transparent = source.transparent;
        material.opacity = source.opacity;
        material.alphaTest = source.alphaTest;
        material.alphaMap = source.alphaMap || null;
        material.side = source.side;
        material.depthWrite = source.transparent ? source.depthWrite : true;
        material.vertexColors = source.vertexColors;
        material.fog = false;
        material.colorNode = Fn(() => {
            // Figures modelled without textures carry their colours per vertex.
            const base = source.vertexColors
                ? vec4(
                      materialColor.rgb.mul(attribute("color", "vec3")),
                      materialColor.a
                  )
                : materialColor;
            // Pure pigment: push the avatar's colours away from grey.
            const grey = dot(base.rgb, vec3(0.3, 0.59, 0.11));
            const albedo = mix(vec3(grey), base.rgb, 1.35).max(0.0);
            // Even in the dark a figure keeps a little starlight on it.
            const warmth = max(paint.warmth(positionWorld, normalWorld), 0.3);
            // Shaded in two tones, like a figure in the painting: the side
            // turned to the moon is light, the other falls into blue shadow.
            const lit = smoothstep(-0.08, 0.1, dot(normalWorld, MOON));
            const form = lit.mul(0.42).add(0.58);
            // Figures keep their own colours, as the strollers do on the
            // canvas: night cools them and gaslight warms them, but a blue
            // coat stays blue under a lamp instead of going black.
            const glow = smoothstep(
                0.0,
                0.85,
                warmth.mul(form).clamp(0.0, 2.0)
            );
            const shaded = mix(
                albedo
                    .mul(vec3(0.24, 0.31, 0.56))
                    .add(vec3(0.004, 0.006, 0.02)),
                albedo.mul(vec3(1.12, 0.94, 0.62)),
                glow
            ).mul(mix(vec3(0.5, 0.58, 0.95), vec3(1.0), lit));
            // The canvas's strokes, glued to the bind pose so they travel with the body.
            const plane = surfacePlane(positionGeometry, normalGeometry);
            const painted = shaded.mul(paint.relief(plane.mul(1.7)));
            const facing = abs(dot(normalView, positionView.normalize()));
            const contour = smoothstep(0.42, 0.12, facing).mul(0.82);
            return vec4(
                paint.haze(
                    mix(painted, painted.mul(vec3(0.16, 0.2, 0.42)), contour)
                ),
                base.a
            );
        })();
        replacements.set(source, material);
        return material;
    };
    root.traverse((mesh) => {
        if (!mesh.isMesh) return;
        mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(convert)
            : convert(mesh.material);
        mesh.frustumCulled = false;
    });
    for (const source of replacements.keys()) source.dispose();
    return () => replacements.forEach((material) => material.dispose());
}

function retarget(vrm, raw) {
    const clip = THREE.AnimationClip.parse(raw);
    const vrm0 = vrm.meta?.metaVersion === "0";
    const hips = vrm.humanoid.getNormalizedBoneNode("hips");
    const hipsHeight =
        hips.getWorldPosition(new THREE.Vector3()).y -
        vrm.scene.getWorldPosition(new THREE.Vector3()).y;
    const hipsScale = Math.abs(hipsHeight) / SOURCE_HIPS_HEIGHT;
    const tracks = [];
    for (const track of clip.tracks) {
        const [source, property] = track.name.split(".");
        const bone =
            RIG_MAP[source] &&
            vrm.humanoid.getNormalizedBoneNode(RIG_MAP[source]);
        if (!bone) continue;
        if (track instanceof THREE.QuaternionKeyframeTrack) {
            tracks.push(
                new THREE.QuaternionKeyframeTrack(
                    `${bone.name}.${property}`,
                    track.times,
                    track.values.map((v, i) => (vrm0 && i % 2 === 0 ? -v : v))
                )
            );
        } else if (property === "position" && source === "mixamorigHips") {
            // The game owns travel: keep the hips' bob and sway, drop root drift.
            const values = Float32Array.from(track.values);
            const n = values.length / 3;
            for (const axis of [0, 2]) {
                const first = values[axis],
                    last = values[(n - 1) * 3 + axis];
                for (let i = 0; i < n; i++)
                    values[i * 3 + axis] -=
                        first + ((last - first) * i) / Math.max(1, n - 1);
            }
            tracks.push(
                new THREE.VectorKeyframeTrack(
                    `${bone.name}.${property}`,
                    track.times,
                    Array.from(
                        values,
                        (v, i) => (vrm0 && i % 3 !== 1 ? -v : v) * hipsScale
                    )
                )
            );
        }
    }
    return new THREE.AnimationClip(raw.name, clip.duration, tracks);
}

async function loadVRM(url, paint: AvatarPaint) {
    const loader = new GLTFLoader();
    const draco = new DRACOLoader().setDecoderPath("/draco/");
    loader.setDRACOLoader(draco);
    loader.register((parser) => {
        const plugin = new VRMLoaderPlugin(parser, {
            autoUpdateHumanBones: true,
        });
        // Oncyber renders native GLTF materials, never MToon.
        plugin.mtoonMaterialPlugin.getMaterialType = () => null;
        return plugin;
    });
    try {
        const absolute = new URL(url, window.location.href).href;
        const gltf = await loader.parseAsync(
            (await fetchBytes(absolute)).slice(0),
            new URL(".", absolute).href
        );
        const vrm = gltf.userData.vrm;
        if (!vrm?.humanoid?.getNormalizedBoneNode("hips")) {
            VRMUtils.deepDispose(gltf.scene);
            throw new Error("Model has no VRM humanoid");
        }
        VRMUtils.rotateVRM0(vrm);
        vrm.userData = { disposePaint: paintAvatar(vrm.scene, paint) };
        return vrm;
    } finally {
        draco.dispose();
    }
}

/**
 * A player body: root sits on the feet, yaw 0 faces +Z (the city's heading
 * convention). update(dt, {anim, speed}) drives the clip blend.
 */
export async function createAvatar(
    url: string,
    fallbackUrl: string,
    paint: AvatarPaint,
    /** Standing height in metres, hat included. */
    height = AVATAR_HEIGHT,
    /** The visitor's own body: it also gets the lobby's travel clips, to
     * arrive crouched and stand up the way it left the lobby. */
    travel = false
): Promise<Avatar> {
    let vrm;
    for (const candidate of [...new Set([url, fallbackUrl].filter(Boolean))]) {
        try {
            vrm = await loadVRM(candidate, paint);
            break;
        } catch (error) {
            console.warn(
                "[cafe-terrace] avatar unavailable:",
                candidate,
                error.message
            );
        }
    }
    if (!vrm) throw new Error("No avatar could be loaded");

    const root = new THREE.Group();
    root.name = "Avatar";
    root.add(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(vrm.scene);
    const rawHeight = bounds.max.y - bounds.min.y || AVATAR_HEIGHT;

    const mixer = new THREE.AnimationMixer(vrm.scene);
    const actions = [];
    const [pack, travelPack] = await Promise.all([
        loadMotionPack().catch((error) => {
            console.warn(
                "[cafe-terrace] motion pack unavailable:",
                error.message
            );
            return {};
        }),
        travel
            ? loadTravelAnimationPack().catch((error) => {
                  console.warn(
                      "[cafe-terrace] travel clips unavailable:",
                      error.message
                  );
                  return null;
              })
            : null,
    ]);
    // Retarget before display scaling, so the hips' translation scales once.
    const idle = IDLES.filter((name) => pack[name]);
    CLIP_FOR.forEach((wanted, index) => {
        const name =
            index === ANIM.idle && idle.length
                ? idle[Math.floor(Math.random() * idle.length)]
                : wanted;
        if (!pack[name]) return;
        const action = mixer.clipAction(retarget(vrm, pack[name]));
        if (index === ANIM.jump || index === ANIM.wave) {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
        }
        actions[index] = action;
    });
    // The lobby's trip clips: crouched waiting, then standing up.
    const crouchClip = travelPack?.clips.TRAVEL_CROUCH_IDLE;
    const standClip = travelPack?.clips.TRAVEL_STAND_UP;
    const crouchAction = crouchClip
        ? mixer.clipAction(retarget(vrm, crouchClip))
        : null;
    const standAction = standClip
        ? mixer.clipAction(retarget(vrm, standClip))
        : null;
    if (standAction) {
        standAction.setLoop(THREE.LoopOnce, 1);
        standAction.clampWhenFinished = true;
        standAction.setEffectiveTimeScale(
            TRAVEL_ANIMATION_SPEED.TRAVEL_STAND_UP
        );
    }
    /** "crouched" until stood up, "rising" while the stand-up plays. */
    let travelPose: "crouched" | "rising" | null = null;
    let risingFor = 0;
    vrm.scene.position.y -= bounds.min.y;
    root.scale.setScalar(height / rawHeight);

    // Talking with a visitor: head, hands and mouth, over the clips.
    const conversation = createConversationPose(vrm, root);

    let current = -1;
    const play = (index) => {
        const next = actions[index] ? index : ANIM.idle;
        if (next === current || !actions[next]) return;
        const action = actions[next].reset().play();
        if (current >= 0 && actions[current])
            actions[current].crossFadeTo(action, 0.2, false);
        current = next;
    };
    play(ANIM.idle);

    // ---- sitting: a blend from wherever the body was to a seated pose ----
    const flip = vrm.meta?.metaVersion === "0" ? -1 : 1;
    const SIT_POSE: Array<[string, number, number, number]> = [
        ["spine", 0.1, 0, 0],
        ["neck", 0.12, 0, 0],
    ];
    for (const [side, sign] of [
        ["left", 1],
        ["right", -1],
    ] as Array<[string, number]>) {
        SIT_POSE.push(
            [`${side}UpperLeg`, -1.5, 0, sign * 0.06],
            [`${side}LowerLeg`, 1.5, 0, 0],
            // T-pose arms point sideways: bring them down and forward.
            [`${side}UpperArm`, -0.55, 0, -sign * 1.2],
            [`${side}LowerArm`, 0, -sign * 1.15, 0]
        );
    }
    const sitBones = SIT_POSE.map(([name, x, y, z]) => ({
        node: vrm.humanoid.getNormalizedBoneNode(name),
        to: new THREE.Quaternion().setFromEuler(
            new THREE.Euler(x * flip, y, z * flip)
        ),
        from: new THREE.Quaternion(),
    })).filter((bone) => bone.node);
    // The seated hips height, measured once in the seated pose.
    let sitHeight = 0;
    {
        const saved = sitBones.map((bone) => bone.node.quaternion.clone());
        sitBones.forEach((bone) => bone.node.quaternion.copy(bone.to));
        vrm.update(0);
        root.updateMatrixWorld(true);
        sitHeight =
            vrm.humanoid
                .getNormalizedBoneNode("hips")
                .getWorldPosition(new THREE.Vector3()).y -
            root.getWorldPosition(new THREE.Vector3()).y;
        sitBones.forEach((bone, i) => bone.node.quaternion.copy(saved[i]));
        vrm.update(0);
    }
    // Every bone the clips drive, to hold the pose they leave.
    const poseBones = Object.keys(vrm.humanoid.humanBones)
        .map((name) => vrm.humanoid.getNormalizedBoneNode(name))
        .filter(Boolean);
    const hipsNode = vrm.humanoid.getNormalizedBoneNode("hips");
    let seated = false;
    let sitAmount = 0;
    function setSit(amount: number) {
        amount = THREE.MathUtils.clamp(amount, 0, 1);
        if (amount > 0 && !seated) {
            // Leaving the clips: keep the pose they left, to blend from.
            // Stopping the mixer puts every bone it drove back in its rest
            // pose (a T-pose), so the whole pose is put back right after.
            seated = true;
            const held = poseBones.map((node) => node.quaternion.clone());
            const hipsAt = hipsNode?.position.clone();
            mixer.stopAllAction();
            poseBones.forEach((node, i) => node.quaternion.copy(held[i]));
            if (hipsAt) hipsNode.position.copy(hipsAt);
            current = -1;
            sitBones.forEach((bone) => bone.from.copy(bone.node.quaternion));
        }
        sitAmount = amount;
        if (!seated) return;
        const t = amount * amount * (3 - 2 * amount);
        sitBones.forEach((bone) =>
            bone.node.quaternion.slerpQuaternions(bone.from, bone.to, t)
        );
        vrm.update(0);
        if (amount === 0) {
            seated = false;
            play(ANIM.idle);
        }
    }
    return {
        root,
        vrm,
        height,
        /**
         * Sit down for good: thighs level, shins down, forearms resting on a
         * table in front. A fixed pose, so a seated figure costs nothing per
         * frame. Returns how high the hips now are above the root, in metres.
         */
        /**
         * Sit all the way down at once (townsfolk who are already seated).
         * Returns how high the hips are above the root, in metres.
         */
        sit() {
            setSit(1);
            return sitHeight;
        },
        /**
         * Ease between standing (0) and sitting (1). Going down, the pose the
         * walk clips last left the body in blends into the seated pose; coming
         * back up past 0 hands the body back to the clips.
         */
        setSit,
        /** How high the hips sit above the root when fully seated, in metres. */
        get sitHeight() {
            return sitHeight;
        },
        /** Stand up at once. */
        stand() {
            setSit(0);
        },
        get seated() {
            return seated;
        },
        get anim() {
            return current;
        },
        /** Crouch where the lobby left the visitor. False without the clips. */
        crouch() {
            if (!crouchAction || !standAction || seated) return false;
            mixer.stopAllAction();
            crouchAction.reset().play();
            current = -1;
            travelPose = "crouched";
            mixer.update(0);
            vrm.update(0);
            return true;
        },
        /** Stand up from the crouch. Returns how long that takes, in seconds. */
        standUp() {
            if (travelPose !== "crouched") return 0;
            travelPose = "rising";
            risingFor = 0;
            standAction.reset().play();
            crouchAction.crossFadeTo(standAction, 0.1, false);
            return standClip.duration / TRAVEL_ANIMATION_SPEED.TRAVEL_STAND_UP;
        },
        get travelPose() {
            return travelPose;
        },
        conversation: conversation.state,
        get conversing() {
            return conversation.active;
        },
        update(dt, { anim = ANIM.idle, speed = 0 } = {}) {
            if (seated) {
                // A seated pose is held; only a conversation moves it.
                if (conversation.active) {
                    vrm.update(dt);
                    conversation.apply(dt);
                }
                return;
            }
            if (travelPose) {
                // The trip's own clips play until the body is standing.
                if (travelPose === "rising") {
                    risingFor += dt;
                    const length =
                        standClip.duration /
                        TRAVEL_ANIMATION_SPEED.TRAVEL_STAND_UP;
                    if (risingFor >= length) {
                        travelPose = null;
                        current = ANIM.idle;
                        const idle = actions[ANIM.idle];
                        if (idle) {
                            idle.reset().play();
                            standAction.crossFadeTo(idle, 0.18, false);
                        }
                    }
                }
                mixer.update(dt);
                vrm.update(dt);
                return;
            }
            play(anim);
            const action = actions[current];
            if (action && (current === ANIM.walk || current === ANIM.run)) {
                const rate = current === ANIM.walk ? WALK_RATE : RUN_RATE;
                const scale = THREE.MathUtils.clamp(
                    Math.abs(speed) / rate,
                    0.6,
                    1.8
                );
                action.setEffectiveTimeScale(speed < 0 ? -scale : scale);
            }
            mixer.update(dt);
            vrm.update(dt);
            conversation.apply(dt);
        },
        dispose() {
            mixer.stopAllAction();
            root.removeFromParent();
            vrm.userData?.disposePaint?.();
            VRMUtils.deepDispose(vrm.scene);
        },
    };
}

export type Avatar = {
    root: THREE.Group;
    height: number;
    sit(): number;
    setSit(amount: number, kind?: SeatKind): void;
    readonly sitHeight: number;
    stand(): void;
    readonly seated: boolean;
    crouch(): boolean;
    standUp(): number;
    readonly travelPose: "crouched" | "rising" | null;
    /** Townsfolk only: who they talk with and whether they speak now. */
    conversation?: Conversation;
    readonly conversing?: boolean;
    update(
        dt: number,
        state?: {
            anim?: number;
            speed?: number;
            motion?: Partial<LobbyMotionInput>;
        }
    ): void;
    dispose(): void;
};
