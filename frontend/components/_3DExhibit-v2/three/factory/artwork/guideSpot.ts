import { Object3D, Vector3 } from "three";

/**
 * Where a guide stands to present an artwork, set in Studio. The offset is in
 * metres in the artwork's turned frame (x to its right, z out of its face, y
 * up) and ignores its scale, so moving, turning or resizing the artwork
 * carries the guide along. `rotationY` is in degrees: 0 faces the same way as
 * the artwork, toward the visitors looking at it.
 */
export interface ArtworkGuide {
    offset: { x: number; y: number; z: number };
    rotationY: number;
}

/** Farthest a guide may stand from its artwork, per axis. */
export const GUIDE_MAX_OFFSET = 20;

/** Default distance in front of the artwork and to its side. */
const DEFAULT_FRONT = 1.5;
const DEFAULT_SIDE = 1;

/**
 * Avatars face local -Z at yaw 0 (a seated avatar is turned `+ PI` from the
 * seat's facing in factory/player/instance.js).
 */
export const AVATAR_YAW_OFFSET = Math.PI;

const DEG = Math.PI / 180;

function num(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(value: number, digits = 3) {
    const f = 10 ** digits;
    return Math.round(value * f) / f;
}

function clampOffset(value: number) {
    return round(Math.max(-GUIDE_MAX_OFFSET, Math.min(GUIDE_MAX_OFFSET, value)));
}

/** Degrees wrapped into [0, 360). */
export function wrapDegrees(value: number) {
    const wrapped = round(((value % 360) + 360) % 360, 2);
    return wrapped === 360 ? 0 : wrapped;
}

/**
 * A stored guide spot tidied, or null when there is none or it is unusable.
 * Missing or non-numeric axes become 0.
 */
export function normalizeGuide(raw: unknown): ArtworkGuide | null {
    if (raw == null || typeof raw !== "object") return null;
    const it = raw as Record<string, any>;
    const offset = it.offset;
    if (offset == null || typeof offset !== "object") return null;
    return {
        offset: {
            x: clampOffset(num(offset.x) ?? 0),
            y: clampOffset(num(offset.y) ?? 0),
            z: clampOffset(num(offset.z) ?? 0),
        },
        rotationY: wrapDegrees(num(it.rotationY) ?? 0),
    };
}

const tmpPos = new Vector3();
const tmpDir = new Vector3();

/** The artwork's facing as a yaw (radians), 0 when it faces +Z. */
export function artworkYaw(artwork: Object3D) {
    artwork.updateWorldMatrix(true, false);
    artwork.getWorldDirection(tmpDir);
    // Facing straight up or down (a floor piece): no yaw to follow.
    if (tmpDir.x * tmpDir.x + tmpDir.z * tmpDir.z < 1e-8) return 0;
    return Math.atan2(tmpDir.x, tmpDir.z);
}

/**
 * A first guide spot: in front of the artwork and to its right, standing on
 * `floorY` (world height of the floor under the artwork, 0 when unknown) and
 * facing visitors.
 */
export function defaultGuide(
    artwork: Object3D,
    floorY: number | null = null
): ArtworkGuide {
    artwork.updateWorldMatrix(true, false);
    artwork.getWorldPosition(tmpPos);
    const floor = floorY != null && Number.isFinite(floorY) ? floorY : 0;
    return normalizeGuide({
        offset: { x: DEFAULT_SIDE, y: floor - tmpPos.y, z: DEFAULT_FRONT },
        rotationY: 0,
    })!;
}

/**
 * The guide's feet position and yaw (radians, ready for an avatar's
 * `rotation.y`) in world space.
 */
export function guideWorldPose(
    artwork: Object3D,
    guide: ArtworkGuide
): { position: Vector3; rotationY: number } {
    const yaw = artworkYaw(artwork);
    artwork.getWorldPosition(tmpPos);
    const { x, y, z } = guide.offset;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    // Turn the offset by the artwork's yaw (x right, z forward).
    const position = new Vector3(
        tmpPos.x + x * cos + z * sin,
        tmpPos.y + y,
        tmpPos.z - x * sin + z * cos
    );
    return {
        position,
        rotationY: yaw + guide.rotationY * DEG + AVATAR_YAW_OFFSET,
    };
}
