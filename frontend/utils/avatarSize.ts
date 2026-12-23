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
 * The size an avatar stands at in a space. A size the visitor picked on the
 * slider during this visit wins; else the space's (or its destination's)
 * avatar size, the size everyone arrives at, when it sets one; else the
 * visitor's own size.
 */
export function spaceAvatarSize(
    spaceSize: unknown,
    settings?: { avatar_size?: unknown } | null,
    pickedHere?: unknown
): number {
    if (valid(pickedHere)) return pickedHere;

    return valid(spaceSize) ? spaceSize : visitorAvatarSize(settings);
}

/**
 * Whether a size picked on the slider becomes the visitor's saved size. In
 * a space that sets its own size it is for this visit only: the next space
 * starts from its own size, or from the visitor's saved one.
 */
export function savesPickedSize(spaceSize: unknown): boolean {
    return !valid(spaceSize);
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
