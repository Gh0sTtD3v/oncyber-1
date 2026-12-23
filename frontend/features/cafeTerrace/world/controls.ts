// Walking, looking and sitting. Movement and the follow camera are the
// lobby's own (features/worldControls); this adds what belongs to this world:
// arriving at Van Gogh's easel (the first step or drag hands the camera back,
// V returns to it), and sitting on any free chair with E.
import * as THREE from "three/webgpu";
import {
    createFollowControls,
    FOLLOW,
} from "@features/worldControls/followControls";
import type { Collider, Terrain } from "./terrain";
import { PAINTING_ASPECT } from "./terrace";

export const ANIM = { idle: 0, walk: 1, run: 2, jump: 3, wave: 4, sit: 5 };

/** A chair someone can sit on: where it stands and which way a sitter faces. */
/** A café chair faces its table; a bench faces the square. They sit differently. */
export type SeatKind = "table" | "bench";
export type Seat = {
    x: number;
    y: number;
    z: number;
    heading: number;
    kind?: SeatKind;
};

/** How close a chair has to be to offer itself, in metres. */
const REACH = 1.35;
/** A sitter sits this far back from the chair's centre, away from the table. */
const SIT_BACK = 0.06;

type Options = {
    canvas: HTMLCanvasElement;
    camera: THREE.PerspectiveCamera;
    terrain: Terrain;
    collider: Collider;
    easel: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
    walkRadius: number;
    seats: Seat[];
    /** Floor height where it is not the terrain (inside a café), or null. */
    floor?(x: number, z: number): number | null;
    /** Ceiling over a point indoors, or null outside. */
    ceiling?(x: number, z: number): number | null;
    /** Somebody (a townsperson, another visitor) is already on this chair. */
    taken(seat: Seat): boolean;
    onEasel?(active: boolean): void;
    /** What pressing E would do now, or null: for the on-screen prompt. */
    onPrompt?(prompt: "sit" | "stand" | null): void;
};

/** The lobby's view of the visitor as it hands it over, relative to the feet. */
export type ArrivalView = {
    cameraOffset: { x: number; y: number; z: number };
    cameraTargetOffset: { x: number; y: number; z: number };
    avatarHeight?: number;
    fov: number;
};

/** Seconds the camera takes to ease from the lobby's shot into the follow. */
export const ARRIVAL_HANDOFF_SECONDS = 0.8;

/** Where a visitor from the lobby lands: in the open square, just behind
 * the easel, with the follow camera looking south along the café (yaw is
 * the camera's bearing from the body, as in followControls). */
export function arrivalSpot(easel: { x: number; z: number }) {
    return { x: easel.x - 3.8, z: easel.z - 0.7, yaw: Math.PI };
}

/**
 * The lobby's last shot in this world: turned about the feet so its camera
 * sits at bearing `yaw` from the body, and sized to this world's avatar.
 * Null for a view with no usable camera.
 */
export function arrivalShot(
    view: ArrivalView,
    yaw: number,
    feet: THREE.Vector3,
    height = 1.8
) {
    const { cameraOffset: c, cameraTargetOffset: t } = view;
    const dx = c.x - t.x,
        dz = c.z - t.z;
    const length = Math.hypot(dx, c.y - t.y, dz);
    if (!(length > 0.3 && length < 100) || !(view.fov > 5 && view.fov < 150))
        return null;
    const bearing = Math.hypot(dx, dz) > 1e-6 ? Math.atan2(dx, dz) : 0;
    const turn = yaw - bearing;
    const sin = Math.sin(turn),
        cos = Math.cos(turn);
    const frame =
        height /
        (view.avatarHeight >= 0.2 && view.avatarHeight <= 10
            ? view.avatarHeight
            : 1.8);
    const map = (p: { x: number; y: number; z: number }) =>
        new THREE.Vector3(
            (p.x * cos + p.z * sin) * frame,
            p.y * frame,
            (p.z * cos - p.x * sin) * frame
        ).add(feet);
    const position = map(c);
    const target = map(t);
    const pose = new THREE.Object3D();
    pose.position.copy(position);
    pose.lookAt(target);
    // Object3D.lookAt points +z at the target; cameras look down -z.
    pose.rotateY(Math.PI);
    return { position, quaternion: pose.quaternion.clone(), fov: view.fov };
}

export function createControls(options: Options) {
    const { canvas, camera, terrain, collider, easel } = options;

    let easelActive = true;
    let easelBlend = 1;
    let aspect = 1;
    let stillFor = 0;
    let waveUntil = 0;
    let seat: Seat | null = null;
    /** Where the sitter stood before sitting down, to stand back up there. */
    let rose: { x: number; z: number; heading: number } | null = null;
    let offered: Seat | null = null;
    let prompt: "sit" | "stand" | null = null;
    /** The lobby's last shot, held while the visitor arrives (see arrive). */
    let staged: {
        position: THREE.Vector3;
        quaternion: THREE.Quaternion;
        fov: number;
    } | null = null;
    let stagedBlend = 0;
    /** Seconds before the held shot eases into the follow camera. */
    let stagedHold = 0;
    let fixed: {
        position: THREE.Vector3;
        target: THREE.Vector3;
        fov?: number;
    } | null = null;

    const leaveEasel = () => {
        if (!easelActive) return;
        easelActive = false;
        options.onEasel?.(false);
    };
    function showEasel(active = true) {
        if (!active) return leaveEasel();
        if (easelActive) return;
        easelActive = true;
        options.onEasel?.(true);
    }

    // Sitting is a short move, not a jump cut: the body steps to the chair
    // and turns, then lowers itself (and the reverse to stand). The camera
    // only follows the body; it never turns on its own.
    const SIT_SECONDS = 0.85;
    let sitting = 0; // 0 standing … 1 seated
    let sitGoal = 0;
    let from = { x: 0, z: 0, heading: 0 };
    let to = { x: 0, z: 0, heading: 0 };
    function sit(chair: Seat) {
        const { player } = follow;
        rose = { x: player.x, z: player.z, heading: player.heading };
        seat = chair;
        from = { ...rose };
        to = {
            x: chair.x - Math.sin(chair.heading) * SIT_BACK,
            z: chair.z - Math.cos(chair.heading) * SIT_BACK,
            heading: chair.heading,
        };
        sitGoal = 1;
        waveUntil = 0;
    }
    function stand() {
        if (!seat || !rose) return;
        sitGoal = 0;
    }
    /** Where the body is along the sit move: steps first, then lowers. */
    function moveAlong(dt: number) {
        if (sitting === sitGoal) return;
        sitting = THREE.MathUtils.clamp(
            sitting + (sitGoal > sitting ? 1 : -1) * (dt / SIT_SECONDS),
            0,
            1
        );
        // The first 55% walks to the chair and turns; the rest sits down.
        const step = THREE.MathUtils.smoothstep(sitting, 0, 0.55);
        const turn = Math.atan2(
            Math.sin(to.heading - from.heading),
            Math.cos(to.heading - from.heading)
        );
        follow.place(
            from.x + (to.x - from.x) * step,
            from.z + (to.z - from.z) * step,
            from.heading + turn * step
        );
        if (sitting === 0) {
            seat = null;
            rose = null;
        }
    }
    /** E, or the on-screen button: sit on the chair on offer, or stand up. */
    function interact() {
        if (easelActive) return false;
        if (seat) stand();
        else if (offered) sit(offered);
        else return false;
        return true;
    }

    const follow = createFollowControls({
        canvas,
        // You arrive just behind the easel, looking south along the café.
        start: arrivalSpot(easel.position),
        ground: (x, z) => options.floor?.(x, z) ?? terrain.height(x, z),
        collide(point, radius) {
            collider.resolve(point, radius);
            const out = Math.hypot(point.x, point.z);
            if (out > options.walkRadius) {
                point.x *= options.walkRadius / out;
                point.z *= options.walkRadius / out;
            }
            // The Rhône is for looking at.
            if (
                terrain.riverDistance(point.x, point.z) <
                terrain.riverHalfWidth + 2
            ) {
                point.x = follow.player.x;
                point.z = follow.player.z;
            }
            return point;
        },
        cameraReach: (x, z, dx, dz, far) => collider.raycast(x, z, dx, dz, far),
        ceiling: options.ceiling,
        onActivity(kind) {
            // Moving or looking ends the arrival shot early.
            if (staged && stagedHold > 0 && stagedHold !== Infinity)
                stagedHold = 0;
            leaveEasel();
            // Walking or jumping gets you up off the chair.
            if (seat && kind !== "look") stand();
        },
        onKey(code, event) {
            if (event.repeat) return false;
            if (code === "KeyV") {
                if (easelActive) leaveEasel();
                else showEasel();
                return true;
            }
            if (code === "KeyE") return interact();
            if (code === "KeyG" && !seat) {
                waveUntil = performance.now() + 2400;
                return true;
            }
            return false;
        },
    });
    const { player: walker } = follow;

    /** What the world reads: where the body is and what it is doing. */
    const player = {
        x: walker.x,
        y: walker.y,
        z: walker.z,
        heading: walker.heading,
        speed: 0,
        anim: ANIM.idle,
        /** The chair being sat on, if any. */
        seat: null as Seat | null,
        sitBlend: 0,
    };

    const easelPose = new THREE.Object3D();
    easelPose.position.copy(easel.position);
    easelPose.lookAt(easel.target);
    // Object3D.lookAt points +z at the target; cameras look down -z.
    easelPose.rotateY(Math.PI);
    const lastCamera = new THREE.Vector3();
    const lastQuaternion = new THREE.Quaternion();

    function easelFov() {
        // Fit the whole canvas: on a screen narrower than the painting, widen.
        if (aspect >= PAINTING_ASPECT) return easel.fov;
        const half =
            Math.tan((easel.fov * Math.PI) / 360) * (PAINTING_ASPECT / aspect);
        return (Math.atan(half) * 360) / Math.PI;
    }

    /** The nearest free chair in reach, in front of rather than behind the player. */
    function nearestSeat() {
        let best: Seat | null = null;
        let bestScore = Infinity;
        for (const chair of options.seats) {
            const dx = chair.x - walker.x;
            const dz = chair.z - walker.z;
            const distance = Math.hypot(dx, dz);
            if (distance > REACH || Math.abs(chair.y - walker.y) > 0.8)
                continue;
            // Prefer chairs the player is facing.
            const ahead =
                distance > 0.05
                    ? (dx * Math.sin(walker.heading) +
                          dz * Math.cos(walker.heading)) /
                      distance
                    : 1;
            const score = distance - ahead * 0.35;
            if (score < bestScore && !options.taken(chair)) {
                best = chair;
                bestScore = score;
            }
        }
        return best;
    }

    let frame = 0;
    function update(dt: number) {
        follow.hold(easelActive || !!seat || stagedHold === Infinity);
        follow.update(dt);
        moveAlong(dt);

        if (!seat && !easelActive && frame++ % 4 === 0) offered = nearestSeat();
        if (easelActive) offered = null;
        const nextPrompt = seat ? "stand" : offered ? "sit" : null;
        if (nextPrompt !== prompt) {
            prompt = nextPrompt;
            options.onPrompt?.(prompt);
        }

        player.x = walker.x;
        player.y = walker.y;
        player.z = walker.z;
        player.heading = walker.heading;
        player.speed = walker.speed;
        player.seat = seat;
        /** 0 standing … 1 fully seated (the body lowers over the second half). */
        player.sitBlend = THREE.MathUtils.smoothstep(sitting, 0.45, 1);
        if (player.speed > 0.3) waveUntil = 0;
        player.anim =
            seat && player.sitBlend > 0.5
                ? ANIM.sit
                : follow.airborne
                ? ANIM.jump
                : player.speed > 4.3
                ? ANIM.run
                : player.speed > 0.2
                ? ANIM.walk
                : performance.now() < waveUntil
                ? ANIM.wave
                : ANIM.idle;

        // ---- blend the lobby's follow camera with the easel ----
        const goal = easelActive ? 1 : 0;
        easelBlend += (goal - easelBlend) * Math.min(1, dt * 3.2);
        if (Math.abs(goal - easelBlend) < 0.0005) easelBlend = goal;
        const e = easelBlend * easelBlend * (3 - 2 * easelBlend);
        camera.position.lerpVectors(
            follow.camera.position,
            easelPose.position,
            e
        );
        camera.quaternion.slerpQuaternions(
            follow.camera.quaternion,
            easelPose.quaternion,
            e
        );
        const fov = FOLLOW.fov + (easelFov() - FOLLOW.fov) * e;
        if (Math.abs(camera.fov - fov) > 0.001 || camera.aspect !== aspect) {
            camera.fov = fov;
            camera.aspect = aspect;
            camera.updateProjectionMatrix();
        }
        // ---- an arrival from the lobby: its last shot, then the follow ----
        if (staged) {
            if (stagedHold !== Infinity) {
                stagedHold -= dt;
                if (stagedHold <= 0)
                    stagedBlend = Math.max(
                        0,
                        stagedBlend - dt / ARRIVAL_HANDOFF_SECONDS
                    );
            }
            const s = stagedBlend * stagedBlend * (3 - 2 * stagedBlend);
            camera.position.lerp(staged.position, s);
            camera.quaternion.slerp(staged.quaternion, s);
            const lens = camera.fov + (staged.fov - camera.fov) * s;
            if (Math.abs(camera.fov - lens) > 0.001) {
                camera.fov = lens;
                camera.updateProjectionMatrix();
            }
            if (stagedBlend === 0) staged = null;
        }
        if (fixed) {
            camera.position.copy(fixed.position);
            camera.lookAt(fixed.target);
            if (fixed.fov && camera.fov !== fixed.fov) {
                camera.fov = fixed.fov;
                camera.updateProjectionMatrix();
            }
        }
        camera.updateMatrixWorld();

        const moved =
            camera.position.distanceToSquared(lastCamera) > 1e-7 ||
            1 - Math.abs(camera.quaternion.dot(lastQuaternion)) > 1e-8;
        stillFor = moved ? 0 : stillFor + dt;
        lastCamera.copy(camera.position);
        lastQuaternion.copy(camera.quaternion);
    }

    return {
        player,
        /** The lobby motion controller's input: jumps, falls, turns. */
        motion: follow.motion,
        /** Height above the ground, while jumping. */
        get air() {
            return walker.air;
        },
        update,
        showEasel,
        interact,
        /**
         * Arrive from the lobby: stand in the square (not at the easel) and
         * hold the lobby's last shot of the visitor, turned so it looks the
         * way this world wants. The body stays put until `release`.
         * Returns the body's heading (it faces that camera).
         */
        arrive(view: ArrivalView | null) {
            easelActive = false;
            easelBlend = 0;
            options.onEasel?.(false);
            seat = null;
            rose = null;
            sitting = sitGoal = 0;
            const start = arrivalSpot(easel.position);
            follow.place(start.x, start.z, start.yaw + Math.PI);
            follow.lookFrom(start.yaw - Math.PI);
            const feet = new THREE.Vector3(
                follow.player.x,
                follow.player.y,
                follow.player.z
            );
            const shot = view && arrivalShot(view, start.yaw, feet);
            if (!shot) {
                staged = null;
                stagedBlend = 0;
                stagedHold = 0;
                return follow.player.heading;
            }
            staged = shot;
            stagedBlend = 1;
            stagedHold = Infinity;
            const heading = Math.atan2(
                shot.position.x - feet.x,
                shot.position.z - feet.z
            );
            follow.place(feet.x, feet.z, heading);
            return heading;
        },
        /** Let go of the arrival shot after `seconds`: the body may walk now. */
        release(seconds = 0) {
            if (staged) stagedHold = Math.max(0, seconds);
            else stagedHold = 0;
        },
        /** Hold the camera on a fixed shot (cover images, QA); null releases it. */
        setShot(shot: typeof fixed) {
            fixed = shot;
        },
        resize(value: number) {
            aspect = value;
        },
        get easelActive() {
            return easelActive;
        },
        /** What E would do and where: the chair on offer, or the one sat on. */
        get prompt(): { kind: "sit" | "stand"; seat: Seat } | null {
            if (seat) return { kind: "stand", seat };
            if (offered && prompt === "sit")
                return { kind: "sit", seat: offered };
            return null;
        },
        get easelBlend() {
            return easelBlend;
        },
        /** 0 while the camera moves, 1 once it has rested for a moment. */
        get stillness() {
            return stillFor > 0.25 ? 1 : 0;
        },
        /** QA: walk straight to a spot. */
        place(x: number, z: number, heading?: number) {
            seat = null;
            rose = null;
            sitting = sitGoal = 0;
            follow.place(x, z, heading);
        },
        dispose() {
            follow.dispose();
        },
    };
}
