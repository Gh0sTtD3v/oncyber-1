/**
 * The farthest an artwork's info shows from, in metres from the point you
 * look at (plus the third-person camera's distance behind the avatar). An
 * artwork's own range grows with its size, so without this a big 3D model
 * showed its info from 20 m or more away.
 */
export const ARTWORK_INFO_MAX_RANGE = 8;

/** How close you need to be to an artwork for its info to show, in metres. */
export function artworkInfoRange(artwork: any) {
    return Math.min(artwork.maxLookatDistance() * 1.5, ARTWORK_INFO_MAX_RANGE);
}

/**
 * Free-cursor browsing can select nearby art without changing camera/audio
 * focus. `hitDistance` is how far the pointer ray travelled to the artwork;
 * without it the artwork's centre is used.
 */
export function hoveredArtwork(
    candidate: any,
    cameraPosition: any,
    enabled: boolean,
    hitDistance?: number | null
) {
    if (
        !enabled ||
        !candidate?.isArtwork ||
        candidate.isPlaceholder ||
        candidate.wasDisposed
    )
        return null;
    const distance =
        hitDistance ?? cameraPosition.distanceTo(candidate.position);
    return distance <= artworkInfoRange(candidate) ? candidate : null;
}
