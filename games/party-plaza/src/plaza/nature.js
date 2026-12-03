// Instanced repeats: tree canopies (lumpy spheres), trunks, bushes,
// flowers, balloons and pennants. One InstancedMesh per shape, colour per
// instance; their motion is in the vertex shader (materials.js).
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAINT } from "../palette.js";
import { blend, tint } from "./kit.js";
import { CANDY } from "./candy.js";

/** A lumpy canopy: a few overlapping spheres, centred near (0, 0, 0). */
export function canopyGeometry(lumps, w, h) {
    const parts = lumps.map(([x, y, z, r]) => {
        const g = new THREE.SphereGeometry(r, w, h);
        g.deleteAttribute("uv");
        g.translate(x, y, z);
        return g;
    });
    return mergeGeometries(parts);
}

export const LUMPS = {
    tree: [
        [0, 0, 0, 1],
        [0.62, -0.12, 0.25, 0.72],
        [-0.6, -0.08, -0.22, 0.76],
        [0.1, 0.5, -0.35, 0.66],
        [-0.15, -0.2, 0.62, 0.66],
    ],
    lite: [
        [0, 0, 0, 1],
        [0.6, -0.15, 0.2, 0.72],
        [-0.5, -0.1, -0.3, 0.74],
    ],
};

const tmp = new THREE.Object3D();
const c = new THREE.Color();

function instanced(geometry, material, count) {
    const m = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
    m.count = count;
    m.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    m.frustumCulled = false; // spread over the whole plaza
    return m;
}

function setAt(
    mesh,
    i,
    { x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx },
    color
) {
    tmp.position.set(x, y, z);
    tmp.rotation.set(rx, ry, rz);
    tmp.scale.set(sx, sy, sz);
    tmp.updateMatrix();
    mesh.setMatrixAt(i, tmp.matrix);
    if (color != null) mesh.setColorAt(i, c.set(color));
}

/** Canopy colour: deep greens, now and then a candy-pink blossom tree. */
function leafColour(hue) {
    if (hue > 0.9) return tint(PAINT.pink, 0.25);
    const g = blend(PAINT.grassDeep, PAINT.leaf, hue * 0.45);
    return tint(g, -0.12 + hue * 0.08);
}

export function buildTrees(trees, outside, bushes, materials, quality) {
    const lean = quality === "low";
    const hi = canopyGeometry(LUMPS.tree, lean ? 10 : 12, lean ? 7 : 8);
    const lo = canopyGeometry(LUMPS.lite, 9, 6);
    const bushGeo = canopyGeometry(LUMPS.lite, 10, 7);
    const canopy = instanced(hi, materials.foliage, trees.length);
    const far = instanced(lo, materials.foliage, outside.length);
    const bush = instanced(bushGeo, materials.foliage, bushes.length);
    const trunkGeo = new THREE.CylinderGeometry(0.7, 1, 1, 8, 1);
    trunkGeo.deleteAttribute("uv");
    trunkGeo.translate(0, 0.5, 0);
    const trunks = instanced(
        trunkGeo,
        materials.plain,
        trees.length + outside.length
    );
    const trunkC = PAINT.woodDark;
    let ti = 0;
    const put = (mesh, list, i0 = 0) =>
        list.forEach((t, i) => {
            const s = t.s;
            const trunkH = 2.0 * s;
            setAt(
                trunks,
                ti++,
                {
                    x: t.x,
                    y: 0,
                    z: t.z,
                    ry: t.hue * 6,
                    sx: 0.3 * s,
                    sy: trunkH + 0.6 * s,
                    sz: 0.3 * s,
                },
                trunkC
            );
            setAt(
                mesh,
                i0 + i,
                {
                    x: t.x,
                    y: trunkH + 1.35 * s,
                    z: t.z,
                    ry: t.hue * 20,
                    sx: 1.85 * s,
                    sy: 1.6 * s,
                    sz: 1.85 * s,
                },
                leafColour(t.hue)
            );
        });
    put(canopy, trees);
    put(far, outside);
    bushes.forEach((b, i) => {
        const s = b.s;
        const y = (b.y ?? 0) + 0.55 * s;
        const col =
            b.hue > 0.8
                ? tint(PAINT.leaf, -0.05)
                : blend(PAINT.grassDeep, PAINT.leaf, b.hue * 0.5);
        setAt(
            bush,
            i,
            {
                x: b.x,
                y,
                z: b.z,
                ry: b.hue * 9,
                sx: 1.05 * s,
                sy: 0.78 * s,
                sz: 1.05 * s,
            },
            col
        );
    });
    return { canopy, far, bush, trunks };
}

/** Flowers: a petal disc on a short stem, colour per patch. */
export function buildFlowers(flowers, material) {
    const petals = new THREE.CylinderGeometry(0.19, 0.12, 0.07, 5, 1);
    petals.translate(0, 0.36, 0);
    const heart = new THREE.SphereGeometry(0.075, 5, 3);
    heart.translate(0, 0.41, 0);
    const stem = new THREE.CylinderGeometry(0.025, 0.03, 0.36, 4, 1);
    stem.translate(0, 0.18, 0);
    for (const g of [petals, heart, stem]) g.deleteAttribute("uv");
    const geo = mergeGeometries([petals, heart, stem]);
    const mesh = instanced(geo, material, flowers.length);
    const colours = [
        PAINT.coral,
        PAINT.sun,
        PAINT.white,
        PAINT.pink,
        CANDY.yellow,
        CANDY.pink,
    ];
    flowers.forEach((f, i) =>
        setAt(
            mesh,
            i,
            { x: f.x, y: 0, z: f.z, ry: i * 2.4, sx: f.s * 1.5 },
            colours[f.hue % colours.length]
        )
    );
    return mesh;
}

/** Balloons: a slightly tall sphere with a knot. */
export function buildBalloons(list, material, quality) {
    const lean = quality === "low";
    const body = new THREE.SphereGeometry(1, lean ? 12 : 18, lean ? 9 : 12);
    body.scale(1, 1.1, 1);
    const knot = new THREE.ConeGeometry(0.16, 0.22, 8, 1);
    knot.translate(0, -1.17, 0);
    for (const g of [body, knot]) g.deleteAttribute("uv");
    const geo = mergeGeometries([body, knot]);
    const mesh = instanced(geo, material, list.length);
    list.forEach((b, i) =>
        setAt(mesh, i, { x: b.x, y: b.y, z: b.z, rz: b.tilt, sx: b.r }, b.color)
    );
    return mesh;
}

/** Pennants: a triangle hanging from its top edge (local y 0 to -0.75). */
export function buildPennants(list, material) {
    const g = new THREE.BufferGeometry();
    const w = 0.3;
    // A thin wedge: front and back faces share the outline.
    const pos = [-w, 0, 0, w, 0, 0, 0, -0.72, 0];
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
        "normal",
        new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3)
    );
    g.setIndex([0, 2, 1]);
    const mesh = instanced(g, material, list.length);
    list.forEach((p, i) =>
        setAt(mesh, i, { x: p.x, y: p.y, z: p.z, rz: p.rz }, p.color)
    );
    return mesh;
}
