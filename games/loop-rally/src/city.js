// tokens-ok-file: paint for a 3D scene (city colours).
// The toy city around the track, from the same seed: a street grid, a
// building on each lot (stacked tiers, cornices, windows drawn by the
// facade shader, roof clutter), lollipop trees in the parks, a painted sky
// with puffy clouds and hot-air balloons, and a landmark in the middle.
// Buildings never poke through the track: each lot asks how high the road
// runs over it and stays below.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Merge parts that may mix indexed and plain geometries. */
const merge = (list) =>
    mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
import { createRandom } from "./rng.js";
import { PAINT, facadeMaterial, groundMaterial, toon } from "./materials.js";

export const BLOCK = 42; // street grid spacing, metres
export const STREET = 11; // street width

const WALLS = [
    0xe9573f, // brick red
    0xf28b50, // terracotta
    0xf6ead2, // cream
    0xf4c542, // mustard
    0xc9d2e3, // pale grey-blue
    0x7fc8c0, // sea green
    0xb9a4e8, // lilac
    0xe8e0d0, // stone
    0x5a8fe8, // blue
];
const TRIMS = [0xfff4e0, 0xf6ead2, 0xe4d4bb, 0x4b4560];

/** A coarse grid of the track's height over the ground, to keep buildings clear. */
function trackClearance(track, cell = 6) {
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

/** A box with facade pattern coordinates on its four sides. */
function facadeBox(
    w,
    h,
    d,
    { x, y, z, bay, floor, style, color, floorOffset = 0 },
) {
    const g = new THREE.BoxGeometry(w, h, d);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const pattern = new Float32Array(pos.count * 4);
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i),
            py = pos.getY(i),
            pz = pos.getZ(i);
        const nx = nor.getX(i),
            nz = nor.getZ(i),
            ny = nor.getY(i);
        let u = 0;
        if (Math.abs(nx) > 0.5) u = (pz + d / 2) / bay;
        else if (Math.abs(nz) > 0.5) u = (px + w / 2) / bay;
        const v = (py + h / 2) / floor + floorOffset;
        pattern[i * 4] = u;
        pattern[i * 4 + 1] = v;
        pattern[i * 4 + 2] = Math.abs(ny) > 0.5 ? 0 : style;
        c.toArray(col, i * 3);
    }
    g.setAttribute("pattern", new THREE.BufferAttribute(pattern, 4));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.translate(x, y, z);
    return g;
}

/** A plain coloured box for the facade mesh (no windows). */
function plainBox(w, h, d, x, y, z, color) {
    return facadeBox(w, h, d, { x, y, z, bay: 1, floor: 1, style: 0, color });
}

function building(rng, lot, maxHeight, out) {
    const { x, z, w, d } = lot;
    const color = rng.pick(WALLS);
    const trim = rng.pick(TRIMS);
    const style = rng.int(1, 4);
    const floor = 3.2;
    const bay = rng.pick([2.6, 3, 3.4]);
    let floors = Math.max(2, Math.floor(rng.range(0.2, 1) ** 1.3 * 22));
    floors = Math.min(floors, Math.floor((maxHeight - 1.5) / floor));
    if (floors < 1) return;
    // Up to three tiers, each set back from the one below.
    const tiers = floors > 9 ? rng.int(1, 3) : 1;
    let left = floors,
        y = 0,
        tw = w,
        td = d,
        floorsSoFar = 0;
    for (let t = 0; t < tiers && left > 0; t++) {
        const n =
            t === tiers - 1
                ? left
                : Math.max(2, Math.round(left * rng.range(0.45, 0.7)));
        const h = n * floor;
        out.facade.push(
            facadeBox(tw, h, td, {
                x,
                y: y + h / 2,
                z,
                bay,
                floor,
                style: style === 4 && t === 0 ? 1 : style,
                color,
                floorOffset: floorsSoFar,
            }),
        );
        // A cornice at the top of each tier.
        out.facade.push(
            plainBox(tw + 0.6, 0.5, td + 0.6, x, y + h + 0.25, z, trim),
        );
        y += h + 0.5;
        left -= n;
        floorsSoFar += n;
        tw *= rng.range(0.62, 0.82);
        td *= rng.range(0.62, 0.82);
    }
    const roof = y;
    // Roof clutter: a water tank, boxes, an antenna.
    if (rng.chance(0.55) && roof + 6 < maxHeight) {
        const tank = new THREE.CylinderGeometry(1.4, 1.4, 2.4, 10);
        tank.translate(x + tw * 0.2, roof + 2.6, z - td * 0.15);
        out.wood.push(tank);
        const cap = new THREE.ConeGeometry(1.6, 1.2, 10);
        cap.translate(x + tw * 0.2, roof + 4.4, z - td * 0.15);
        out.wood.push(cap);
        for (const [a, b] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
        ]) {
            const leg = new THREE.BoxGeometry(0.2, 1.4, 0.2);
            leg.translate(
                x + tw * 0.2 + a * 0.9,
                roof + 0.7,
                z - td * 0.15 + b * 0.9,
            );
            out.dark.push(leg);
        }
    }
    if (rng.chance(0.6)) {
        const bw = rng.range(2, 4),
            bd = rng.range(2, 4);
        out.facade.push(
            plainBox(bw, 1.6, bd, x - tw * 0.2, roof + 0.8, z + td * 0.2, trim),
        );
    }
    if (roof > 40 && rng.chance(0.5) && roof + 10 < maxHeight) {
        const mast = new THREE.CylinderGeometry(0.15, 0.25, 8, 6);
        mast.translate(x, roof + 4, z);
        out.dark.push(mast);
    }
    // An awning over the shop floor on some buildings.
    if (rng.chance(0.4)) {
        const side = rng.pick([0, 1]);
        const aw = new THREE.BoxGeometry(
            side ? w * 0.8 : 1.6,
            0.25,
            side ? 1.6 : d * 0.8,
        );
        aw.rotateX(side ? 0.25 : 0);
        aw.rotateZ(side ? 0 : -0.25);
        aw.translate(
            side ? x : x + w / 2 + 0.7,
            3.4,
            side ? z + d / 2 + 0.7 : z,
        );
        out.awning.push({
            g: aw,
            color: rng.pick([0xff3b3b, 0x2f6bff, 0x22c55e, 0xffd23f]),
        });
    }
}

/** A lollipop tree: a trunk and a ball, or a cone. */
function tree(rng, x, z, out) {
    const h = rng.range(2.2, 3.2);
    const trunk = new THREE.CylinderGeometry(0.22, 0.3, h, 6);
    trunk.translate(x, h / 2, z);
    out.wood.push(trunk);
    if (rng.chance(0.6)) {
        const r = rng.range(1.6, 2.4);
        const ball = new THREE.IcosahedronGeometry(r, 1);
        ball.translate(x, h + r * 0.8, z);
        out.leaves.push(ball);
    } else {
        const r = rng.range(1.4, 2);
        const cone = new THREE.ConeGeometry(r, r * 3, 8);
        cone.translate(x, h + r * 1.4, z);
        out.leaves.push(cone);
    }
}

/** The sky: a gradient dome, drawn behind everything. */
function skyDome() {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            top: { value: new THREE.Color(PAINT.skyTop) },
            horizon: { value: new THREE.Color(PAINT.skyHorizon) },
        },
        vertexShader: /* glsl */ `
            varying vec3 vDir;
            void main() {
                vDir = normalize(position);
                vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 top;
            uniform vec3 horizon;
            varying vec3 vDir;
            void main() {
                float t = clamp(vDir.y, 0.0, 1.0);
                vec3 c = mix(horizon, top, pow(t, 0.55));
                // Faint painted streaks high up.
                float streak = smoothstep(0.92, 1.0, sin(vDir.x * 9.0 + vDir.z * 4.0 + vDir.y * 20.0) * 0.5 + 0.5) * smoothstep(0.25, 0.6, t);
                c = mix(c, horizon, streak * 0.18);
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
    });
    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(2000, 32, 16),
        material,
    );
    mesh.name = "sky";
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    return mesh;
}

/** Puffy toon clouds: clusters of balls, flattened at the bottom. */
function clouds(rng, radius) {
    const parts = [];
    for (let c = 0; c < 16; c++) {
        const a = rng.range(0, Math.PI * 2);
        const r = radius * rng.range(1.1, 2.2);
        const cx = Math.cos(a) * r,
            cz = Math.sin(a) * r,
            cy = rng.range(90, 190);
        const size = rng.range(14, 30);
        const puffs = rng.int(5, 9);
        for (let p = 0; p < puffs; p++) {
            const s = size * rng.range(0.5, 1);
            const g = new THREE.IcosahedronGeometry(s, 2);
            g.scale(1, 0.75, 1);
            g.translate(
                cx + rng.range(-1.6, 1.6) * size,
                cy + rng.range(0, 0.5) * size,
                cz + rng.range(-0.8, 0.8) * size,
            );
            parts.push(g);
        }
    }
    // Lit white where the sun hits, a soft blue on the shadow side, with a
    // hard edge between: painted, not shaded.
    const material = new THREE.ShaderMaterial({
        uniforms: {
            sunDir: { value: new THREE.Vector3(-0.55, 0.72, 0.42).normalize() },
            lit: { value: new THREE.Color(0xffffff) },
            shade: { value: new THREE.Color(0xc9daf5) },
        },
        vertexShader: /* glsl */ `
            varying vec3 vN;
            void main() {
                vN = normalize(mat3(modelMatrix) * normal);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform vec3 sunDir;
            uniform vec3 lit;
            uniform vec3 shade;
            varying vec3 vN;
            void main() {
                float d = dot(normalize(vN), sunDir);
                float w = fwidth(d);
                vec3 c = mix(shade, lit, smoothstep(-0.05 - w, -0.05 + w, d));
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(merge(parts), material);
    mesh.name = "clouds";
    return mesh;
}

/** A hot-air balloon: striped envelope, basket, ropes. */
function balloon(rng) {
    const g = new THREE.Group();
    const colours = rng.pick([
        [0xff3b3b, 0xfff8ec],
        [0x2f6bff, 0xffd23f],
        [0x22c55e, 0xff5fa2],
        [0x9b5cff, 0x35f0ff],
    ]);
    const env = new THREE.SphereGeometry(6, 16, 12);
    env.scale(1, 1.15, 1);
    const col = new Float32Array(env.attributes.position.count * 3);
    const a = new THREE.Color(colours[0]),
        b = new THREE.Color(colours[1]);
    for (let i = 0; i < env.attributes.position.count; i++) {
        const x = env.attributes.position.getX(i),
            z = env.attributes.position.getZ(i);
        const ang = Math.atan2(z, x);
        (Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 16) % 2
            ? a
            : b
        ).toArray(col, i * 3);
    }
    env.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const envMesh = new THREE.Mesh(env, toon(0xffffff, { vertexColors: true }));
    envMesh.position.y = 9;
    const basket = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.4, 1.8),
        toon(0x9a6a3a),
    );
    g.add(envMesh, basket);
    for (const [x, z] of [
        [-0.8, -0.8],
        [0.8, -0.8],
        [-0.8, 0.8],
        [0.8, 0.8],
    ]) {
        const rope = new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.05, 3.6),
            toon(0x4b4560),
        );
        rope.position.set(x * 1.3, 2.4, z * 1.3);
        g.add(rope);
    }
    g.traverse((o) => o.isMesh && (o.castShadow = true));
    return g;
}

/**
 * The landmark: a giant wind-up toy robot standing over the middle of the
 * city, its key turning. Made of boxes, so it reads as a toy.
 */
function landmark() {
    const g = new THREE.Group();
    g.name = "landmark";
    const red = toon(0xff3b3b),
        cream = toon(0xf6ead2),
        blue = toon(0x2f6bff),
        dark = toon(0x24212f),
        yellow = toon(0xffd23f);
    const box = (w, h, d, m, x, y, z) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
        mesh.position.set(x, y, z);
        mesh.castShadow = mesh.receiveShadow = true;
        g.add(mesh);
        return mesh;
    };
    // Feet and legs.
    for (const s of [-1, 1]) {
        box(7, 3, 10, dark, s * 5, 1.5, 1);
        box(5, 16, 5, blue, s * 5, 11, 0);
    }
    box(18, 4, 9, yellow, 0, 20, 0); // hips
    const body = box(20, 20, 14, red, 0, 32, 0);
    // A dial on the chest.
    const dial = new THREE.Mesh(
        new THREE.CylinderGeometry(4, 4, 1, 20).rotateX(Math.PI / 2),
        cream,
    );
    dial.position.set(0, 33, 7.2);
    g.add(dial);
    box(1, 3, 0.6, dark, 0, 34, 7.9);
    // Arms raised, like it's cheering the race.
    for (const s of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(s * 12.5, 39, 0);
        arm.rotation.z = s * 2.4;
        const upper = new THREE.Mesh(new THREE.BoxGeometry(5, 14, 5), blue);
        upper.position.y = -7;
        const hand = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 6), cream);
        hand.position.y = -15.5;
        for (const m of [upper, hand]) m.castShadow = true;
        arm.add(upper, hand);
        g.add(arm);
    }
    // Head with two round eyes and an antenna.
    box(14, 11, 12, cream, 0, 48, 0);
    for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(
            new THREE.CylinderGeometry(1.8, 1.8, 0.8, 16).rotateX(Math.PI / 2),
            dark,
        );
        eye.position.set(s * 3.5, 49, 6.2);
        g.add(eye);
    }
    box(6, 1.2, 0.6, red, 0, 45, 6.2);
    box(0.6, 6, 0.6, dark, 0, 56.5, 0);
    const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(1.4, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffe37a }),
    );
    bulb.position.set(0, 60, 0);
    g.add(bulb);
    // The wind-up key in its back.
    const key = new THREE.Group();
    key.position.set(0, 34, -7);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 4), yellow);
    shaft.position.z = -2;
    const bow = new THREE.Mesh(new THREE.TorusGeometry(3, 1, 8, 16), yellow);
    bow.position.z = -4.5;
    bow.rotation.y = Math.PI / 2;
    key.add(shaft, bow);
    g.add(key);
    g.userData.key = key;
    return g;
}

/**
 * Build the city for a track. Returns { group, update(seconds), ground,
 * bounds, dispose }.
 */
export function buildCity(track, { seed = track.seed } = {}) {
    const rng = createRandom(`city:${seed}`);
    const group = new THREE.Group();
    group.name = "city";
    // Bounds: the track's extent plus a margin.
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
    const margin = 120;
    const bounds = {
        minX: minX - margin,
        maxX: maxX + margin,
        minZ: minZ - margin,
        maxZ: maxZ + margin,
    };
    const origin = new THREE.Vector2(
        Math.floor(bounds.minX / BLOCK) * BLOCK,
        Math.floor(bounds.minZ / BLOCK) * BLOCK,
    );

    // The ground, big enough to reach the haze.
    const size =
        Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) + 1400;
    const groundGeo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
    groundGeo.setAttribute(
        "pattern",
        new THREE.BufferAttribute(
            new Float32Array(groundGeo.attributes.position.count * 4),
            4,
        ),
    );
    const ground = new THREE.Mesh(
        groundGeo,
        groundMaterial({ block: BLOCK, street: STREET, origin }),
    );
    ground.position.set(
        (bounds.minX + bounds.maxX) / 2,
        0,
        (bounds.minZ + bounds.maxZ) / 2,
    );
    ground.receiveShadow = true;
    ground.name = "ground";
    group.add(ground);

    // Lots: each block's inside, split into one to four buildings.
    const clear = trackClearance(track);
    const out = { facade: [], wood: [], dark: [], leaves: [], awning: [] };
    const centre = new THREE.Vector2((minX + maxX) / 2, (minZ + maxZ) / 2);
    const inner = BLOCK - STREET - 5; // lot side, inside the sidewalks
    let landmarkAt = null;
    for (let bx = origin.x; bx < bounds.maxX; bx += BLOCK)
        for (let bz = origin.y; bz < bounds.maxZ; bz += BLOCK) {
            const cx = bx + BLOCK / 2,
                cz = bz + BLOCK / 2;
            const lotRng = rng.fork(`${bx},${bz}`);
            // The block nearest the middle holds the landmark.
            const dc = Math.hypot(cx - centre.x, cz - centre.y);
            if (!landmarkAt || dc < landmarkAt.d)
                landmarkAt = { x: cx, z: cz, d: dc };
            const park = lotRng.chance(0.16);
            if (park) {
                for (let t = 0; t < 7; t++) {
                    const tx = cx + lotRng.range(-inner / 2 + 2, inner / 2 - 2);
                    const tz = cz + lotRng.range(-inner / 2 + 2, inner / 2 - 2);
                    if (clear(tx - 3, tz - 3, tx + 3, tz + 3) > 8)
                        tree(lotRng, tx, tz, out);
                }
                continue;
            }
            const split = lotRng.int(1, 4);
            const lots = [];
            if (split === 1) lots.push({ x: cx, z: cz, w: inner, d: inner });
            else if (split === 2) {
                const a = inner / 2 - 0.6;
                lots.push({ x: cx - inner / 4, z: cz, w: a, d: inner });
                lots.push({ x: cx + inner / 4, z: cz, w: a, d: inner });
            } else {
                const a = inner / 2 - 0.6;
                for (const sx of [-1, 1])
                    for (const sz of [-1, 1])
                        lots.push({
                            x: cx + (sx * inner) / 4,
                            z: cz + (sz * inner) / 4,
                            w: a,
                            d: a,
                        });
            }
            // Taller towards the middle of the city, lower at its edge.
            const edge = Math.min(
                1,
                dc / (Math.max(maxX - minX, maxZ - minZ) * 0.75),
            );
            for (const lot of lots) {
                const w = lot.w * lotRng.range(0.8, 1),
                    dd = lot.d * lotRng.range(0.8, 1);
                const under = clear(
                    lot.x - w / 2,
                    lot.z - dd / 2,
                    lot.x + w / 2,
                    lot.z + dd / 2,
                );
                const cap = Math.min(under, 30 + (1 - edge) * 60);
                if (cap < 5) {
                    if (clear(lot.x - 3, lot.z - 3, lot.x + 3, lot.z + 3) > 7)
                        tree(lotRng, lot.x, lot.z, out);
                    continue;
                }
                building(lotRng, { ...lot, w, d: dd }, cap, out);
            }
        }

    const add = (geos, material, name) => {
        if (!geos.length) return null;
        const m = new THREE.Mesh(merge(geos), material);
        m.castShadow = true;
        m.receiveShadow = true;
        m.name = name;
        group.add(m);
        return m;
    };
    add(out.facade, facadeMaterial(), "buildings");
    add(out.wood, toon(0xc7b9a6), "roof-props");
    add(out.dark, toon(0x4b4560), "roof-dark");
    // Faceted leaves: flat normals on the merged (unindexed) triangles.
    add(out.leaves, toon(0x4fbf5a), "trees")?.geometry.computeVertexNormals();
    const awnings = {};
    for (const a of out.awning) (awnings[a.color] ??= []).push(a.g);
    for (const [color, geos] of Object.entries(awnings))
        add(geos, toon(Number(color)), "awnings");

    // The landmark in the middle block, if the track leaves room for it.
    let robot = null;
    if (
        landmarkAt &&
        clear(
            landmarkAt.x - 14,
            landmarkAt.z - 10,
            landmarkAt.x + 14,
            landmarkAt.z + 10,
        ) > 64
    ) {
        robot = landmark();
        robot.position.set(landmarkAt.x, 0, landmarkAt.z);
        robot.rotation.y = Math.atan2(
            track.frame(0).pos.x - landmarkAt.x,
            track.frame(0).pos.z - landmarkAt.z,
        );
        group.add(robot);
    }

    // Sky, clouds, balloons.
    const sky = skyDome();
    group.add(sky);
    const radius = Math.max(maxX - minX, maxZ - minZ) / 2;
    const cloudMesh = clouds(rng, radius);
    group.add(cloudMesh);
    const balloons = [];
    for (let i = 0; i < 5; i++) {
        const b = balloon(rng);
        const a = rng.range(0, Math.PI * 2);
        const r = radius * rng.range(0.3, 1.1);
        b.position.set(
            centre.x + Math.cos(a) * r,
            rng.range(60, 110),
            centre.y + Math.sin(a) * r,
        );
        b.userData.phase = rng.range(0, 6);
        b.userData.base = b.position.y;
        balloons.push(b);
        group.add(b);
    }

    let time = 0;
    return {
        group,
        bounds,
        centre,
        sky,
        update(seconds, cameraPosition) {
            time += seconds;
            for (const b of balloons) {
                b.position.y =
                    b.userData.base +
                    Math.sin(time * 0.3 + b.userData.phase) * 3;
                b.rotation.y += seconds * 0.05;
            }
            cloudMesh.rotation.y += seconds * 0.002;
            if (robot) robot.userData.key.rotation.z += seconds * 1.2;
            if (cameraPosition) sky.position.copy(cameraPosition);
        },
        dispose() {
            group.traverse((o) => {
                if (o.isMesh) {
                    o.geometry.dispose();
                    o.material.dispose();
                }
            });
        },
    };
}
