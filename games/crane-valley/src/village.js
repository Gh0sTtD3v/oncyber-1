// tokens-ok-file: paint for a 3D scene.
// The village and everything people built in the valley: where it stands
// (a layout made from the seed, pure numbers) and what it looks like (one
// geometry per kind of building, drawn as instances).
//
//   - townhouses in rows along two streets either side of the river
//   - farmhouses with thick thatch on the terraces, storehouses beside them
//   - rice drying racks on the paddies
//   - the shrine on its hill, and its path of red gates climbing beside the
//     flight path
//   - a five-storey pagoda at the village's north end
//   - an arched bridge over the river, a stone one on the terraces
//   - the jetty and fishing boats on the lake
import * as THREE from "three/webgpu";
import { Builder, at } from "./geo.js";
import { propMaterial } from "./materials.js";
import { PAINT } from "./paint.js";
import { START_AT, WATER } from "./route.js";

const P = PAINT;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ shapes

const SHAPES = {
    townhouse() {
        const b = new Builder();
        b.box(6, 3.4, 9, at(0, -2, 0), P.woodDark);
        b.box(6.05, 1.0, 9.05, at(0, 1.4, 0), P.wood);
        // Upper storey: plaster with a small window band.
        b.box(5.6, 2.6, 8.4, at(0, 2.4, 0.2), P.plaster);
        b.box(5.65, 0.7, 2.2, at(0, 3.3, -4.0), P.woodDark);
        // The eave between storeys.
        b.gable(6.2, 1.4, 0.45, 0.3, at(0, 2.3, -4.6), P.tile, {
            curve: 0.4,
            thick: 0.15,
        });
        // Lattice front: a few slats.
        for (let i = -2; i <= 2; i++)
            b.box(0.12, 2.2, 0.1, at(i * 0.9, 0.0, -4.52), P.woodLight);
        b.box(1.4, 1.2, 0.08, at(1.8, 0.9, -4.55), P.banner);
        // Main roof, ridge along the depth (gable to the street).
        b.gable(
            8.4,
            5.6,
            1.9,
            0.55,
            at(0, 5.0, 0.2, 0, Math.PI / 2, 0),
            P.tile,
            { curve: 0.6, thick: 0.25 },
        );
        b.box(0.35, 0.35, 9.4, at(0, 6.75, 0.2), P.tileWarm);
        return b.geometry();
    },
    smallhouse() {
        const b = new Builder();
        b.box(6.5, 4.6, 7, at(0, -2, 0), P.plaster);
        b.box(6.55, 1.0, 7.05, at(0, -2, 0), P.woodDark);
        b.box(1.2, 1.8, 0.08, at(-1.5, 0.2, -3.53), P.woodDark);
        b.box(2.2, 1.0, 0.08, at(1.4, 1.0, -3.53), P.paper);
        b.gable(6.5, 7, 2.2, 0.7, at(0, 2.6, 0), P.tileWarm, {
            curve: 0.5,
            thick: 0.22,
        });
        return b.geometry();
    },
    farmhouse() {
        const b = new Builder();
        b.box(9, 5.2, 13, at(0, -2.5, 0), P.woodDark);
        b.box(9.05, 1.6, 13.05, at(0, -0.4, 0), P.plaster);
        b.box(2.2, 2, 0.1, at(0, 0, -6.55), P.woodLight);
        // The thick thatched roof: steep, hipped, with a small gable vent.
        b.hip(9, 13, 6.4, 1.1, 6, at(0, 2.7, 0), P.thatch);
        b.box(2.2, 0.6, 7.6, at(0, 8.6, 0), P.woodDark);
        b.gable(2.4, 3, 1.0, 0.2, at(0, 9.1, 0, 0, Math.PI / 2, 0), P.thatch, {
            thick: 0.3,
        });
        return b.geometry();
    },
    storehouse() {
        const b = new Builder();
        b.box(5, 6.5, 7, at(0, -2, 0), P.plaster);
        b.box(5.06, 1.5, 7.06, at(0, -2, 0), P.woodDark);
        b.box(1.0, 1.0, 0.1, at(0, 2.6, -3.55), P.woodDark);
        b.gable(5, 7, 1.8, 0.6, at(0, 4.4, 0, 0, Math.PI / 2, 0), P.tile, {
            curve: 0.4,
            thick: 0.35,
        });
        return b.geometry();
    },
    rack() {
        const b = new Builder();
        for (const x of [-3.6, -1.2, 1.2, 3.6])
            b.cyl(0.08, 0.08, 2.4, 4, at(x, 0, 0), P.woodLight);
        b.cyl(
            0.06,
            0.06,
            7.6,
            4,
            at(-3.8, 2.05, 0, 0, 0, -Math.PI / 2),
            P.woodLight,
        );
        b.box(7.6, 1.3, 0.55, at(0, 0.9, 0), P.stubble);
        for (let i = 0; i < 9; i++)
            b.box(
                0.6,
                0.5,
                0.7,
                at(-3.4 + i * 0.85, 0.65, 0, 0.15, 0, 0),
                P.rice,
            );
        return b.geometry();
    },
    torii() {
        const b = new Builder();
        for (const s of [-1, 1]) {
            b.cyl(0.32, 0.36, 6.4, 10, at(s * 2.6, 0, 0), P.shrine);
            b.cyl(0.42, 0.42, 0.55, 10, at(s * 2.6, 0, 0), P.woodDark);
        }
        b.box(6.4, 0.45, 0.5, at(0, 5.0, 0), P.shrine);
        // The top beam: a slight upward curve at the ends.
        for (let i = -4; i <= 4; i++) {
            const x = i * 1.0;
            const lift = Math.pow(Math.abs(i) / 4, 2) * 0.45;
            b.box(
                1.05,
                0.55,
                0.75,
                at(x, 6.2 + lift, 0, 0, 0, Math.sign(i) * lift * 0.25),
                P.woodDark,
            );
        }
        b.box(8.4, 0.5, 0.65, at(0, 5.8, 0), P.shrine);
        return b.geometry();
    },
    boat() {
        const b = new Builder();
        b.box(1.6, 0.6, 5.2, at(0, -0.1, 0), P.woodLight);
        b.box(1.2, 0.5, 1.2, at(0, -0.4, -2.7, 0.6, 0, 0), P.woodLight);
        b.box(1.3, 0.2, 4.6, at(0, 0.45, 0.1), P.wood);
        b.box(0.08, 0.08, 3.4, at(0.7, 0.75, 0.3, 0.6, 0, 0), P.woodDark);
        return b.geometry();
    },
    shrineHall() {
        const b = new Builder();
        b.box(14, 1.2, 12, at(0, -1, 0), P.stone);
        for (const x of [-5, -1.7, 1.7, 5])
            for (const z of [-4.5, 4.5])
                b.cyl(0.3, 0.3, 4.4, 8, at(x, 0.2, z), P.shrine);
        b.box(10, 3.6, 8, at(0, 0.6, 0), P.plaster);
        b.box(10.1, 0.5, 8.1, at(0, 4.0, 0), P.shrine);
        b.gable(11, 9, 3.6, 1.8, at(0, 4.6, 0), P.tile, {
            curve: 1.0,
            thick: 0.35,
        });
        b.box(0.5, 0.5, 13.5, at(0, 8.15, 0, 0, Math.PI / 2, 0), P.woodDark);
        // A smaller front roof over the steps.
        b.gable(5, 3.2, 1.2, 0.5, at(0, 3.8, -5.4, 0, 0, 0), P.tile, {
            curve: 0.8,
            thick: 0.25,
        });
        for (const x of [-1.8, 1.8])
            b.cyl(0.22, 0.22, 3.6, 8, at(x, 0.2, -6.6), P.shrine);
        return b.geometry();
    },
    pagoda() {
        const b = new Builder();
        b.box(9, 1.6, 9, at(0, -1, 0), P.stone);
        let y = 0.6;
        for (let i = 0; i < 5; i++) {
            const w = 6.2 - i * 0.7;
            const h = i === 0 ? 4.2 : 3.2;
            b.box(w, h, w, at(0, y, 0), i % 2 ? P.plaster : P.shrine);
            b.box(w + 0.1, 0.5, w + 0.1, at(0, y + h - 0.6, 0), P.shrine);
            const roofW = w + 4.2 - i * 0.2;
            // Four-sided roof: two gables crossed reads well from afar.
            b.hip(roofW, roofW, 1.6, 0, 0.1, at(0, y + h, 0), P.tile);
            b.box(
                roofW + 0.2,
                0.35,
                roofW + 0.2,
                at(0, y + h - 0.1, 0),
                P.woodDark,
            );
            y += h + 1.0;
        }
        // The finial.
        b.cyl(0.18, 0.22, 7.5, 8, at(0, y, 0), P.woodDark);
        for (let k = 0; k < 7; k++)
            b.cyl(
                0.55,
                0.55,
                0.12,
                10,
                at(0, y + 1.2 + k * 0.75, 0),
                P.autumnGold,
            );
        return b.geometry();
    },
    archBridge() {
        const b = new Builder();
        const n = 14,
            span = 34;
        for (let i = 0; i < n; i++) {
            const t0 = i / n,
                t1 = (i + 1) / n;
            const z0 = (t0 - 0.5) * span,
                z1 = (t1 - 0.5) * span;
            const y0 = Math.sin(Math.PI * t0) * 4,
                y1 = Math.sin(Math.PI * t1) * 4;
            const len = Math.hypot(z1 - z0, y1 - y0);
            const ang = Math.atan2(y1 - y0, z1 - z0);
            b.box(
                4.2,
                0.4,
                len + 0.05,
                at(0, (y0 + y1) / 2 - 0.2, (z0 + z1) / 2, -ang, 0, 0),
                P.woodLight,
            );
            for (const s of [-1, 1]) {
                b.box(
                    0.16,
                    0.9,
                    len,
                    at(s * 2.0, (y0 + y1) / 2 + 0.2, (z0 + z1) / 2, -ang, 0, 0),
                    P.shrine,
                );
                if (i % 3 === 0)
                    b.cyl(0.12, 0.12, 1.4, 6, at(s * 2.0, y0, z0), P.shrine);
            }
        }
        for (const z of [-8, 0, 8])
            for (const s of [-1, 1])
                b.cyl(
                    0.25,
                    0.25,
                    7,
                    6,
                    at(
                        s * 1.6,
                        -6 + Math.sin(Math.PI * (z / span + 0.5)) * 4,
                        z,
                    ),
                    P.woodDark,
                );
        return b.geometry();
    },
    stoneBridge() {
        const b = new Builder();
        const n = 10,
            span = 24;
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const z = (t - 0.5) * span;
            const y = Math.sin(Math.PI * t) * 2.6;
            b.box(3.6, 0.8, span / n + 0.1, at(0, y - 0.6, z), P.stone);
            b.box(3.4, y + 3.5, span / n + 0.05, at(0, -4, z), 0xa49b8e);
        }
        return b.geometry();
    },
    jetty() {
        const b = new Builder();
        b.box(3, 0.3, 26, at(0, 0.6, 0), P.woodLight);
        for (let z = -12; z <= 12; z += 4)
            for (const s of [-1, 1])
                b.cyl(0.18, 0.18, 4, 6, at(s * 1.4, -3, z), P.woodDark);
        b.box(5, 2.6, 4, at(0, 0.8, 14), P.wood);
        b.gable(5, 4, 1.4, 0.5, at(0, 3.4, 14), P.tileWarm, { curve: 0.3 });
        return b.geometry();
    },
};

// ------------------------------------------------------------------ layout

/**
 * Where everything stands. `route`, `land` and a seeded `random`; returns
 * lists of placements and a test for "is this ground taken" (trees ask it).
 */
export function layoutVillage({ route, land, random }) {
    const items = {
        townhouse: [],
        smallhouse: [],
        farmhouse: [],
        storehouse: [],
        rack: [],
        torii: [],
        boat: [],
        shrineHall: [],
        pagoda: [],
        archBridge: [],
        stoneBridge: [],
        jetty: [],
    };
    const taken = new Map();
    const CELL = 6;
    const mark = (x, z, rad) => {
        for (
            let j = Math.floor((z - rad) / CELL);
            j <= Math.floor((z + rad) / CELL);
            j++
        )
            for (
                let i = Math.floor((x - rad) / CELL);
                i <= Math.floor((x + rad) / CELL);
                i++
            )
                taken.set(`${i},${j}`, true);
    };
    const isTaken = (x, z) =>
        taken.has(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    const r = {};
    const info = {};
    const place = (
        kind,
        x,
        z,
        yaw,
        { scale = 1, rad = 6, sink = 0, y, tint } = {},
    ) => {
        const h = y ?? land.height(x, z);
        items[kind].push({ x, y: h - sink, z, yaw, scale, tint });
        mark(x, z, rad);
    };
    const flatEnough = (x, z, rad) => {
        const hs = [
            [0, 0],
            [rad, 0],
            [-rad, 0],
            [0, rad],
            [0, -rad],
        ].map(([dx, dz]) => land.height(x + dx, z + dz));
        return Math.max(...hs) - Math.min(...hs);
    };
    const pointAt = (s, side) => {
        route.at(s, r);
        return [r.x + r.rx * side, r.z + r.rz * side, r];
    };
    const wet = (x, z) => {
        land.sample(x, z, info);
        return info.h < land.waterLevel(info.s) + 0.6 || info.river > 0.05;
    };

    // Townhouses: two streets along the river through the village.
    const village = route.zoneSpan("village");
    if (village) {
        const [a, b] = village;
        for (const side of [-1, 1]) {
            for (const street of [38, 66]) {
                let s = a + 30 + random() * 8;
                while (s < b - 20) {
                    const swing = land.riverSwing(s);
                    const off = swing + side * street;
                    const [x, z, rr] = pointAt(s, off);
                    const facing =
                        rr.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
                    const kind =
                        random() < 0.72
                            ? "townhouse"
                            : random() < 0.6
                              ? "smallhouse"
                              : "storehouse";
                    if (
                        !wet(x, z) &&
                        flatEnough(x, z, 4) < 5 &&
                        !isTaken(x, z)
                    ) {
                        place(kind, x, z, facing + (random() - 0.5) * 0.06, {
                            rad: 5,
                            sink: 0.3,
                        });
                    }
                    s +=
                        kind === "townhouse"
                            ? 7 + random() * 2.5
                            : 9 + random() * 4;
                    if (random() < 0.08) s += 14; // a lane
                }
            }
        }
        // The arched bridge where the route crosses the village's middle.
        const sm = (a + b) / 2;
        const [bx, bz, br] = pointAt(sm, land.riverSwing(sm));
        place("archBridge", bx, bz, br.heading + Math.PI / 2, {
            y: land.waterLevel(sm) + 2.6,
            rad: 8,
        });
        // The pagoda: north end, beside the route, tall in the plane's eye line.
        const sp = b - 40;
        const [px, pz] = pointAt(sp, -58);
        place("pagoda", px, pz, random() * TAU, { rad: 10, sink: 0.5 });
    }

    // Farms on the terraces: farmhouses, storehouses, drying racks.
    const terr = route.zoneSpan("terraces");
    if (terr) {
        const [a, b] = terr;
        for (let s = a + 20; s < b; s += 22 + random() * 20) {
            for (const side of [-1, 1]) {
                if (random() < 0.35) continue;
                const off = side * (55 + random() * 90);
                const [x, z, rr] = pointAt(s, off);
                if (wet(x, z) || isTaken(x, z) || flatEnough(x, z, 6) > 4)
                    continue;
                place("farmhouse", x, z, rr.heading + (random() - 0.5) * 0.5, {
                    rad: 9,
                    sink: 0.5,
                });
                if (random() < 0.6) {
                    const [x2, z2] = [
                        x + Math.cos(rr.heading) * 11,
                        z - Math.sin(rr.heading) * 11,
                    ];
                    if (!wet(x2, z2) && flatEnough(x2, z2, 3) < 3.5)
                        place("storehouse", x2, z2, rr.heading, {
                            rad: 4,
                            sink: 0.4,
                        });
                }
            }
        }
        // Racks on the paddies.
        for (let s = a; s < b; s += 9 + random() * 10) {
            const off = (random() < 0.5 ? -1 : 1) * (25 + random() * 120);
            const [x, z, rr] = pointAt(s, off);
            land.sample(x, z, info);
            if (info.terrace > 0.5 && !isTaken(x, z))
                place(
                    "rack",
                    x,
                    z,
                    rr.heading + Math.PI / 2 + (random() - 0.5) * 0.3,
                    { rad: 3, sink: 0.1 },
                );
        }
        const sb = a + (b - a) * 0.55;
        const [sx, sz, sr] = pointAt(sb, land.riverSwing(sb));
        place("stoneBridge", sx, sz, sr.heading + Math.PI / 2, {
            y: land.waterLevel(sb) + 1.8,
            rad: 6,
        });
    }

    // The shrine: its hall on the hill, red gates climbing to it.
    const shrine = route.zoneSpan("shrine");
    if (shrine) {
        const [a, b] = shrine;
        const side = 20;
        const s0 = a - 70,
            s1 = b - 10;
        for (let s = s0; s < s1; s += 7.5) {
            const [x, z, rr] = pointAt(s, side + Math.sin(s * 0.012) * 6);
            if (wet(x, z)) continue;
            place("torii", x, z, rr.heading, { rad: 2.5, sink: 0.2 });
        }
        const [hx, hz, hr] = pointAt(s1 + 26, side + 10);
        place("shrineHall", hx, hz, hr.heading + Math.PI, {
            rad: 12,
            sink: 0.6,
        });
    }

    // The lake: the jetty where the flight starts, boats about.
    const lake = route.zoneSpan("lake");
    if (lake) {
        const [jx, jz, jr] = pointAt(START_AT, -14);
        items.jetty.push({ x: jx, y: WATER, z: jz, yaw: jr.heading, scale: 1 });
        for (let i = 0; i < 9; i++) {
            const s = lake[0] + 60 + random() * (lake[1] - 120);
            const off = (random() < 0.5 ? -1 : 1) * (40 + random() * 140);
            const [x, z] = pointAt(s, off);
            if (land.height(x, z) < WATER - 1.2)
                items.boat.push({
                    x,
                    y: WATER + 0.25,
                    z,
                    yaw: random() * TAU,
                    scale: 1,
                });
        }
    }
    return { items, isTaken };
}

// ------------------------------------------------------------------ meshes

export function buildVillage(layout, random) {
    const group = new THREE.Group();
    group.name = "village";
    const mat = propMaterial({ grain: 0.6, side: THREE.DoubleSide });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    let count = 0;
    for (const [kind, list] of Object.entries(layout.items)) {
        if (!list.length) continue;
        const geometry = SHAPES[kind]();
        const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
        list.forEach((it, i) => {
            q.setFromAxisAngle(up, it.yaw);
            pos.set(it.x, it.y, it.z);
            sc.setScalar(it.scale ?? 1);
            m.compose(pos, q, sc);
            mesh.setMatrixAt(i, m);
            mesh.setColorAt(
                i,
                new THREE.Color().setHSL(0, 0, 0.9 + random() * 0.18),
            );
        });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        mesh.name = kind;
        group.add(mesh);
        count += list.length;
    }
    group.userData.count = count;
    return group;
}
