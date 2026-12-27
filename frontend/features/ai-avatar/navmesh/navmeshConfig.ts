/**
 * How the walkable area is worked out from a space's collision geometry, in
 * the space's own units. Pure, so the numbers are pinned by tests; the
 * navmesh itself is built in worldNavmesh.ts.
 *
 * Recast takes sizes in metres-like world units for the voxel grid (cs, ch)
 * and in voxels for the agent (height, climb, radius, edge length), as the
 * earlier engine converted them.
 */

/** Space units per metre (a 1.8 m person is 2.85 units tall). */
export const UNITS_PER_METRE = 2.85 / 1.8;

/** The walking character, in metres. */
export const AGENT = {
    height: 1.8,
    /** Kept this far from walls and edges. */
    radius: 0.35,
    /** Steps and kerbs it walks up. */
    climb: 0.4,
    /** Steepest slope it walks (degrees). */
    slope: 45,
} as const;

export interface NavmeshConfig {
    cs: number;
    ch: number;
    walkableSlopeAngle: number;
    walkableHeight: number;
    walkableClimb: number;
    walkableRadius: number;
    maxEdgeLen: number;
    maxSimplificationError: number;
    minRegionArea: number;
    mergeRegionArea: number;
    maxVertsPerPoly: number;
    detailSampleDist: number;
    detailSampleMaxError: number;
}

/**
 * What a space's owner can change about who walks where, in metres and
 * degrees (World settings > Walking). Saved with the space as
 * `params.navmesh`.
 */
export interface NavmeshSettings {
    /** Kept this far from walls and edges. */
    radius: number;
    /** Steps and kerbs it walks up. */
    climb: number;
    /** Steepest slope it walks (degrees). */
    slope: number;
}

export const NAVMESH_LIMITS = {
    radius: { min: 0.1, max: 1, step: 0.05 },
    climb: { min: 0.1, max: 1, step: 0.05 },
    slope: { min: 10, max: 60, step: 1 },
} as const;

export const DEFAULT_NAVMESH: NavmeshSettings = {
    radius: AGENT.radius,
    climb: AGENT.climb,
    slope: AGENT.slope,
};

function clampTo(
    value: unknown,
    { min, max, step }: { min: number; max: number; step: number },
    fallback: number
) {
    const n = typeof value === "number" && isFinite(value) ? value : fallback;
    const clamped = Math.min(max, Math.max(min, n));
    return Math.round(clamped / step) * step;
}

/** A space's saved settings, made safe; defaults for anything missing. */
export function normalizeNavmeshSettings(raw: any): NavmeshSettings {
    const r = raw && typeof raw === "object" ? raw : {};
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
        radius: round(
            clampTo(r.radius, NAVMESH_LIMITS.radius, DEFAULT_NAVMESH.radius)
        ),
        climb: round(
            clampTo(r.climb, NAVMESH_LIMITS.climb, DEFAULT_NAVMESH.climb)
        ),
        slope: clampTo(r.slope, NAVMESH_LIMITS.slope, DEFAULT_NAVMESH.slope),
    };
}

export function sameNavmeshSettings(a: NavmeshSettings, b: NavmeshSettings) {
    return a.radius === b.radius && a.climb === b.climb && a.slope === b.slope;
}

export function navmeshConfig(
    unitsPerMetre = UNITS_PER_METRE,
    settings: NavmeshSettings = DEFAULT_NAVMESH
): NavmeshConfig {
    const u = unitsPerMetre;
    // Voxels: 20 cm across, 10 cm high.
    const cs = 0.2 * u;
    const ch = 0.1 * u;
    return {
        cs,
        ch,
        walkableSlopeAngle: settings.slope,
        walkableHeight: Math.ceil((AGENT.height * u) / ch),
        walkableClimb: Math.floor((settings.climb * u) / ch),
        walkableRadius: Math.ceil((settings.radius * u) / cs),
        maxEdgeLen: Math.floor((12 * u) / cs),
        maxSimplificationError: 1.3,
        minRegionArea: 8,
        mergeRegionArea: 20,
        maxVertsPerPoly: 6,
        detailSampleDist: 6,
        detailSampleMaxError: 1,
    };
}

/** How far around a point to look for the walkable area (units). */
export function searchExtents(unitsPerMetre = UNITS_PER_METRE) {
    return { x: 2 * unitsPerMetre, y: 4 * unitsPerMetre, z: 2 * unitsPerMetre };
}
