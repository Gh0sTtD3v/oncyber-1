import { IS_MOBILE } from "../device";

/**
 * How far the follow camera sits behind the avatar on a phone or tablet,
 * as a share of the desktop distance. Rayan, 2026-12-04: 30% closer on
 * mobile, in galleries and in the lobby.
 */
export const PHONE_CAMERA_DISTANCE = 0.7;

/** The follow camera's distance factor for this device. */
export function cameraDistanceScale(isMobile: boolean = IS_MOBILE): number {
    return isMobile ? PHONE_CAMERA_DISTANCE : 1;
}
