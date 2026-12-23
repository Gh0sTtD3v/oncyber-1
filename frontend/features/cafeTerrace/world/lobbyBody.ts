// A visitor's body in the painting: the lobby's own avatar (its clips, its
// motion controller with double jumps, falls, landings, turns and planted
// feet, its emotes and its trip clips), re-painted in the picture's hand.
// It answers the same calls as the townsfolk's bodies (avatar.ts), so the
// world and the other visitors drive both alike.
import * as THREE from "three/webgpu";
import type { LobbyMotionInput } from "@features/lobby/locomotion";
import type { LobbyAvatar } from "@features/lobby/webgpu/avatarAdapter";
import type { TravelPoseSample } from "@features/lobby/travelAnimationPack";
import { paintAvatar, type Avatar, type AvatarPaint } from "./avatar";
import { ANIM, type SeatKind } from "./controls";

/**
 * How a sitter holds themself, layered on the lobby's sitting clip: at a
 * café table they lean in with their forearms on the tabletop; on a bench
 * they sit back, chest open, looking out over the square. Radians about
 * the body's own side-to-side axis (positive leans forward) and, for the
 * arms, about its front-to-back axis (positive swings them out).
 */
export const SIT_POSTURE: Record<
    SeatKind,
    Partial<Record<string, { pitch?: number; roll?: number }>>
> = {
    table: {
        spine: { pitch: 0.16 },
        chest: { pitch: 0.1 },
        neck: { pitch: -0.12 },
        leftUpperArm: { pitch: -0.55, roll: 0.12 },
        rightUpperArm: { pitch: -0.55, roll: 0.12 },
        leftLowerArm: { pitch: -0.75 },
        rightLowerArm: { pitch: -0.75 },
    },
    bench: {
        spine: { pitch: -0.12 },
        chest: { pitch: -0.08 },
        neck: { pitch: 0.1 },
        leftUpperArm: { roll: 0.22 },
        rightUpperArm: { roll: 0.22 },
    },
};
const POSTURE_EASE = 0.35;

/** What the world knows of how the body moves this frame. */
export type BodyMotion = {
    anim?: number;
    speed?: number;
    /** The visitor's own: straight from the controls, as the lobby does. */
    motion?: Partial<LobbyMotionInput>;
};

const STAND_UP_SPEED = 1.6;
const IDLE_BLEND = 0.18;

export async function createLobbyBody(
    url: string,
    fallbackUrl: string,
    paint: AvatarPaint
): Promise<Avatar> {
    const adapter = await import("@features/lobby/webgpu/avatarAdapter");
    let lobby: LobbyAvatar | null = null;
    for (const candidate of [...new Set([url, fallbackUrl].filter(Boolean))]) {
        try {
            lobby = await adapter.createAvatar(candidate);
            break;
        } catch (error) {
            console.warn(
                "[cafe-terrace] avatar unavailable:",
                candidate,
                error?.message
            );
        }
    }
    if (!lobby) throw new Error("No avatar could be loaded");
    const disposePaint = paintAvatar(lobby.root, paint);
    // The lobby's bodies face -z at rest; the city's heading 0 faces +z.
    const root = new THREE.Group();
    root.name = "Avatar";
    lobby.root.rotation.y = Math.PI;
    root.add(lobby.root);

    const emote = (name: string) =>
        adapter.LOBBY_EMOTES.find((item) => item.name === name)?.index;
    const SITTING = emote("SITTING");
    const WAVING = emote("WAVING");

    const motion: LobbyMotionInput = {
        speed: 0,
        grounded: true,
        verticalVelocity: 0,
        turnRate: 0,
    };
    let seated = false;
    let seatKind: SeatKind = "table";
    /** 0 … 1: how far the sitter has settled into the seat's posture. */
    let posture = 0;
    const humanoid = lobby.vrm?.humanoid as any;
    const raw = (name: string) =>
        (humanoid?.getRawBoneNode?.(name) as THREE.Object3D) ?? null;
    const left = new THREE.Vector3();
    const front = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const parentTurn = new THREE.Quaternion();
    /** Turn a bone about a world axis, whatever its rig's own rest axes. */
    const rotate = (
        node: THREE.Object3D,
        worldAxis: THREE.Vector3,
        angle: number
    ) => {
        if (!node?.parent || !angle) return;
        node.parent.getWorldQuaternion(parentTurn).invert();
        axis.copy(worldAxis).applyQuaternion(parentTurn).normalize();
        node.quaternion.premultiply(turn.setFromAxisAngle(axis, angle));
        node.updateMatrixWorld(true);
    };
    const holdPosture = (dt: number) => {
        posture +=
            ((seated ? 1 : 0) - posture) * Math.min(1, dt / POSTURE_EASE);
        if (posture < 0.002 || !humanoid) return;
        root.updateMatrixWorld(true);
        const heading = root.rotation.y;
        // The body's left, and its front (heading 0 faces +z).
        left.set(Math.cos(heading), 0, -Math.sin(heading));
        front.set(Math.sin(heading), 0, Math.cos(heading));
        for (const [bone, pose] of Object.entries(SIT_POSTURE[seatKind])) {
            const node = raw(bone);
            if (!node) continue;
            rotate(node, left, (pose.pitch ?? 0) * posture);
            // Out to the side: the left arm turns one way, the right the other.
            const side = bone.startsWith("left") ? 1 : -1;
            rotate(node, front, (pose.roll ?? 0) * posture * side);
        }
    };
    let sitHeight = 0.5;
    let sitMeasured = false;
    let waving = false;
    // The trip: crouched until stood up, then the stand-up into idle.
    let travel: "crouched" | "rising" | null = null;
    let travelClock = 0;
    let risingAt = 0;
    let standClip = 1;

    const hips = () => {
        let found = null;
        lobby.root.traverse((node: any) => {
            if (!found && /hips/i.test(node.name) && node.isBone) found = node;
        });
        return found;
    };
    const hipsNode = hips();
    const measureSit = () => {
        if (!hipsNode) return;
        root.updateMatrixWorld(true);
        const at = new THREE.Vector3();
        const base = root.getWorldPosition(new THREE.Vector3()).y;
        const height = hipsNode.getWorldPosition(at).y - base;
        if (height > 0.15 && height < 1.2) {
            sitHeight = height;
            sitMeasured = true;
        }
    };

    const sample = (pose: TravelPoseSample) =>
        lobby.sampleTravelPose?.(pose) ?? false;

    return {
        root: root as any,
        height: lobby.height,
        sit() {
            this.setSit(1);
            return sitHeight;
        },
        setSit(amount: number, kind?: SeatKind) {
            if (kind) seatKind = kind;
            if (amount > 0 && !seated) {
                seated = true;
                sitMeasured = false;
                if (SITTING !== undefined) void lobby.playEmote(SITTING);
            } else if (amount <= 0 && seated) {
                // Back to the controller: it blends out of the emote itself.
                seated = false;
            }
        },
        get sitHeight() {
            return sitHeight;
        },
        stand() {
            seated = false;
        },
        get seated() {
            return seated;
        },
        crouch() {
            if (!lobby.prepareTravel || !lobby.sampleTravelPose) return false;
            travel = "crouched";
            travelClock = 0;
            void lobby.prepareTravel().then(() => {
                if (travel === "crouched")
                    sample({ name: "TRAVEL_CROUCH_IDLE", time: 0 });
            });
            return true;
        },
        standUp() {
            if (travel !== "crouched") return 0;
            travel = "rising";
            risingAt = travelClock;
            standClip =
                (lobby.motionClips?.TRAVEL_STAND_UP?.duration ?? 1) /
                STAND_UP_SPEED;
            return standClip;
        },
        get travelPose() {
            return travel;
        },
        update(dt, state: BodyMotion = {}) {
            const { anim = ANIM.idle, speed = 0 } = state;
            if (travel) {
                travelClock += dt;
                const since = travelClock - risingAt;
                const ok =
                    travel === "crouched"
                        ? sample({
                              name: "TRAVEL_CROUCH_IDLE",
                              time: travelClock,
                          })
                        : since < standClip
                        ? sample({
                              name: "TRAVEL_STAND_UP",
                              time: since * STAND_UP_SPEED,
                              previous: {
                                  name: "TRAVEL_CROUCH_IDLE",
                                  time: risingAt,
                              },
                              blend: Math.min(1, since / 0.1),
                          })
                        : sample({
                              name: "IDLE_CC0",
                              time: since - standClip,
                              previous: {
                                  name: "TRAVEL_STAND_UP",
                                  time: standClip * STAND_UP_SPEED,
                              },
                              blend: Math.min(
                                  1,
                                  (since - standClip) / IDLE_BLEND
                              ),
                          });
                if (travel === "rising" && since >= standClip + IDLE_BLEND)
                    travel = null;
                // The clips are still on their way: hold still meanwhile.
                if (ok || travel === "crouched") return;
            }
            if (seated) {
                lobby.update(dt);
                if (!sitMeasured) measureSit();
                holdPosture(dt);
                return;
            }
            if (anim === ANIM.wave && WAVING !== undefined) {
                if (!waving) void lobby.playEmote(WAVING);
                waving = true;
                lobby.update(dt);
                return;
            }
            waving = false;
            // Others arrive as samples: their gait and whether they jump.
            Object.assign(
                motion,
                {
                    speed,
                    grounded: anim !== ANIM.jump,
                    verticalVelocity: 0,
                    turnRate: 0,
                    jumpCount: anim === ANIM.jump ? 1 : 0,
                },
                state.motion || {}
            );
            lobby.update(dt, undefined, motion);
            // Getting up: the posture eases off as the legs take over.
            holdPosture(dt);
        },
        dispose() {
            lobby.dispose();
            disposePaint?.();
            root.removeFromParent();
        },
    };
}
