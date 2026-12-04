// tokens-ok-file: paint for a 3D scene.
// The valley's trees and bamboo: shapes for each kind at three levels of
// detail, and where they grow. Species follow the valley's zones (pines on
// the lake shore, cedars in the gorge, maples and ginkgo round the village
// and the shrine, bamboo before the pass), density follows the slope, and
// nothing grows in the flight corridor, the water, the paddies or the
// village's own plots.
import * as THREE from "three/webgpu";
import { Builder, at } from "./geo.js";
import { propMaterial } from "./materials.js";
import { PAINT } from "./paint.js";
import { createScatter } from "./scatter.js";
import { smooth } from "./route.js";

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

function crown(b, blobs, detail, color, centre, rough = 0.25) {
    for (const [x, y, z, r, sx = 1, sy = 1, sz = 1] of blobs)
        b.blob(r, detail, at(x, y, z, 0, (x + z) * 3, 0, sx, sy, sz), color, {
            normalFrom: centre,
            rough,
        });
}

const SHAPES = {
    cedar(lod) {
        const b = new Builder();
        const sides = [8, 6, 5][lod];
        if (lod < 2) b.cyl(0.32, 0.42, 5, 5, null, PAINT.bark);
        const layers =
            lod === 0
                ? [
                      [3.2, 6, 3],
                      [2.6, 5.2, 6.2],
                      [1.9, 4.6, 9.2],
                      [1.1, 3.8, 12],
                  ]
                : lod === 1
                  ? [
                        [3.0, 9, 3.2],
                        [1.6, 6, 9],
                    ]
                  : [[3.0, 13.5, 2.5]];
        for (const [r, h, y] of layers)
            b.cone(r, h, sides, at(0, y, 0), PAINT.cedar, {
                normalFrom: v3(0, y + h * 0.25, 0),
                rough: 0.45,
            });
        return b.geometry();
    },
    pine(lod) {
        const b = new Builder();
        if (lod < 2) {
            b.cyl(0.22, 0.35, 4.5, 5, at(0, 0, 0, 0, 0, 0.12), PAINT.bark);
            b.cyl(
                0.16,
                0.22,
                3.2,
                5,
                at(0.55, 4.3, 0, 0, 0, -0.35),
                PAINT.bark,
            );
        }
        const blobs =
            lod === 0
                ? [
                      [0.6, 7.6, 0, 1.9, 1.8, 0.55, 1.5],
                      [-1.2, 5.2, 0.6, 1.6, 1.9, 0.5, 1.4],
                      [1.8, 5.8, -0.5, 1.4, 1.7, 0.5, 1.3],
                      [0.1, 9.1, 0.2, 1.2, 1.5, 0.5, 1.3],
                  ]
                : lod === 1
                  ? [
                        [0.4, 7.2, 0, 2.2, 1.9, 0.7, 1.6],
                        [-0.8, 5.2, 0.5, 1.7, 1.8, 0.6, 1.4],
                    ]
                  : [[0.2, 6.6, 0, 2.6, 1.7, 0.95, 1.5]];
        crown(b, blobs, lod === 0 ? 1 : 0, PAINT.pine, v3(0, 6.4, 0), 0.35);
        return b.geometry();
    },
    maple: (lod) => roundTree(lod, PAINT.maple, 1),
    mapleOrange: (lod) => roundTree(lod, PAINT.mapleOrange, 0.95),
    ginkgo(lod) {
        const b = new Builder();
        if (lod < 2) b.cyl(0.24, 0.36, 4, 5, null, PAINT.barkLight);
        const blobs =
            lod === 0
                ? [
                      [0, 5.2, 0, 2.4],
                      [0, 7.6, 0, 1.9],
                      [0, 9.4, 0, 1.2],
                      [1.2, 6, 0.5, 1.4],
                      [-1.1, 6.4, -0.6, 1.4],
                  ]
                : lod === 1
                  ? [
                        [0, 5.6, 0, 2.5],
                        [0, 8.4, 0, 1.7],
                    ]
                  : [[0, 6.6, 0, 2.6, 1, 1.5, 1]];
        crown(b, blobs, lod === 0 ? 1 : 0, PAINT.ginkgo, v3(0, 6.6, 0));
        return b.geometry();
    },
    broadleaf: (lod) => roundTree(lod, PAINT.broadleaf, 1.25),
    persimmon(lod) {
        const g = roundTree(lod, PAINT.persimmon, 0.85, (b) => {
            if (lod > 0) return;
            // Fruit: orange dots hanging in the crown.
            for (let i = 0; i < 14; i++) {
                const a = i * 2.4,
                    r = 2.2 + (i % 3) * 0.35;
                b.blob(
                    0.22,
                    0,
                    at(Math.cos(a) * r, 4.2 + (i % 4) * 0.7, Math.sin(a) * r),
                    PAINT.persimmonFruit,
                );
            }
        });
        return g;
    },
    bamboo(lod) {
        const b = new Builder();
        const stalks = lod === 0 ? 7 : 4;
        for (let i = 0; i < stalks; i++) {
            const a = i * 2.39,
                r = 0.5 + (i % 3) * 0.35;
            const x = Math.cos(a) * r,
                z = Math.sin(a) * r;
            const h = 11 + (i % 4) * 1.5;
            const lean = 0.06 + (i % 3) * 0.03;
            b.cyl(
                0.08,
                0.11,
                h,
                lod === 0 ? 5 : 3,
                at(x, 0, z, Math.cos(a) * lean, 0, -Math.sin(a) * lean),
                i % 2 ? PAINT.bamboo : PAINT.grass,
            );
            if (lod === 0)
                for (let k = 0; k < 3; k++)
                    b.blob(
                        1.1,
                        0,
                        at(
                            x + Math.cos(a) * (h * lean + k * 0.3),
                            h - 1.5 - k * 1.8,
                            z - Math.sin(a) * (h * lean),
                        ),
                        PAINT.bamboo,
                        {
                            normalFrom: v3(0, h, 0),
                            rough: 0.4,
                        },
                    );
            else
                b.blob(
                    1.5,
                    0,
                    at(x * 1.5, h - 2, z * 1.5, 0, 0, 0, 1, 1.6, 1),
                    PAINT.bamboo,
                    { normalFrom: v3(0, h - 3, 0), rough: 0.4 },
                );
        }
        return b.geometry();
    },
};

function roundTree(lod, colour, size = 1, extra) {
    const b = new Builder();
    const s = size;
    if (lod < 2) {
        b.cyl(0.22 * s, 0.34 * s, 3.4 * s, 5, null, PAINT.bark);
        if (lod === 0)
            b.cyl(
                0.12 * s,
                0.18 * s,
                2 * s,
                4,
                at(0, 2.6 * s, 0, 0.5, 0.8, 0.4),
                PAINT.bark,
            );
    }
    const blobs =
        lod === 0
            ? [
                  [0, 5.0, 0, 2.6],
                  [1.7, 4.4, 0.6, 1.9],
                  [-1.6, 4.6, -0.5, 1.9],
                  [0.4, 4.3, -1.8, 1.8],
                  [-0.4, 6.6, 0.4, 1.7],
                  [-0.5, 4.2, 1.7, 1.6],
              ]
            : lod === 1
              ? [
                    [0, 4.9, 0, 2.8],
                    [0.8, 4.4, 0.8, 2.1],
                    [-0.6, 6.2, -0.4, 1.8],
                ]
              : [[0, 5.1, 0, 3.1, 1.1, 0.9, 1.1]];
    crown(
        b,
        blobs.map(([x, y, z, r, ...k]) => [x * s, y * s, z * s, r * s, ...k]),
        lod === 0 ? 1 : 0,
        colour,
        v3(0, 5 * s, 0),
        0.2,
    );
    extra?.(b);
    return b.geometry();
}

const KINDS = [
    "cedar",
    "pine",
    "maple",
    "mapleOrange",
    "ginkgo",
    "broadleaf",
    "persimmon",
    "bamboo",
];
const LODS = [130, 380, 900];

/** Which kinds grow in a zone, with weights. */
const MIX = {
    lake: { pine: 5, broadleaf: 3, maple: 1.5, mapleOrange: 1, cedar: 2 },
    gorge: {
        cedar: 6,
        maple: 2.2,
        mapleOrange: 1.5,
        broadleaf: 1,
        ginkgo: 0.5,
    },
    terraces: {
        persimmon: 2,
        broadleaf: 3,
        cedar: 3,
        maple: 1.2,
        mapleOrange: 1.2,
        ginkgo: 0.8,
    },
    village: {
        maple: 2.5,
        mapleOrange: 2,
        ginkgo: 1.5,
        cedar: 3,
        broadleaf: 2,
        persimmon: 1,
    },
    shrine: { cedar: 5, maple: 3, mapleOrange: 2, ginkgo: 1 },
    bamboo: { bamboo: 7, cedar: 2, maple: 0.8 },
    pass: { pine: 4, cedar: 1, mapleOrange: 0.6 },
    clouds: { pine: 1 },
};

function pickKind(zone, r) {
    const mix = MIX[zone] ?? MIX.gorge;
    let total = 0;
    for (const w of Object.values(mix)) total += w;
    let x = r * total;
    for (const [k, w] of Object.entries(mix)) {
        x -= w;
        if (x <= 0) return k;
    }
    return "cedar";
}

export function buildTrees({ land, route, field, random, blocked }) {
    const leafy = propMaterial({ wind: 1, grain: 0.9 });
    const kinds = KINDS.map((name) => ({
        name,
        lods: LODS.map((far, lod) => ({
            geometry: SHAPES[name](lod),
            material: leafy,
            far,
            shadow: lod === 0,
            max: [5000, 12000, 24000][lod],
        })),
    }));
    const scatter = createScatter(kinds);
    // For the flight: trees near the route, in a grid, to bump into.
    const near = new Map();
    const CELL = 16;
    const info = {};
    const q = {};
    const r = {};
    const step = 7.5;
    const { x0, z0, x1, z1 } = field.bounds;
    for (let z = z0; z < z1; z += step) {
        for (let x = x0; x < x1; x += step) {
            field.query(x, z, q);
            if (q.d > 700) continue;
            const px = x + (random() - 0.5) * step * 0.9,
                pz = z + (random() - 0.5) * step * 0.9;
            land.sample(px, pz, info);
            const zone = info.zone;
            if (zone === "clouds") continue;
            const water = land.waterLevel(info.s);
            if (
                info.h < water + 0.8 ||
                info.terrace > 0.25 ||
                info.river > 0.05
            )
                continue;
            if (info.h > 360) continue;
            if (blocked?.(px, pz)) continue;
            // Density: thin on the valley floor, thick on the slopes,
            // with clearings, thinning far from the route.
            const slope = info.slope01;
            const clearing = land.noise.fbm(px * 0.01 + 3, pz * 0.01, 2);
            let density = 0.12 + 0.85 * smooth(0.02, 0.3, slope);
            if (zone === "bamboo")
                density = Math.max(
                    density,
                    0.9 * (1 - smooth(80, 140, info.d)),
                );
            if (zone === "pass") density *= 0.35;
            density *= smooth(-0.55, -0.05, clearing);
            density *= 1 - smooth(380, 700, info.d) * 0.6;
            if (random() > density) continue;
            // Cliffs stay bare (checked after the cheap tests: four heights).
            if (land.normal(px, pz, 3)[1] < 0.6) continue;
            const kind = pickKind(zone, random());
            // The corridor: nothing tall right under the flight path.
            route.at(info.s, r);
            const side = Math.abs(land.sideOf(px, pz, r));
            const size =
                kind === "bamboo"
                    ? 0.85 + random() * 0.4
                    : 0.75 + random() * 0.6;
            const height =
                (kind === "cedar" ? 15 : kind === "bamboo" ? 13 : 9) * size;
            const flightFloor = r.y - (r.clear - 5);
            if (side < r.lane + 6 && info.h + height > flightFloor - 2)
                continue;
            if (side < 12) continue;
            const tint = new THREE.Color().setHSL(0, 0, 0.82 + random() * 0.3);
            if (kind === "maple" || kind === "mapleOrange")
                tint.offsetHSL((random() - 0.5) * 0.04, 0, 0);
            scatter.add(
                kind,
                px,
                info.h - 0.3,
                pz,
                random() * Math.PI * 2,
                size,
                tint,
            );
            if (side < r.lane + 30) {
                const key = `${Math.floor(px / CELL)},${Math.floor(pz / CELL)}`;
                if (!near.has(key)) near.set(key, []);
                near.get(key).push({
                    x: px,
                    z: pz,
                    y0: info.h,
                    y1: info.h + height,
                    r: (kind === "cedar" ? 2.6 : 2.4) * size,
                });
            }
        }
    }
    scatter.seal();
    /** A tree the plane at `p` touches, if any. */
    function hit(p, pad = 1.2) {
        const cx = Math.floor(p.x / CELL),
            cz = Math.floor(p.z / CELL);
        for (let j = cz - 1; j <= cz + 1; j++)
            for (let i = cx - 1; i <= cx + 1; i++) {
                const list = near.get(`${i},${j}`);
                if (!list) continue;
                for (const t of list) {
                    const dx = p.x - t.x,
                        dz = p.z - t.z;
                    const rr = t.r + pad;
                    if (
                        dx * dx + dz * dz < rr * rr &&
                        p.y > t.y0 &&
                        p.y < t.y1 + pad
                    )
                        return t;
                }
            }
        return null;
    }
    return { scatter, hit };
}
