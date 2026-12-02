// @ts-check

import gsap from "gsap";

/**
 * The camera's flight to an artwork's details (camera/transition.js, a
 * highlight): the visitor's own avatar dissolves over the same time and
 * curve, and comes back the same way when the details close.
 */
export const ARTWORK_FLIGHT = { duration: 1, ease: "power2.inOut" };

let tween = null;

/**
 * Tween the main player's avatar opacity, which its shader turns into a
 * dither dissolve (instanceavatarvrm/material).
 * @param {any} player the main player (setOpacity, avatar3D.opacity)
 * @param {number} to 0 gone, 1 whole
 */
export function dissolveAvatar(player, to) {
    if (!player?.setOpacity) return;
    const from = player.avatar3D?.opacity ?? 1;
    if (tween) {
        tween.kill();
        tween = null;
    }
    if (from === to) return;
    const state = { value: from };
    tween = gsap.to(state, {
        value: to,
        ...ARTWORK_FLIGHT,
        onUpdate: () => player.setOpacity(state.value),
        onComplete: () => {
            tween = null;
        },
    });
}
