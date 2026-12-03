// The cafés around the Place du Forum that you can walk into. Each is a room
// set into a real house front: a doorway is cut in the façade, and behind it
// is an interior in the spirit of Van Gogh's Night Café, painted in Arles the
// same month as the terrace: red walls, a green ceiling, yellow boards, lamps
// with halos, a billiard table, and people sitting over their wine.
import * as THREE from "three/webgpu";
import {
    attribute,
    cameraPosition,
    dot,
    float as f32,
    Fn,
    mix,
    normalView,
    normalWorld,
    positionView,
    positionWorld,
    pow,
    smoothstep,
    step,
    vec3,
} from "three/tsl";
import { paintMaterial, surfacePlane, type Paint } from "./paint";
import type { Collider, Geo, Terrain } from "./terrain";

type Rgb = [number, number, number];

export const DOOR = { halfWidth: 1.25, height: 2.7 };
const WALL = 0.3; // thickness of the house front
export const CEILING = 3.5;

export type Cafe = {
    /** Index in geo.buildings, and which edge of its footprint. */
    building: number;
    edge: number;
    /** Along that edge, in metres from its first corner: where the doorway is. */
    u0: number;
    u1: number;
    /** Door centre on the wall line; unit vectors along the wall and into the room. */
    x: number;
    z: number;
    along: [number, number];
    inward: [number, number];
    width: number;
    depth: number;
    floor: number;
    /** The doorway, if not the usual café door. */
    door?: { halfWidth: number; height: number };
    /** The room's extent along the front, from the door's centre (default ±width/2). */
    room?: [number, number];
    /** What is inside. */
    style?: "cafe" | "pharmacy" | "saloon";
    /** No awning or pavement tables outside (the front is dressed elsewhere). */
    bare?: boolean;
    /** Walls the room runs through (into the house next door): opened, full height. */
    through?: Array<{ building: number; edge: number; u0: number; u1: number }>;
};

/** The room's extent along the front, from the door's centre. */
export const roomSpan = (cafe: Cafe): [number, number] =>
    cafe.room ?? [-cafe.width / 2, cafe.width / 2];
export const doorOf = (cafe: Cafe) => cafe.door ?? DOOR;

export type Seat = { x: number; y: number; z: number; heading: number };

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

/**
 * Choose the cafés: house fronts that look onto the square, with open ground
 * in front and room behind. One per house, the widest front first.
 */
export function planCafes(
    geo: Geo,
    terrain: Terrain,
    /** Houses to leave alone (the painting's own café, the painted corner). */
    reserved: (x: number, z: number) => boolean
): Cafe[] {
    const forum = geo.forum.flat();
    const near = geo.buildings
        .map((b, index) => ({ b, index }))
        .filter(({ b }) => Math.hypot(b.p[0], b.p[1]) < 70);
    const built = (x: number, z: number) =>
        near.some(({ b }) => contains(b.p, x, z));
    const cafes: Cafe[] = [];
    for (const { b, index } of near) {
        if (b.k || b.c || b.l < 2) continue;
        let best: Cafe | null = null;
        const n = b.p.length / 2;
        for (let e = 0; e < n; e++) {
            if (b.w[e] === "1") continue;
            const ax = b.p[e * 2];
            const az = b.p[e * 2 + 1];
            const dx = b.p[((e + 1) % n) * 2] - ax;
            const dz = b.p[((e + 1) % n) * 2 + 1] - az;
            const length = Math.hypot(dx, dz);
            if (length < 6) continue;
            const along: [number, number] = [dx / length, dz / length];
            // Footprints have positive area in (x, z): outward is (dz, -dx).
            const out: [number, number] = [along[1], -along[0]];
            const mx = ax + dx / 2;
            const mz = az + dz / 2;
            if (reserved(mx - out[0] * 2, mz - out[1] * 2)) continue;
            // Looks onto the square, with clear ground in front of the door.
            if (
                ![2, 4, 6, 8, 10].some((d) =>
                    contains(forum, mx + out[0] * d, mz + out[1] * d)
                )
            )
                continue;
            if (
                [1, 2, 3, 4, 5].some((d) =>
                    built(mx + out[0] * d, mz + out[1] * d)
                )
            )
                continue;
            // The largest room that stays inside the house.
            const width = Math.min(length - 1.6, 8.5);
            let depth = 0;
            for (let d = 1; d <= 9; d += 0.25) {
                const fits = [-width / 2 - 0.3, 0, width / 2 + 0.3].every(
                    (s) => {
                        const x = mx - out[0] * d + along[0] * s;
                        const z = mz - out[1] * d + along[1] * s;
                        return (
                            contains(b.p, x, z) &&
                            !(b.holes || []).some((hole) =>
                                contains(hole, x, z)
                            )
                        );
                    }
                );
                if (!fits) break;
                depth = d;
            }
            depth = Math.min(depth - 0.3, 8);
            if (depth < 4.2) continue;
            if (best && best.width * best.depth >= width * depth) continue;
            const inward: [number, number] = [-out[0], -out[1]];
            // The boards sit level with the highest of the room's corners and
            // the doorstep, so there is never a step down into the room.
            let floor = terrain.height(mx + out[0] * 0.6, mz + out[1] * 0.6);
            for (const s of [-width / 2, 0, width / 2])
                for (const t of [0, depth / 2, depth])
                    floor = Math.max(
                        floor,
                        terrain.height(
                            mx + along[0] * s + inward[0] * t,
                            mz + along[1] * s + inward[1] * t
                        )
                    );
            best = {
                building: index,
                edge: e,
                u0: length / 2 - DOOR.halfWidth,
                u1: length / 2 + DOOR.halfWidth,
                x: mx,
                z: mz,
                along,
                inward,
                width,
                depth,
                floor: floor + 0.04,
            };
        }
        if (best) cafes.push(best);
    }
    return cafes;
}

/** Ceiling lamps, as [x, z] for the town's light map. */
export function cafeLamps(cafes: Cafe[]) {
    return cafes.flatMap((cafe) =>
        lampSpots(cafe).map(([s, t]) => [
            cafe.x + cafe.along[0] * s + cafe.inward[0] * t,
            cafe.z + cafe.along[1] * s + cafe.inward[1] * t,
        ])
    );
}
const lampSpots = (cafe: Cafe): Array<[number, number]> => {
    const [s0, s1] = roomSpan(cafe);
    const mid = (s0 + s1) / 2;
    return cafe.depth > 6
        ? [
              [mid, cafe.depth * 0.3],
              [mid, cafe.depth * 0.72],
          ]
        : [[mid, cafe.depth * 0.5]];
};

// Walls and ceilings: the Night Café's red and green, then other rooms of the time.
// (Linear colour values: deep, so the strokes' highlights do not wash them out.)
const ROOMS: Array<{ wall: Rgb; dado: Rgb; ceiling: Rgb }> = [
    {
        wall: [0.52, 0.035, 0.025],
        dado: [0.12, 0.03, 0.02],
        ceiling: [0.1, 0.3, 0.08],
    },
    {
        wall: [0.04, 0.2, 0.1],
        dado: [0.02, 0.07, 0.05],
        ceiling: [0.6, 0.42, 0.1],
    },
    {
        wall: [0.62, 0.3, 0.03],
        dado: [0.16, 0.06, 0.02],
        ceiling: [0.07, 0.14, 0.4],
    },
    {
        wall: [0.05, 0.11, 0.42],
        dado: [0.02, 0.03, 0.12],
        ceiling: [0.66, 0.5, 0.2],
    },
];
/** An apothecary: deep green walls, a cream ceiling. */
const PHARMACY_ROOM = {
    wall: [0.05, 0.2, 0.14] as Rgb,
    dado: [0.12, 0.07, 0.04] as Rgb,
    ceiling: [0.55, 0.5, 0.36] as Rgb,
};

/** The terrace café's own saloon: the orange of its door, lit from within. */
const SALOON_ROOM = {
    wall: [0.72, 0.3, 0.05] as Rgb,
    dado: [0.3, 0.1, 0.04] as Rgb,
    ceiling: [0.3, 0.42, 0.16] as Rgb,
};

const KIND = { wall: 0, floor: 1, ceiling: 2, plain: 3, awning: 4 };
const WOOD: Rgb = [0.5, 0.28, 0.14];
const DARK_WOOD: Rgb = [0.3, 0.16, 0.09];
const BRASS: Rgb = [0.95, 0.74, 0.3];
const BAIZE: Rgb = [0.16, 0.5, 0.26];
const FAIENCE: Rgb = [0.86, 0.86, 0.8];
const DELFT: Rgb = [0.12, 0.2, 0.55];

export function createCafes(
    cafes: Cafe[],
    paint: Paint,
    collider: Collider,
    random: () => number
) {
    const position: number[] = [];
    const normal: number[] = [];
    const colour: number[] = [];
    const kind: number[] = [];
    const emit: number[] = [];
    const tables: Array<{ x: number; z: number; y: number; turn: number }> = [];
    const chairs: Array<{ x: number; z: number; y: number; turn: number }> = [];
    const seated: Seat[] = [];
    const standing: Seat[] = [];
    const glows: Array<[number, number, number]> = [];

    for (const [index, cafe] of cafes.entries()) {
        const room =
            cafe.style === "pharmacy"
                ? PHARMACY_ROOM
                : cafe.style === "saloon"
                ? SALOON_ROOM
                : ROOMS[index % ROOMS.length];
        const { along, inward, width, depth, floor } = cafe;
        /** Room coordinates: s along the front, t into the room, y above the floor. */
        const at = (
            s: number,
            t: number,
            y: number
        ): [number, number, number] => [
            cafe.x + along[0] * s + inward[0] * t,
            floor + y,
            cafe.z + along[1] * s + inward[1] * t,
        ];
        const dir = (
            s: number,
            t: number,
            y: number
        ): [number, number, number] => [
            along[0] * s + inward[0] * t,
            y,
            along[1] * s + inward[1] * t,
        ];
        /** A quad from four room-space corners, facing `facing` (room-space). */
        const quad = (
            corners: Array<[number, number, number]>,
            facing: [number, number, number],
            what: number,
            tint: Rgb,
            glow = 0
        ) => {
            const p = corners.map(([s, t, y]) => at(s, t, y));
            const n = dir(...facing);
            for (const i of [0, 1, 2, 0, 2, 3]) {
                position.push(...p[i]);
                normal.push(...n);
                colour.push(...tint);
                kind.push(what);
                emit.push(glow);
            }
        };
        /** A box: centre (s, t), base y, sizes along s, t and up. */
        const box = (
            s: number,
            t: number,
            y: number,
            ss: number,
            st: number,
            sy: number,
            tint: Rgb,
            glow = 0,
            what = KIND.plain
        ) => {
            const [s0, s1, t0, t1, y0, y1] = [
                s - ss / 2,
                s + ss / 2,
                t - st / 2,
                t + st / 2,
                y,
                y + sy,
            ];
            quad(
                [
                    [s0, t0, y1],
                    [s1, t0, y1],
                    [s1, t1, y1],
                    [s0, t1, y1],
                ],
                [0, 0, 1],
                what,
                tint,
                glow
            );
            quad(
                [
                    [s0, t0, y0],
                    [s1, t0, y0],
                    [s1, t1, y0],
                    [s0, t1, y0],
                ],
                [0, 0, -1],
                what,
                tint,
                glow
            );
            quad(
                [
                    [s0, t0, y0],
                    [s1, t0, y0],
                    [s1, t0, y1],
                    [s0, t0, y1],
                ],
                [0, -1, 0],
                what,
                tint,
                glow
            );
            quad(
                [
                    [s0, t1, y0],
                    [s1, t1, y0],
                    [s1, t1, y1],
                    [s0, t1, y1],
                ],
                [0, 1, 0],
                what,
                tint,
                glow
            );
            quad(
                [
                    [s0, t0, y0],
                    [s0, t1, y0],
                    [s0, t1, y1],
                    [s0, t0, y1],
                ],
                [-1, 0, 0],
                what,
                tint,
                glow
            );
            quad(
                [
                    [s1, t0, y0],
                    [s1, t1, y0],
                    [s1, t1, y1],
                    [s1, t0, y1],
                ],
                [1, 0, 0],
                what,
                tint,
                glow
            );
        };
        const [L0, L1] = roomSpan(cafe);
        const MID = (L0 + L1) / 2;
        const D = depth;
        const H = CEILING;
        const d = doorOf(cafe).halfWidth;
        const DH = doorOf(cafe).height;

        /**
         * An apothecary of 1888: a long wooden counter across the room with
         * the pharmacist behind it, shelves of white and blue faience jars
         * up the back wall over a run of little drawers, brass scales on the
         * counter, and in the window the great glass show globes of coloured
         * water, one green and one red, lit from behind as pharmacies were.
         */
        const pharmacy = () => {
            const counterT = Math.min(D - 1.9, D * 0.55);
            const span = L1 - L0;
            // The counter, with a dark top and panelled front.
            box(MID, counterT, 0, span - 1.4, 0.6, 0.98, WOOD);
            box(MID, counterT, 0.98, span - 1.3, 0.72, 0.05, DARK_WOOD);
            for (let s = L0 + 1.0; s < L1 - 0.9; s += 0.62)
                box(s, counterT - 0.31, 0.2, 0.46, 0.02, 0.6, DARK_WOOD);
            seg(L0 + 0.7, counterT - 0.32, L1 - 0.7, counterT - 0.32);
            // Brass scales and a few jars on the counter.
            box(MID - 0.6, counterT, 1.03, 0.36, 0.2, 0.02, BRASS, 0.3);
            box(MID - 0.6, counterT, 1.05, 0.03, 0.03, 0.36, BRASS, 0.3);
            box(MID - 0.6, counterT, 1.4, 0.42, 0.03, 0.02, BRASS, 0.3);
            for (const side of [-1, 1])
                box(
                    MID - 0.6 + side * 0.19,
                    counterT,
                    1.26,
                    0.14,
                    0.14,
                    0.02,
                    BRASS,
                    0.3
                );
            // The back wall: drawers to waist height, then shelves of jars.
            box(MID, D - 0.25, 0, span - 0.2, 0.5, 1.05, DARK_WOOD);
            for (let s = L0 + 0.35; s < L1 - 0.3; s += 0.42)
                for (const y of [0.3, 0.62, 0.92]) {
                    box(s, D - 0.51, y - 0.12, 0.36, 0.02, 0.24, WOOD);
                    box(s, D - 0.53, y, 0.04, 0.02, 0.03, BRASS, 0.4);
                }
            for (const y of [1.35, 1.8, 2.25, 2.7]) {
                box(MID, D - 0.17, y - 0.03, span - 0.2, 0.32, 0.03, DARK_WOOD);
                for (
                    let s = L0 + 0.3;
                    s < L1 - 0.25;
                    s += 0.24 + random() * 0.06
                ) {
                    const tall = 0.18 + random() * 0.12;
                    box(s, D - 0.17, y, 0.13, 0.13, tall, FAIENCE, 0.18);
                    // A blue band and a dark lid.
                    box(
                        s,
                        D - 0.17,
                        y + tall * 0.45,
                        0.135,
                        0.135,
                        0.035,
                        DELFT,
                        0.18
                    );
                    box(s, D - 0.17, y + tall, 0.09, 0.09, 0.03, DARK_WOOD);
                }
            }
            // Uprights between the shelf bays.
            for (let s = L0 + 0.1; s <= L1 - 0.05; s += (span - 0.2) / 4)
                box(s, D - 0.17, 1.05, 0.06, 0.34, H - 1.05, DARK_WOOD);
            // The show globes, either side of the door, lit from behind.
            for (const [side, colour] of [
                [-1, [0.18, 0.75, 0.35]],
                [1, [0.85, 0.16, 0.12]],
            ] as Array<[number, Rgb]>) {
                const s = side * (d + 0.45);
                if (s < L0 + 0.3 || s > L1 - 0.3) continue;
                box(s, WALL + 0.3, 0, 0.5, 0.5, 0.85, DARK_WOOD);
                box(s, WALL + 0.3, 0.85, 0.34, 0.34, 0.5, colour, 0.9);
                box(s, WALL + 0.3, 1.35, 0.12, 0.12, 0.28, colour, 0.9);
            }
            // A bench for those who wait, along one side wall.
            box(L0 + 0.3, D * 0.3, 0.42, 0.45, 1.6, 0.06, WOOD);
            for (const tt of [-0.65, 0.65])
                box(L0 + 0.3, D * 0.3 + tt, 0, 0.4, 0.06, 0.42, DARK_WOOD);
            // The pharmacist behind the counter, and a customer before it.
            standing.push({
                ...((p) => ({ x: p[0], y: floor, z: p[2] }))(
                    at(MID + 0.4, counterT + 0.75, 0)
                ),
                heading: Math.atan2(-inward[0], -inward[1]),
            });
            standing.push({
                ...((p) => ({ x: p[0], y: floor, z: p[2] }))(
                    at(L0 + 1.1, counterT - 0.8, 0)
                ),
                heading: Math.atan2(inward[0], inward[1]),
            });
            // Ceiling lamps.
            for (const [s, t] of lampSpots(cafe)) {
                box(s, t, 2.55, 0.025, 0.025, H - 2.55, DARK_WOOD);
                box(s, t, 2.32, 0.34, 0.34, 0.06, BRASS, 0.5);
                box(s, t, 2.14, 0.2, 0.2, 0.2, [1.0, 0.96, 0.66], 1);
                glows.push(at(s, t, 2.24));
            }
        };

        // ---- the room ----
        quad(
            [
                [L0, 0, 0],
                [L1, 0, 0],
                [L1, D, 0],
                [L0, D, 0],
            ],
            [0, 0, 1],
            KIND.floor,
            [1, 1, 1]
        );
        quad(
            [
                [L0, WALL, H],
                [L1, WALL, H],
                [L1, D, H],
                [L0, D, H],
            ],
            [0, 0, -1],
            KIND.ceiling,
            room.ceiling
        );
        quad(
            [
                [L0, D, 0],
                [L1, D, 0],
                [L1, D, H],
                [L0, D, H],
            ],
            [0, -1, 0],
            KIND.wall,
            room.wall
        );
        quad(
            [
                [L0, WALL, 0],
                [L0, D, 0],
                [L0, D, H],
                [L0, WALL, H],
            ],
            [1, 0, 0],
            KIND.wall,
            room.wall
        );
        quad(
            [
                [L1, WALL, 0],
                [L1, D, 0],
                [L1, D, H],
                [L1, WALL, H],
            ],
            [-1, 0, 0],
            KIND.wall,
            room.wall
        );
        // The inside of the house front, around the doorway.
        quad(
            [
                [L0, WALL, 0],
                [-d, WALL, 0],
                [-d, WALL, H],
                [L0, WALL, H],
            ],
            [0, 1, 0],
            KIND.wall,
            room.wall
        );
        quad(
            [
                [d, WALL, 0],
                [L1, WALL, 0],
                [L1, WALL, H],
                [d, WALL, H],
            ],
            [0, 1, 0],
            KIND.wall,
            room.wall
        );
        quad(
            [
                [-d, WALL, DH],
                [d, WALL, DH],
                [d, WALL, H],
                [-d, WALL, H],
            ],
            [0, 1, 0],
            KIND.wall,
            room.wall
        );
        // The doorway's reveals, in dark painted wood (the saloon's in the
        // orange its door is painted).
        const reveal: Rgb =
            cafe.style === "saloon" ? [0.9, 0.48, 0.1] : DARK_WOOD;
        quad(
            [
                [-d, 0, 0],
                [-d, WALL, 0],
                [-d, WALL, DH],
                [-d, 0, DH],
            ],
            [1, 0, 0],
            KIND.plain,
            reveal
        );
        quad(
            [
                [d, 0, 0],
                [d, WALL, 0],
                [d, WALL, DH],
                [d, 0, DH],
            ],
            [-1, 0, 0],
            KIND.plain,
            reveal
        );
        quad(
            [
                [-d, 0, DH],
                [d, 0, DH],
                [d, WALL, DH],
                [-d, WALL, DH],
            ],
            [0, 0, -1],
            KIND.plain,
            reveal
        );
        // A dado rail round the room.
        for (const [s0, s1] of [
            [L0, -d],
            [d, L1],
        ] as Array<[number, number]>)
            box((s0 + s1) / 2, WALL + 0.02, 1.0, s1 - s0, 0.04, 0.07, BRASS);
        box(MID, D - 0.02, 1.0, L1 - L0, 0.04, 0.07, BRASS);
        for (const s of [L0 + 0.02, L1 - 0.02])
            box(s, (WALL + D) / 2, 1.0, 0.04, D - WALL, 0.07, BRASS);

        // Walls keep people in; the doorway stays open.
        const seg = (s0: number, t0: number, s1: number, t1: number) => {
            const a = at(s0, t0, 0);
            const b = at(s1, t1, 0);
            collider.add(a[0], a[2], b[0], b[2]);
        };
        seg(L0, 0, L0, D);
        seg(L1, 0, L1, D);
        seg(L0, D, L1, D);
        seg(-d, 0, -d, WALL);
        seg(d, 0, d, WALL);

        // ---- outside: an awning over the door, and a fascia above it ----
        if (!cafe.bare)
            box(
                0,
                -0.75,
                DH + 0.15,
                2 * d + 1.6,
                1.5,
                0.06,
                [1, 1, 1],
                0.12,
                KIND.awning
            );
        if (!cafe.bare)
            box(
                0,
                -1.48,
                DH - 0.08,
                2 * d + 1.6,
                0.04,
                0.26,
                [1, 1, 1],
                0.1,
                KIND.awning
            );
        if (!cafe.bare)
            box(0, -0.06, DH + 0.32, 2 * d + 2.4, 0.1, 0.42, room.dado);

        if (cafe.style === "pharmacy") {
            pharmacy();
            continue;
        }

        // ---- the bar: a counter across one back corner, bottles behind it ----
        const barLength = Math.min(3.2, width * 0.42);
        const barS = L0 + 0.5 + barLength / 2;
        box(barS, D - 1.25, 0, barLength, 0.55, 1.05, WOOD);
        box(barS, D - 1.25, 1.05, barLength + 0.12, 0.67, 0.05, DARK_WOOD);
        seg(barS - barLength / 2, D - 1.52, barS + barLength / 2, D - 1.52);
        for (const y of [1.45, 1.95]) {
            box(barS, D - 0.14, y, barLength, 0.24, 0.04, DARK_WOOD);
            for (
                let s = barS - barLength / 2 + 0.15;
                s < barS + barLength / 2 - 0.1;
                s += 0.17
            ) {
                const glass: Rgb = [
                    [0.12, 0.34, 0.2],
                    [0.62, 0.36, 0.1],
                    [0.5, 0.12, 0.12],
                    [0.82, 0.78, 0.5],
                ][Math.floor(random() * 4)] as Rgb;
                box(
                    s,
                    D - 0.14,
                    y + 0.04,
                    0.075,
                    0.075,
                    0.2 + random() * 0.08,
                    glass,
                    0.25
                );
            }
        }
        standing.push({
            ...((p) => ({ x: p[0], y: floor, z: p[2] }))(at(barS, D - 0.62, 0)),
            heading: Math.atan2(-inward[0], -inward[1]),
        });

        // ---- ceiling lamps ----
        for (const [s, t] of lampSpots(cafe)) {
            box(s, t, 2.55, 0.025, 0.025, H - 2.55, DARK_WOOD);
            box(s, t, 2.32, 0.34, 0.34, 0.06, BRASS, 0.5);
            box(s, t, 2.14, 0.2, 0.2, 0.2, [1.0, 0.96, 0.66], 1);
            glows.push(at(s, t, 2.24));
        }

        // ---- a billiard table, where the room allows ----
        const billiards = width > 6.4 && depth > 6.4;
        if (billiards) {
            const t = D * 0.48;
            box(MID, t, 0.7, 2.3, 1.25, 0.14, WOOD);
            box(MID, t, 0.84, 2.1, 1.05, 0.02, BAIZE);
            for (const [s, tt] of [
                [-1, -0.5],
                [1, -0.5],
                [-1, 0.5],
                [1, 0.5],
            ])
                box(MID + s, t + tt, 0, 0.12, 0.12, 0.7, DARK_WOOD);
            for (const [s, tt, c] of [
                [-0.4, 0.1, [0.95, 0.95, 0.9]],
                [0.3, -0.2, [0.85, 0.15, 0.1]],
                [0.6, 0.25, [0.95, 0.8, 0.2]],
            ] as Array<[number, number, Rgb]>)
                box(MID + s, t + tt, 0.86, 0.06, 0.06, 0.06, c, 0.3);
            seg(MID - 1.15, t - 0.62, MID + 1.15, t - 0.62);
            seg(MID - 1.15, t + 0.62, MID + 1.15, t + 0.62);
            seg(MID - 1.15, t - 0.62, MID - 1.15, t + 0.62);
            seg(MID + 1.15, t - 0.62, MID + 1.15, t + 0.62);
        }

        // ---- tables down both sides, people over their wine ----
        const turnOf = (s: number, t: number) => {
            const v = dir(s, t, 0);
            return Math.atan2(v[0], v[2]);
        };
        const table = (s: number, t: number, outdoors = false) => {
            const centre = at(s, t, 0);
            const y = outdoors ? centre[1] - 0.04 : floor;
            tables.push({
                x: centre[0],
                z: centre[2],
                y,
                turn: random() * 6.28,
            });
            let anyone = false;
            for (const side of [-1, 1]) {
                // Chairs face each other along the wall.
                const p = at(s + side * 0.72, t, 0);
                chairs.push({ x: p[0], z: p[2], y, turn: turnOf(side, 0) });
                if (random() < (outdoors ? 0.35 : 0.72)) {
                    seated.push({
                        x: p[0],
                        y,
                        z: p[2],
                        heading: turnOf(-side, 0),
                    });
                    // A glass in front of whoever sits there.
                    box(
                        s + side * 0.2,
                        t + (random() - 0.5) * 0.2,
                        (outdoors ? -0.04 : 0) + 0.755,
                        0.05,
                        0.05,
                        0.05,
                        [0.6, 0.08, 0.1],
                        0.35
                    );
                    box(
                        s + side * 0.2,
                        t + (random() - 0.5) * 0.2,
                        (outdoors ? -0.04 : 0) + 0.805,
                        0.06,
                        0.06,
                        0.04,
                        [0.92, 0.94, 0.9],
                        0.2
                    );
                    anyone = true;
                }
            }
            if (anyone) {
                // The bottle between them.
                const [bs, bt] = [
                    s + (random() - 0.5) * 0.12,
                    t + (random() - 0.5) * 0.3,
                ];
                const y0 = (outdoors ? -0.04 : 0) + 0.755;
                box(bs, bt, y0, 0.075, 0.075, 0.2, [0.1, 0.3, 0.18], 0.2);
                box(bs, bt, y0 + 0.2, 0.032, 0.032, 0.1, [0.1, 0.3, 0.18], 0.2);
            }
        };
        for (const side of [-1, 1])
            for (let t = 1.7; t < D - 1.2; t += 2.0) {
                // Leave the bar's corner clear.
                if (side < 0 && t > D - 2.9) continue;
                table(side < 0 ? L0 + 1.35 : L1 - 1.35, t);
            }
        // Two tables on the pavement, under the awning's edge.
        if (!cafe.bare)
            for (const side of [-1, 1]) table(side * (d + 1.55), -1.15, true);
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
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
    geometry.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 1));
    geometry.setAttribute("emit", new THREE.Float32BufferAttribute(emit, 1));
    const material = paintMaterial(
        Fn(() => {
            const tint = attribute("color", "vec3");
            const what = attribute("kind", "float");
            const glow = attribute("emit", "float");
            const is = (k: number) =>
                step(k - 0.5, what).mul(step(what, k + 0.5));
            const at = surfacePlane(positionWorld, normalWorld).mul(0.38);
            const relief = paint.relief(at.mul(1.3));
            // Lamplit rooms: flat, strong colour laid in visible strokes.
            const wall = tint.mul(relief);
            const floor = paint
                .brush("floor", at.mul(1.25))
                .mul(vec3(1.05, 1.0, 0.8));
            const ceiling = tint.mul(paint.relief(at.mul(0.8).add(0.37)));
            const awning = paint.brush("awning", at);
            const painted = wall
                .mul(is(KIND.wall).add(is(KIND.plain)))
                .add(floor.mul(is(KIND.floor)))
                .add(ceiling.mul(is(KIND.ceiling)))
                .add(awning.mul(is(KIND.awning)));
            // Things that give light show their own colour.
            return mix(
                painted,
                tint.mul(relief.mul(0.4).add(0.6)),
                glow.mul(is(KIND.plain))
            );
        })(),
        { side: THREE.DoubleSide }
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "Cafes";
    mesh.matrixAutoUpdate = false;
    const group = new THREE.Group();
    group.name = "Cafes";
    group.add(mesh);

    // Halos round the lamps, as in the Night Café.
    const glowGeometry = new THREE.IcosahedronGeometry(1, 1);
    const glowMaterial = new THREE.MeshBasicNodeMaterial();
    glowMaterial.transparent = true;
    glowMaterial.depthWrite = false;
    glowMaterial.blending = THREE.AdditiveBlending;
    glowMaterial.fog = false;
    const facing = dot(normalView, positionView.normalize().negate()).max(0.0);
    // A halo is something seen from across the room: it fades out as the
    // camera comes close, rather than washing the whole view from inside it.
    const near = smoothstep(
        1.2,
        3.0,
        positionWorld.sub(cameraPosition).length()
    );
    glowMaterial.colorNode = vec3(1.0, 0.82, 0.3)
        .mul(pow(facing, 2.6))
        .mul(0.5)
        .mul(near);
    const halos = new THREE.InstancedMesh(
        glowGeometry,
        glowMaterial,
        Math.max(1, glows.length)
    );
    const matrix = new THREE.Matrix4();
    glows.forEach(([x, y, z], i) =>
        halos.setMatrixAt(
            i,
            matrix.makeScale(0.8, 0.8, 0.8).setPosition(x, y, z)
        )
    );
    halos.count = glows.length;
    halos.instanceMatrix.needsUpdate = true;
    halos.frustumCulled = false;
    halos.renderOrder = 5;
    halos.name = "CafeHalos";
    group.add(halos);
    void f32;
    void smoothstep;

    return {
        group,
        /** For the easel's depth map: these only glow. */
        unseen: [halos] as THREE.Object3D[],
        tables,
        chairs,
        seated,
        standing,
        dispose() {
            geometry.dispose();
            material.dispose();
            glowGeometry.dispose();
            glowMaterial.dispose();
        },
    };
}

const inside = (cafe: Cafe, s: number) => {
    const [s0, s1] = roomSpan(cafe);
    return s > s0 && s < s1;
};

/** The ceiling over a point inside one of the cafés, or null outside them. */
export function ceilingAt(cafes: Cafe[], x: number, z: number) {
    for (const cafe of cafes) {
        const dx = x - cafe.x;
        const dz = z - cafe.z;
        const s = dx * cafe.along[0] + dz * cafe.along[1];
        const t = dx * cafe.inward[0] + dz * cafe.inward[1];
        if (t > -0.2 && t < cafe.depth && inside(cafe, s))
            return cafe.floor + CEILING;
    }
    return null;
}

/** The floor under a point inside one of the cafés, or null outside them. */
export function floorAt(cafes: Cafe[], x: number, z: number) {
    for (const cafe of cafes) {
        const dx = x - cafe.x;
        const dz = z - cafe.z;
        const s = dx * cafe.along[0] + dz * cafe.along[1];
        const t = dx * cafe.inward[0] + dz * cafe.inward[1];
        // From the threshold in: the room's boards stand a little above the street.
        if (t > -0.05 && t < cafe.depth && inside(cafe, s)) return cafe.floor;
    }
    return null;
}
