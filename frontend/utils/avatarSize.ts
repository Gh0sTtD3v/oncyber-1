import { MINIMUM_AVATAR_SIZE } from "@components/_3DExhibit-v2/three/utils/avatarHeight";

/**
 * A visitor's avatar size: one number for every avatar they wear, as a saved
 * avatar size (0 to 1 across the height range in
 * components/_3DExhibit-v2/three/utils/avatarHeight).
 *
 * Everyone starts at STANDARD_AVATAR_SIZE. A size the visitor picks is saved
 * in their settings as `avatar_size` and kept. Sizes saved before December
 * 2026 (`default_vrm_scale`, and the size each uploaded avatar stored, filled
 * in from the model's own height) are ignored: they were mixed units and left
 * many visitors tiny in older spaces.
 */
export const STANDARD_AVATAR_SIZE = 0.7;

export const AVATAR_SIZE_SETTING = "avatar_size";

const valid = (size: unknown): size is number =>
    typeof size === "number" && Number.isFinite(size) && size > 0 && size <= 1;

/** The visitor's own size: the one they picked, else the standard size. */
export function visitorAvatarSize(
    settings?: {
        avatar_size?: unknown;
    } | null
): number {
    const size = settings?.avatar_size;

    return valid(size) ? size : STANDARD_AVATAR_SIZE;
}

/**
 * The size an avatar stands at in a space: the space's (or its
 * destination's) avatar size when it sets one, else the visitor's size.
 */
export function spaceAvatarSize(
    spaceSize: unknown,
    settings?: { avatar_size?: unknown } | null
): number {
    return valid(spaceSize) ? spaceSize : visitorAvatarSize(settings);
}

/**
 * The lobby fits every avatar to a person's height, then multiplies by this:
 * 1 at the standard size, larger or smaller as the visitor picked.
 */
export function lobbyAvatarScale(
    settings?: { avatar_size?: unknown } | null
): number {
    return visitorAvatarSize(settings) / STANDARD_AVATAR_SIZE;
}

/**
 * A size the visitor picks on a slider, kept within what can be saved: 0
 * reads as "not set" (back to the standard size), so the far end of the
 * slider saves the smallest size instead.
 */
export function pickedAvatarSize(value: number): number {
    if (!Number.isFinite(value)) return STANDARD_AVATAR_SIZE;

    return Math.min(1, Math.max(MINIMUM_AVATAR_SIZE, value));
}
