/**
 * The pointer's or tap's hit, among the hits on raycast boxes (nearest
 * first). `exact` says how a box hit counts:
 * - undefined: the box hit counts as it is (frames, videos, portals);
 * - null: it doesn't (the ray only crossed a 3D model's empty box), so the
 *   next hit behind it is tried;
 * - a hit: the ray landed on the item itself there.
 * Each item is tested once, as one model can own several boxes in a row.
 */
export function pickUserHit<H extends { object: any; point: any }>(
    items: H[],
    exact: (spaceItem: any) => { point: any } | null | undefined
): { intersect: H; hit: { point: any } } | null {
    const tried = new Set<any>();
    for (const intersect of items) {
        const spaceItem = intersect.object?.userData?.spaceItem;
        if (spaceItem && tried.has(spaceItem)) continue;
        if (spaceItem) tried.add(spaceItem);
        const found = spaceItem ? exact(spaceItem) : undefined;
        if (found === null) continue;
        return { intersect, hit: found ?? intersect };
    }
    return null;
}
