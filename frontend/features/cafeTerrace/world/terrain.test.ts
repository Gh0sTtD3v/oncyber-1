import { createCollider, createTerrain, type Geo } from "./terrain";

const geo: Geo = {
    attribution: "",
    townRadius: 100,
    riverHalfWidth: 20,
    // One 10 m square house east of the origin; its west wall is shared.
    buildings: [
        { p: [5, -5, 15, -5, 15, 5, 5, 5], w: "0001", h: 9, l: 3, b: 0 },
    ],
    lamps: [],
    trees: [],
    seating: [],
    forum: [],
    river: [
        [-1000, -300],
        [1000, -300],
    ],
    terrain: {
        n: 3,
        half: 100,
        step: 100,
        heights: [0, 0, 0, 2, 2, 2, 4, 4, 4],
    },
};

describe("terrain", () => {
    const terrain = createTerrain(geo);
    it("interpolates the elevation grid", () => {
        expect(terrain.height(0, 0)).toBeCloseTo(2);
        expect(terrain.height(0, 50)).toBeCloseTo(3);
    });
    it("measures the distance to the river and digs its bed", () => {
        expect(terrain.riverDistance(0, -280)).toBeCloseTo(20);
        expect(terrain.height(0, -300)).toBeLessThan(terrain.riverLevel);
    });
});

describe("collider", () => {
    const collider = createCollider(geo);
    it("pushes a walker out of a street-facing wall", () => {
        const point = collider.resolve({ x: 10, z: -5.1 }, 0.4);
        expect(point.z).toBeCloseTo(-5.4);
        expect(point.x).toBeCloseTo(10);
    });
    it("ignores party walls", () => {
        const point = collider.resolve({ x: 4.9, z: 0 }, 0.4);
        expect(point).toEqual({ x: 4.9, z: 0 });
    });
    it("casts camera rays against walls", () => {
        expect(collider.raycast(10, -20, 0, 1, 30)).toBeCloseTo(15);
        expect(collider.raycast(10, -20, 0, -1, 30)).toBe(30);
    });
});

describe("doorways", () => {
    // A door from 4 m to 6 m along the north front (edge 0 runs west to east).
    const collider = createCollider(geo, new Map([["0:0", [[4, 6]]]]));
    it("lets a walker through the doorway", () => {
        expect(collider.resolve({ x: 10, z: -5.1 }, 0.4)).toEqual({
            x: 10,
            z: -5.1,
        });
    });
    it("still stops them at the wall beside it", () => {
        expect(collider.resolve({ x: 7, z: -5.1 }, 0.4).z).toBeCloseTo(-5.4);
    });
    it("opens several doorways in one front", () => {
        const two = createCollider(
            geo,
            new Map([
                [
                    "0:0",
                    [
                        [4, 6],
                        [12, 14],
                    ],
                ],
            ])
        );
        expect(two.resolve({ x: 10, z: -5.1 }, 0.4).z).toBeCloseTo(-5.1);
        expect(two.resolve({ x: 18, z: -5.1 }, 0.4).z).toBeCloseTo(-5.1);
        expect(two.resolve({ x: 14, z: -5.1 }, 0.4).z).toBeCloseTo(-5.4);
    });
});
