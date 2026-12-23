// The lobby's controls, for any WebGPU world. This is the recommended
// character controller for worlds built on Oncyber: it feels exactly like the
// lobby because it is made of the lobby's own parts.
//
//   - Keys: W/S walk forward and back, A/D strafe, the arrow keys walk
//     (up/down) and turn the camera (left/right). Shift runs. Space jumps,
//     and a second press in the air jumps again.
//   - Mouse: drag to look around. The wheel tilts the camera up and down.
//   - Touch: a thumb pad in the bottom-left corner walks; dragging anywhere
//     else looks.
//   - Speeds, acceleration and braking come from the shared movement code
//     the lobby server runs (multiplayer/protocol/movement), so a world feels
//     the same as the lobby and can later be made authoritative the same way.
//
// The world supplies what only it knows: the ground's height, its walls, and
// what blocks the camera. The controller never touches the scene; it hands
// back where the player is and where the camera should be.
import * as THREE from "three/webgpu";
import { advanceVelocity } from "../../../multiplayer/protocol/movement";
import {
    createLobbyJumpInput,
    lobbyKeyCode,
    readLobbyKeyboard,
} from "@features/lobby/lobbyControls";

/** The lobby's camera: 5 m behind and above the player, looking at chest height. */
export const FOLLOW = {
    distance: 5,
    lookHeight: 1.2,
    pitch: -0.28,
    minPitch: -0.65,
    maxPitch: 0.05,
    fov: 58,
};
const GRAVITY = 18;
const JUMP_SPEED = 6;
const RADIUS = 0.36;

const MOVEMENT_KEYS = new Set([
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowLeft",
    "ArrowDown",
    "ArrowRight",
]);

/** The same test the lobby uses: keys typed into the page's own UI are not for walking. */
export function isEditing(target: EventTarget | null) {
    return (
        target instanceof Element &&
        !!target.closest(
            "input, textarea, select, button, a, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=menu], [role=textbox]"
        )
    );
}

export type FollowOptions = {
    /** Receives drags and the wheel. */
    canvas: HTMLElement;
    /** Gets the touch thumb pad (bottom-left); defaults to the canvas's parent. */
    overlay?: HTMLElement;
    start: { x: number; z: number; y?: number; yaw?: number };
    /** Ground height under a point; flat at 0 if absent. */
    ground?(x: number, z: number): number;
    /** Push a circle out of the world's walls (mutates and returns the point). */
    collide?(
        point: { x: number; z: number },
        radius: number
    ): { x: number; z: number };
    /** Free distance along a horizontal ray, for keeping the camera out of walls. */
    cameraReach?(
        x: number,
        z: number,
        dx: number,
        dz: number,
        far: number
    ): number;
    /** Height of a ceiling over a point (inside a room), or null in the open. */
    ceiling?(x: number, z: number): number | null;
    /** Called when the player asks to move or look (to leave a cutscene, stand up…). */
    onActivity?(kind: "move" | "look" | "jump"): void;
    /** Extra keys for the world (E to interact, V for a view…). Return true if handled. */
    onKey?(code: string, event: KeyboardEvent): boolean | void;
    /** A click or tap that did not turn into a drag. */
    onClick?(event: PointerEvent): void;
};

export type FollowControls = ReturnType<typeof createFollowControls>;

export function createFollowControls(options: FollowOptions) {
    const { canvas } = options;
    const ground = options.ground || (() => 0);

    const player = {
        x: options.start.x,
        z: options.start.z,
        y: options.start.y ?? ground(options.start.x, options.start.z),
        /** Facing, 0 = +Z. */
        heading: (options.start.yaw ?? 0) + Math.PI,
        /** Metres per second over the ground. */
        speed: 0,
        /** Height above the ground, while jumping. */
        air: 0,
    };
    const velocity = { vx: 0, vz: 0 };
    let verticalSpeed = 0;
    let jumpCount = 0;
    let jumpHeld = false;
    /** What the lobby's motion controller reads each frame. */
    const motion = {
        asking: false,
        verticalVelocity: 0,
        jumpCount: 0,
        turnRate: 0,
        headingError: 0,
    };
    const jumpInput = createLobbyJumpInput();

    let yaw = options.start.yaw ?? 0;
    let pitch = FOLLOW.pitch;
    let targetYaw = yaw;
    let targetPitch = pitch;
    /** While held (seated, in a cutscene) input is read but the player stays put. */
    let held = false;

    const keys = new Set<string>();
    const touchMovement = new THREE.Vector2();
    let drag: {
        id: number;
        x: number;
        y: number;
        startX: number;
        startY: number;
        moved: boolean;
    } | null = null;

    // ---- keyboard ----
    function onKeyDown(event: KeyboardEvent) {
        if (
            event.defaultPrevented ||
            event.isComposing ||
            isEditing(event.target) ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
        )
            return;
        const code = lobbyKeyCode(event);
        if (options.onKey?.(code, event)) {
            event.preventDefault();
            return;
        }
        if (code === "Space" && !event.repeat && !keys.has("Space")) {
            jumpInput.queue();
            keys.add("Space");
            options.onActivity?.("jump");
            event.preventDefault();
        }
        if (code === "ShiftLeft" || code === "ShiftRight") keys.add(code);
        if (MOVEMENT_KEYS.has(code)) {
            keys.add(code);
            options.onActivity?.(
                code === "ArrowLeft" || code === "ArrowRight" ? "look" : "move"
            );
            event.preventDefault();
        }
    }
    function onKeyUp(event: KeyboardEvent) {
        keys.delete(lobbyKeyCode(event));
    }
    function clearInput() {
        keys.clear();
        jumpInput.clear();
        jumpHeld = false;
        touchMovement.set(0, 0);
        velocity.vx = velocity.vz = 0;
        if (drag && canvas.hasPointerCapture(drag.id))
            canvas.releasePointerCapture(drag.id);
        drag = null;
        endTouch();
    }

    // ---- mouse: drag to look, wheel to tilt ----
    function onPointerDown(event: PointerEvent) {
        if (event.button !== 0) return;
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(event.pointerId);
        drag = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            startX: event.clientX,
            startY: event.clientY,
            moved: false,
        };
    }
    function onPointerMove(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.id) return;
        drag.moved ||=
            Math.hypot(
                event.clientX - drag.startX,
                event.clientY - drag.startY
            ) > 6;
        if (!drag.moved) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        targetYaw -= dx * 0.0032;
        targetPitch = THREE.MathUtils.clamp(
            targetPitch - dy * 0.0025,
            FOLLOW.minPitch,
            FOLLOW.maxPitch
        );
        drag.x = event.clientX;
        drag.y = event.clientY;
        canvas.style.cursor = "grabbing";
        options.onActivity?.("look");
    }
    function onPointerUp(event: PointerEvent) {
        if (!drag || drag.id !== event.pointerId) return;
        const clicked = event.type === "pointerup" && !drag.moved;
        drag = null;
        if (canvas.hasPointerCapture(event.pointerId))
            canvas.releasePointerCapture(event.pointerId);
        canvas.style.cursor = "grab";
        if (clicked) options.onClick?.(event);
    }
    function onWheel(event: WheelEvent) {
        // Keep the browser's pinch-to-zoom; ordinary scrolling tilts the camera.
        if (event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const unit =
            event.deltaMode === 1
                ? 16
                : event.deltaMode === 2
                ? canvas.clientHeight
                : 1;
        const delta = THREE.MathUtils.clamp(event.deltaY * unit, -160, 160);
        targetPitch = THREE.MathUtils.clamp(
            targetPitch - delta * 0.0015,
            FOLLOW.minPitch,
            FOLLOW.maxPitch
        );
        options.onActivity?.("look");
    }

    // ---- touch: the lobby's thumb pad ----
    const pad = document.createElement("div");
    pad.className = "follow-thumbpad";
    pad.setAttribute("aria-hidden", "true");
    const thumb = document.createElement("span");
    pad.append(thumb);
    Object.assign(pad.style, {
        position: "absolute",
        left: "22px",
        bottom: "max(184px, env(safe-area-inset-bottom))",
        width: "88px",
        height: "88px",
        border: "1px solid #ffffff1f",
        borderRadius: "50%",
        background: "#111318b3",
        touchAction: "none",
        userSelect: "none",
        zIndex: "5",
        display: window.matchMedia("(pointer: coarse)").matches
            ? "block"
            : "none",
    });
    Object.assign(thumb.style, {
        position: "absolute",
        width: "34px",
        height: "34px",
        top: "26px",
        left: "26px",
        borderRadius: "50%",
        background: "#d8dce04d",
        pointerEvents: "none",
    });
    (options.overlay || canvas.parentElement || document.body).append(pad);
    let touchId: number | null = null;
    function onTouchMove(event: PointerEvent) {
        if (event.pointerId !== touchId) return;
        const rect = pad.getBoundingClientRect();
        touchMovement.set(
            (event.clientX - rect.left - rect.width / 2) / 30,
            (event.clientY - rect.top - rect.height / 2) / 30
        );
        if (touchMovement.length() > 1) touchMovement.normalize();
        thumb.style.transform = `translate(${touchMovement.x * 22}px, ${
            touchMovement.y * 22
        }px)`;
        if (touchMovement.length() > 0.2) options.onActivity?.("move");
        event.preventDefault();
    }
    function onTouchDown(event: PointerEvent) {
        touchId = event.pointerId;
        pad.setPointerCapture(event.pointerId);
        onTouchMove(event);
    }
    function endTouch() {
        if (touchId !== null && pad.hasPointerCapture(touchId))
            pad.releasePointerCapture(touchId);
        touchId = null;
        touchMovement.set(0, 0);
        thumb.style.transform = "";
    }
    function onTouchUp(event: PointerEvent) {
        if (touchId === event.pointerId) endTouch();
    }
    function onFocus(event: FocusEvent) {
        if (isEditing(event.target)) clearInput();
    }

    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("lostpointercapture", onPointerUp);
    pad.addEventListener("pointerdown", onTouchDown);
    pad.addEventListener("pointermove", onTouchMove);
    pad.addEventListener("pointerup", onTouchUp);
    pad.addEventListener("pointercancel", onTouchUp);
    window.addEventListener("keydown", onKeyDown);
    // Overlays may stop bubbling; a release must always clear held movement.
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", clearInput);
    document.addEventListener("focusin", onFocus, true);

    const step = { x: 0, z: 0 };
    let followDistance: number = FOLLOW.distance;
    const cameraPosition = new THREE.Vector3();
    const cameraQuaternion = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, "YXZ");

    /** Advance one frame. Returns true while the player is asking to move. */
    function update(dt: number) {
        dt = Math.min(Math.max(dt, 0), 0.05);
        const keyboard = readLobbyKeyboard(keys, dt);
        const strafe = keyboard.strafe + touchMovement.x;
        const forward = keyboard.forward + touchMovement.y;
        const running = keys.has("ShiftLeft") || keys.has("ShiftRight");
        const jump = jumpInput.read(dt);
        targetYaw += keyboard.turn;
        yaw += keyboard.turn;
        yaw += (targetYaw - yaw) * (1 - Math.exp(-18 * dt));
        pitch += (targetPitch - pitch) * (1 - Math.exp(-18 * dt));
        const asking = Math.abs(strafe) + Math.abs(forward) > 0.01;

        const headingBefore = player.heading;
        motion.headingError = 0;
        if (held) {
            velocity.vx = velocity.vz = 0;
            player.speed = 0;
        } else {
            advanceVelocity(velocity, strafe, forward, running, dt);
            // Camera-relative, exactly as the lobby integrates it.
            const dx =
                Math.cos(yaw) * velocity.vx + Math.sin(yaw) * velocity.vz;
            const dz =
                -Math.sin(yaw) * velocity.vx + Math.cos(yaw) * velocity.vz;
            step.x = player.x + dx * dt;
            step.z = player.z + dz * dt;
            options.collide?.(step, RADIUS);
            const moved = Math.hypot(step.x - player.x, step.z - player.z);
            player.x = step.x;
            player.z = step.z;
            player.speed = moved / Math.max(dt, 1e-4);
            if (Math.hypot(dx, dz) > 0.1) {
                const facing =
                    yaw + Math.atan2(-velocity.vx, -velocity.vz) + Math.PI;
                const turn = Math.atan2(
                    Math.sin(facing - player.heading),
                    Math.cos(facing - player.heading)
                );
                player.heading += turn * (1 - Math.exp(-12 * dt));
                motion.headingError = turn;
            }
            // Jumps: two in a row, as in the lobby.
            if (jump && !jumpHeld && jumpCount < 2) {
                verticalSpeed = JUMP_SPEED;
                jumpCount++;
            }
            if (player.air > 0 || verticalSpeed > 0) {
                verticalSpeed -= GRAVITY * dt;
                player.air = Math.max(0, player.air + verticalSpeed * dt);
                if (player.air === 0) {
                    verticalSpeed = 0;
                    jumpCount = 0;
                }
            }
            player.y = ground(player.x, player.z) + player.air;
        }
        jumpHeld = jump;
        motion.asking = asking && !held;
        motion.verticalVelocity = verticalSpeed;
        motion.jumpCount = jumpCount;
        motion.turnRate = (player.heading - headingBefore) / Math.max(dt, 1e-4);

        // ---- camera: the lobby's follow, shortened where a wall is in the way ----
        const lookY = player.y + FOLLOW.lookHeight;
        let distance = FOLLOW.distance;
        const bx = Math.sin(yaw);
        const bz = Math.cos(yaw);
        if (options.cameraReach) {
            const reach = options.cameraReach(
                player.x,
                player.z,
                bx,
                bz,
                distance * Math.cos(pitch) + 0.4
            );
            distance = Math.max(
                0.9,
                Math.min(distance, (reach - 0.35) / Math.cos(pitch))
            );
        }
        // Indoors, keep the camera under the ceiling rather than behind it.
        const roof = options.ceiling?.(player.x, player.z);
        if (roof != null && pitch < 0)
            distance = Math.max(
                0.9,
                Math.min(distance, (roof - 0.3 - lookY) / -Math.sin(pitch))
            );
        // Ease the distance instead of snapping it: in quickly when a wall
        // closes in (so the camera never sits inside it for long), back out
        // gently once the way is clear.
        const ease =
            distance < followDistance
                ? 1 - Math.exp(-22 * dt)
                : 1 - Math.exp(-5 * dt);
        followDistance += (distance - followDistance) * ease;
        distance = followDistance;
        const horizontal = Math.cos(pitch) * distance;
        cameraPosition.set(
            player.x + bx * horizontal,
            lookY - Math.sin(pitch) * distance,
            player.z + bz * horizontal
        );
        const floor = ground(cameraPosition.x, cameraPosition.z) + 0.25;
        if (cameraPosition.y < floor) cameraPosition.y = floor;
        cameraQuaternion.setFromEuler(euler.set(pitch, yaw, 0));
        return asking;
    }

    return {
        player,
        motion,
        update,
        /** Where the follow camera wants to be this frame. */
        camera: { position: cameraPosition, quaternion: cameraQuaternion },
        get yaw() {
            return yaw;
        },
        get airborne() {
            return player.air > 0.05;
        },
        /** Freeze the player where they are (input still reported through onActivity). */
        hold(value: boolean) {
            held = value;
            if (value) {
                verticalSpeed = 0;
                player.air = 0;
                jumpInput.clear();
            }
        },
        /** Put the player somewhere, facing `heading`. */
        place(x: number, z: number, heading?: number, y?: number) {
            player.x = x;
            player.z = z;
            player.y = y ?? ground(x, z);
            if (heading !== undefined) player.heading = heading;
            velocity.vx = velocity.vz = 0;
        },
        /** Point the camera from behind `heading`. */
        lookFrom(heading: number) {
            yaw = targetYaw = heading + Math.PI;
        },
        clearInput,
        dispose() {
            clearInput();
            canvas.removeEventListener("wheel", onWheel);
            canvas.removeEventListener("pointerdown", onPointerDown);
            canvas.removeEventListener("pointermove", onPointerMove);
            canvas.removeEventListener("pointerup", onPointerUp);
            canvas.removeEventListener("pointercancel", onPointerUp);
            canvas.removeEventListener("lostpointercapture", onPointerUp);
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("keyup", onKeyUp, true);
            window.removeEventListener("blur", clearInput);
            document.removeEventListener("focusin", onFocus, true);
            pad.remove();
        },
    };
}
