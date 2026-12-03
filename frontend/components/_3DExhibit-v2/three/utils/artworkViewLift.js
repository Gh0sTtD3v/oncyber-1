// @ts-check

import gsap from "gsap";
import { E_INFO_BREAKPOINT } from "../../constants";
import { ARTWORK_FLIGHT } from "./avatarDissolve";

/**
 * On a portrait phone the artwork details fill the lower part of the
 * screen, so during the flight to an artwork the picture rises into the
 * upper part. The camera's view is shifted (a view offset), not moved, so
 * the framing that fits the work stays the same.
 *
 * Share of the screen height the work rises by.
 */
export const PHONE_LIFT = 0.15;

/**
 * How far an artwork rises for its details on a screen this size.
 * @param {number} width
 * @param {number} height
 */
export function artworkLift(width, height) {
    return height > width && width < E_INFO_BREAKPOINT.width ? PHONE_LIFT : 0;
}

/** @type {gsap.core.Tween | null} */
let tween = null;

/** @type {{ camera: any, value: number } | null} */
let lifted = null;

/**
 * The offset is given as a share of the view (a 1 x 1 full view), so it
 * holds through a resize.
 * @param {any} camera
 * @param {number} value
 */
function apply(camera, value) {
    if (!camera?.setViewOffset) return;
    if (value <= 0) camera.clearViewOffset();
    else camera.setViewOffset(1, 1, 0, value, 1, 1);
}

/**
 * Tween the lift on the camera over the flight's own time and curve; 0
 * brings the view back.
 * @param {any} camera the camera that renders the flight
 * @param {number} to share of the screen height
 */
export function liftArtworkView(camera, to) {
    if (tween) {
        tween.kill();
        tween = null;
    }
    // A different camera took over: put the old one back first.
    if (lifted && lifted.camera !== camera) {
        apply(lifted.camera, 0);
        lifted = null;
    }
    const from = lifted?.value ?? 0;
    if (from === to) return;
    const state = { value: from };
    lifted = { camera, value: from };
    tween = gsap.to(state, {
        value: to,
        ...ARTWORK_FLIGHT,
        onUpdate: () => {
            if (lifted) lifted.value = state.value;
            apply(camera, state.value);
        },
        onComplete: () => {
            tween = null;
            apply(camera, to);
            if (to === 0) lifted = null;
        },
    });
}
