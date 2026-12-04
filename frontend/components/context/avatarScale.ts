/**
 * The size a visitor's avatar stands at in a space, as a saved avatar size
 * (0 to 1, see three/utils/avatarHeight).
 *
 * A space or its destination that sets an avatar size wins. Otherwise the
 * visitor's one avatar size applies to every avatar they wear, uploaded ones
 * included: the size is a height, so the same number fits any model, and the
 * right one depends on the space, not on the avatar. An uploaded avatar used
 * to keep a size of its own, filled in at upload from the model's native
 * height (about 0.2 to 0.4 for a person-sized model), so changing to a new
 * upload shrank the visitor in every older space. That stored size is now
 * only a fallback for a visitor who has never had a size.
 *
 * Returns null when nothing is known yet: the avatar keeps its native size.
 */
export function spaceAvatarScale({
    spaceSize,
    visitorSize,
    uploadedSize,
}: {
    spaceSize?: unknown;
    visitorSize?: unknown;
    uploadedSize?: unknown;
}): number | null {
    for (const size of [spaceSize, visitorSize, uploadedSize]) {
        if (typeof size === "number" && Number.isFinite(size) && size > 0) {
            return size;
        }
    }

    return null;
}
