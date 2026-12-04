// tokens-ok-file: paint for a 3D scene.
// The land as meshes: tiles of height-field chunks, finer near the route
// (where the plane flies low) and coarse far out, each chunk with a skirt so
// two resolutions meet without cracks. Colours are painted per vertex from
// what the land says the ground is (rock, paddy, sand, forest floor...).
// Also the water: the lake as one grid and the river as a ribbon, both
// carrying the water's depth for the shader.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { landMaterial, waterMaterial } from "./materials.js";
import { PAINT } from "./paint.js";
import { WATER, smooth } from "./route.js";

const C = Object.fromEntries(
    Object.entries(PAINT)
        .filter(([, v]) => typeof v === "number")
        .map(([k, v]) => [k, new THREE.Color(v)]),
);

const CHUNK = 160;
const tmpC = new THREE.Color();
const TILE = 5; // chunks per tile side (one mesh, one draw)

// Cell size by distance from the route: fine where the plane skims the
// ground, coarse on the far ridges the haze softens anyway.
function cellFor(dist) {
    if (dist < 130) return 4;
    if (dist < 330) return 8;
    if (dist < 700) return 16;
    if (dist < 1300) return 32;
    return 80;
}

/** Paint the ground at one vertex. */
function groundColor(land, x, z, info, n, out) {
    const ny = n[1];
    const noise = land.noise.fbm(x * 0.006, z * 0.006, 3);
    const fine = land.noise.n2(x * 0.05, z * 0.05);
    out.copy(C.grass).lerp(C.meadow, smooth(-0.4, 0.6, noise));
    // Drier, golden grass on sunny upper slopes and on the pass.
    out.lerp(
        C.grassDry,
        smooth(0.1, 0.8, info.slope01) * 0.6 +
            (info.zone === "pass" || info.zone === "clouds" ? 0.4 : 0),
    );
    // Forest on the hillsides: the canopy's colour seen from afar, in
    // autumn patches (the trees themselves stand on it nearer the route).
    const forest = smooth(0.08, 0.35, info.slope01);
    const autumn = land.noise.fbm(x * 0.0032 + 40, z * 0.0032, 3);
    const canopy = tmpC.copy(C.cedar).lerp(C.pine, smooth(-0.3, 0.3, fine));
    canopy
        .lerp(C.autumnRed, smooth(0.1, 0.35, autumn))
        .lerp(C.autumnGold, smooth(-0.15, -0.4, autumn));
    out.lerp(canopy, forest * 0.85);
    // Rock only on cliffs, more of it high up.
    const high = smooth(260, 420, info.h);
    const rock = Math.max(smooth(0.55, 0.38, ny), high * smooth(0.85, 0.6, ny));
    out.lerp(fine > 0 ? C.rock : C.rockDark, rock * 0.85);
    // Paddies: gold rice on the flat steps, green risers between.
    if (info.terrace > 0.02) {
        const field =
            land.noise.n2(x * 0.03, z * 0.03) > -0.35 ? C.rice : C.stubble;
        out.lerp(field, info.terrace);
    }
    // Shores and the river bank.
    const water = land.waterLevel(info.s);
    const above = info.h - water;
    if (info.lake > 0.05 || info.river > 0.01) {
        out.lerp(
            info.lake > 0.05 ? C.sand : C.pebble,
            1 - smooth(0.4, 2.6, above),
        );
    }
    if (above < -0.5) out.lerp(C.soil, 0.5);
    return out;
}

function buildChunk(land, x0, z0, size, cell, cache) {
    const n = Math.round(size / cell);
    const verts = (n + 1) * (n + 1);
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const nor = new Float32Array(verts * 3);
    const info = {};
    const c = new THREE.Color();
    // Heights on the grid plus a ring of one cell, so normals come from
    // central differences: one height per vertex instead of four more.
    const m = n + 3;
    const H = new Float32Array(m * m);
    for (let j = -1; j <= n + 1; j++)
        for (let i = -1; i <= n + 1; i++)
            if (i < 0 || j < 0 || i > n || j > n)
                H[(j + 1) * m + i + 1] = land.height(
                    x0 + i * cell,
                    z0 + j * cell,
                );
    const samples = new Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            land.sample(x0 + i * cell, z0 + j * cell, info);
            H[(j + 1) * m + i + 1] = info.h;
            samples[j * (n + 1) + i] = { ...info };
        }
    const nrm = [0, 1, 0];
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const x = x0 + i * cell,
                z = z0 + j * cell;
            const at = (j + 1) * m + i + 1;
            const k = (j * (n + 1) + i) * 3;
            const s0 = samples[j * (n + 1) + i];
            pos[k] = x;
            pos[k + 1] = s0.h;
            pos[k + 2] = z;
            const dx = H[at + 1] - H[at - 1],
                dz = H[at + m] - H[at - m];
            const len = Math.hypot(dx, 2 * cell, dz);
            nrm[0] = -dx / len;
            nrm[1] = (2 * cell) / len;
            nrm[2] = -dz / len;
            nor[k] = nrm[0];
            nor[k + 1] = nrm[1];
            nor[k + 2] = nrm[2];
            groundColor(land, x, z, s0, nrm, c);
            col[k] = c.r;
            col[k + 1] = c.g;
            col[k + 2] = c.b;
        }
    const index = [];
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const a = j * (n + 1) + i,
                b = a + 1,
                d = a + n + 1,
                e = d + 1;
            // Alternate the diagonal so slopes don't all crease one way.
            if ((i + j) & 1) index.push(a, d, b, b, d, e);
            else index.push(a, d, e, a, e, b);
        }
    // Skirts: a strip hanging down each edge, hiding cracks between
    // neighbours of different resolution.
    const skirt = Math.max(4, cell * 1.5);
    const extraPos = [],
        extraCol = [],
        extraNor = [];
    let next = verts;
    const edge = (list) => {
        for (let q = 0; q < list.length - 1; q++) {
            const a = list[q],
                b = list[q + 1];
            const ia = next++,
                ib = next++;
            extraPos.push(pos[a * 3], pos[a * 3 + 1] - skirt, pos[a * 3 + 2]);
            extraPos.push(pos[b * 3], pos[b * 3 + 1] - skirt, pos[b * 3 + 2]);
            extraCol.push(
                col[a * 3],
                col[a * 3 + 1],
                col[a * 3 + 2],
                col[b * 3],
                col[b * 3 + 1],
                col[b * 3 + 2],
            );
            extraNor.push(
                nor[a * 3],
                nor[a * 3 + 1],
                nor[a * 3 + 2],
                nor[b * 3],
                nor[b * 3 + 1],
                nor[b * 3 + 2],
            );
            index.push(a, ia, b, b, ia, ib, a, b, ia, b, ib, ia);
        }
    };
    const row = (j) => Array.from({ length: n + 1 }, (_, i) => j * (n + 1) + i);
    const column = (i) =>
        Array.from({ length: n + 1 }, (_, j) => j * (n + 1) + i);
    edge(row(0));
    edge(row(n));
    edge(column(0));
    edge(column(n));
    const P = new Float32Array(pos.length + extraPos.length);
    P.set(pos);
    P.set(extraPos, pos.length);
    const Cc = new Float32Array(col.length + extraCol.length);
    Cc.set(col);
    Cc.set(extraCol, col.length);
    // Normals from the height function, so chunk edges and skirts shade
    // exactly like their neighbours (no seams).
    const N = new Float32Array(nor.length + extraNor.length);
    N.set(nor);
    N.set(extraNor, nor.length);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
    g.setAttribute("color", new THREE.BufferAttribute(Cc, 3));
    g.setIndex(index);
    return g;
}

/** All the land, as tiles of merged chunks. */
export function buildTerrain(land, field, { onProgress } = {}) {
    const group = new THREE.Group();
    group.name = "terrain";
    const material = landMaterial();
    const { x0, z0, x1, z1 } = field.bounds;
    const q = {};
    const tiles = new Map();
    let triangles = 0;
    const nx = Math.ceil((x1 - x0) / CHUNK),
        nz = Math.ceil((z1 - z0) / CHUNK);
    for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
            const cx = x0 + i * CHUNK,
                cz = z0 + j * CHUNK;
            // Distance from the route to the chunk's nearest point (roughly).
            let d = Infinity;
            for (const [u, v] of [
                [0.5, 0.5],
                [0, 0],
                [1, 0],
                [0, 1],
                [1, 1],
            ]) {
                field.query(cx + u * CHUNK, cz + v * CHUNK, q);
                d = Math.min(d, q.d);
            }
            d = Math.max(0, d - CHUNK * 0.5);
            const g = buildChunk(land, cx, cz, CHUNK, cellFor(d), null);
            const key = `${Math.floor(i / TILE)},${Math.floor(j / TILE)}`;
            if (!tiles.has(key)) tiles.set(key, []);
            tiles.get(key).push(g);
        }
        onProgress?.((j + 1) / nz);
    }
    for (const [key, parts] of tiles) {
        const g = mergeGeometries(parts, false);
        for (const p of parts) p.dispose();
        g.computeBoundingSphere();
        triangles += g.index.count / 3;
        const mesh = new THREE.Mesh(g, material);
        mesh.name = `terrain ${key}`;
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
    }
    group.userData.triangles = triangles;
    return group;
}

/** The lake (a grid) and the river (a ribbon down the route). */
export function buildWater(land, route) {
    const group = new THREE.Group();
    group.name = "water";
    const material = waterMaterial();
    const parts = [];
    // The lake: a grid over the lake zone, only where it is wet.
    const span = route.zoneSpan("lake");
    if (span) {
        let minX = Infinity,
            maxX = -Infinity,
            minZ = Infinity,
            maxZ = -Infinity;
        const r = {};
        for (let s = 0; s <= span[1] + 200; s += 10) {
            route.at(s, r);
            const w = r.half + 120;
            minX = Math.min(minX, r.x - w);
            maxX = Math.max(maxX, r.x + w);
            minZ = Math.min(minZ, r.z - w);
            maxZ = Math.max(maxZ, r.z + w);
        }
        parts.push(waterGrid(land, minX, minZ, maxX, maxZ, 8, () => WATER));
    }
    // The river: a ribbon at the water level, following its meander.
    const pos = [],
        depth = [],
        index = [];
    const r = {};
    const info = {};
    let row = 0;
    const across = 10;
    for (let s = 0; s <= route.length; s += 4) {
        route.at(s, r);
        const half = land.riverHalf(s);
        const level = land.waterLevel(s);
        const swing = land.riverSwing(s);
        const w = half + 7;
        for (let k = 0; k <= across; k++) {
            const off = swing + (k / across - 0.5) * 2 * w;
            const x = r.x + r.rx * off,
                z = r.z + r.rz * off;
            land.sample(x, z, info);
            pos.push(x, level, z);
            depth.push(level - info.h);
        }
        if (row > 0) {
            const a0 = (row - 1) * (across + 1),
                a1 = row * (across + 1);
            for (let k = 0; k < across; k++) {
                const dk = [
                    depth[a0 + k],
                    depth[a0 + k + 1],
                    depth[a1 + k],
                    depth[a1 + k + 1],
                ];
                if (Math.max(...dk) < -0.2 || half < 0.5) continue;
                index.push(
                    a0 + k,
                    a0 + k + 1,
                    a1 + k,
                    a0 + k + 1,
                    a1 + k + 1,
                    a1 + k,
                );
            }
        }
        row++;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    rg.setAttribute("depth", new THREE.Float32BufferAttribute(depth, 1));
    rg.setIndex(index);
    parts.push(rg);
    for (const g of parts) {
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, material);
        mesh.matrixAutoUpdate = false;
        // Just above the bed's own colour where both meet.
        mesh.renderOrder = 1;
        group.add(mesh);
    }
    return group;
}

function waterGrid(land, x0, z0, x1, z1, cell, level) {
    const nx = Math.ceil((x1 - x0) / cell),
        nz = Math.ceil((z1 - z0) / cell);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    const depth = new Float32Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++)
        for (let i = 0; i <= nx; i++) {
            const x = x0 + i * cell,
                z = z0 + j * cell;
            const k = j * (nx + 1) + i;
            const y = level(x, z);
            pos[k * 3] = x;
            pos[k * 3 + 1] = y;
            pos[k * 3 + 2] = z;
            depth[k] = y - land.height(x, z);
        }
    const index = [];
    for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
            const a = j * (nx + 1) + i,
                b = a + 1,
                c = a + nx + 1,
                d = c + 1;
            if (Math.max(depth[a], depth[b], depth[c], depth[d]) < -0.3)
                continue;
            index.push(a, c, b, b, c, d);
        }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("depth", new THREE.BufferAttribute(depth, 1));
    g.setIndex(index);
    return g;
}
