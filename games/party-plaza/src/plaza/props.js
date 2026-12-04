// Props on the grass, all static parts for the Builder: stepped cube
// sculptures (terraced little cities of subdivided boxes), terraced
// planters, cannon spotlights, little yellow fences, the fence ring at the
// bounds, and the horizon (terraced cube towers and soft hills).
import * as THREE from "three/webgpu";
import { PAINT } from "../palette.js";
import { BOUNDS } from "../layout.js";
import { blend, place, tint } from "./kit.js";
import { CANDY, CANDY_LIST } from "./candy.js";

/** A stepped cube cluster: a grid of boxes, tallest in the middle, some split in four. */
export function sculpture(B, { x, z, size, turn = 0 }, rand) {
    const M = place({ x, z, ry: turn });
    const n = size > 3 ? 4 : 3;
    const F = size * 1.55;
    const cell = F / n;
    const plinth = 0.32;
    B.box(
        {
            x: 0,
            y: plinth / 2,
            z: 0,
            w: F + 0.5,
            h: plinth,
            d: F + 0.5,
            color: CANDY.white,
            bevel: 0.06,
        },
        M
    );
    const H = size * 1.25;
    const heights = [];
    const c = (n - 1) / 2;
    const step = cell * 0.5;
    for (let i = 0; i < n; i++) {
        heights[i] = [];
        for (let j = 0; j < n; j++) {
            const dc =
                Math.max(Math.abs(i - c), Math.abs(j - c)) / Math.max(c, 1);
            let h = H * (1 - 0.6 * dc) * rand.range(0.55, 1.15);
            h = Math.max(step, Math.round(h / step) * step);
            heights[i][j] = h;
        }
    }
    const top = (i, j) =>
        i < 0 || j < 0 || i >= n || j >= n ? plinth : plinth + heights[i][j];
    // Colours: two or three neighbours of the candy set per sculpture.
    const start = rand.int(0, CANDY_LIST.length - 1);
    const pal = [0, 2, 4, 5].map(
        (k) => CANDY_LIST[(start + k) % CANDY_LIST.length]
    );
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            const h = heights[i][j];
            const cx = (i - c) * cell;
            const cz = (j - c) * cell;
            const color = pal[rand.int(0, pal.length - 1)];
            const faces = {
                px: Math.max(plinth, top(i + 1, j)),
                nx: Math.max(plinth, top(i - 1, j)),
                pz: Math.max(plinth, top(i, j + 1)),
                nz: Math.max(plinth, top(i, j - 1)),
            };
            for (const k of Object.keys(faces))
                if (faces[k] >= plinth + h) faces[k] = plinth;
            if (rand.chance(0.35) && h > step * 1.5) {
                // Split in four, terraced.
                const lower = h - step * rand.int(1, 2);
                B.box(
                    {
                        x: cx,
                        y: plinth + lower / 2,
                        z: cz,
                        w: cell,
                        h: lower,
                        d: cell,
                        color,
                        bevel: 0.035,
                        base: plinth,
                        baseFaces: faces,
                    },
                    M
                );
                for (const [u, v] of [
                    [-1, -1],
                    [1, -1],
                    [-1, 1],
                    [1, 1],
                ]) {
                    if (rand.chance(0.45)) continue;
                    const hh = (h - lower) * rand.range(0.6, 1.4);
                    B.box(
                        {
                            x: cx + (u * cell) / 4,
                            y: plinth + lower + hh / 2,
                            z: cz + (v * cell) / 4,
                            w: cell / 2,
                            h: hh,
                            d: cell / 2,
                            color: pal[rand.int(0, pal.length - 1)],
                            bevel: 0.03,
                            base: plinth + lower,
                        },
                        M
                    );
                }
            } else {
                B.box(
                    {
                        x: cx,
                        y: plinth + h / 2,
                        z: cz,
                        w: cell,
                        h,
                        d: cell,
                        color,
                        bevel: 0.035,
                        base: plinth,
                        baseFaces: faces,
                    },
                    M
                );
            }
        }
    }
}

/** A terraced square planter; a bush sits on top (nature.js). */
export function planter(B, { x, z, size }) {
    const M = place({ x, z, ry: Math.PI / 4 });
    B.box(
        {
            x: 0,
            y: 0.22,
            z: 0,
            w: size,
            h: 0.44,
            d: size,
            color: CANDY.white,
            bevel: 0.06,
        },
        M
    );
    B.box(
        {
            x: 0,
            y: 0.6,
            z: 0,
            w: size * 0.8,
            h: 0.36,
            d: size * 0.8,
            color: CANDY.pink,
            bevel: 0.05,
            base: 0.44,
        },
        M
    );
    B.box(
        {
            x: 0,
            y: 0.86,
            z: 0,
            w: size * 0.62,
            h: 0.2,
            d: size * 0.62,
            color: tint(PAINT.woodDark, -0.25),
            bevel: 0.03,
            base: 0.78,
            ao: 0.1,
        },
        M
    );
}

/** A little cannon spotlight on a yoke, aimed at `aim` (heading), tipped up. */
export function spotlight(B, S, { x, z, aim }) {
    const M = place({ x, z, ry: aim });
    B.add(
        S.cyl20,
        M.clone().multiply(place({ y: 0.08, sx: 0.48, sy: 0.16, sz: 0.48 })),
        { color: PAINT.steelDark }
    );
    for (const s of [-1, 1])
        B.box(
            {
                x: s * 0.36,
                y: 0.42,
                z: 0,
                w: 0.1,
                h: 0.62,
                d: 0.2,
                color: PAINT.steel,
                bevel: 0.02,
                base: 0.16,
            },
            M
        );
    const can = M.clone().multiply(place({ y: 0.62, rx: Math.PI / 2 - 0.55 }));
    B.add(
        S.cyl20,
        can.clone().multiply(place({ y: 0.1, sx: 0.3, sy: 0.85, sz: 0.3 })),
        { color: PAINT.coral, gloss: 0.35, ao: 0 }
    );
    B.add(
        S.cyl20,
        can.clone().multiply(place({ y: 0.55, sx: 0.35, sy: 0.12, sz: 0.35 })),
        { color: tint(PAINT.coral, -0.2), ao: 0 }
    );
    B.add(
        S.cyl20,
        can.clone().multiply(place({ y: 0.6, sx: 0.27, sy: 0.04, sz: 0.27 })),
        { color: tint(PAINT.sun, 0.5), glow: 1.4, ao: 0 }
    );
    B.add(
        S.cyl12,
        can.clone().multiply(place({ y: -0.36, sx: 0.2, sy: 0.12, sz: 0.2 })),
        { color: PAINT.steelDark, ao: 0 }
    );
}

/** A short chunky yellow fence along its local z. */
export function littleFence(B, S, { x, z, length, turn = 0 }) {
    const M = place({ x, z, ry: turn });
    const n = Math.max(2, Math.round(length / 1.4));
    const yellow = PAINT.sun;
    for (let k = 0; k <= n; k++) {
        const pz = (k / n - 0.5) * length;
        B.box(
            {
                x: 0,
                y: 0.5,
                z: pz,
                w: 0.3,
                h: 1.0,
                d: 0.3,
                color: yellow,
                bevel: 0.06,
            },
            M
        );
        B.add(
            S.ball,
            M.clone().multiply(
                place({ y: 1.02, z: pz, sx: 0.17, sy: 0.12, sz: 0.17 })
            ),
            { color: tint(yellow, -0.12), ao: 0 }
        );
    }
    for (const y of [0.42, 0.78])
        B.box(
            {
                x: 0,
                y,
                z: 0,
                w: 0.16,
                h: 0.2,
                d: length,
                color: tint(yellow, -0.06),
                bevel: 0.04,
                ao: 0.15,
            },
            M
        );
}

/** The fence ring at the bounds: cream posts, wood rails. */
export function fenceRing(B, lean) {
    const R = BOUNDS.radius + 0.6;
    const n = lean ? 80 : 110;
    const p = (k) => {
        const a = (k / n) * Math.PI * 2;
        return {
            x: BOUNDS.centerX + Math.sin(a) * R,
            z: BOUNDS.centerZ + Math.cos(a) * R,
            a,
        };
    };
    const seg = (2 * Math.PI * R) / n;
    for (let k = 0; k < n; k++) {
        const a = p(k);
        B.box({
            x: a.x,
            y: 0.6,
            z: a.z,
            ry: a.a,
            w: 0.26,
            h: 1.2,
            d: 0.26,
            color: PAINT.cream,
            bevel: 0,
        });
        const mid = p(k + 0.5);
        for (const y of [0.45, 0.92])
            B.box({
                x: mid.x,
                y,
                z: mid.z,
                ry: mid.a + Math.PI / 2,
                w: 0.1,
                h: 0.14,
                d: seg + 0.02,
                color: PAINT.wood,
                bevel: 0,
                ao: 0.1,
            });
    }
}

/** Horizon dressing beyond the fence: soft hills and terraced cube towers. */
export function horizon(B, S, rand, lean) {
    // Hills: low domes of deep grass, overlapping.
    const hillGeo = (S.dome ??= new THREE.SphereGeometry(
        1,
        22,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2
    ));
    const hills = lean ? 9 : 14;
    for (let k = 0; k < hills; k++) {
        const a = (k / hills) * Math.PI * 2 + rand.range(-0.15, 0.15);
        const r = rand.range(105, 150);
        B.add(
            hillGeo,
            place({
                x: Math.sin(a) * r,
                z: -6 + Math.cos(a) * r,
                ry: a,
                sx: rand.range(28, 44),
                sy: rand.range(7, 13),
                sz: rand.range(18, 26),
            }),
            {
                color: blend(PAINT.grassDeep, PAINT.leaf, rand.range(0, 0.35)),
                ao: 0,
            }
        );
    }
    // Terraced cube towns: clusters of setback blocks in candy tones,
    // broad and low, so they read as little cities on the horizon.
    const towns = lean ? 7 : 11;
    for (let k = 0; k < towns; k++) {
        const a = (k / towns) * Math.PI * 2 + rand.range(-0.12, 0.12);
        const r = rand.range(74, 96);
        const tx = Math.sin(a) * r,
            tz = -6 + Math.cos(a) * r;
        const M = place({ x: tx, z: tz, ry: a });
        const blocks = rand.int(lean ? 4 : 5, lean ? 6 : 9);
        for (let b = 0; b < blocks; b++) {
            // Taller in the middle of the town, lower to its sides.
            const u = (b / (blocks - 1) - 0.5) * 2;
            const ox = u * rand.range(9, 13) + rand.range(-1.5, 1.5);
            const oz = rand.range(-4, 4);
            let w = rand.range(4.5, 8),
                d = rand.range(4.5, 8),
                y = 0;
            const height = (1 - Math.abs(u) * 0.6) * rand.range(9, 20);
            const tiers = rand.int(2, 3);
            for (let t = 0; t < tiers; t++) {
                const h = (height / tiers) * rand.range(0.8, 1.2);
                const color = CANDY_LIST[rand.int(0, CANDY_LIST.length - 1)];
                B.box(
                    {
                        x: ox,
                        y: y + h / 2,
                        z: oz,
                        w,
                        h,
                        d,
                        color,
                        bevel: 0,
                        base: y,
                        ao: 0.3,
                    },
                    M
                );
                y += h;
                w *= rand.range(0.55, 0.8);
                d *= rand.range(0.55, 0.8);
            }
        }
    }
}
