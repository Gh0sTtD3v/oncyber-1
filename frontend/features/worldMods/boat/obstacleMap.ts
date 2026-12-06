/**
 * What a boat cannot sail through, as a grid over the water: a cell is
 * blocked when any solid triangle crosses the band of heights the hull
 * occupies. Built once from the world's meshes, then read every frame.
 */
export type ObstacleMap = {
    cell: number;
    minX: number;
    minZ: number;
    columns: number;
    rows: number;
    cells: Uint8Array;
};

export type Bounds2 = {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
};

/** Anything with three's BufferAttribute readers. */
export type PositionReader = {
    count: number;
    getX(index: number): number;
    getY(index: number): number;
    getZ(index: number): number;
};

export function createObstacleMap(bounds: Bounds2, cell: number): ObstacleMap {
    const columns = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cell));
    const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / cell));
    return {
        cell,
        minX: bounds.minX,
        minZ: bounds.minZ,
        columns,
        rows,
        cells: new Uint8Array(columns * rows),
    };
}

const column = (map: ObstacleMap, x: number) =>
    Math.floor((x - map.minX) / map.cell);
const row = (map: ObstacleMap, z: number) =>
    Math.floor((z - map.minZ) / map.cell);

function mark(map: ObstacleMap, x: number, z: number) {
    const c = column(map, x);
    const r = row(map, z);
    if (c < 0 || r < 0 || c >= map.columns || r >= map.rows) return;
    map.cells[r * map.columns + c] = 1;
}

/** Whether a point on the water is inside something solid. */
export function isBlocked(map: ObstacleMap, x: number, z: number): boolean {
    const c = column(map, x);
    const r = row(map, z);
    if (c < 0 || r < 0 || c >= map.columns || r >= map.rows) return false;
    return map.cells[r * map.columns + c] === 1;
}

type Point = [number, number, number];

/** Keeps the part of a polygon on one side of a horizontal plane. */
function clipY(polygon: Point[], y: number, keepAbove: boolean): Point[] {
    const out: Point[] = [];
    for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        const aIn = keepAbove ? a[1] >= y : a[1] <= y;
        const bIn = keepAbove ? b[1] >= y : b[1] <= y;
        if (aIn) out.push(a);
        if (aIn !== bIn) {
            const t = (y - a[1]) / (b[1] - a[1]);
            out.push([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]);
        }
    }
    return out;
}

/**
 * Blocks the cells under the part of a triangle between two heights. Walls
 * (no area seen from above) block the cells their edges cross.
 */
export function addTriangle(
    map: ObstacleMap,
    a: Point,
    b: Point,
    c: Point,
    yMin: number,
    yMax: number
) {
    if (
        (a[1] < yMin && b[1] < yMin && c[1] < yMin) ||
        (a[1] > yMax && b[1] > yMax && c[1] > yMax)
    )
        return;
    const polygon = clipY(clipY([a, b, c], yMin, true), yMax, false);
    if (polygon.length < 2) return;
    // edges, sampled twice per cell
    const step = map.cell / 2;
    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i];
        const q = polygon[(i + 1) % polygon.length];
        const length = Math.hypot(q[0] - p[0], q[2] - p[2]);
        const samples = Math.max(1, Math.ceil(length / step));
        for (let s = 0; s <= samples; s++) {
            const t = s / samples;
            mark(map, p[0] + (q[0] - p[0]) * t, p[2] + (q[2] - p[2]) * t);
        }
    }
    if (polygon.length < 3) return;
    // inside, by cell centre
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of polygon) {
        minX = Math.min(minX, p[0]);
        maxX = Math.max(maxX, p[0]);
        minZ = Math.min(minZ, p[2]);
        maxZ = Math.max(maxZ, p[2]);
    }
    const c0 = Math.max(0, column(map, minX));
    const c1 = Math.min(map.columns - 1, column(map, maxX));
    const r0 = Math.max(0, row(map, minZ));
    const r1 = Math.min(map.rows - 1, row(map, maxZ));
    for (let r = r0; r <= r1; r++) {
        const z = map.minZ + (r + 0.5) * map.cell;
        for (let col = c0; col <= c1; col++) {
            const x = map.minX + (col + 0.5) * map.cell;
            let sign = 0;
            let inside = true;
            for (let i = 0; i < polygon.length && inside; i++) {
                const p = polygon[i];
                const q = polygon[(i + 1) % polygon.length];
                const cross =
                    (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
                if (cross === 0) continue;
                if (sign === 0) sign = Math.sign(cross);
                else if (Math.sign(cross) !== sign) inside = false;
            }
            if (inside && sign !== 0) map.cells[r * map.columns + col] = 1;
        }
    }
}

/**
 * Blocks the cells under a mesh's triangles. `matrix` is the mesh's world
 * matrix (16 numbers, column-major, as three stores it).
 */
export function addMesh(
    map: ObstacleMap,
    position: PositionReader,
    index: ArrayLike<number> | null,
    matrix: ArrayLike<number>,
    yMin: number,
    yMax: number
) {
    const m = matrix;
    const world = (i: number): Point => {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        return [
            m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14],
        ];
    };
    const count = index ? index.length : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
        addTriangle(
            map,
            world(index ? index[i] : i),
            world(index ? index[i + 1] : i + 1),
            world(index ? index[i + 2] : i + 2),
            yMin,
            yMax
        );
    }
}

/**
 * The way out of an obstacle at a point: a unit vector on the ground plane
 * pointing from the blocked cells around it toward open water. Null when
 * nothing nearby is blocked (or everything is).
 */
export function obstacleNormal(
    map: ObstacleMap,
    x: number,
    z: number,
    reach = 3
): [number, number] | null {
    const c = column(map, x);
    const r = row(map, z);
    let nx = 0;
    let nz = 0;
    for (let dr = -reach; dr <= reach; dr++) {
        for (let dc = -reach; dc <= reach; dc++) {
            const cc = c + dc;
            const rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= map.columns || rr >= map.rows)
                continue;
            if (map.cells[rr * map.columns + cc] !== 1) continue;
            // push away from each blocked cell, nearer ones harder
            const dx = x - (map.minX + (cc + 0.5) * map.cell);
            const dz = z - (map.minZ + (rr + 0.5) * map.cell);
            const distance = Math.hypot(dx, dz) || map.cell * 0.01;
            const weight = 1 / (distance * distance);
            nx += (dx / distance) * weight;
            nz += (dz / distance) * weight;
        }
    }
    const length = Math.hypot(nx, nz);
    if (length < 1e-9) return null;
    return [nx / length, nz / length];
}
