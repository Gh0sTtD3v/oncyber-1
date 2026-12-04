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

let value = 0;

/** Every camera that has been lifted, so all are put back. */
const cameras = new Set();

/**
 * The offset is given as a share of the view, so it holds through a
 * resize. setViewOffset also sets the camera's aspect to fullWidth /
 * fullHeight, so the full view keeps the camera's own aspect.
 * @param {any} camera
 * @param {number} lift
 */
function apply(camera, lift) {
    if (!camera?.setViewOffset) return;
    if (lift <= 0) {
        camera.clearViewOffset();
        return;
    }
    const aspect = camera.aspect || 1;
    camera.setViewOffset(aspect, 1, 0, lift, aspect, 1);
}

/**
 * Tween the lift over the flight's own time and curve; 0 brings the view
 * back. The flight is drawn by more than one camera (the one you walk
 * with, the transition's, the one that holds the view at the end), so
 * each of them takes the same offset.
 * @param {any[]} using the cameras of the flight
 * @param {number} to share of the screen height
 */
export function liftArtworkView(using, to) {
    if (tween) {
        tween.kill();
        tween = null;
    }
    for (const camera of using) if (camera) cameras.add(camera);
    const applyAll = (lift) => cameras.forEach((c) => apply(c, lift));
    if (value === to) {
        applyAll(to);
        if (to === 0) cameras.clear();
        return;
    }
    const state = { value };
    tween = gsap.to(state, {
        value: to,
        ...ARTWORK_FLIGHT,
        onUpdate: () => {
            value = state.value;
            applyAll(value);
        },
        onComplete: () => {
            tween = null;
            value = to;
            applyAll(to);
            if (to === 0) cameras.clear();
        },
    });
}
