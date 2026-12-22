/**
 * The loaded space's artworks, or none: before a space has loaded (or
 * while one is replaced) the world has no artworks and asking throws.
 */
export function worldArtworks(world: { current: any }): any[] {
    try {
        return world.current?.getArtworks?.() ?? [];
    } catch {
        return [];
    }
}
