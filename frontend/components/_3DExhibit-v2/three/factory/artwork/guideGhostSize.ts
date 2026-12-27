// How big Studio draws the guide at an artwork's guide spot.

import { MINIMUM_MIX_RATIO } from "@components/_3DExhibit-v2/three/constants";

/**
 * How tall the guide stands, as Studio's Size for an avatar: 50 is a
 * visitor's height, so 63 is about a quarter taller.
 */
export const GUIDE_GHOST_SIZE = 63;

/** Size 50 is a visitor's height, the scale every player avatar has. */
export const GUIDE_GHOST_SCALE = GUIDE_GHOST_SIZE / 50;

/**
 * The avatar size value that makes a player avatar `factor` times as tall.
 * Player avatars are drawn at mix(min, 1, value) of their full height and
 * ignore the object's own scale, so the guide is resized through this.
 */
export function scaledAvatarValue(
    value: number,
    factor: number,
    min = MINIMUM_MIX_RATIO
) {
    const height = min + (1 - min) * value;
    return (factor * height - min) / (1 - min);
}
