import {
    createLobbyLocomotion,
    type LobbyClipMetadata,
    type LobbyLocomotionPose,
    type LobbyMotionInput,
} from "@features/lobby/locomotion";
import {
    IDLE,
    IDLE_CC0,
    WALK,
    RUN,
    JUMP,
    FLY,
    POSSIBLE_ACTIONS,
} from "./constants";

import {
    GROUND_BRAKE,
    walkCeilingFrom,
} from "../../../camera/controls/physics/groundMotion";
import * as THREE from "three";
import { createProceduralRig } from "@features/lobby/proceduralRig";
import { createMotionInertia } from "@features/lobby/motionInertia";
import { createFootsteps, footstepsEnabled } from "@features/lobby/footsteps";

const PREFIX = "@lobby/";
// The lobby clock expects metres per second for a 1.8 m avatar. Space avatars
// are normalized taller (about 2.85 units), so convert world units by the
// avatar's own height. Cadence then matches travel: no sliding, no slow motion.
// Authored space speeds are faster than the lobby, so third-person visitors
// walk at a fraction of them and Shift jogs at the authored pace.
const LOBBY_AVATAR_HEIGHT = 1.8;
const NATIVE_AVATAR_HEIGHT = 2.85;
export const nativeLocomotionSpeed = (speed: number, height?: number) =>
    (Math.max(0, speed || 0) * LOBBY_AVATAR_HEIGHT) /
    (height > 0.5 ? height : NATIVE_AVATAR_HEIGHT);
// Space floors report a lost contact for single frames while walking over
// seams and steps. Only a launch or a sustained fall leaves the ground.
const AIRBORNE_GRACE = 0.18;
const LAUNCH_VELOCITY = 1.5;
const defaults = [IDLE, IDLE_CC0, WALK, RUN, JUMP, FLY];
export function hasCustomPlayerAction(wrapper: any) {
    // Identity, not just a name: a space may provide its own WALK or IDLE.
    return (
        !!wrapper.currentAction &&
        !POSSIBLE_ACTIONS.includes(wrapper.currentAction)
    );
}

/** Keep the existing vec4/batch layout. Negative w opts into exact pose samples;
 * custom/legacy actions retain their original nonnegative crossfade duration. */
export function encodeLobbyPose(
    pose: LobbyLocomotionPose,
    ids: string[],
    metadata: Record<string, LobbyClipMetadata>,
    target: number[]
) {
    const a = ids.indexOf(PREFIX + pose.primary.name);
    const b = ids.indexOf(PREFIX + pose.secondary.name);
    if (a < 0 || b < 0) return false;
    const phase = (sample: { name: string; time: number }) => {
        const duration = metadata[sample.name]?.duration;
        return duration > 0
            ? Math.max(0, Math.min(0.9999, sample.time / duration))
            : 0;
    };
    target[0] = a + phase(pose.primary);
    target[1] = b + phase(pose.secondary);
    target[2] = 0;
    target[3] = -1 - Math.max(0, Math.min(1, pose.blend));
    return true;
}

export function createNativeLobbyMotion(
    wrapper: any,
    metadata: Record<string, LobbyClipMetadata>
) {
    if (!metadata?.IDLE || !metadata.WALK || !metadata.RUN) return undefined;
    const locomotion = createLobbyLocomotion(metadata, Math.random());
    const position = { x: 0, y: 0, z: 0 };
    let initialized = false,
        rotation = 0,
        speed = 0,
        airTime = 0;
    const input: LobbyMotionInput = {
        speed: 0,
        grounded: true,
        verticalVelocity: 0,
        turnRate: 0,
        walkCeiling: walkCeilingFrom(
            typeof window === "undefined" ? "" : window.location.search
        ),
    };
    const animations = [0, 0, 0, -1];
    let active = false;
    const actions = () => wrapper.vrm?.possibleActions;
    // Live skeletons get the lobby's detail pass too: posture (lean into
    // starts and turns, torso lead), planted feet and short inertial
    // handoffs between clips. Built once per rig, from a sampled idle.
    let detail:
        | {
              rig: ReturnType<typeof createProceduralRig>;
              // Feet planted on footprints and stepped between them, as in
              // the lobby; null when this avatar can't take them.
              steps: ReturnType<typeof createFootsteps>;
              inertia: ReturnType<typeof createMotionInertia>;
              root: any;
          }
        | undefined;
    let sampled: LobbyLocomotionPose | undefined;
    // When afterMixer last ran: a hidden avatar isn't updated, and its
    // feet must not resume from where it was hidden.
    let lastDetailAt = 0;
    const reducedMotion =
        typeof globalThis.matchMedia === "function"
            ? globalThis.matchMedia("(prefers-reduced-motion: reduce)")
            : undefined;
    const restoreDetail = () => {
        detail?.rig.restore();
        detail?.inertia.restore();
        detail?.steps?.restore();
    };
    return {
        restore() {
            restoreDetail();
            sampled = undefined;
        },
        update(dt: number) {
            const step = Math.max(
                0,
                Math.min(Number.isFinite(dt) ? dt : 0, 0.1)
            );
            // The mixer samples next; it must start from the authored pose.
            restoreDetail();
            sampled = undefined;
            const p = wrapper.position;
            const dx = p.x - position.x,
                dy = p.y - position.y,
                dz = p.z - position.z;
            const distance = Math.hypot(dx, dz);
            const discontinuity =
                !initialized ||
                distance > Math.max(2, step * 24) ||
                Math.abs(dy) > 3;
            const native = wrapper.nativeMotionInput;
            const rawSpeed = native
                ? Math.max(0, native.speed || 0)
                : !discontinuity && step > 0
                ? distance / step
                : 0;
            // Smooth network packets using time, rather than frame-count
            // thresholds. Remote updates arrive unevenly, so average over
            // roughly a tenth of a second; speeding up stays a little quicker
            // than slowing down so starts never lag behind travel.
            // A held position is a real stop (interpolation moves every frame
            // otherwise): settle to idle in ~0.2s instead of easing out of the
            // walk for over half a second.
            const smoothing = rawSpeed > speed ? 12 : rawSpeed < 0.01 ? 20 : 8;
            speed = discontinuity
                ? 0
                : native
                ? rawSpeed
                : speed +
                  (rawSpeed - speed) * (1 - Math.exp(-smoothing * step));
            if (speed < 0.015) speed = 0;
            input.speed = nativeLocomotionSpeed(speed, wrapper.headPosition?.y);
            const verticalVelocity =
                native?.verticalVelocity ??
                (!discontinuity && step > 0 ? dy / step : 0);
            const contact = native?.grounded ?? wrapper.onFloor !== false;
            airTime = contact || discontinuity ? 0 : airTime + step;
            const launched =
                (native?.jumpCount ?? 0) > 0 ||
                verticalVelocity > LAUNCH_VELOCITY;
            input.grounded = contact || (!launched && airTime < AIRBORNE_GRACE);
            input.verticalVelocity = contact
                ? verticalVelocity
                : input.grounded
                ? 0
                : verticalVelocity;
            input.jumpCount = native?.jumpCount;
            input.stopping = native?.stopping;
            input.restConfirmed = native?.stopping;
            // Native release braking is exponential at GROUND_BRAKE per second.
            // Match its remaining travel in display metres.
            input.stopDistance = native?.stopping
                ? input.speed / GROUND_BRAKE
                : undefined;
            input.headingError = native?.headingError;
            // Like the lobby: the turn the visitor asks for, none once released.
            input.turnIntent = native
                ? native.stopping
                    ? 0
                    : native.turnIntent ?? native.headingError
                : undefined;
            const yaw = wrapper.rotation || 0;
            input.turnRate =
                !discontinuity && step > 0
                    ? Math.atan2(
                          Math.sin(yaw - rotation),
                          Math.cos(yaw - rotation)
                      ) / step
                    : 0;
            Object.assign(position, p);
            rotation = yaw;
            initialized = true;
            if (
                native?.flying ||
                wrapper.isSitting ||
                wrapper.travelReadyIdle ||
                hasCustomPlayerAction(wrapper)
            )
                return false;
            if (wrapper.currentEmote) {
                if (speed > 0.08 || !input.grounded) wrapper.stopEmote();
                else return false;
            }
            if (
                wrapper.currentAction &&
                !defaults.includes(wrapper.currentAction)
            )
                return false;
            // Stride warping pairs cadence with the rig's foot targets, so it
            // only applies where the rig runs.
            input.warping = !!detail && wrapper.isHighQuality;
            input.procedural = !reducedMotion?.matches;
            const pose = locomotion.update(step, input);
            if (wrapper.isHighQuality) {
                const available = actions();
                const a = available?.[PREFIX + pose.primary.name];
                const b = available?.[PREFIX + pose.secondary.name];
                if (!a || !b) return false;
                for (const action of Object.values(available) as any[]) {
                    action
                        .stopFading()
                        .stopWarping()
                        .setEffectiveWeight(0)
                        .setEffectiveTimeScale(0);
                }
                const sample = (action: any, time: number, weight: number) => {
                    if (weight <= 0) return;
                    action.enabled = true;
                    action.paused = false;
                    if (!action.isScheduled()) action.play();
                    action.time = time;
                    action.setEffectiveWeight(weight);
                };
                // One clip on both sides of a blend is that clip at full
                // weight: sampled twice, the second call would overwrite
                // the first's weight, and the rest would be the bind pose
                // (the arms rising toward a T-pose).
                if (a === b) sample(a, pose.primary.time, 1);
                else {
                    sample(a, pose.primary.time, 1 - pose.blend);
                    sample(b, pose.secondary.time, pose.blend);
                }
                sampled = pose;
            } else {
                if (
                    !encodeLobbyPose(
                        pose,
                        wrapper.metaIds?.[0] || [],
                        metadata,
                        animations
                    )
                )
                    return false;
                wrapper.animations = animations;
                wrapper.currentAnimationIndex = Math.floor(
                    animations[pose.blend >= 0.5 ? 1 : 0]
                );
            }
            wrapper.currentAction = input.grounded
                ? speed < 0.08
                    ? IDLE
                    : input.speed < 2.4
                    ? WALK
                    : RUN
                : JUMP;
            active = true;
            return true;
        },
        /** After the mixer has sampled this frame, before vrm.update. */
        afterMixer(dt: number) {
            const step = Math.max(
                0,
                Math.min(Number.isFinite(dt) ? dt : 0, 0.1)
            );
            const root = wrapper.isHighQuality && wrapper.highQualityMeshes;
            if (detail && detail.root !== root) {
                restoreDetail();
                detail = undefined;
            }
            const now = globalThis.performance?.now?.() ?? 0;
            if (now - lastDetailAt > 250) detail?.steps?.reset();
            lastDetailAt = now;
            if (!sampled) {
                detail?.inertia.reset();
                detail?.rig.reset();
                // hand back to the mixer's pose
                detail?.steps?.update(step, undefined);
                return;
            }
            const bone = (name: string) =>
                wrapper.vrm?.vrm?.humanoid?.getNormalizedBoneNode(name) || null;
            if (!detail) {
                // Legs are measured from the pose on the bones: wait for idle.
                if (!root || !bone("hips") || input.speed > 0.05) return;
                if (!input.grounded) return;
                root.updateWorldMatrix(true, true);
                const nodes = new Set<any>();
                for (const action of Object.values(actions() || {}) as any[])
                    for (const track of action.getClip().tracks) {
                        const node = root.getObjectByName(
                            track.name.slice(0, track.name.lastIndexOf("."))
                        );
                        if (node) nodes.add(node);
                    }
                let steps: ReturnType<typeof createFootsteps> = null;
                if (footstepsEnabled())
                    try {
                        steps = createFootsteps(THREE, root, bone, (name) =>
                            actions()?.[PREFIX + name]?.getClip()
                        );
                    } catch (error) {
                        console.warn(
                            "Footsteps unavailable for this avatar",
                            error
                        );
                    }
                detail = {
                    root,
                    steps,
                    rig: createProceduralRig(THREE, root, bone, metadata),
                    inertia: createMotionInertia(
                        THREE,
                        Array.from(nodes),
                        bone("hips") || undefined
                    ),
                };
                return;
            }
            const detailed = input.procedural !== false;
            detail.inertia.update(
                step,
                detailed
                    ? `${sampled.primary.name}:${sampled.secondary.name}`
                    : undefined
            );
            const stepping =
                !!detail.steps &&
                detail.steps.update(step, detailed ? input : undefined);
            if (!stepping) detail.rig.update(step, input, sampled);
        },
        release() {
            restoreDetail();
            detail?.inertia.reset();
            detail?.rig.reset();
            sampled = undefined;
            if (!active) return;
            active = false;
            if (wrapper.isHighQuality) {
                for (const [name, action] of Object.entries(
                    actions() || {}
                ) as [string, any][]) {
                    if (name.startsWith(PREFIX)) action.stop();
                    action.setEffectiveTimeScale(1);
                }
                // Explicit emotes/travel actions must start, even if their semantic
                // name matches the last default state.
                wrapper.currentAction = null;
            }
        },
    };
}
