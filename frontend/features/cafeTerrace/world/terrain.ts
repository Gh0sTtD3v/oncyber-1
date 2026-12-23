// Ground truth for the world: the geodata file's types, the terrain height
// (IGN elevation in town, rolling wooded hills beyond it), the Rhône, and the
// wall segments players collide with.

export type GeoBuilding = {
    /** Footprint ring, flat [x, z, x, z…], positive area in (x, z). */
    p: number[];
    holes?: number[][];
    /** One character per edge: "1" is a party wall (no windows). */
    w: string;
    /** Height above the base, metres. */
    h: number;
    /** Storeys. */
    l: number;
    /** Base altitude relative to the square. */
    b: number;
    k?: "arena" | "ruin" | "church" | "obelisk" | "rampart" | "civic";
    /** Plaster colour, when it is not left to chance. */
    c?: number[];
    n?: string;
};

export type Geo = {
    attribution: string;
    townRadius: number;
    riverHalfWidth: number;
    buildings: GeoBuilding[];
    /** [x, z, y, nx, nz]: lantern position and the wall normal it hangs from. */
    lamps: number[][];
    trees: number[][];
    seating: number[][][];
    forum: number[][];
    river: number[][];
    terrain: { n: number; half: number; step: number; heights: number[] };
};

export const WORLD_RADIUS = 1500;
/** Players stay inside this; the woods carry on to WORLD_RADIUS. */
export const WALK_RADIUS = 900;

export type Terrain = {
    height(x: number, z: number): number;
    riverDistance(x: number, z: number): number;
    riverLevel: number;
    townRadius: number;
    riverHalfWidth: number;
};

export function createTerrain(geo: Geo): Terrain {
    const { n, half, step, heights } = geo.terrain;
    const river = geo.river;

    function riverDistance(x: number, z: number) {
        let best = Infinity;
        for (let i = 0; i + 1 < river.length; i++) {
            const ax = river[i][0];
            const az = river[i][1];
            const dx = river[i + 1][0] - ax;
            const dz = river[i + 1][1] - az;
            const t = Math.max(
                0,
                Math.min(
                    1,
                    ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)
                )
            );
            const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
            if (d < best) best = d;
        }
        return best;
    }

    function dem(x: number, z: number) {
        const fx = Math.max(0, Math.min(n - 1.001, (x + half) / step));
        const fz = Math.max(0, Math.min(n - 1.001, (z + half) / step));
        const ix = Math.floor(fx);
        const iz = Math.floor(fz);
        const tx = fx - ix;
        const tz = fz - iz;
        const a = heights[iz * n + ix];
        const b = heights[iz * n + ix + 1];
        const c = heights[(iz + 1) * n + ix];
        const d = heights[(iz + 1) * n + ix + 1];
        return (
            (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz
        );
    }

    // The river's surface: the lowest stretch of the measured ground.
    let riverLevel = 0;
    for (let i = 0; i < heights.length; i++)
        riverLevel = Math.min(riverLevel, heights[i]);
    riverLevel += 0.6;

    const smooth = (a: number, b: number, v: number) => {
        const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
        return t * t * (3 - 2 * t);
    };

    function height(x: number, z: number) {
        const d = Math.hypot(x, z);
        let h = dem(x, z);
        if (d > geo.townRadius - 40) {
            // Beyond the town the real suburbs give way to wooded hills.
            const angle = Math.atan2(z, x);
            const hills =
                9 * Math.sin(x * 0.0061 + 1.3) * Math.cos(z * 0.0053 - 0.4) +
                5 * Math.sin(x * 0.013 - z * 0.011) +
                (26 +
                    14 * Math.sin(angle * 3 + 0.6) +
                    8 * Math.sin(angle * 7 - 1.1)) *
                    smooth(geo.townRadius + 60, 1250, d);
            h += hills * smooth(geo.townRadius - 40, geo.townRadius + 160, d);
        }
        const bank = riverDistance(x, z);
        if (bank < geo.riverHalfWidth + 70) {
            const bed = riverLevel - 2.5;
            h =
                bed +
                (h - bed) *
                    smooth(
                        geo.riverHalfWidth - 6,
                        geo.riverHalfWidth + 70,
                        bank
                    );
        }
        return h;
    }

    return {
        height,
        riverDistance,
        riverLevel,
        townRadius: geo.townRadius,
        riverHalfWidth: geo.riverHalfWidth,
    };
}

// ---- collision -------------------------------------------------------------

export type Collider = {
    /** Push a circle out of every wall it overlaps; mutates and returns `point`. */
    resolve(
        point: { x: number; z: number },
        radius: number
    ): { x: number; z: number };
    /** Distance along the ray to the first wall, or `far`. */
    raycast(x: number, z: number, dx: number, dz: number, far: number): number;
    add(ax: number, az: number, bx: number, bz: number): void;
};

/** Doorways in a house front: "building:edge" → metres along the edge each spans. */
export type Openings = Map<string, Array<[number, number]>>;

export function createCollider(geo: Geo, openings?: Openings): Collider {
    const CELL = 16;
    const cells = new Map<number, number[]>();
    const segments: number[] = [];
    const key = (gx: number, gz: number) => (gx + 512) * 1024 + (gz + 512);

    function add(ax: number, az: number, bx: number, bz: number) {
        const index = segments.length / 4;
        segments.push(ax, az, bx, bz);
        const x0 = Math.floor(Math.min(ax, bx) / CELL);
        const x1 = Math.floor(Math.max(ax, bx) / CELL);
        const z0 = Math.floor(Math.min(az, bz) / CELL);
        const z1 = Math.floor(Math.max(az, bz) / CELL);
        for (let gx = x0; gx <= x1; gx++)
            for (let gz = z0; gz <= z1; gz++) {
                const k = key(gx, gz);
                let list = cells.get(k);
                if (!list) cells.set(k, (list = []));
                list.push(index);
            }
    }

    geo.buildings.forEach((building, index) => {
        if (building.k === "ruin") return;
        for (const ring of [building.p, ...(building.holes || [])])
            for (let i = 0; i < ring.length; i += 2) {
                const j = (i + 2) % ring.length;
                // Party walls sit inside the block: nobody can reach them.
                if (ring === building.p && building.w[i / 2] === "1") continue;
                const doors =
                    ring === building.p && openings?.get(`${index}:${i / 2}`);
                if (!doors) {
                    add(ring[i], ring[i + 1], ring[j], ring[j + 1]);
                    continue;
                }
                // The wall between and either side of the doorways.
                const dx = ring[j] - ring[i];
                const dz = ring[j + 1] - ring[i + 1];
                const length = Math.hypot(dx, dz);
                const at = (u: number) => [
                    ring[i] + (dx * u) / length,
                    ring[i + 1] + (dz * u) / length,
                ];
                let from = 0;
                for (const [u0, u1] of [...doors].sort((a, b) => a[0] - b[0])) {
                    const [a, b] = [at(from), at(u0)];
                    if (u0 > from) add(a[0], a[1], b[0], b[1]);
                    from = u1;
                }
                const [a, b] = [at(from), at(length)];
                if (length > from) add(a[0], a[1], b[0], b[1]);
            }
    });

    function resolve(point: { x: number; z: number }, radius: number) {
        for (let pass = 0; pass < 3; pass++) {
            let moved = false;
            const gx0 = Math.floor((point.x - radius) / CELL);
            const gx1 = Math.floor((point.x + radius) / CELL);
            const gz0 = Math.floor((point.z - radius) / CELL);
            const gz1 = Math.floor((point.z + radius) / CELL);
            for (let gx = gx0; gx <= gx1; gx++)
                for (let gz = gz0; gz <= gz1; gz++) {
                    const list = cells.get(key(gx, gz));
                    if (!list) continue;
                    for (const index of list) {
                        const o = index * 4;
                        const ax = segments[o];
                        const az = segments[o + 1];
                        const dx = segments[o + 2] - ax;
                        const dz = segments[o + 3] - az;
                        const t = Math.max(
                            0,
                            Math.min(
                                1,
                                ((point.x - ax) * dx + (point.z - az) * dz) /
                                    (dx * dx + dz * dz || 1)
                            )
                        );
                        const px = point.x - ax - dx * t;
                        const pz = point.z - az - dz * t;
                        const distance = Math.hypot(px, pz);
                        if (distance >= radius || distance < 1e-6) continue;
                        const push = (radius - distance) / distance;
                        point.x += px * push;
                        point.z += pz * push;
                        moved = true;
                    }
                }
            if (!moved) break;
        }
        return point;
    }

    function raycast(
        x: number,
        z: number,
        dx: number,
        dz: number,
        far: number
    ) {
        let best = far;
        const steps = Math.ceil(far / CELL) + 1;
        const visited = new Set<number>();
        for (let s = 0; s <= steps; s++) {
            const gx = Math.floor((x + dx * Math.min(far, s * CELL)) / CELL);
            const gz = Math.floor((z + dz * Math.min(far, s * CELL)) / CELL);
            for (let ox = -1; ox <= 1; ox++)
                for (let oz = -1; oz <= 1; oz++) {
                    const k = key(gx + ox, gz + oz);
                    if (visited.has(k)) continue;
                    visited.add(k);
                    const list = cells.get(k);
                    if (!list) continue;
                    for (const index of list) {
                        const o = index * 4;
                        const ex = segments[o + 2] - segments[o];
                        const ez = segments[o + 3] - segments[o + 1];
                        const det = dx * ez - dz * ex;
                        if (Math.abs(det) < 1e-9) continue;
                        const wx = segments[o] - x;
                        const wz = segments[o + 1] - z;
                        const t = (wx * ez - wz * ex) / det;
                        const u = (wx * dz - wz * dx) / det;
                        if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
                    }
                }
        }
        return best;
    }

    return { resolve, raycast, add };
}
