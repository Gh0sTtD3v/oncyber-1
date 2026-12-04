/**
 * How far the third-person follow camera sits behind the avatar, as a share
 * of the old distance (spaces 1.8 x camera height, lobby 5 m). Rayan,
 * 2026-12-04: at least 20% closer by default. `?camdist=` tunes it on any
 * page (0.4 to 1.2; 1 is the old distance).
 */
export const FOLLOW_CAMERA_DISTANCE = 0.8;

const MIN = 0.4;
const MAX = 1.2;

/** The follow distance factor from a query string. */
export function followCameraDistanceFrom(search: string | undefined): number {
    const raw = new URLSearchParams(search ?? "").get("camdist");
    const value = raw == null || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(value)) return FOLLOW_CAMERA_DISTANCE;
    return Math.min(MAX, Math.max(MIN, value));
}

/** The follow distance factor for this page. */
export function followCameraDistance(): number {
    return followCameraDistanceFrom(
        typeof window === "undefined" ? undefined : window.location.search
    );
}
