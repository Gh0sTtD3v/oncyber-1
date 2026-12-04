// tokens-ok-file: paint for a 3D scene (city lights).
// The city around the track, from the same seed: the notnyc kit's blocks
// and street props laid out on a grid far past the track, each turned in
// quarter turns, with towers built here from the same kit's facade
// textures between them, neon on their ledges and holograms over some
// roofs. Every kit part is one InstancedMesh, every procedural building
// is merged by material, so the whole city is a few dozen draw calls.
// Nothing stands in the track's way: each lot asks how low the road runs
// over it and keeps under that.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createRandom } from "./rng.js";
import {
    PAINT,
    groundMaterial,
    kitFacadeMaterial,
    kitMaterial,
    neon,
    structureMaterial,
    toon,
} from "./materials.js";

export const BLOCK = 52; // street grid spacing, metres
export const STREET = 12; // street width
const LOT = BLOCK - STREET - 3; // a block's inside, within its sidewalks
const MARGIN = 360; // how far the city reaches past the track

/** The kit: the notnyc city's GLB, unlit textured parts. */
export const KIT_URL =
    "https://cyber.mypinata.cloud/ipfs/QmSsc3SN5pKJTf9mme56K9zWTWrzppeYXh4wwMAVhbF5gu?filename=1686212510-notnycrscale-mid.glb";

/** Parts we never place: other companies' marks. */
const LEFT_OUT = new Set([
    "nintendo",
    "mac",
    "sega",
    "manifold_logo",
    "aotm",
    "notnyc_logo",
]);
const BLOCKS = ["block_0", "block_1", "block_2", "buildingramp"];
const STREET_PROPS = [
    "distributor_0",
    "distributor_1",
    "bite",
    "garbage",
    "map",
];
const HOLOS = ["oncyber_logo", "jap_writing_1", "jap_writing_2"];

/**
 * Facades for the towers built here: a rectangle of a kit atlas (u0, v0,
 * u1, v1, as the GLB samples it) and how many metres one repeat covers.
 * `image` names the kit part whose texture it comes from.
 */
export const FACADES = [
    { image: "building_2", rect: [0.0, 0.02, 0.95, 0.24], tile: [16, 3.7] },
    { image: "building_1", rect: [0.6, 0.45, 0.81, 0.97], tile: [4, 10] },
    { image: "building_0", rect: [0.0, 0.16, 0.3, 0.37], tile: [8, 6] },
];
const LEDGES = [PAINT.cyan, PAINT.magenta, PAINT.blue];

/**
 * Signs from the kit's billboard atlases, hung on the towers built here so
 * they wear the same ads and lettering as the kit's own buildings. `rect`
 * is u0, v0, u1, v1 as the GLB samples it (v down the image); `tall` signs
 * hang vertically.
 */
const SIGNS = [
    { image: "billboard_0_screen", rect: [0.04, 0.14, 0.51, 0.39] },
    { image: "billboard_0_screen", rect: [0.84, 0.08, 0.96, 0.51], tall: true },
    { image: "billboard_0_screen", rect: [0.38, 0.55, 0.5, 0.79], tall: true },
    { image: "billboard_1_screen", rect: [0.02, 0.37, 0.23, 0.76], tall: true },
    { image: "billboard_1_screen", rect: [0.23, 0.12, 0.7, 0.29] },
    { image: "billboard_2_screen", rect: [0.64, 0.12, 0.84, 0.43], tall: true },
    { image: "billboard_2_screen", rect: [0.84, 0.66, 0.98, 0.96], tall: true },
    { image: "billboard_2_screen", rect: [0.36, 0.26, 0.58, 0.5] },
];
const SIGN_IMAGES = [...new Set(SIGNS.map((s) => s.image))];

/** A sign quad on one wall of a box, facing out, uv over the sign's rect. */
function signQuad(sign, box, side, along, y, width, height) {
    const [u0, v0, u1, v1] = sign.rect;
    const nx = [0, 1, 0, -1][side],
        nz = [1, 0, -1, 0][side];
    const face = side % 2 ? box.w : box.d; // the box's depth along the normal
    const out = face / 2 + 0.25;
    // Along the wall, left to right as seen from outside.
    const ax = -nz,
        az = nx;
    const cx = box.x + nx * out + ax * along,
        cz = box.z + nz * out + az * along;
    const pos = [],
        uv = [];
    for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
    ]) {
        pos.push(
            cx + (ax * a * width) / 2,
            y + ((b + 1) * height) / 2,
            cz + (az * a * width) / 2
        );
        uv.push(a < 0 ? u0 : u1, b < 0 ? v1 : v0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute(
            [nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz],
            3
        )
    );
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    return g;
}

let kitPromise = null;

/**
 * Load the kit once per page: each top-level node is a type (a block, a
 * prop, a sign), its meshes the parts, recentred so the footprint sits on
 * the origin with its foot at y 0. Resolves null if it can't be loaded;
 * the city is then built from procedural towers alone.
 */
export function loadKit(url = KIT_URL) {
    kitPromise ??= new GLTFLoader()
        .loadAsync(url)
        .then((gltf) => readKit(gltf.scene))
        .catch((err) => {
            console.warn(
                "[loop-rally] city kit unavailable:",
                err?.message ?? err
            );
            kitPromise = null;
            return null;
        });
    return kitPromise;
}

function readKit(scene) {
    scene.updateMatrixWorld(true);
    const types = new Map();
    const materials = new Map();
    const maps = new Map();
    const box = new THREE.Box3();
    for (const root of scene.children) {
        if (LEFT_OUT.has(root.name)) continue;
        const inverse = root.matrixWorld.clone().invert();
        const parts = [];
        box.makeEmpty();
        root.traverse((o) => {
            if (!o.isMesh || /collision/.test(o.name) || !o.material) return;
            const matrix = inverse.clone().multiply(o.matrixWorld);
            o.geometry.computeBoundingBox();
            box.union(o.geometry.boundingBox.clone().applyMatrix4(matrix));
            const map = o.material.map ?? null;
            if (map) maps.set(o.name, map);
            const screen = /screen|ramp_screen/.test(o.name);
            const blend = o.material.transparent || o.material.alphaTest > 0;
            const key = `${o.material.uuid}:${screen}`;
            let material = materials.get(key);
            if (!material) {
                material = map
                    ? kitMaterial(map, {
                          glow: /rotate/.test(o.name)
                              ? 2.2
                              : screen
                              ? 1.5
                              : 0.9,
                          side: screen ? THREE.DoubleSide : THREE.FrontSide,
                          alphaTest: blend ? 0.35 : 0,
                      })
                    : toon(o.material.color?.getHex() ?? PAINT.structure);
                materials.set(key, material);
            }
            parts.push({
                name: o.name,
                geometry: o.geometry,
                material,
                matrix,
            });
        });
        if (!parts.length) continue;
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        const shift = new THREE.Matrix4().makeTranslation(
            -centre.x,
            -box.min.y,
            -centre.z
        );
        for (const p of parts) p.matrix.premultiply(shift);
        types.set(root.name, { name: root.name, parts, size });
    }
    return { types, maps };
}

/** A coarse grid of the track's height over the ground, to keep the city clear. */
export function trackClearance(track, cell = 6) {
    const map = new Map();
    const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    const d = track.data;
    const reach = track.width / 2 + 4;
    for (let i = 0; i < track.count; i += 2) {
        const x = d.p[i * 3],
            y = d.p[i * 3 + 1],
            z = d.p[i * 3 + 2];
        for (let dx = -reach; dx <= reach; dx += cell / 2)
            for (let dz = -reach; dz <= reach; dz += cell / 2) {
                const k = key(x + dx, z + dz);
                const low = y - 2.5;
                if (!map.has(k) || map.get(k) > low) map.set(k, low);
            }
    }
    /** The lowest the track runs over a rectangle, or Infinity. */
    return (x0, z0, x1, z1) => {
        let low = Infinity;
        for (let x = x0; x <= x1 + cell; x += cell)
            for (let z = z0; z <= z1 + cell; z += cell) {
                const v = map.get(key(Math.min(x, x1), Math.min(z, z1)));
                if (v !== undefined && v < low) low = v;
            }
        return low;
    };
}

/** Four walls of a box, uv in metres (u round the walls, v down from the top). */
export function walls(w, h, d, x, y0, z, offset) {
    const pos = [],
        nor = [],
        uv = [],
        index = [];
    const sides = [
        // start corner, direction along the wall, outward normal, length
        [[-w / 2, d / 2], [1, 0], [0, 1], w],
        [[w / 2, d / 2], [0, -1], [1, 0], d],
        [[w / 2, -d / 2], [-1, 0], [0, -1], w],
        [[-w / 2, -d / 2], [0, 1], [-1, 0], d],
    ];
    let u0 = offset;
    for (const [[sx, sz], [dx, dz], [nx, nz], len] of sides) {
        const base = pos.length / 3;
        for (const [a, top] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
        ]) {
            pos.push(
                x + sx + dx * len * a,
                y0 + top * h,
                z + sz + dz * len * a
            );
            nor.push(nx, 0, nz);
            // v = -height, so the atlas reads upright (the GLB's v runs down).
            uv.push(u0 + len * a, -(y0 + top * h));
        }
        index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        u0 += len;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
}

/** A plain box at a place, without uv, for merging. */
function block(w, h, d, x, y, z) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.deleteAttribute("uv");
    g.translate(x, y, z);
    return g;
}

/**
 * A tower built here: one to three tiers, each set back from the one
 * below, the kit's facade on its walls, a neon ledge at each setback,
 * light strips up some corners, and roof clutter.
 */
function tower(rng, rect, maxHeight, out, { tall = 1 } = {}) {
    let w = rect.w * rng.range(0.7, 0.92),
        d = rect.d * rng.range(0.7, 0.92);
    let height = rng.range(14, 46) * tall * rng.range(0.7, 1.4);
    height = Math.min(height, maxHeight - 3);
    if (height < 8) return null;
    const facade = rng.int(0, FACADES.length - 1);
    const ledge = rng.int(0, LEDGES.length - 1);
    const tiers = height > 40 ? rng.int(1, 3) : 1;
    let y = 0;
    for (let t = 0; t < tiers; t++) {
        const h =
            t === tiers - 1
                ? Math.max(4, height - y)
                : (height - y) * rng.range(0.45, 0.7);
        out.facade[facade].push(
            walls(w, h, d, rect.x, y, rect.z, rng.range(0, 40))
        );
        // The kit's signs on the lower tiers, one or two faces each.
        if (t === 0)
            for (let k = rng.chance(0.75) ? rng.int(1, 2) : 0; k > 0; k--) {
                const sign = rng.int(0, SIGNS.length - 1);
                const side = rng.int(0, 3);
                const wallW = side % 2 ? d : w;
                const [u0, v0, u1, v1] = SIGNS[sign].rect;
                const aspect = (u1 - u0) / (v1 - v0);
                let sh = SIGNS[sign].tall
                    ? Math.min(h - 3, rng.range(7, 16))
                    : rng.range(3.5, 6);
                let sw = sh * aspect;
                if (sw > wallW - 1) {
                    sw = wallW - 1;
                    sh = sw / aspect;
                }
                if (sh < 2.5) continue;
                const along = rng.range(-1, 1) * ((wallW - 1 - sw) / 2);
                const at = rng.range(3, Math.max(3.1, h - sh - 1));
                out.signs[sign].push(
                    signQuad(
                        SIGNS[sign],
                        { x: rect.x, z: rect.z, w, d },
                        side,
                        along,
                        y + at,
                        sw,
                        sh
                    )
                );
            }
        out.roof.push(block(w, 0.4, d, rect.x, y + h + 0.2, rect.z));
        out.ledge[ledge].push(
            block(w + 0.35, 0.28, d + 0.35, rect.x, y + h - 0.6, rect.z)
        );
        if (rng.chance(0.35))
            for (const [sx, sz] of [
                [-1, -1],
                [1, 1],
            ])
                out.ledge[ledge].push(
                    block(
                        0.22,
                        h - 1.4,
                        0.22,
                        rect.x + (sx * (w + 0.1)) / 2,
                        y + h / 2 - 0.4,
                        rect.z + (sz * (d + 0.1)) / 2
                    )
                );
        y += h + 0.4;
        w *= rng.range(0.6, 0.82);
        d *= rng.range(0.6, 0.82);
    }
    // Roof clutter: plant boxes and a mast.
    for (let k = rng.int(0, 3); k > 0; k--) {
        const bw = rng.range(1.5, 4),
            bh = rng.range(1, 2.6),
            bd = rng.range(1.5, 4);
        out.props.push(
            block(
                bw,
                bh,
                bd,
                rect.x + rng.range(-0.3, 0.3) * w,
                y + bh / 2,
                rect.z + rng.range(-0.3, 0.3) * d
            )
        );
    }
    if (y > 50 && rng.chance(0.5) && y + 10 < maxHeight) {
        out.props.push(block(0.3, 9, 0.3, rect.x, y + 4.5, rect.z));
        out.ledge[0].push(block(0.5, 0.5, 0.5, rect.x, y + 9.2, rect.z));
    }
    return y;
}

/** The matrix that puts a kit type at (x, 0, z) turned `quarter` quarter turns. */
const placeMatrix = (x, y, z, quarter, scale = 1) =>
    new THREE.Matrix4()
        .makeRotationY((quarter * Math.PI) / 2)
        .scale(new THREE.Vector3(scale, scale, scale))
        .setPosition(x, y, z);

/** A type's footprint after a turn. */
const footprint = (type, quarter) =>
    quarter % 2
        ? { w: type.size.z, d: type.size.x }
        : { w: type.size.x, d: type.size.z };

/**
 * Build the city. `kit` is what loadKit resolved (or null). Returns the
 * group, its bounds and centre, `update(dt)` and `dispose()`.
 */
export function buildCity(track, { seed = track.seed, kit = null } = {}) {
    const rng = createRandom(`city:${seed}`);
    const group = new THREE.Group();
    group.name = "city";
    const d = track.data;
    let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
    for (let i = 0; i < track.count; i++) {
        minX = Math.min(minX, d.p[i * 3]);
        maxX = Math.max(maxX, d.p[i * 3]);
        minZ = Math.min(minZ, d.p[i * 3 + 2]);
        maxZ = Math.max(maxZ, d.p[i * 3 + 2]);
    }
    const bounds = {
        minX: minX - MARGIN,
        maxX: maxX + MARGIN,
        minZ: minZ - MARGIN,
        maxZ: maxZ + MARGIN,
    };
    const origin = new THREE.Vector2(
        Math.floor(bounds.minX / BLOCK) * BLOCK - STREET / 2,
        Math.floor(bounds.minZ / BLOCK) * BLOCK - STREET / 2
    );
    const centre = new THREE.Vector2((minX + maxX) / 2, (minZ + maxZ) / 2);
    const span = Math.max(maxX - minX, maxZ - minZ) / 2;

    // The ground: streets, sidewalks and neon kerbs, out to the haze.
    const size =
        Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) + 1600;
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
        groundMaterial({ block: BLOCK, street: STREET, origin })
    );
    ground.position.set(centre.x, 0, centre.y);
    ground.receiveShadow = true;
    ground.name = "ground";
    group.add(ground);

    const clear = trackClearance(track);
    const types = kit?.types ?? new Map();
    const placed = new Map(); // type name -> [Matrix4]
    const holos = []; // { type, x, y, z, phase }
    const put = (name, matrix) => {
        if (!types.has(name)) return false;
        (placed.get(name) ?? placed.set(name, []).get(name)).push(matrix);
        return true;
    };
    const out = {
        facade: FACADES.map(() => []),
        ledge: LEDGES.map(() => []),
        roof: [],
        props: [],
        signs: SIGNS.map(() => []),
    };

    /** Fill a rectangle: a kit block that fits, or a tower built here. */
    const fill = (r, lotRng, tall) => {
        const under = clear(
            r.x - r.w / 2,
            r.z - r.d / 2,
            r.x + r.w / 2,
            r.z + r.d / 2
        );
        if (under < 6) return;
        const fits = [];
        for (const name of BLOCKS) {
            const type = types.get(name);
            if (!type || type.size.y > under - 1) continue;
            for (let q = 0; q < 4; q++) {
                const f = footprint(type, q);
                if (f.w <= r.w && f.d <= r.d) fits.push({ name, q, f });
            }
        }
        if (fits.length && lotRng.chance(0.55)) {
            const pick = lotRng.pick(fits);
            const x = r.x + lotRng.range(-1, 1) * ((r.w - pick.f.w) / 2);
            const z = r.z + lotRng.range(-1, 1) * ((r.d - pick.f.d) / 2);
            put(pick.name, placeMatrix(x, 0, z, pick.q));
            return;
        }
        const top = tower(lotRng, r, under, out, { tall });
        // A hologram turning over some roofs.
        if (top && top + 14 < under && lotRng.chance(0.12)) {
            const name = lotRng.pick(HOLOS);
            if (types.has(name))
                holos.push({
                    name,
                    x: r.x,
                    y: top + 2,
                    z: r.z,
                    phase: lotRng.range(0, 6),
                    scale: lotRng.range(1.6, 2.6),
                });
        }
    };

    const half = LOT / 2;
    const edge = (BLOCK - STREET) / 2 - 0.9; // sidewalk line, from a block's centre
    for (let bx = origin.x + STREET / 2; bx < bounds.maxX; bx += BLOCK)
        for (let bz = origin.y + STREET / 2; bz < bounds.maxZ; bz += BLOCK) {
            const cx = bx + (BLOCK - STREET) / 2,
                cz = bz + (BLOCK - STREET) / 2;
            const lotRng = rng.fork(`${bx},${bz}`);
            // Taller as the city goes out, so the skyline rings the track.
            const far = Math.hypot(cx - centre.x, cz - centre.y) / (span + 1);
            const tall = 0.8 + Math.min(1.6, far * 0.9);
            const plan = lotRng.next();
            if (plan < 0.1) {
                // A plaza: a light tower, hoardings and a kiosk.
                plaza(lotRng, cx, cz, clear, put, types);
            } else if (plan < 0.3) {
                fill({ x: cx, z: cz, w: LOT, d: LOT }, lotRng, tall);
            } else if (plan < 0.6) {
                const alongX = lotRng.chance(0.5);
                for (const s of [-1, 1])
                    fill(
                        alongX
                            ? {
                                  x: cx + (s * half) / 2,
                                  z: cz,
                                  w: half - 0.6,
                                  d: LOT,
                              }
                            : {
                                  x: cx,
                                  z: cz + (s * half) / 2,
                                  w: LOT,
                                  d: half - 0.6,
                              },
                        lotRng,
                        tall
                    );
            } else {
                for (const sx of [-1, 1])
                    for (const sz of [-1, 1])
                        fill(
                            {
                                x: cx + (sx * half) / 2,
                                z: cz + (sz * half) / 2,
                                w: half - 0.6,
                                d: half - 0.6,
                            },
                            lotRng,
                            tall
                        );
            }
            // Street props along the sidewalks, facing the street.
            for (let side = 0; side < 4; side++) {
                for (let k = lotRng.int(0, 2); k > 0; k--) {
                    const along = lotRng.range(-half + 2, half - 2);
                    const nx = [0, 1, 0, -1][side],
                        nz = [1, 0, -1, 0][side];
                    const x = cx + nx * edge + (nz ? along : 0);
                    const z = cz + nz * edge + (nx ? along : 0);
                    const name = lotRng.pick(STREET_PROPS);
                    const type = types.get(name);
                    if (!type) continue;
                    if (clear(x - 2, z - 2, x + 2, z + 2) < type.size.y + 1)
                        continue;
                    // Turned so its long side runs along the street.
                    const q = side % 2 ? 0 : 1;
                    const f = footprint(type, q);
                    if (Math.min(f.w, f.d) > 2.4) continue;
                    put(name, placeMatrix(x, 0, z, q + (side >= 2 ? 2 : 0)));
                }
            }
            // A crossing painted over the street at this block's corner.
            if (lotRng.chance(0.45)) {
                const name = lotRng.pick(["crossing_0", "crossing_1"]);
                const type = types.get(name);
                if (type) {
                    const x = bx - STREET / 2;
                    const z = bz + 5;
                    if (clear(x - 7, z - 3, x + 7, z + 3) > 1.5) {
                        // Its long side across the street (along x here).
                        const q = type.size.x >= type.size.z ? 0 : 1;
                        put(name, placeMatrix(x, 0.04, z, q));
                    }
                }
            }
        }

    // Instanced kit parts: one InstancedMesh per part of each type.
    const instanced = [];
    const tmp = new THREE.Matrix4();
    for (const [name, list] of placed) {
        const type = types.get(name);
        for (const part of type.parts) {
            const mesh = new THREE.InstancedMesh(
                part.geometry,
                part.material,
                list.length
            );
            list.forEach((m, i) =>
                mesh.setMatrixAt(i, tmp.multiplyMatrices(m, part.matrix))
            );
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.name = `kit:${part.name}`;
            const flat = /crossing/.test(name);
            mesh.castShadow = !flat;
            mesh.receiveShadow = true;
            group.add(mesh);
            instanced.push(mesh);
        }
    }

    // Holograms: few, turned every frame.
    const spinning = [];
    const holoGroups = new Map();
    for (const h of holos)
        (holoGroups.get(h.name) ?? holoGroups.set(h.name, []).get(h.name)).push(
            h
        );
    for (const [name, list] of holoGroups) {
        const type = types.get(name);
        for (const part of type.parts) {
            const mesh = new THREE.InstancedMesh(
                part.geometry,
                part.material,
                list.length
            );
            mesh.name = `holo:${part.name}`;
            mesh.frustumCulled = false;
            mesh.userData.noShadow = true;
            group.add(mesh);
            spinning.push({ mesh, list, part });
        }
    }

    // The towers built here, merged by material.
    const add = (geos, material, name, shadow = true) => {
        if (!geos.length) return;
        const m = new THREE.Mesh(mergeGeometries(geos), material);
        m.castShadow = shadow;
        m.receiveShadow = true;
        m.name = name;
        group.add(m);
    };
    FACADES.forEach((f, i) => {
        const map = kit?.maps.get(f.image);
        add(
            out.facade[i],
            map
                ? kitFacadeMaterial(map, f.rect, { tile: f.tile })
                : structureMaterial({ light: LEDGES[i] }),
            `towers-${i}`
        );
    });
    add(out.roof, toon(PAINT.structureDark), "roofs");
    // Signs, one mesh per kit atlas.
    for (const image of SIGN_IMAGES) {
        const map = kit?.maps.get(image);
        const geos = SIGNS.flatMap((sign, i) =>
            sign.image === image ? out.signs[i] : []
        );
        if (map && geos.length)
            add(
                geos,
                kitMaterial(map, { glow: 1.0, alphaTest: 0.35 }),
                `signs-${image}`,
                false
            );
    }
    add(out.props, structureMaterial(), "roof-props");
    LEDGES.forEach((c, i) =>
        add(out.ledge[i], neon(c, 2.4), `ledges-${i}`, false)
    );

    let time = 0;
    const spin = (dt) => {
        time += dt;
        for (const { mesh, list, part } of spinning) {
            list.forEach((h, i) => {
                const m = placeMatrix(h.x, h.y, h.z, 0, h.scale);
                m.multiply(tmp.makeRotationY(time * 0.6 + h.phase));
                mesh.setMatrixAt(i, m.multiply(part.matrix));
            });
            mesh.instanceMatrix.needsUpdate = true;
        }
    };
    spin(0);
    return {
        group,
        bounds,
        centre,
        counts: {
            kit: [...placed.values()].reduce((n, l) => n + l.length, 0),
            towers: out.roof.length,
            holos: holos.length,
        },
        update(dt) {
            spin(dt);
        },
        dispose() {
            // Kit geometry and materials are shared and cached with the kit.
            for (const m of instanced) m.dispose();
            for (const { mesh } of spinning) mesh.dispose();
            group.traverse((o) => {
                if (o.isMesh && !o.isInstancedMesh) {
                    o.geometry.dispose();
                    o.material.dispose();
                }
            });
        },
    };
}

/** A plaza: a light tower in the middle, hoardings on two sides, kiosks. */
function plaza(rng, cx, cz, clear, put, types) {
    if (clear(cx - LOT / 2, cz - LOT / 2, cx + LOT / 2, cz + LOT / 2) < 16)
        return;
    put(
        "tower",
        placeMatrix(
            cx + rng.range(-6, 6),
            0,
            cz + rng.range(-6, 6),
            rng.int(0, 3)
        )
    );
    const wall = rng.pick(["wall_0", "wall_1"]);
    const type = types.get(wall);
    if (type) {
        // A wall plane: its long side along x when turned 0.
        const long = type.size.x >= type.size.z ? 0 : 1;
        put(wall, placeMatrix(cx, 0, cz - LOT / 2 + 1, long));
        put(wall, placeMatrix(cx - LOT / 2 + 1, 0, cz, long + 1));
    }
    for (let k = rng.int(1, 3); k > 0; k--)
        put(
            rng.pick(STREET_PROPS),
            placeMatrix(
                cx + rng.range(-12, 12),
                0,
                cz + rng.range(-12, 12),
                rng.int(0, 3)
            )
        );
    if (rng.chance(0.5)) put("gate", placeMatrix(cx, 0, cz + LOT / 2 - 2, 0));
}
