/**
 * Over-the-shoulder follow camera, shared by the lobby and spaces.
 *
 * The camera sits a little to the left of the avatar, close behind it while
 * the avatar walks away from the camera, and pulls back as the avatar turns
 * to face the camera, so the face and what's behind the visitor stay framed.
 * Off by default: `?camera=shoulder` turns it on.
 *
 * Yaw convention (both cameras): the camera sits at
 * pivot + (sin(yaw), cos(yaw)) * distance and looks back along the opposite
 * direction. An avatar heading equal to the camera yaw has its back to the
 * camera.
 */

export interface ShoulderCameraSettings {
    enabled: boolean;
    /** Sideways shift to the camera's left, as a fraction of the base distance. */
    side: number;
    /** Distance with the avatar's back to the camera, as a fraction of the base distance. */
    near: number;
    /** Distance with the avatar facing the camera, as a fraction of the base distance. */
    far: number;
}

export interface ShoulderCameraState {
    /** Eased 0 (back to camera) .. 1 (facing the camera). */
    facing: number;
    /** Eased 0..1 fade of the whole effect, so turning it on or off never jumps. */
    blend: number;
}

export interface ShoulderCameraFrame {
    /** Multiply the camera's usual distance by this. */
    distanceScale: number;
    /** Shift camera and look target this far to the camera's left (same units as the base distance). */
    side: number;
}

export const SHOULDER_CAMERA_DEFAULTS: Readonly<ShoulderCameraSettings> = {
    enabled: false,
    side: 0.11,
    near: 0.55,
    far: 1,
};

// Pull back a little quicker than closing in again: turning to face the
// camera should open the view promptly, walking off should settle softly.
const PULL_BACK_RATE = 2.6;
const CLOSE_IN_RATE = 1.6;
const BLEND_RATE = 3;

function number(
    params: URLSearchParams,
    key: string,
    min: number,
    max: number,
    fallback: number
) {
    const raw = params.get(key);
    if (raw == null || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
}

/** Reads `?camera=shoulder` plus optional `?camside=`, `?camnear=`, `?camfar=`. */
export function readShoulderCameraSettings(
    search: string
): ShoulderCameraSettings {
    let params: URLSearchParams;
    try {
        params = new URLSearchParams(search);
    } catch {
        return { ...SHOULDER_CAMERA_DEFAULTS };
    }
    const near = number(
        params,
        "camnear",
        0.25,
        1.5,
        SHOULDER_CAMERA_DEFAULTS.near
    );
    return {
        enabled: params.get("camera") === "shoulder",
        side: number(
            params,
            "camside",
            -0.5,
            0.5,
            SHOULDER_CAMERA_DEFAULTS.side
        ),
        near,
        far: Math.max(
            near,
            number(params, "camfar", 0.25, 1.5, SHOULDER_CAMERA_DEFAULTS.far)
        ),
    };
}

let cached: ShoulderCameraSettings | undefined;

/** Settings from the current page address, read once. */
export function shoulderCameraSettings(): ShoulderCameraSettings {
    if (!cached) {
        cached =
            typeof window === "undefined"
                ? { ...SHOULDER_CAMERA_DEFAULTS }
                : readShoulderCameraSettings(window.location.search);
    }
    return cached;
}

export function createShoulderCameraState(): ShoulderCameraState {
    return { facing: 0, blend: 0 };
}

function wrap(angle: number) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** 0 with the avatar's back to the camera, 1 facing it. Radians. */
export function facingAmount(heading: number, cameraYaw: number) {
    return (1 - Math.cos(wrap(heading - cameraYaw))) / 2;
}

function smooth(t: number) {
    const x = Math.min(1, Math.max(0, t));
    return x * x * (3 - 2 * x);
}

/**
 * Advance one frame. `heading` and `cameraYaw` in radians; `dt` in seconds.
 * `active` false (first person, travel framing, VR...) fades the effect out.
 */
export function advanceShoulderCamera(
    state: ShoulderCameraState,
    input: { heading: number; cameraYaw: number; dt: number; active?: boolean },
    settings: ShoulderCameraSettings,
    baseDistance: number
): ShoulderCameraFrame {
    const dt = Math.min(
        0.1,
        Math.max(0, Number.isFinite(input.dt) ? input.dt : 0)
    );
    const on = settings.enabled && input.active !== false;
    state.blend +=
        ((on ? 1 : 0) - state.blend) * (1 - Math.exp(-BLEND_RATE * dt));
    if (Number.isFinite(input.heading) && Number.isFinite(input.cameraYaw)) {
        const target = facingAmount(input.heading, input.cameraYaw);
        const rate = target > state.facing ? PULL_BACK_RATE : CLOSE_IN_RATE;
        state.facing += (target - state.facing) * (1 - Math.exp(-rate * dt));
    }
    const scale =
        settings.near + (settings.far - settings.near) * smooth(state.facing);
    return {
        distanceScale: 1 + (scale - 1) * state.blend,
        side: settings.side * baseDistance * state.blend,
    };
}

/** Camera-left unit vector (x, z) for a camera at `yaw`. */
export function shoulderLeft(yaw: number) {
    return { x: -Math.cos(yaw), z: Math.sin(yaw) };
}
