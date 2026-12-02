// The old town: every real footprint extruded to its height and drawn by one
// material. Windows, shutters, doors, lit rooms, arena arches and roof tiles
// are painted in the fragment shader from a wall-space coordinate, so the
// whole town costs a few draw calls and no window geometry at all.
import * as THREE from "three/webgpu";
import {
    abs,
    attribute,
    cameraPosition,
    exp,
    float as f32,
    floor,
    Fn,
    fract,
    max,
    min,
    mix,
    normalWorld,
    positionWorld,
    smoothstep,
    sqrt,
    step,
    uv,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import {
    surfacePlane,
    applyPaint,
    hash11,
    hash21,
    paintMaterial,
    strokeField,
    type Paint,
} from "./paint";
import type { Collider, Geo, GeoBuilding } from "./terrain";

type Node = any;

const KIND = {
    house: 0,
    blank: 1,
    roof: 2,
    arena: 3,
    church: 4,
    stone: 5,
    cafe: 6,
};
const CHUNK = 200;

// Provençal stucco: creams, ochres, a few pinks and greys.
const TINTS = [
    [0.86, 0.78, 0.6],
    [0.9, 0.82, 0.66],
    [0.82, 0.7, 0.52],
    [0.88, 0.74, 0.6],
    [0.78, 0.74, 0.68],
    [0.92, 0.86, 0.72],
    [0.84, 0.66, 0.5],
    [0.74, 0.72, 0.62],
];
const STONE = [0.8, 0.74, 0.62];

const rand = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
};

function contains(ring: number[], x: number, z: number) {
    let hit = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i];
        const zi = ring[i + 1];
        const xj = ring[j];
        const zj = ring[j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
            hit = !hit;
    }
    return hit;
}

/** The café's two houses on the east side of the square (see terrace.ts). */
export const CAFE_PROBES = [
    [17, 8],
    [17, 20],
];

function towers(geo: Geo): GeoBuilding[] {
    const extra: GeoBuilding[] = [];
    const square = (
        cx: number,
        cz: number,
        half: number,
        h: number,
        base: number
    ): GeoBuilding => ({
        p: [
            cx - half,
            cz - half,
            cx + half,
            cz - half,
            cx + half,
            cz + half,
            cx - half,
            cz + half,
        ],
        w: "0000",
        h,
        l: 1,
        b: base,
        k: "rampart",
    });
    for (const b of geo.buildings) {
        if (!b.n) continue;
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < b.p.length; i += 2) {
            cx += b.p[i];
            cz += b.p[i + 1];
        }
        cx /= b.p.length / 2;
        cz /= b.p.length / 2;
        // Bell towers and belfries read as silhouettes against the stars.
        if (/Sainte-Anne/.test(b.n)) {
            extra.push(
                square(cx, cz, 2.6, 27, b.b),
                square(cx, cz, 1.5, 33, b.b)
            );
        } else if (/Cathédrale Saint-Trophime/.test(b.n)) {
            extra.push(square(cx, cz, 4.2, 40, b.b));
        } else if (/Hôtel de ville/i.test(b.n)) {
            extra.push(
                square(cx, cz, 2.8, 30, b.b),
                square(cx, cz, 1.6, 36, b.b)
            );
        } else if (
            /Frères Prêcheurs|Saint-Julien|Saint-Césaire|Saint-Blaise/.test(b.n)
        ) {
            extra.push(square(cx, cz, 2.4, 24, b.b));
        }
    }
    return extra;
}

/** `doors`: doorways to leave open, keyed "building:edge" (see cafes.ts). */
export function createTown(
    geo: Geo,
    paint: Paint,
    /** For stringing washing lines across narrow streets. */
    collider: Collider | null,
    doors?: Map<
        string,
        Array<{ u0: number; u1: number; floor: number; height: number }>
    >
) {
    type Bucket = {
        position: number[];
        normal: number[];
        uv: number[];
        wall: number[];
        tint: number[];
        index: number[];
    };
    const buckets = new Map<string, Bucket>();
    const bucketFor = (x: number, z: number) => {
        const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
        let bucket = buckets.get(key);
        if (!bucket)
            buckets.set(
                key,
                (bucket = {
                    position: [],
                    normal: [],
                    uv: [],
                    wall: [],
                    tint: [],
                    index: [],
                })
            );
        return bucket;
    };

    type Placed = {
        x: number;
        y: number;
        z: number;
        turn: number;
        tint: number[];
        height?: number;
        /** Stretch along the local z axis (out of the wall). */
        reach?: number;
        /** Which variant of the geometry. */
        geometry?: number;
    };
    const chimneys: Placed[] = [];
    /** Benches under the square's plane trees, which are also seats. */
    const benches: Placed[] = [];
    const dressings = new Map<
        string,
        {
            x: number;
            z: number;
            shutters: Placed[];
            balconies: Placed[];
            boxes: Placed[];
            signs: Placed[];
            pots: Placed[];
            laundry: Placed[];
        }
    >();
    const dressingFor = (x: number, z: number) => {
        const gx = Math.floor(x / DRESSING_CELL);
        const gz = Math.floor(z / DRESSING_CELL);
        const key = `${gx},${gz}`;
        let cell = dressings.get(key);
        if (!cell)
            dressings.set(
                key,
                (cell = {
                    x: (gx + 0.5) * DRESSING_CELL,
                    z: (gz + 0.5) * DRESSING_CELL,
                    shutters: [],
                    balconies: [],
                    boxes: [],
                    signs: [],
                    pots: [],
                    laundry: [],
                })
            );
        return cell;
    };

    const all = geo.buildings.concat(towers(geo));
    all.forEach((b, id) => {
        let cx = 0;
        let cz = 0;
        for (let i = 0; i < b.p.length; i += 2) {
            cx += b.p[i];
            cz += b.p[i + 1];
        }
        cx /= b.p.length / 2;
        cz /= b.p.length / 2;
        const bucket = bucketFor(cx, cz);
        const seed = rand(id + 1) * 0.999;
        const isCafe = CAFE_PROBES.some(([x, z]) => contains(b.p, x, z));
        const stone =
            b.k === "arena" ||
            b.k === "church" ||
            b.k === "rampart" ||
            b.k === "obelisk" ||
            b.k === "ruin" ||
            b.k === "civic";
        const tint =
            b.c ||
            (stone
                ? STONE
                : TINTS[Math.floor(rand(id * 3 + 7) * TINTS.length)]);
        const levels = b.k === "arena" ? 2 : b.k === "church" ? 1 : b.l;
        const cornice = b.k ? 0.6 : 0.9;
        const floorH = Math.max(2.4, (b.h - cornice) / levels);
        const wallKind =
            b.k === "arena"
                ? KIND.arena
                : b.k === "church"
                ? KIND.church
                : stone && b.k !== "civic"
                ? KIND.stone
                : isCafe
                ? KIND.cafe
                : KIND.house;
        const bottom = b.b - 2.5;
        const top = b.b + b.h;

        const pushWall = (
            ring: number[],
            outward: number,
            party: string | null
        ) => {
            for (let i = 0; i < ring.length; i += 2) {
                const j = (i + 2) % ring.length;
                const ax = ring[i];
                const az = ring[i + 1];
                const dx = ring[j] - ax;
                const dz = ring[j + 1] - az;
                const length = Math.hypot(dx, dz);
                if (length < 0.05) continue;
                const nx = (dz / length) * outward;
                const nz = (-dx / length) * outward;
                const kind =
                    party && party[i / 2] === "1" ? KIND.blank : wallKind;
                // Outer rings run a→c; holes run the other way so their walls face the courtyard.
                const [x0, z0, x1, z1] =
                    outward > 0
                        ? [ax, az, ring[j], ring[j + 1]]
                        : [ring[j], ring[j + 1], ax, az];
                /** One rectangle of this wall: u along it in metres, v up from the house's base. */
                const piece = (
                    u0: number,
                    u1: number,
                    v0: number,
                    v1: number
                ) => {
                    if (u1 - u0 < 0.01 || v1 - v0 < 0.01) return;
                    const base = bucket.position.length / 3;
                    const px = (u: number) => x0 + ((x1 - x0) * u) / length;
                    const pz = (u: number) => z0 + ((z1 - z0) * u) / length;
                    bucket.position.push(
                        px(u0),
                        b.b + v0,
                        pz(u0),
                        px(u1),
                        b.b + v0,
                        pz(u1),
                        px(u1),
                        b.b + v1,
                        pz(u1),
                        px(u0),
                        b.b + v1,
                        pz(u0)
                    );
                    for (let v = 0; v < 4; v++) {
                        bucket.normal.push(nx, 0, nz);
                        bucket.wall.push(
                            length,
                            floorH,
                            seed,
                            kind + levels * 16
                        );
                        bucket.tint.push(tint[0], tint[1], tint[2]);
                    }
                    bucket.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
                    bucket.index.push(
                        base,
                        base + 2,
                        base + 1,
                        base,
                        base + 3,
                        base + 2
                    );
                };
                const openings = party
                    ? doors?.get(`${id}:${i / 2}`)
                    : undefined;
                if (!openings) {
                    piece(0, length, bottom - b.b, b.h);
                    continue;
                }
                // Doorways: wall between and either side, below each sill and above each lintel.
                let from = 0;
                for (const door of [...openings].sort((a, b) => a.u0 - b.u0)) {
                    piece(from, door.u0, bottom - b.b, b.h);
                    piece(door.u0, door.u1, bottom - b.b, door.floor - b.b);
                    piece(
                        door.u0,
                        door.u1,
                        door.floor - b.b + door.height,
                        b.h
                    );
                    from = door.u1;
                }
                piece(from, length, bottom - b.b, b.h);
            }
        };
        pushWall(b.p, 1, b.w);
        for (const hole of b.holes || []) pushWall(hole, -1, null);

        if (b.k === "ruin") return;
        const blankKind = KIND.blank + levels * 16;
        /** A quad a→b→c→d, wound so that it faces `facing`. */
        const pushQuad = (
            q: number[][],
            facing: number[],
            kind: number,
            uvs: number[]
        ) => {
            const [a, bb, , d] = q;
            const ux = bb[0] - a[0];
            const uy = bb[1] - a[1];
            const uz = bb[2] - a[2];
            const vx = d[0] - a[0];
            const vy = d[1] - a[1];
            const vz = d[2] - a[2];
            let nx = uy * vz - uz * vy;
            let ny = uz * vx - ux * vz;
            let nz = ux * vy - uy * vx;
            const length = Math.hypot(nx, ny, nz) || 1;
            nx /= length;
            ny /= length;
            nz /= length;
            const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
            const base = bucket.position.length / 3;
            q.forEach((p, i) => {
                bucket.position.push(p[0], p[1], p[2]);
                bucket.normal.push(
                    flip ? -nx : nx,
                    flip ? -ny : ny,
                    flip ? -nz : nz
                );
                bucket.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
                bucket.wall.push(1, floorH, seed, kind);
                bucket.tint.push(tint[0], tint[1], tint[2]);
            });
            if (flip)
                bucket.index.push(
                    base,
                    base + 2,
                    base + 1,
                    base,
                    base + 3,
                    base + 2
                );
            else
                bucket.index.push(
                    base,
                    base + 1,
                    base + 2,
                    base,
                    base + 2,
                    base + 3
                );
        };
        const pushCap = (ring: number[][], holes: number[][][], y: number) => {
            const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
            const inner = holes.map((hole) =>
                hole.map(([x, z]) => new THREE.Vector2(x, z)).reverse()
            );
            const faces = THREE.ShapeUtils.triangulateShape(contour, inner);
            const points = contour.concat(...inner);
            const base = bucket.position.length / 3;
            for (const point of points) {
                bucket.position.push(point.x, y, point.y);
                bucket.normal.push(0, 1, 0);
                bucket.uv.push(point.x, point.y);
                bucket.wall.push(1, 1, seed, KIND.roof);
                bucket.tint.push(tint[0], tint[1], tint[2]);
            }
            for (const [f0, f1, f2] of faces) {
                const pa = points[f0];
                const pc = points[f1];
                const pd = points[f2];
                // Face up: in (x, z) that is negative signed area.
                const signed =
                    (pc.x - pa.x) * (pd.y - pa.y) -
                    (pd.x - pa.x) * (pc.y - pa.y);
                if (signed > 0)
                    bucket.index.push(base + f0, base + f2, base + f1);
                else bucket.index.push(base + f0, base + f1, base + f2);
            }
        };

        const ring: number[][] = [];
        for (let i = 0; i < b.p.length; i += 2) ring.push([b.p[i], b.p[i + 1]]);
        const holeRings = (b.holes || []).map((hole) => {
            const points: number[][] = [];
            for (let i = 0; i < hole.length; i += 2)
                points.push([hole[i], hole[i + 1]]);
            return points;
        });
        const exposed = ring.map((_, i) => b.w[i] !== "1");
        const footprint = ringArea(ring);
        // Courtyard blocks, towers and sheds keep a flat top; houses get a pitch.
        const pitched =
            !holeRings.length &&
            !b.k &&
            footprint > 22 &&
            exposed.some(Boolean);
        if (!pitched) {
            pushCap(ring, holeRings, top);
            return;
        }

        // ---- a tiled roof: eaves overhang the street, slopes rise from every
        // street-facing wall, and party walls carry the ridge to the neighbour ----
        const EAVE = 0.45;
        const eave = offsetRing(
            ring,
            exposed.map((open) => (open ? EAVE : 0))
        );
        // Try a generous inset first; thin or crooked plots take a smaller one.
        let crown: number[][] | null = null;
        let inset = clamp(0.3 * Math.sqrt(footprint), 0.9, 2.9);
        for (let attempt = 0; attempt < 3; attempt++) {
            const candidate = offsetRing(
                ring,
                exposed.map((open) => (open ? -inset : 0))
            );
            if (validInset(ring, candidate, footprint)) {
                crown = candidate;
                break;
            }
            inset *= 0.5;
        }
        if (!crown) {
            pushCap(ring, [], top);
            return;
        }
        const rise = inset * (0.62 + rand(id * 5 + 3) * 0.3);
        const DROP = 0.3;
        for (let i = 0; i < ring.length; i++) {
            const j = (i + 1) % ring.length;
            const dx = ring[j][0] - ring[i][0];
            const dz = ring[j][1] - ring[i][1];
            const length = Math.hypot(dx, dz);
            if (length < 0.05) continue;
            const nx = dz / length;
            const nz = -dx / length;
            if (exposed[i]) {
                // Soffit under the overhang, then the eave's edge.
                pushQuad(
                    [
                        [ring[i][0], top - DROP, ring[i][1]],
                        [ring[j][0], top - DROP, ring[j][1]],
                        [eave[j][0], top - DROP, eave[j][1]],
                        [eave[i][0], top - DROP, eave[i][1]],
                    ],
                    [0, -1, 0],
                    blankKind,
                    [
                        0,
                        b.h - DROP,
                        length,
                        b.h - DROP,
                        length,
                        b.h - DROP,
                        0,
                        b.h - DROP,
                    ]
                );
                pushQuad(
                    [
                        [eave[i][0], top - DROP, eave[i][1]],
                        [eave[j][0], top - DROP, eave[j][1]],
                        [eave[j][0], top, eave[j][1]],
                        [eave[i][0], top, eave[i][1]],
                    ],
                    [nx, 0, nz],
                    blankKind,
                    [0, b.h - DROP, length, b.h - DROP, length, b.h, 0, b.h]
                );
            }
            const run = Math.hypot(
                (crown[i][0] + crown[j][0] - eave[i][0] - eave[j][0]) / 2,
                (crown[i][1] + crown[j][1] - eave[i][1] - eave[j][1]) / 2
            );
            const gable = run < 0.08;
            const slope = Math.hypot(run, rise);
            pushQuad(
                [
                    [eave[i][0], top, eave[i][1]],
                    [eave[j][0], top, eave[j][1]],
                    [crown[j][0], top + rise, crown[j][1]],
                    [crown[i][0], top + rise, crown[i][1]],
                ],
                gable ? [nx, 0, nz] : [nx * 0.3, 1, nz * 0.3],
                gable ? blankKind : KIND.roof,
                gable
                    ? [0, b.h, length, b.h, length, b.h + rise, 0, b.h + rise]
                    : [0, 0, length, 0, length, slope, 0, slope]
            );
        }
        pushCap(crown, [], top + rise);

        // Chimneys ride the roof's crown.
        const count = footprint > 90 ? 2 : rand(id * 11 + 5) < 0.75 ? 1 : 0;
        const ccx = crown.reduce((sum, p) => sum + p[0], 0) / crown.length;
        const ccz = crown.reduce((sum, p) => sum + p[1], 0) / crown.length;
        for (let c = 0; c < count; c++) {
            const corner =
                crown[Math.floor(rand(id * 13 + c * 7) * crown.length)];
            const k = 0.35 + rand(id * 17 + c) * 0.3;
            chimneys.push({
                x: corner[0] + (ccx - corner[0]) * k,
                y: top + rise - 0.25,
                z: corner[1] + (ccz - corner[1]) * k,
                turn: Math.atan2(
                    ring[1][0] - ring[0][0],
                    ring[1][1] - ring[0][1]
                ),
                height: 1.1 + rand(id * 19 + c) * 0.9,
                tint,
            });
        }

        // ---- what hangs on the walls: shutters, sills, the odd balcony ----
        if ((wallKind !== KIND.house && wallKind !== KIND.cafe) || levels < 2)
            return;
        const leafTint =
            Math.fround(seed) * 7 - Math.floor(Math.fround(seed) * 7) >= 0.62
                ? SHUTTER_BLUE
                : SHUTTER_GREEN;
        for (let i = 0; i < ring.length; i++) {
            if (!exposed[i]) continue;
            const j = (i + 1) % ring.length;
            const dx = ring[j][0] - ring[i][0];
            const dz = ring[j][1] - ring[i][1];
            const length = Math.hypot(dx, dz);
            if (length < 1.9) continue;
            const bays = Math.max(1, Math.floor(length / 2.7 + 0.5));
            const width = length / bays;
            const turn = Math.atan2(dz / length, -dx / length); // local +z out of the wall
            for (let bay = 0; bay < bays; bay++)
                for (let storey = 1; storey < levels; storey++) {
                    const along = (bay + 0.5) * width;
                    const x = ring[i][0] + (dx / length) * along;
                    const z = ring[i][1] + (dz / length) * along;
                    const y = b.b + storey * floorH + 1.675;
                    const dressing = dressingFor(x, z);
                    dressing.shutters.push({ x, y, z, turn, tint: leafTint });
                    const pick = rand(id * 23 + i * 5 + bay * 3 + storey);
                    if (storey <= 2 && pick < 0.2)
                        dressing.balconies.push({
                            x,
                            y,
                            z,
                            turn,
                            tint: [1, 1, 1],
                        });
                    // Geraniums in a box under some of the windows.
                    else if (storey <= 2 && pick > 0.74)
                        dressing.boxes.push({
                            x,
                            y: y - 0.9,
                            z,
                            turn,
                            tint:
                                Math.floor(pick * 1000) % 2
                                    ? [0.95, 0.42, 0.6]
                                    : [0.9, 0.12, 0.1],
                        });
                    // Washing strung across to the house opposite.
                    if (
                        collider &&
                        storey === 2 &&
                        levels >= 3 &&
                        rand(id * 29 + i * 7 + bay) < 0.09
                    ) {
                        const nx = Math.sin(turn);
                        const nz = Math.cos(turn);
                        const across = collider.raycast(
                            x + nx * 0.05,
                            z + nz * 0.05,
                            nx,
                            nz,
                            8
                        );
                        if (across > 2.6 && across < 7.6)
                            dressing.laundry.push({
                                x,
                                y: y + 0.55,
                                z,
                                turn,
                                tint: [1, 1, 1],
                                reach: across + 0.05,
                                geometry: Math.floor(
                                    rand(id * 31 + bay) * LAUNDRY_KINDS
                                ),
                            });
                    }
                }
            // Street level: shop signs over some doors, pots between bays.
            for (let bay = 0; bay < bays; bay++) {
                const pick = rand(id * 37 + i * 11 + bay * 5);
                const along = (bay + 0.5) * width;
                const x = ring[i][0] + (dx / length) * along;
                const z = ring[i][1] + (dz / length) * along;
                if (pick < 0.07 && wallKind === KIND.house)
                    dressingFor(x, z).signs.push({
                        x,
                        y: b.b + Math.min(3.15, floorH + 0.3),
                        z,
                        turn,
                        tint: SIGN_COLOURS[
                            Math.floor(pick * 1000) % SIGN_COLOURS.length
                        ],
                    });
                if (bay > 0 && pick > 0.9) {
                    const edge = bay * width;
                    const px =
                        ring[i][0] +
                        (dx / length) * edge +
                        Math.sin(turn) * 0.3;
                    const pz =
                        ring[i][1] +
                        (dz / length) * edge +
                        Math.cos(turn) * 0.3;
                    dressingFor(px, pz).pots.push({
                        x: px,
                        y: b.b,
                        z: pz,
                        turn,
                        tint:
                            Math.floor(pick * 1000) % 2
                                ? [0.96, 0.5, 0.62]
                                : [0.1, 0.32, 0.16],
                    });
                }
            }
        }
    });

    for (const [index, [x, z]] of geo.trees.entries()) {
        if (Math.hypot(x, z) > 80 || rand(index * 41 + 3) < 0.45) continue;
        const angle = rand(index * 43 + 1) * Math.PI * 2;
        const bx = x + Math.cos(angle) * 1.8;
        const bz = z + Math.sin(angle) * 1.8;
        // Keep clear of the walls.
        if (collider) {
            const probe = { x: bx, z: bz };
            collider.resolve(probe, 1.1);
            if (Math.hypot(probe.x - bx, probe.z - bz) > 0.01) continue;
        }
        benches.push({
            x: bx,
            y: 0, // set by placeBenches, once the world knows the ground
            z: bz,
            // Facing away from the trunk.
            turn: Math.atan2(Math.cos(angle), Math.sin(angle)),
            tint: [1, 1, 1],
        });
    }

    const material = createFacadeMaterial(paint);
    const group = new THREE.Group();
    group.name = "Town";
    let triangles = 0;
    for (const bucket of buckets.values()) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(bucket.position, 3)
        );
        geometry.setAttribute(
            "normal",
            new THREE.Float32BufferAttribute(bucket.normal, 3)
        );
        geometry.setAttribute(
            "uv",
            new THREE.Float32BufferAttribute(bucket.uv, 2)
        );
        geometry.setAttribute(
            "wall",
            new THREE.Float32BufferAttribute(bucket.wall, 4)
        );
        geometry.setAttribute(
            "tint",
            new THREE.Float32BufferAttribute(bucket.tint, 3)
        );
        geometry.setIndex(bucket.index);
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        triangles += bucket.index.length / 3;
    }
    // ---- instanced detail: chimneys everywhere, wall dressing near the camera ----
    const detail = createDetailMaterial(paint);
    const disposables: Array<{ dispose(): void }> = [detail];
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const place = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const instance = (
        geometry: THREE.BufferGeometry,
        items: Placed[],
        name: string
    ) => {
        const own = geometry.clone();
        const tints = new Float32Array(items.length * 3);
        items.forEach((item, i) => tints.set(item.tint, i * 3));
        own.setAttribute("tintI", new THREE.InstancedBufferAttribute(tints, 3));
        const mesh = new THREE.InstancedMesh(own, detail, items.length);
        items.forEach((item, i) => {
            quaternion.setFromAxisAngle(up, item.turn);
            place.set(item.x, item.y, item.z);
            scale.set(1, item.height || 1, item.reach || 1);
            matrix.compose(place, quaternion, scale);
            mesh.setMatrixAt(i, matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.name = name;
        disposables.push(own);
        triangles +=
            ((own.index
                ? own.index.count
                : own.getAttribute("position").count) /
                3) *
            items.length;
        return mesh;
    };
    const chimneyGeometry = buildChimney();
    const shutterGeometry = buildShutters();
    const balconyGeometry = buildBalcony();
    const boxGeometry = buildWindowBox();
    const potGeometry = buildPot();
    const signGeometry = buildSign();
    const laundryGeometries = Array.from({ length: LAUNDRY_KINDS }, (_, i) =>
        buildLaundry(i)
    );
    const benchGeometry = buildBench();
    disposables.push(
        chimneyGeometry,
        shutterGeometry,
        balconyGeometry,
        signGeometry,
        benchGeometry,
        boxGeometry,
        potGeometry,
        ...laundryGeometries
    );
    /** One instanced mesh per variant actually used. */
    const variants = (
        geometries: THREE.BufferGeometry[],
        items: Placed[],
        name: string
    ) =>
        geometries
            .map((geometry, kind) => {
                const own = items.filter(
                    (item) => (item.geometry || 0) === kind
                );
                return own.length ? instance(geometry, own, name) : null;
            })
            .filter(Boolean) as THREE.Object3D[];

    // Chimneys in cells, so those behind the camera are not drawn.
    const chimneyCells = new Map<string, Placed[]>();
    for (const chimney of chimneys) {
        const key = `${Math.floor(chimney.x / CHIMNEY_CELL)},${Math.floor(
            chimney.z / CHIMNEY_CELL
        )}`;
        if (!chimneyCells.has(key)) chimneyCells.set(key, []);
        chimneyCells.get(key).push(chimney);
    }
    for (const list of chimneyCells.values())
        group.add(instance(chimneyGeometry, list, "Chimneys"));

    const cells: Array<{ x: number; z: number; meshes: THREE.Object3D[] }> = [];
    const counted = {
        shutters: 0,
        balconies: 0,
        boxes: 0,
        signs: 0,
        pots: 0,
        laundry: 0,
    };
    for (const cell of dressings.values()) {
        const meshes: THREE.Object3D[] = [];
        if (cell.shutters.length)
            meshes.push(instance(shutterGeometry, cell.shutters, "Shutters"));
        if (cell.balconies.length)
            meshes.push(instance(balconyGeometry, cell.balconies, "Balconies"));
        if (cell.signs.length)
            meshes.push(instance(signGeometry, cell.signs, "Signs"));
        meshes.push(
            ...variants([boxGeometry], cell.boxes, "WindowBoxes"),
            ...variants([potGeometry], cell.pots, "Pots"),
            ...variants(laundryGeometries, cell.laundry, "Laundry")
        );
        meshes.forEach((mesh) => group.add(mesh));
        cells.push({ x: cell.x, z: cell.z, meshes });
        for (const key of Object.keys(counted))
            counted[key] += cell[key].length;
    }

    return {
        group,
        triangles,
        counts: {
            chimneys: chimneys.length,
            benches: benches.length,
            ...counted,
        },
        benches,
        /** Once the world knows the ground: stand the benches on it. */
        placeBenches(ground: (x: number, z: number) => number) {
            for (const bench of benches) bench.y = ground(bench.x, bench.z);
            if (benches.length)
                group.add(instance(benchGeometry, benches, "Benches"));
        },
        /** Wall dressing is drawn only around the camera; the painted façade carries the rest. */
        update(camera: THREE.Camera, all = false) {
            for (const cell of cells) {
                const near =
                    all ||
                    Math.hypot(
                        camera.position.x - cell.x,
                        camera.position.z - cell.z
                    ) < DRESSING_RANGE;
                for (const mesh of cell.meshes) mesh.visible = near;
            }
        },
        dispose() {
            group.children.forEach((child) => {
                if (!(child as THREE.InstancedMesh).isInstancedMesh)
                    (child as THREE.Mesh).geometry.dispose();
            });
            disposables.forEach((item) => item.dispose());
            material.dispose();
        },
    };
}

// ---- helpers for roofs --------------------------------------------------------

const clamp = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));

function ringArea(ring: number[][]) {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        sum += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
    }
    return sum / 2;
}

/** Move every edge of a ring outwards by its own distance (negative: inwards). */
function offsetRing(ring: number[][], distance: number[]) {
    const n = ring.length;
    const out: number[][] = [];
    for (let i = 0; i < n; i++) {
        const h = (i + n - 1) % n;
        const j = (i + 1) % n;
        const p = ring[i];
        // Edge h runs into this vertex, edge i leaves it.
        let e1x = p[0] - ring[h][0];
        let e1z = p[1] - ring[h][1];
        let e2x = ring[j][0] - p[0];
        let e2z = ring[j][1] - p[1];
        const l1 = Math.hypot(e1x, e1z) || 1;
        const l2 = Math.hypot(e2x, e2z) || 1;
        e1x /= l1;
        e1z /= l1;
        e2x /= l2;
        e2z /= l2;
        const d1 = distance[h];
        const d2 = distance[i];
        const q1x = p[0] + e1z * d1;
        const q1z = p[1] - e1x * d1;
        const q2x = p[0] + e2z * d2;
        const q2z = p[1] - e2x * d2;
        const cross = e1x * e2z - e1z * e2x;
        let x: number;
        let z: number;
        if (Math.abs(cross) < 0.06) {
            x = (q1x + q2x) / 2;
            z = (q1z + q2z) / 2;
        } else {
            const t = ((q2x - q1x) * e2z - (q2z - q1z) * e2x) / cross;
            x = q1x + e1x * t;
            z = q1z + e1z * t;
        }
        // Sharp corners would shoot off: keep the mitre short.
        const reach = Math.hypot(x - p[0], z - p[1]);
        const limit = 2.5 * Math.max(Math.abs(d1), Math.abs(d2)) + 0.01;
        if (reach > limit) {
            x = p[0] + ((x - p[0]) * limit) / reach;
            z = p[1] + ((z - p[1]) * limit) / reach;
        }
        out.push([x, z]);
    }
    return out;
}

/** An inset is usable when it is still a sane ring wound like the footprint. */
function validInset(ring: number[][], inner: number[][], footprint: number) {
    const area = ringArea(inner);
    if (!(area > footprint * 0.1)) return false;
    for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        const ax = ring[j][0] - ring[i][0];
        const az = ring[j][1] - ring[i][1];
        const bx = inner[j][0] - inner[i][0];
        const bz = inner[j][1] - inner[i][1];
        // An edge that flipped direction has crossed its neighbours.
        if (ax * bx + az * bz < -1e-6) return false;
    }
    return true;
}

// ---- instanced detail ----------------------------------------------------------

const DRESSING_CELL = 90;
const DRESSING_RANGE = 125;
const CHIMNEY_CELL = 320;
const LAUNDRY_KINDS = 3;
const SIGN_COLOURS = [
    [0.86, 0.22, 0.12],
    [0.16, 0.42, 0.3],
    [0.2, 0.34, 0.72],
    [0.92, 0.66, 0.16],
];
const SHUTTER_GREEN = [0.2, 0.46, 0.3];
const SHUTTER_BLUE = [0.3, 0.44, 0.56];

/** Boxes merged into one geometry; `part` 1 takes the instance's tint, 0 keeps its own colour. */
function boxes(
    list: Array<{
        size: number[];
        at: number[];
        turnY?: number;
        color: number[];
        part: number;
    }>
) {
    const position: number[] = [];
    const normal: number[] = [];
    const color: number[] = [];
    const part: number[] = [];
    const matrix = new THREE.Matrix4();
    const normalMatrix = new THREE.Matrix3();
    const v = new THREE.Vector3();
    for (const item of list) {
        const box = new THREE.BoxGeometry(
            item.size[0],
            item.size[1],
            item.size[2]
        ).toNonIndexed();
        matrix
            .makeRotationY(item.turnY || 0)
            .setPosition(item.at[0], item.at[1], item.at[2]);
        normalMatrix.getNormalMatrix(matrix);
        const p = box.getAttribute("position");
        const n = box.getAttribute("normal");
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(matrix);
            position.push(v.x, v.y, v.z);
            v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
            normal.push(v.x, v.y, v.z);
            color.push(item.color[0], item.color[1], item.color[2]);
            part.push(item.part);
        }
        box.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(position, 3)
    );
    geometry.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute(normal, 3)
    );
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
    geometry.setAttribute("part", new THREE.Float32BufferAttribute(part, 1));
    return geometry;
}

/** A stack one metre tall (instances stretch it), a cap and two pots. Takes the house's plaster. */
function buildChimney() {
    return boxes([
        {
            size: [0.62, 1, 0.9],
            at: [0, 0.5, 0],
            color: [0.95, 0.9, 0.86],
            part: 2,
        },
        {
            size: [0.76, 0.1, 1.04],
            at: [0, 1.0, 0],
            color: [0.7, 0.42, 0.28],
            part: 0,
        },
        {
            size: [0.2, 0.3, 0.2],
            at: [0, 1.18, -0.24],
            color: [0.72, 0.38, 0.24],
            part: 0,
        },
        {
            size: [0.2, 0.24, 0.2],
            at: [0, 1.15, 0.22],
            color: [0.72, 0.38, 0.24],
            part: 0,
        },
    ]);
}

/** One window's dressing, centred on the pane: two leaves swung ajar, a sill, a hood. Local +z is out. */
function buildShutters() {
    const AJAR = 0.34;
    const leaf = (side: number) => ({
        size: [0.46, 1.45, 0.04],
        at: [
            side * (0.5 + 0.23 * Math.cos(AJAR)),
            0,
            0.03 + 0.23 * Math.sin(AJAR),
        ],
        turnY: -side * AJAR,
        color: [1, 1, 1],
        part: 1,
    });
    const STONE_TRIM = [1.25, 1.2, 1.08];
    return boxes([
        leaf(-1),
        leaf(1),
        {
            size: [1.24, 0.08, 0.2],
            at: [0, -0.78, 0.09],
            color: STONE_TRIM,
            part: 2,
        },
        {
            size: [1.2, 0.12, 0.12],
            at: [0, 0.8, 0.05],
            color: STONE_TRIM,
            part: 2,
        },
    ]);
}

/** A small wrought-iron balcony under a window. */
function buildBalcony() {
    const IRON = [0.07, 0.16, 0.14];
    const list = [
        {
            size: [1.7, 0.09, 0.62],
            at: [0, -0.86, 0.31],
            color: [0.82, 0.78, 0.7],
            part: 0,
        },
        { size: [1.7, 0.05, 0.05], at: [0, 0.06, 0.6], color: IRON, part: 0 },
        {
            size: [0.05, 0.05, 0.6],
            at: [-0.83, 0.06, 0.3],
            color: IRON,
            part: 0,
        },
        {
            size: [0.05, 0.05, 0.6],
            at: [0.83, 0.06, 0.3],
            color: IRON,
            part: 0,
        },
    ];
    for (let i = 0; i <= 8; i++)
        list.push({
            size: [0.03, 0.9, 0.03],
            at: [-0.82 + i * 0.205, -0.38, 0.6],
            color: IRON,
            part: 0,
        });
    for (const x of [-0.83, 0.83])
        list.push({
            size: [0.03, 0.9, 0.03],
            at: [x, -0.38, 0.3],
            color: IRON,
            part: 0,
        });
    return boxes(list);
}

/** A window box of geraniums, hung under the sill. Local +z is out of the wall. */
function buildWindowBox() {
    const WOOD = [0.42, 0.24, 0.12];
    const LEAF = [0.12, 0.36, 0.14];
    // Blooms take the instance's colour (red or pink geraniums).
    const BLOOM = [1, 1, 1];
    const list = [
        { size: [1.1, 0.2, 0.24], at: [0, 0, 0.14], color: WOOD, part: 0 },
        { size: [1.0, 0.12, 0.2], at: [0, 0.14, 0.14], color: LEAF, part: 0 },
    ];
    for (let i = 0; i < 6; i++)
        list.push({
            size: [0.13, 0.11, 0.13],
            at: [
                -0.42 + i * 0.17,
                0.24 + (i % 2) * 0.04,
                0.12 + (i % 3) * 0.03,
            ],
            color: BLOOM,
            part: 3,
        });
    return boxes(list);
}

/** A terracotta pot by a door: a laurel (0) or an oleander in flower (1). */
function buildPot() {
    const CLAY = [0.72, 0.32, 0.16];
    const LEAF = [0.1, 0.32, 0.16];
    const list: Array<{
        size: number[];
        at: number[];
        turnY?: number;
        color: number[];
        part: number;
    }> = [
        { size: [0.42, 0.42, 0.42], at: [0, 0.21, 0], color: CLAY, part: 0 },
        { size: [0.46, 0.05, 0.46], at: [0, 0.43, 0], color: CLAY, part: 0 },
        {
            size: [0.6, 0.7, 0.6],
            at: [0, 0.85, 0],
            turnY: 0.4,
            color: LEAF,
            part: 0,
        },
        {
            size: [0.42, 0.42, 0.42],
            at: [0, 1.32, 0],
            turnY: 0.9,
            color: LEAF,
            part: 0,
        },
    ];
    // Flowers take the instance's colour: oleander pink, or leaf green for a laurel.
    for (const [x, y, z] of [
        [0.22, 1.05, 0.2],
        [-0.24, 0.9, 0.12],
        [0.1, 1.45, -0.18],
        [-0.12, 1.2, -0.25],
    ])
        list.push({
            size: [0.12, 0.12, 0.12],
            at: [x, y, z],
            color: [1, 1, 1],
            part: 3,
        });
    return boxes(list);
}

/** A painted shop sign on an iron bracket, standing out from the wall. */
function buildSign() {
    const IRON = [0.07, 0.16, 0.14];
    return boxes([
        { size: [0.05, 0.05, 0.95], at: [0, 0.32, 0.47], color: IRON, part: 0 },
        { size: [0.04, 0.5, 0.04], at: [0, 0.1, 0.06], color: IRON, part: 0 },
        {
            size: [0.06, 0.52, 0.7],
            at: [0, 0, 0.56],
            color: [1, 1, 1],
            part: 3,
        },
        {
            size: [0.07, 0.08, 0.74],
            at: [0, 0.29, 0.56],
            color: [0.9, 0.74, 0.32],
            part: 0,
        },
    ]);
}

/** A washing line one metre long (stretched to the street's width), pegged with cloths. */
function buildLaundry(kind: number) {
    const CLOTHS = [
        [0.94, 0.92, 0.84],
        [0.36, 0.5, 0.82],
        [0.86, 0.3, 0.2],
        [0.94, 0.8, 0.4],
        [0.7, 0.84, 0.92],
    ];
    const list = [
        {
            size: [0.015, 0.015, 1],
            at: [0, 0, 0.5],
            color: [0.2, 0.18, 0.16],
            part: 0,
        },
    ];
    const count = 3 + kind;
    for (let i = 0; i < count; i++) {
        const along = (i + 1) / (count + 1);
        const tall = 0.35 + ((i * 7 + kind * 3) % 4) * 0.08;
        list.push({
            size: [0.02, tall, 0.13],
            at: [0, -tall / 2 - 0.01, along],
            color: CLOTHS[(i + kind * 2) % CLOTHS.length],
            part: 3,
        });
    }
    return boxes(list);
}

/** A slatted wooden bench, its back to the tree. Local +z is the way a sitter faces. */
function buildBench() {
    const WOOD = [0.5, 0.3, 0.14];
    const IRON = [0.08, 0.14, 0.12];
    const list = [];
    for (let i = 0; i < 3; i++)
        list.push({
            size: [1.7, 0.035, 0.12],
            at: [0, 0.45, 0.14 - i * 0.14],
            color: WOOD,
            part: 0,
        });
    for (let i = 0; i < 2; i++)
        list.push({
            size: [1.7, 0.1, 0.035],
            at: [0, 0.62 + i * 0.16, -0.2],
            color: WOOD,
            part: 0,
        });
    for (const x of [-0.75, 0.75]) {
        list.push({
            size: [0.05, 0.45, 0.42],
            at: [x, 0.225, 0],
            color: IRON,
            part: 0,
        });
        list.push({
            size: [0.05, 0.5, 0.05],
            at: [x, 0.7, -0.2],
            color: IRON,
            part: 0,
        });
    }
    return boxes(list);
}

/** `part`: 0 keeps its own colour, 1 is a shutter leaf, 2 is the house's plaster, 3 takes the instance's colour. */
function createDetailMaterial(paint: Paint) {
    return paintMaterial(
        Fn(() => {
            const own = attribute("color", "vec3");
            const part = attribute("part", "float");
            const tint = attribute("tintI", "vec3");
            const at = surfacePlane(positionWorld, normalWorld).mul(0.45);
            const lamp = paint.warmth(positionWorld, normalWorld);
            const light = smoothstep(0.05, 0.75, lamp);
            const moon = paint.moonlit(normalWorld);
            const plain = paint.shade(own, lamp).mul(paint.relief(at));
            const leaf = paint
                .brush("shutter", at.mul(1.2))
                .mul(mix(f32(0.75), f32(1.3), light));
            const plaster = mix(
                mix(
                    paint.brush("wallNight", at),
                    paint.brush("wallViolet", at),
                    moon.mul(0.8)
                ).mul(tint.mul(1.25)),
                paint.brush("wallLit", at),
                light
            );
            // Part 3: flowers and painted signs, in the instance's own colour.
            // Like the figures, they keep some of it at night.
            const pigment = own.mul(tint);
            const coloured = mix(
                pigment.mul(vec3(0.34, 0.38, 0.6)),
                pigment.mul(vec3(1.1, 0.95, 0.66)),
                light
            ).mul(paint.relief(at));
            const color = mix(
                mix(
                    mix(plain, leaf, step(0.5, part)),
                    plaster,
                    step(1.5, part)
                ),
                coloured,
                step(2.5, part)
            );
            return paint.canvas(
                paint.haze(
                    color.mul(mix(moon.mul(0.4).add(0.78), f32(1.0), light))
                )
            );
        })()
    );
}

const between = (x: Node, lo: Node | number, hi: Node | number) =>
    step(lo as any, x).mul(step(x, hi as any));

function createFacadeMaterial(paint: Paint) {
    const facade = Fn(() => {
        const wall = attribute("wall", "vec4");
        const tint = attribute("tint", "vec3");
        const u = uv().x;
        const v = uv().y;
        const length = wall.x;
        const floorH = wall.y;
        const seed = wall.z;
        const levels = floor(wall.w.div(16.0));
        const kind = wall.w.sub(levels.mul(16.0));
        const is = (k: number) => between(kind, k - 0.5, k + 0.5);
        const isHouse = is(KIND.house);
        const isRoof = is(KIND.roof);
        const isArena = is(KIND.arena);
        const isChurch = is(KIND.church);
        const isCafe = is(KIND.cafe);
        const windowed = max(isHouse, isCafe).mul(step(1.9, length));

        // ---- bays and storeys, in metres ----
        const bayWidth = mix(f32(2.7), f32(3.7), isArena);
        const bays = max(1.0, floor(length.div(bayWidth).add(0.5)));
        const width = length.div(bays);
        const bu = u.div(width);
        const bay = floor(bu);
        const fx = fract(bu).sub(0.5).mul(width);
        const storey = floor(v.div(floorH));
        const fy = v.sub(storey.mul(floorH));
        const above = step(0.0, v);
        const upper = step(0.5, storey)
            .mul(step(storey, levels.sub(0.5)))
            .mul(above);
        const street = step(storey, 0.5).mul(above);
        const r = hash21(
            vec2(bay.add(seed.mul(57.0)), storey.add(seed.mul(131.0)))
        );
        const r2 = hash21(
            vec2(bay.add(seed.mul(91.0)), storey.mul(3.0).add(seed.mul(17.0)))
        );

        // ---- windows and shutters ----
        // Every bay has its window: the modelled shutters hang on each one.
        const present = f32(1.0);
        const tall = between(fy, 0.95, 2.4);
        const pane = between(abs(fx), -1.0, 0.5)
            .mul(tall)
            .mul(upper)
            .mul(windowed)
            .mul(present);
        const leaf = between(abs(fx), 0.5, 0.96)
            .mul(tall)
            .mul(upper)
            .mul(windowed)
            .mul(present);
        const closed = step(0.7, r);
        const lit = step(r, 0.27);
        const frame = between(abs(fx), -1.0, 0.62)
            .mul(between(fy, 0.83, 2.52))
            .mul(upper)
            .mul(windowed)
            .mul(present);
        // Mullions: one upright and two bars per window.
        const bars = max(
            step(abs(fx), 0.035),
            max(step(abs(fy.sub(1.45)), 0.03), step(abs(fy.sub(1.95)), 0.03))
        );
        const slats = step(0.5, fract(fy.mul(9.0)));

        // ---- street level: doors and the odd lit shop ----
        const shop = step(r, 0.16);
        const doorHalf = mix(f32(0.6), f32(1.05), shop);
        const door = between(abs(fx), -1.0, doorHalf)
            .mul(between(fy, 0.0, 2.45))
            .mul(street)
            .mul(windowed)
            .mul(step(r2, 0.72));

        // ---- arena arches and church lancets ----
        const archTop = sqrt(max(0.0, f32(1.25 * 1.25).sub(fx.mul(fx)))).add(
            floorH.mul(0.52)
        );
        const arch = step(abs(fx), 1.25)
            .mul(step(fy, archTop))
            .mul(above)
            .mul(isArena);
        const lancet = step(abs(fx), 0.42)
            .mul(between(v, floorH.mul(0.3), floorH.mul(0.72)))
            .mul(isChurch)
            .mul(step(3.2, length));

        // ---- the canvas's own brushwork, laid in wall space ----
        // The café is yellow with gaslight up past its balcony, then fades to
        // the pale blue of its upper floors.
        const cafeGround = isCafe.mul(step(v, 4.3)).mul(above);
        const wallAt = vec2(u, v)
            // The wall patches cover about 2.6 m of wall on the canvas.
            .mul(0.38)
            .add(vec2(seed.mul(13.7), seed.mul(5.3)));
        const lamp = paint.warmth(positionWorld, normalWorld);
        const moon = paint.moonlit(normalWorld);
        // Lit rooms spill a halo onto the wall around them.
        const reach = max(abs(fx).sub(0.5), 0.0)
            .add(max(abs(fy.sub(1.67)).sub(0.72), 0.0))
            .mul(1.5);
        const spill = exp(reach.negate().mul(2.6))
            .mul(lit)
            .mul(closed.oneMinus())
            .mul(upper)
            .mul(windowed)
            .mul(0.5);
        const light = smoothstep(0.05, 0.75, lamp.add(spill)).max(cafeGround);

        // Night: the painting's dark house fronts, blacker or bluer from
        // house to house. The side turned to the moon, and the café's upper
        // floors, take the violet wall above the awning.
        const violet = paint.brush("wallViolet", wallAt);
        const dark = mix(
            paint
                .brush("wallDeep", wallAt)
                // The canvas's darkest houses are blue-black, not maroon.
                .mul(vec3(0.75, 1.0, 1.9))
                .add(vec3(0.004, 0.008, 0.03)),
            paint.brush("wallNight", wallAt),
            fract(seed.mul(5.0)).mul(0.6).add(0.25)
        );
        // Some houses are the paler blue of the wall above the café.
        const pale = mix(
            violet,
            paint.brush("wallBlue", wallAt),
            step(0.5, fract(seed.mul(11.0)))
        );
        const night = mix(dark, pale, max(moon.mul(0.8), isCafe)).mul(
            tint.mul(1.25)
        );
        // Gaslight: the painting's yellow wall, greener or more golden.
        const yellow = mix(
            paint.brush("wallLit", wallAt),
            paint.brush("awning", wallAt),
            max(fract(seed.mul(3.0)).mul(0.6).add(0.2), isCafe.mul(0.85))
        );
        const plaster = mix(night, yellow, light);

        const shutters = paint
            .brush("shutter", vec2(fx, fy).mul(0.45).add(seed.mul(3.0)))
            .mul(mix(f32(0.75), f32(1.3), light));
        // Panes: the dark of the night houses. Doors: the painting's blue woodwork.
        const glass = paint
            .brush("wallNight", wallAt.mul(1.7))
            .mul(0.34)
            .add(vec3(0.0, 0.004, 0.02));
        const woodwork = paint
            .brush("pier", vec2(fx, fy).mul(0.5).add(seed.mul(5.0)))
            .mul(mix(f32(0.5), f32(0.95), light));
        // The café's own ground floor is all terrace: no doors cut into it.
        const hasDoor = isCafe.oneMinus();
        let color: Node = plaster;
        color = mix(
            color,
            plaster.mul(1.35).add(vec3(0.008, 0.01, 0.02)),
            frame
        );
        color = mix(color, shutters, leaf);
        color = mix(color, mix(glass, shutters.mul(0.8), closed), pane);
        color = mix(color, woodwork, door.mul(shop.oneMinus()).mul(hasDoor));
        color = mix(color, glass.mul(0.7), max(arch, lancet));
        // Plinth and cornice bands.
        const wallBand = isRoof.oneMinus().mul(above);
        color = color.mul(
            mix(f32(1.0), f32(0.74), step(v, 0.55).mul(wallBand))
        );
        color = color.mul(
            mix(f32(1.0), f32(1.14), step(levels.mul(floorH), v).mul(wallBand))
        );

        // Roofs: the same dark strokes running up the slope, warmed towards tile.
        const roofAt = uv().mul(0.38).add(seed.mul(9.0));
        const roof = mix(
            paint.brush("wallNight", roofAt),
            paint.brush("pier", roofAt),
            0.5
        )
            .mul(vec3(1.08, 0.8, 0.84))
            .mul(moon.mul(0.9).add(0.42));
        color = mix(color, roof, isRoof);

        // ---- form ----
        // The moon models each house; walls darken at the street and under the eaves.
        const unlit = light.oneMinus().mul(isRoof.oneMinus());
        color = color.mul(mix(f32(1.0), moon.mul(0.4).add(0.78), unlit));
        const wallHeight = levels.mul(floorH).add(0.9);
        const grounded = smoothstep(-0.2, 1.8, v).mul(0.34).add(0.66);
        const eaved = smoothstep(0.0, 0.8, wallHeight.sub(v)).mul(0.3).add(0.7);
        color = color.mul(mix(grounded.mul(eaved), f32(1.0), isRoof));
        // Panes sit back in the wall: their top and one side fall in shadow.
        const reveal = max(step(2.26, fy), step(fx, -0.38))
            .mul(pane)
            .mul(0.5)
            .oneMinus();
        color = color.mul(reveal);

        // ---- light sources ----
        const flame = paint.brush(
            "flame",
            vec2(fx, fy).mul(0.7).add(r2.mul(7.0))
        );
        const windowGlow = lit.mul(closed.oneMinus()).mul(pane);
        const shopGlow = door.mul(shop).mul(hasDoor);
        const litPane = windowGlow
            .mul(bars.oneMinus().mul(0.75).add(0.25))
            .mul(reveal.mul(0.5).add(0.5));
        // The night air comes first, so lit rooms still glow through it.
        const hazed = paint.haze(color);
        color = mix(
            hazed,
            color,
            max(litPane, max(shopGlow, lancet)).mul(0.55)
        );
        color = mix(color, flame.mul(1.15), litPane);
        color = mix(
            color,
            mix(yellow.mul(vec3(0.85, 1.05, 0.6)), flame, r2),
            shopGlow
        );
        color = mix(color, flame.mul(0.8), lancet.mul(0.8));
        // Where Van Gogh saw this wall, it is his.
        return paint.canvas(color);
    });
    return paintMaterial(facade());
}
