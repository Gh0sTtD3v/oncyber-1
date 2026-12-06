/** @jest-environment node */
import {
    addMesh,
    addTriangle,
    createObstacleMap,
    isBlocked,
    obstacleNormal,
} from "./obstacleMap";

const bounds = { minX: -50, minZ: -50, maxX: 50, maxZ: 50 };

test("a wall blocks the cells its base crosses and nothing else", () => {
    const map = createObstacleMap(bounds, 2);
    // a vertical wall along z = 10, from x = -20 to 20, y from -10 to 60
    addTriangle(map, [-20, -10, 10], [20, -10, 10], [20, 60, 10], -1.5, 3);
    addTriangle(map, [-20, -10, 10], [20, 60, 10], [-20, 60, 10], -1.5, 3);
    for (let x = -19; x <= 19; x += 1)
        expect(isBlocked(map, x, 10.5)).toBe(true);
    expect(isBlocked(map, 0, 14)).toBe(false);
    expect(isBlocked(map, 0, 6)).toBe(false);
    expect(isBlocked(map, 30, 10.5)).toBe(false);
    // outside the map nothing is blocked
    expect(isBlocked(map, 500, 10.5)).toBe(false);
});

test("only the part of a slope inside the hull's band blocks", () => {
    const map = createObstacleMap(bounds, 2);
    // a beach rising along +x: y = x / 2, wide in z
    addTriangle(map, [-40, -20, -30], [40, 20, -30], [40, 20, 30], -1, 3);
    addTriangle(map, [-40, -20, -30], [40, 20, 30], [-40, -20, 30], -1, 3);
    expect(isBlocked(map, -20, 0)).toBe(false); // under water
    expect(isBlocked(map, 0, 0)).toBe(true); // at the waterline
    expect(isBlocked(map, 4, 0)).toBe(true);
    expect(isBlocked(map, 20, 0)).toBe(false); // above the hull
});

test("triangles wholly above or below the band are skipped", () => {
    const map = createObstacleMap(bounds, 2);
    addTriangle(map, [0, 10, 0], [10, 10, 0], [0, 10, 10], -1, 3);
    addTriangle(map, [0, -9, 0], [10, -9, 0], [0, -9, 10], -1, 3);
    expect(map.cells.some((cell) => cell === 1)).toBe(false);
});

test("a mesh is read through its world matrix, indexed or not", () => {
    const corners = [0, 0, 0, 4, 0, 0, 4, 0, 4, 0, 0, 4];
    const position = {
        count: 4,
        getX: (i: number) => corners[i * 3],
        getY: (i: number) => corners[i * 3 + 1],
        getZ: (i: number) => corners[i * 3 + 2],
    };
    // moved to x = 20, z = -30
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20, 0, -30, 1];
    const map = createObstacleMap(bounds, 1);
    addMesh(map, position, [0, 1, 2, 0, 2, 3], matrix, -1, 3);
    expect(isBlocked(map, 22, -28)).toBe(true);
    expect(isBlocked(map, 2, 2)).toBe(false);
    expect(isBlocked(map, 26, -28)).toBe(false);
});

test("the way out of an obstacle points at open water", () => {
    const map = createObstacleMap(bounds, 2);
    addTriangle(map, [-40, -10, 10], [40, -10, 10], [40, 60, 10], -1.5, 3);
    const south = obstacleNormal(map, 0, 9.5)!;
    expect(south[1]).toBeLessThan(-0.9);
    const north = obstacleNormal(map, 0, 12.5)!;
    expect(north[1]).toBeGreaterThan(0.9);
    expect(obstacleNormal(map, 0, -40)).toBeNull();
});
