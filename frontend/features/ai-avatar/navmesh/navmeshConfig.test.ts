import {
    AGENT,
    DEFAULT_NAVMESH,
    navmeshConfig,
    normalizeNavmeshSettings,
    sameNavmeshSettings,
    UNITS_PER_METRE,
} from "./navmeshConfig";

it("sizes the voxels and the walking character in space units", () => {
    const c = navmeshConfig();
    expect(c.cs).toBeCloseTo(0.2 * UNITS_PER_METRE);
    expect(c.ch).toBeCloseTo(0.1 * UNITS_PER_METRE);
    // Agent sizes are in voxels.
    expect(c.walkableHeight).toBe(18);
    expect(c.walkableClimb).toBe(4);
    expect(c.walkableRadius).toBe(2);
    expect(c.walkableSlopeAngle).toBe(AGENT.slope);
    // The same in metres.
    expect(navmeshConfig(1).walkableHeight).toBe(18);
});

describe("a space's walking settings", () => {
    it("fills in the defaults", () => {
        expect(normalizeNavmeshSettings(undefined)).toEqual(DEFAULT_NAVMESH);
        expect(normalizeNavmeshSettings({ radius: "x" })).toEqual(
            DEFAULT_NAVMESH
        );
    });

    it("keeps values in range and on their steps", () => {
        expect(
            normalizeNavmeshSettings({ radius: 5, climb: 0.33, slope: 2 })
        ).toEqual({ radius: 1, climb: 0.35, slope: 10 });
    });

    it("sizes the walking character from them", () => {
        const c = navmeshConfig(1, { radius: 1, climb: 0.2, slope: 30 });
        expect(c.walkableRadius).toBe(5);
        expect(c.walkableClimb).toBe(2);
        expect(c.walkableSlopeAngle).toBe(30);
    });

    it("tells same settings apart from changed ones", () => {
        expect(
            sameNavmeshSettings(DEFAULT_NAVMESH, { ...DEFAULT_NAVMESH })
        ).toBe(true);
        expect(
            sameNavmeshSettings(DEFAULT_NAVMESH, {
                ...DEFAULT_NAVMESH,
                slope: 30,
            })
        ).toBe(false);
    });
});
