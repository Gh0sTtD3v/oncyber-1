/**
 * Sewn clothes, last step: the cloth as the simulator left it, made into
 * an outfit the figure wears (the same file the `clothes` command writes:
 * one mesh bound to the figure's bones, with the body triangles it covers
 * listed).
 *
 * The cloth was draped with the figure's arms lowered, so it hangs as it
 * does when the figure walks; here it is bound to that lowered skin and
 * its arms raised again with the bones, back to the pose the figure's
 * file stands in.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import {
    TriangleTree,
    bakeOpenness,
} from "../../../frontend/features/procedural-avatar/figure/bake";
import {
    CLOTH_FABRICS,
    CLOTH_KINDS,
    CLOTH_SWINGS,
} from "../../../frontend/features/procedural-avatar/figure/outfitFiles";
import { bodyField, type BodyField } from "../clothes/bodyField";
import { bind, coveredBy, inpaintWeights } from "../clothes/fit";
import type { Figure } from "../clothes/figure";
import { writeGlb, type Piece } from "../clothes/glb";
import { fromSim, limbsOf } from "./body";
import { lowerArms, lowerPoints, raiseArms } from "./pose";

declare const process: { env: Record<string, string> };
// Next.js's image library, from the repository's install.
const sharp = createRequire(import.meta.url)(
    path.join(process.env.CLOTHES_ROOT, "node_modules/sharp")
);

type Rgb = [number, number, number];
const hex = (value: string): Rgb => {
    const n = parseInt(value.replace("#", ""), 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const toLinear = (c: number) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

/** A garment of an outfit: one pattern, draped on its own. */
export interface Layer {
    name: string;
    /** Worn on the trunk and arms, or on the hips and legs. */
    kind: "top" | "bottom";
    /** Changes to gc/design.yaml, by the path of each parameter. */
    design: Record<string, unknown>;
    /** Simulator settings other than the usual. */
    sim?: Record<string, unknown>;
    /** What it is woven as: a top is knit and a bottom twill unless said. */
    fabric?: keyof typeof CLOTH_FABRICS;
    /** Its open edges (hem, neckline) are ribbed bands, as a sweater's. */
    ribbed?: boolean;
    /**
     * Where a top's hem is cut, in metres above the hip joints (negative
     * below them), if shorter than it was draped.
     */
    hemAt?: number;
    /**
     * Its colours: the first whose pattern matches a panel's name colours
     * that panel (the last usually matches everything).
     */
    colours: [string, string][];
}

/** An outfit: its garments, the innermost first (see outfits.json). */
export interface SewnOutfit {
    name: string;
    /** How far the arms are lowered for draping, degrees. */
    arms: number;
    /** Triangles the whole outfit is drawn with. */
    triangles: number;
    /** Pixels across each garment's square of the detail texture (768). */
    texture?: number;
    /**
     * The outfit whose drapes this one is made from, when it is another's
     * cut in other colours (nothing new to drape).
     */
    drapes?: string;
    layers: Layer[];
}

/**
 * Which of the figure's limbs a panel's cloth may follow, by its name (a
 * sleeve hanging by the hip still follows its arm); anything else follows
 * what its garment is worn on.
 */
const FOLLOWS: [RegExp, string[]][] = [
    [/^(left_sleeve|sl_left)/, ["left_arm", "body"]],
    [/^(right_sleeve|sl_right)/, ["right_arm", "body"]],
    [/^pant_([fb]_l|l_)/, ["left_leg", "body"]],
    [/^pant_([fb]_r|r_)/, ["right_leg", "body"]],
];
/** How far an open edge of cloth stands off what is under it, metres. */
const EDGE_CLEAR = 0.014;
const WORN_ON = {
    top: ["body", "left_arm", "right_arm"],
    bottom: ["body", "left_leg", "right_leg"],
};

/**
 * Positions, triangles and the pattern's layout of an OBJ: each corner of
 * a triangle has a place on the pattern (`uvIndices` into `uvs`), which a
 * vertex on a seam has more than one of.
 */
function readObj(file: string) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const uvIndices: number[] = [];
    for (const line of readFileSync(file, "utf8").split("\n")) {
        if (line.startsWith("v ")) {
            const p = line.split(/\s+/);
            positions.push(Number(p[1]), Number(p[2]), Number(p[3]));
        } else if (line.startsWith("vt ")) {
            const p = line.split(/\s+/);
            uvs.push(Number(p[1]), Number(p[2]));
        } else if (line.startsWith("f ")) {
            const corners = line.trim().split(/\s+/).slice(1);
            const f = corners.map((c) => parseInt(c, 10) - 1);
            const t = corners.map((c) => parseInt(c.split("/")[1], 10) - 1);
            for (let k = 2; k < f.length; k++) {
                indices.push(f[0], f[k - 1], f[k]);
                uvIndices.push(t[0], t[k - 1], t[k]);
            }
        }
    }
    return {
        positions: Float32Array.from(positions),
        indices: Uint32Array.from(indices),
        uvs: Float32Array.from(uvs),
        uvIndices: Uint32Array.from(uvIndices),
    };
}

/** A normal for each vertex: its triangles', weighted by their size. */
function vertexNormals(positions: Float32Array, indices: Uint32Array) {
    const normals = new Float32Array(positions.length);
    for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [
            indices[t] * 3,
            indices[t + 1] * 3,
            indices[t + 2] * 3,
        ];
        const ux = positions[b] - positions[a];
        const uy = positions[b + 1] - positions[a + 1];
        const uz = positions[b + 2] - positions[a + 2];
        const vx = positions[c] - positions[a];
        const vy = positions[c + 1] - positions[a + 1];
        const vz = positions[c + 2] - positions[a + 2];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        for (const i of [a, b, c])
            for (let k = 0; k < 3; k++) normals[i + k] += n[k];
    }
    for (let v = 0; v < normals.length; v += 3) {
        const l = Math.hypot(normals[v], normals[v + 1], normals[v + 2]) || 1;
        for (let k = 0; k < 3; k++) normals[v + k] /= l;
    }
    return normals;
}

/** Each vertex's neighbours along the mesh's edges. */
function neighbours(indices: Uint32Array, count: number) {
    const sets = Array.from({ length: count }, () => new Set<number>());
    for (let t = 0; t < indices.length; t += 3)
        for (let k = 0; k < 3; k++) {
            const a = indices[t + k];
            const b = indices[t + ((k + 1) % 3)];
            sets[a].add(b);
            sets[b].add(a);
        }
    return sets.map((s) => [...s]);
}

/**
 * How many edges each vertex is from a seam between two colours: 0 on
 * it, up to `reach`, -1 beyond.
 */
function seamRings(
    indices: Uint32Array,
    groupOfTriangle: Int8Array,
    count: number,
    reach: number
) {
    const first = new Int8Array(count).fill(-1);
    const rings = new Int8Array(count).fill(-1);
    for (let t = 0; t < indices.length / 3; t++)
        for (let k = 0; k < 3; k++) {
            const v = indices[t * 3 + k];
            const g = groupOfTriangle[t];
            if (g < 0) continue;
            if (first[v] < 0) first[v] = g;
            else if (first[v] !== g) rings[v] = 0;
        }
    const near = neighbours(indices, count);
    for (let ring = 1; ring <= reach; ring++)
        for (let v = 0; v < count; v++)
            if (rings[v] === ring - 1)
                for (const u of near[v]) if (rings[u] < 0) rings[u] = ring;
    return rings;
}

interface Draped {
    layer: Layer;
    positions: Float32Array;
    indices: Uint32Array;
    /** Which of the layer's colours each triangle is. */
    group: Int8Array;
    joints: Uint16Array;
    weights: Float32Array;
    /** Edges from the cloth's open edge, for each vertex (see edgeRings). */
    edge: Int8Array;
    /** What each vertex's cloth is like (see Piece.cloth). */
    cloth: Float32Array;
    /** Which of FOLLOWS each vertex's panel is, or FOLLOWS.length. */
    part: Uint8Array;
    /** Vertices of a hood. */
    hood: Uint8Array;
    /** Where on the pattern each corner of each triangle is. */
    uvs: Float32Array;
    uvIndices: Uint32Array;
    /** Vertices where panels are stitched together. */
    stitched: Uint8Array;
    /** How much of a seam's stitching is drawn at each vertex, 0 to 1. */
    seamShown: Float32Array;
}

/** Which way is out from the body at a point, or null far from it. */
function outward(body: BodyField, x: number, y: number, z: number) {
    const e = 0.002;
    const g = [
        body.skin.eval(x + e, y, z) - body.skin.eval(x - e, y, z),
        body.skin.eval(x, y + e, z) - body.skin.eval(x, y - e, z),
        body.skin.eval(x, y, z + e) - body.skin.eval(x, y, z - e),
    ];
    const l = Math.hypot(g[0], g[1], g[2]);
    return l > 1e-9 ? [g[0] / l, g[1] / l, g[2] / l] : null;
}

/**
 * Bones cloth does not follow, and the bone it follows in their place: a
 * cuff stays on the forearm when the hand turns, a trouser hem on the
 * shin, a collar on the neck. Bound to a hand, the cuff's edge crosses
 * the wrist it should stand clear of.
 */
function settledBones(figure: Figure) {
    const to = new Map<number, number>();
    const give = (from: string[], parent: string) => {
        let target = -1;
        try {
            target = figure.bone(parent);
        } catch {
            return;
        }
        if (target < 0) return;
        for (const name of from) {
            let index = -1;
            try {
                index = figure.bone(name);
            } catch {
                continue;
            }
            if (index >= 0) to.set(index, target);
        }
    };
    const fingers = ["Thumb", "Index", "Middle", "Ring", "Little"].flatMap(
        (finger) =>
            ["Metacarpal", "Proximal", "Intermediate", "Distal"].map(
                (joint) => finger + joint
            )
    );
    for (const side of ["left", "right"]) {
        give(
            [`${side}Hand`, ...fingers.map((f) => side + f)],
            `${side}LowerArm`
        );
        give([`${side}Foot`, `${side}Toes`], `${side}LowerLeg`);
    }
    give(["head", "jaw", "leftEye", "rightEye"], "neck");
    return to;
}

/** Each vertex's bones with some replaced by others, their weights summed. */
function follow(
    joints: Uint16Array,
    weights: Float32Array,
    replace: Map<number, number>,
    /** Bones that keep this share of their weight (the rest moves). */
    keep: Map<number, number> = new Map()
) {
    for (let v = 0; v < joints.length; v += 4) {
        const sum = new Map<number, number>();
        for (let k = 0; k < 4; k++) {
            if (!weights[v + k]) continue;
            const from = joints[v + k];
            const bone = replace.get(from) ?? from;
            const stays = bone === from ? 1 : keep.get(from) ?? 0;
            if (stays)
                sum.set(from, (sum.get(from) || 0) + weights[v + k] * stays);
            if (stays < 1)
                sum.set(
                    bone,
                    (sum.get(bone) || 0) + weights[v + k] * (1 - stays)
                );
        }
        const kept = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const total = kept.reduce((n, [, w]) => n + w, 0) || 1;
        for (let k = 0; k < 4; k++) {
            joints[v + k] = kept[k]?.[0] ?? 0;
            weights[v + k] = (kept[k]?.[1] ?? 0) / total;
        }
    }
}

/** One vertex's binding a share `t` of the way from one to another. */
function blendBinding(
    joints: Uint16Array,
    weights: Float32Array,
    otherJoints: Uint16Array,
    otherWeights: Float32Array,
    v: number,
    t: number
) {
    const sum = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
        const a = weights[v * 4 + k] * (1 - t);
        const b = otherWeights[v * 4 + k] * t;
        if (a)
            sum.set(joints[v * 4 + k], (sum.get(joints[v * 4 + k]) || 0) + a);
        if (b)
            sum.set(
                otherJoints[v * 4 + k],
                (sum.get(otherJoints[v * 4 + k]) || 0) + b
            );
    }
    const kept = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = kept.reduce((n, [, w]) => n + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
        joints[v * 4 + k] = kept[k]?.[0] ?? 0;
        weights[v * 4 + k] = (kept[k]?.[1] ?? 0) / total;
    }
}

/**
 * How many edges each vertex is from the cloth's open edge (a hem, a
 * cuff's end, a neckline): 0 on it, up to `reach`, -1 beyond.
 */
function edgeRings(indices: Uint32Array, count: number, reach: number) {
    const uses = new Map<number, number>();
    const key = (a: number, b: number) =>
        a < b ? a * count + b : b * count + a;
    for (let t = 0; t < indices.length; t += 3)
        for (let k = 0; k < 3; k++) {
            const e = key(indices[t + k], indices[t + ((k + 1) % 3)]);
            uses.set(e, (uses.get(e) || 0) + 1);
        }
    const rings = new Int8Array(count).fill(-1);
    for (const [e, n] of uses)
        if (n === 1) {
            rings[Math.floor(e / count)] = 0;
            rings[e % count] = 0;
        }
    const near = neighbours(indices, count);
    for (let ring = 1; ring <= reach; ring++)
        for (let v = 0; v < count; v++)
            if (rings[v] === ring - 1)
                for (const u of near[v]) if (rings[u] < 0) rings[u] = ring;
    return rings;
}

/** One garment as the simulator left it, on the figure standing as its file does. */
function drapedLayer(
    layer: Layer,
    file: string,
    figure: Figure,
    lowered: Figure,
    limb: string[],
    body: BodyField,
    degrees: number
): Draped {
    let cloth = readObj(file);
    let count = cloth.positions.length / 3;
    // Simulator's centimetres, facing +z, to the figure's metres.
    // Negating x and z keeps the winding; nothing to flip.
    for (let v = 0; v < count; v++)
        cloth.positions.set(
            fromSim([
                cloth.positions[v * 3] / 100,
                cloth.positions[v * 3 + 1] / 100,
                cloth.positions[v * 3 + 2] / 100,
            ]),
            v * 3
        );

    // The panel each vertex is cut from. A triangle lies in one panel, so
    // it is that panel's colour whatever seams its corners are on; a
    // vertex on a seam then takes a neighbour's panel.
    let panel: string[] = readFileSync(
        file.replace(/_sim\.obj$/, "_sim_segmentation.txt"),
        "utf8"
    )
        .split("\n")
        .slice(0, count)
        .map((l) => l.trim());
    const seam = (name: string) => !name || name.startsWith("stitch");
    // A top cut shorter than it was draped: what hangs below the cut is
    // left out and the new edge laid level, a hem like any other. Over
    // the thighs a hem is come through by every stride; cut near the hip
    // joints, nothing moves much under it.
    if (layer.hemAt !== undefined) {
        const cut = figure.joint("leftUpperLeg")[1] + layer.hemAt;
        const trunk = (v: number) => /torso|^$|^stitch/.test(panel[v]);
        const keptTriangles: number[] = [];
        for (let t = 0; t < cloth.indices.length; t += 3) {
            const tri = [0, 1, 2].map((k) => cloth.indices[t + k]);
            if (
                tri.every(trunk) &&
                tri.some((v) => cloth.positions[v * 3 + 1] < cut)
            )
                continue;
            keptTriangles.push(t);
        }
        const renumber = new Int32Array(count).fill(-1);
        const order: number[] = [];
        const indices = new Uint32Array(keptTriangles.length * 3);
        const uvIndices = new Uint32Array(keptTriangles.length * 3);
        keptTriangles.forEach((t, i) => {
            for (let k = 0; k < 3; k++) {
                const v = cloth.indices[t + k];
                if (renumber[v] < 0) {
                    renumber[v] = order.length;
                    order.push(v);
                }
                indices[i * 3 + k] = renumber[v];
                uvIndices[i * 3 + k] = cloth.uvIndices[t + k];
            }
        });
        const positions = new Float32Array(order.length * 3);
        order.forEach((v, i) =>
            positions.set(cloth.positions.subarray(v * 3, v * 3 + 3), i * 3)
        );
        panel = order.map((v) => panel[v]);
        cloth = { positions, indices, uvs: cloth.uvs, uvIndices };
        count = order.length;
        // The cut's own edge, level.
        const rim = edgeRings(indices, count, 0);
        for (let v = 0; v < count; v++)
            if (rim[v] === 0 && positions[v * 3 + 1] < cut + 0.03)
                positions[v * 3 + 1] = cut;
    }
    // Where panels are stitched together, before those vertices are
    // given to a panel.
    const stitched = Uint8Array.from(panel, (name) => (seam(name) ? 1 : 0));
    const colours = layer.colours.map(([re]) => new RegExp(re));
    const triangles = cloth.indices.length / 3;
    const group = new Int8Array(triangles).fill(-1);
    const panelOf: string[] = new Array(triangles).fill("");
    for (let pass = 0; pass < 4; pass++)
        for (let t = 0; t < triangles; t++) {
            const tri = [0, 1, 2].map((k) => cloth.indices[t * 3 + k]);
            const from = tri.find((v) => !seam(panel[v]));
            if (from === undefined) continue;
            if (!panelOf[t]) panelOf[t] = panel[from];
            if (group[t] < 0)
                group[t] = Math.max(
                    0,
                    colours.findIndex((re) => re.test(panel[from]))
                );
            for (const v of tri) if (seam(panel[v])) panel[v] = panel[from];
        }
    for (let t = 0; t < triangles; t++) if (group[t] < 0) group[t] = 0;

    // Bound to the skin as it stood when the cloth was draped on it, each
    // panel to the limbs it may follow; then the arms go back up.
    const follows = [...FOLLOWS.map(([, limbs]) => limbs), WORN_ON[layer.kind]];
    const masks = follows.map((limbs) =>
        Uint8Array.from(limb, (l) => (limbs.includes(l) ? 1 : 0))
    );
    const maskOf = Uint8Array.from(panel, (name) => {
        const at = FOLLOWS.findIndex(([re]) => re.test(name));
        return at < 0 ? FOLLOWS.length : at;
    });
    // A sleeve or a trouser leg follows the trunk only where it is sewn
    // to it. Further along it hangs beside the trunk (a short sleeve's
    // end by the ribs, a wide one's by the hip) and, bound to whatever
    // skin is nearest, part of it would stay with the trunk when the limb
    // moves away: the cloth tears into teeth.
    const near = neighbours(cloth.indices, count);
    const fromSeam = new Int16Array(count).fill(-1);
    let ring: number[] = [];
    for (let v = 0; v < count; v++)
        if (
            maskOf[v] < FOLLOWS.length &&
            near[v].some((u) => maskOf[u] !== maskOf[v])
        ) {
            fromSeam[v] = 0;
            ring.push(v);
        }
    for (let step = 1; ring.length; step++) {
        const next: number[] = [];
        for (const v of ring)
            for (const u of near[v])
                if (fromSeam[u] < 0 && maskOf[u] === maskOf[v]) {
                    fromSeam[u] = step;
                    next.push(u);
                }
        ring = next;
    }
    // The simulator leaves the cloth finely crumpled where it is pressed
    // or still settling (a hood on the back most of all): noise at the
    // size of a few of its triangles, which shades as dirt and dents.
    // Smoothed without shrinking (a step in, a step out), so the folds a
    // hand could take hold of stay and the crumple goes.
    const open = edgeRings(cloth.indices, count, 0);
    const smoothAll = (amount: number) => {
        const before = cloth.positions.slice();
        for (let v = 0; v < count; v++) {
            // An open edge is smoothed along itself, so it keeps its
            // place while the cloth behind it moves.
            const from =
                open[v] === 0 ? near[v].filter((u) => open[u] === 0) : near[v];
            if (from.length < 2) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of from) mean += before[u * 3 + k];
                cloth.positions[v * 3 + k] +=
                    (mean / from.length - before[v * 3 + k]) * amount;
            }
        }
    };
    for (let pass = 0; pass < 36; pass++) {
        smoothAll(0.5);
        smoothAll(-0.53);
    }
    // A stitched seam is left as a ridge or a pinched line (the pattern
    // has seams a knitted garment does not: down the middle of the back
    // and front). Flattened into the cloth either side of it.
    const fromStitch = new Int8Array(count).fill(-1);
    let front: number[] = [];
    for (let v = 0; v < count; v++)
        if (stitched[v]) {
            fromStitch[v] = 0;
            front.push(v);
        }
    for (let step = 1; step <= 6 && front.length; step++) {
        const next: number[] = [];
        for (const v of front)
            for (const u of near[v])
                if (fromStitch[u] < 0) {
                    fromStitch[u] = step;
                    next.push(u);
                }
        front = next;
    }
    const flatten = [0.6, 0.55, 0.45, 0.35, 0.25, 0.15, 0.08];
    for (let pass = 0; pass < 24; pass++) {
        const before = cloth.positions.slice();
        for (let v = 0; v < count; v++) {
            const ring = fromStitch[v];
            if (ring < 0 || open[v] === 0 || !near[v].length) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of near[v]) mean += before[u * 3 + k];
                cloth.positions[v * 3 + k] +=
                    (mean / near[v].length - before[v * 3 + k]) * flatten[ring];
            }
        }
    }
    const limbOnly = FOLLOWS.map(([, limbs]) =>
        Uint8Array.from(limb, (l) => (l === limbs[0] ? 1 : 0))
    );
    const SEWN_ON = 6;
    const nearestSkin = bind(cloth.positions, lowered, undefined, (v) =>
        maskOf[v] < FOLLOWS.length && (fromSeam[v] < 0 || fromSeam[v] > SEWN_ON)
            ? limbOnly[maskOf[v]]
            : masks[maskOf[v]]
    );
    // Those weights are kept only where the cloth lies on the skin it
    // took them from (within a few centimetres, and facing as it does);
    // everywhere else they are filled in smoothly over the cloth itself.
    const clothNormals = vertexNormals(cloth.positions, cloth.indices);
    const skinNormals = vertexNormals(lowered.positions, figure.indices);
    const trusted = new Uint8Array(count);
    let kept = 0;
    for (let v = 0; v < count; v++) {
        const u = nearestSkin.nearest[v];
        if (u < 0 || nearestSkin.distance[v] > 0.035) continue;
        const facing =
            clothNormals[v * 3] * skinNormals[u * 3] +
            clothNormals[v * 3 + 1] * skinNormals[u * 3 + 1] +
            clothNormals[v * 3 + 2] * skinNormals[u * 3 + 2];
        if (Math.abs(facing) < 0.6) continue;
        trusted[v] = 1;
        kept++;
    }
    const skin = inpaintWeights(nearestSkin, trusted, near);
    console.log(
        `${layer.name}: ${Math.round((100 * kept) / count)}% of its ` +
            `vertices take the skin's weights, the rest are filled in`
    );
    // A long top's hem hangs over the thighs. Bound to the trunk alone
    // it stays behind when a leg comes forward, and the leg comes through
    // it; so below the hips it goes nearly all the way with the leg under
    // it (at seven tenths a jogging thigh still came through the front).
    if (layer.kind === "top") {
        const withLegs = Uint8Array.from(limb, (l) =>
            ["body", "left_leg", "right_leg"].includes(l) ? 1 : 0
        );
        const legs = bind(cloth.positions, lowered, undefined, (v) =>
            maskOf[v] === FOLLOWS.length ? withLegs : masks[maskOf[v]]
        );
        const hips = figure.joint("leftUpperLeg")[1];
        for (let v = 0; v < count; v++) {
            if (maskOf[v] !== FOLLOWS.length) continue;
            const below = (hips + 0.02 - cloth.positions[v * 3 + 1]) / 0.08;
            if (below <= 0) continue;
            const t = Math.min(1, below);
            blendBinding(
                skin.joints,
                skin.weights,
                legs.joints,
                legs.weights,
                v,
                0.92 * t * t * (3 - 2 * t)
            );
        }
    }
    // The hand and the foot themselves keep half their hold: a cuff that
    // ignores them is come through by the back of the hand or the top of
    // the foot as soon as the wrist or ankle bends.
    const half = new Map<number, number>();
    for (const name of ["leftHand", "rightHand", "leftFoot", "rightFoot"]) {
        try {
            const bone = figure.bone(name);
            if (bone >= 0) half.set(bone, 0.5);
        } catch {
            // No such bone on this figure.
        }
    }
    follow(skin.joints, skin.weights, settledBones(figure), half);
    let positions = raiseArms(
        cloth.positions,
        skin.joints,
        skin.weights,
        figure,
        degrees
    );

    // Where two colours are sewn together (a sleeve gathered into its
    // cuff) the cloth is pleated finer than the outfit's triangles can
    // draw; thinned, the pleats would come out as spikes of one cloth
    // over the other. So the seam is drawn as a smooth line, and the
    // cloth eases into it over a few centimetres.
    const rings = seamRings(cloth.indices, group, count, 4);
    const eased = [1, 0.8, 0.5, 0.25, 0.1];
    for (let pass = 0; pass < 12; pass++) {
        const next = positions.slice();
        for (let v = 0; v < count; v++) {
            const ring = rings[v];
            if (ring < 0) continue;
            // Along the seam only for what is on it, so it keeps its place.
            const from = near[v].filter((u) => (ring ? true : rings[u] === 0));
            if (!from.length) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of from) mean += positions[u * 3 + k];
                mean /= from.length;
                next[v * 3 + k] +=
                    (mean - positions[v * 3 + k]) * eased[ring] * 0.6;
            }
        }
        positions = next;
    }

    // Nothing left under the skin: out along the field's slope to a few
    // millimetres clear.
    // An open edge is drawn as a smooth line too: a gathered cuff's end
    // or a hem's ripples, thinned, come out as a frayed zigzag.
    const edge = edgeRings(cloth.indices, count, 4);
    const edgeEased = [0.5, 0.35, 0.2, 0.1, 0.05];
    for (let pass = 0; pass < 10; pass++) {
        const next = positions.slice();
        for (let v = 0; v < count; v++) {
            const ring = edge[v];
            if (ring < 0) continue;
            const from = near[v].filter((u) => (ring ? true : edge[u] === 0));
            if (from.length < 2) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of from) mean += positions[u * 3 + k];
                mean /= from.length;
                next[v * 3 + k] +=
                    (mean - positions[v * 3 + k]) * edgeEased[ring];
            }
        }
        positions = next;
    }

    // An open edge stands further off than the cloth behind it: a hem
    // or a cuff's end lying on the skin is crossed by it as soon as the
    // figure bends there.
    const clearAt = (v: number) =>
        edge[v] < 0 ? 0.008 : EDGE_CLEAR - edge[v] * 0.0015;
    for (let pass = 0; pass < 4; pass++)
        for (let v = 0; v < count; v++) {
            const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
            const d = body.skin.eval(x, y, z);
            const clear = clearAt(v);
            if (d >= clear) continue;
            const g = outward(body, x, y, z);
            if (!g) continue;
            for (let k = 0; k < 3; k++)
                positions[v * 3 + k] += g[k] * (clear - d);
        }
    // What the cloth is like at each vertex, for how it is drawn and how
    // it moves. It swings the more the further it hangs from where it is
    // held up (the shoulders, the waist) and the further it stands off
    // the body; a sleeve from its forearm, a trouser leg from its shin,
    // anything else from the hips.
    const shoulders = figure.joint("leftUpperArm")[1];
    const waist = figure.joint("hips")[1] + 0.06;
    const swingOf = [
        CLOTH_SWINGS.indexOf("leftLowerArm"),
        CLOTH_SWINGS.indexOf("rightLowerArm"),
        CLOTH_SWINGS.indexOf("leftLowerLeg"),
        CLOTH_SWINGS.indexOf("rightLowerLeg"),
        0,
    ];
    const fabric =
        CLOTH_FABRICS[
            layer.fabric ?? (layer.kind === "top" ? "knit" : "twill")
        ];
    const band = /cuff|^wb_|collar/;
    const clothAt = new Float32Array(count * 4);
    for (let v = 0; v < count; v++) {
        const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
        const off = Math.min(
            1,
            Math.max(0, (body.skin.eval(x, y, z) - 0.006) / 0.03)
        );
        const sleeve = maskOf[v] < 2;
        const held = sleeve
            ? Math.hypot(
                  x -
                      figure.joint(
                          maskOf[v] ? "rightUpperArm" : "leftUpperArm"
                      )[0],
                  y - shoulders
              ) / 0.4
            : ((layer.kind === "top" ? shoulders : waist) - y) /
              (layer.kind === "top" ? 0.38 : 0.55);
        // A hood lies loose on the back, whatever its height.
        const hang = /hood/i.test(panel[v])
            ? 0.75
            : Math.min(1, Math.max(0, held));
        clothAt[v * 4] = hang * (0.3 + 0.7 * off);
        clothAt[v * 4 + 1] = (swingOf[maskOf[v]] + 0.5) / CLOTH_SWINGS.length;
        clothAt[v * 4 + 2] = fabric;
        clothAt[v * 4 + 3] = band.test(panel[v])
            ? 1
            : !layer.ribbed || edge[v] < 0
            ? 0
            : 1 - edge[v] / 4;
    }
    // Evened out over the cloth: neighbours that swing by different
    // amounts pull the surface into spikes.
    for (let pass = 0; pass < 12; pass++) {
        const before = clothAt.slice();
        for (let v = 0; v < count; v++) {
            if (!near[v].length) continue;
            let mean = 0;
            for (const u of near[v]) mean += before[u * 4];
            clothAt[v * 4] = (before[v * 4] + mean / near[v].length) / 2;
        }
    }
    // Seams the pattern has and a made garment does not show: down the
    // middle of the back and of the front, where the trunk's two halves
    // meet. No stitching is drawn along those (nor beside them).
    const joins: Set<string>[] = Array.from({ length: count }, () => new Set());
    for (let t = 0; t < triangles; t++)
        for (let k = 0; k < 3; k++)
            if (stitched[cloth.indices[t * 3 + k]])
                joins[cloth.indices[t * 3 + k]].add(panelOf[t]);
    const shown = new Float32Array(count).fill(1);
    for (let v = 0; v < count; v++) {
        if (!stitched[v] || joins[v].size < 2) continue;
        const names = [...joins[v]];
        if (
            names.every((name) => /btorso/.test(name)) ||
            names.every((name) => /ftorso/.test(name))
        ) {
            shown[v] = 0;
            for (const u of near[v]) shown[u] = 0;
        }
    }
    return {
        seamShown: shown,
        uvs: cloth.uvs,
        uvIndices: cloth.uvIndices,
        stitched,
        cloth: clothAt,
        hood: Uint8Array.from(panel, (name) => (/hood/i.test(name) ? 1 : 0)),
        part: maskOf,
        edge,
        layer,
        positions,
        indices: cloth.indices,
        group,
        joints: skin.joints,
        weights: skin.weights,
    };
}

/** Where there is cloth, in cells of a centimetre or so, to ask what is beside it. */
function cellsOf(clouds: Float32Array[], size = 0.012) {
    const cells = new Set<string>();
    for (const positions of clouds)
        for (let v = 0; v < positions.length; v += 3)
            cells.add(
                [0, 1, 2].map((k) => Math.floor(positions[v + k] / size)).join()
            );
    return {
        near(positions: Float32Array, v: number) {
            const c = [0, 1, 2].map((k) =>
                Math.floor(positions[v * 3 + k] / size)
            );
            for (let i = -1; i <= 1; i++)
                for (let j = -1; j <= 1; j++)
                    for (let k = -1; k <= 1; k++)
                        if (cells.has([c[0] + i, c[1] + j, c[2] + k].join()))
                            return true;
            return false;
        },
    };
}

/** Several meshes as one, for casting rays at. */
function treeOf(parts: { positions: Float32Array; indices: Uint32Array }[]) {
    const positions = new Float32Array(
        parts.reduce((n, p) => n + p.positions.length, 0)
    );
    const indices = new Uint32Array(
        parts.reduce((n, p) => n + p.indices.length, 0)
    );
    let base = 0;
    let at = 0;
    for (const part of parts) {
        positions.set(part.positions, base * 3);
        for (const i of part.indices) indices[at++] = i + base;
        base += part.positions.length / 3;
    }
    return new TriangleTree(positions, indices);
}

/** How far the arms hang from level when the figure stands and walks. */
const HANGING = 76;

/**
 * Under the arms. The cloth was draped with the arms held off the trunk
 * (at `outfit.arms`; lower than that and the simulator's body closes on
 * itself), so a sleeve's underside and the side of the trunk each hang a
 * few centimetres off their skin. When the arm comes down beside the
 * trunk there is no room for both, and they pass through each other: a
 * crumpled patch in every pose the figure is usually seen in.
 *
 * So the arms are brought down, and wherever the cloth of one lies in the
 * gap between arm and trunk it is laid against its own skin, each taking
 * a third of the gap, as cloth pressed between the two would; then the arms go
 * back up. With the arms out the underarm is a little closer fitted than
 * it was draped, which is seldom seen.
 */
function tuckUnderArms(draped: Draped, figure: Figure, limb: string[]) {
    if (!draped.part.some((part) => part < 2)) return;
    const count = draped.positions.length / 3;
    const posed = lowerPoints(
        draped.positions,
        draped.joints,
        draped.weights,
        figure,
        HANGING
    );
    const skin = lowerArms(figure, HANGING).positions;
    const normals = vertexNormals(skin, figure.indices);
    // The skin's vertices by limb, in cells, to find the nearest by.
    const size = 0.03;
    const cell = (x: number) => Math.floor(x / size);
    const grids: Record<string, Map<string, number[]>> = {};
    for (let v = 0; v < skin.length / 3; v++) {
        const grid = (grids[limb[v]] ||= new Map());
        const key = [0, 1, 2].map((k) => cell(skin[v * 3 + k])).join();
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(v);
    }
    /** How far a point stands off a limb's skin, and which way is off. */
    const off = (limbs: string[], x: number, y: number, z: number) => {
        let best = -1;
        let nearest = Infinity;
        for (const name of limbs) {
            const grid = grids[name];
            if (!grid) continue;
            for (let i = -2; i <= 2; i++)
                for (let j = -2; j <= 2; j++)
                    for (let k = -2; k <= 2; k++) {
                        const here = grid.get(
                            [cell(x) + i, cell(y) + j, cell(z) + k].join()
                        );
                        if (!here) continue;
                        for (const v of here) {
                            const d = Math.hypot(
                                skin[v * 3] - x,
                                skin[v * 3 + 1] - y,
                                skin[v * 3 + 2] - z
                            );
                            if (d < nearest) [nearest, best] = [d, v];
                        }
                    }
        }
        if (best < 0) return null;
        const n = normals.subarray(best * 3, best * 3 + 3);
        return {
            n,
            distance:
                (x - skin[best * 3]) * n[0] +
                (y - skin[best * 3 + 1]) * n[1] +
                (z - skin[best * 3 + 2]) * n[2],
        };
    };
    const arms = ["left_arm", "right_arm"];
    const move = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
        const part = draped.part[v];
        if (part !== 0 && part !== 1 && part !== FOLLOWS.length) continue;
        const [x, y, z] = posed.subarray(v * 3, v * 3 + 3);
        const own = off(part < 2 ? [arms[part]] : ["body"], x, y, z);
        const other = off(part < 2 ? ["body"] : arms, x, y, z);
        if (!own || !other || other.distance > 0.04) continue;
        // Between two skins that face each other, not round a shoulder.
        const facing =
            own.n[0] * other.n[0] +
            own.n[1] * other.n[1] +
            own.n[2] * other.n[2];
        if (facing > -0.2) continue;
        // A third of the gap each, the middle third left clear: laid
        // to meet in the middle, the two cross wherever the outfit's
        // larger triangles cut a corner.
        const room = Math.max(0.002, (own.distance + other.distance) * 0.3);
        if (own.distance <= room) continue;
        const t = Math.min(1, Math.max(0, (0.04 - other.distance) / 0.02));
        const by = (own.distance - room) * t * t * (3 - 2 * t);
        for (let k = 0; k < 3; k++) move[v * 3 + k] = -own.n[k] * by;
    }
    // Eased into the cloth round it, so the tuck leaves no step.
    const near = neighbours(draped.indices, count);
    for (let pass = 0; pass < 4; pass++) {
        const before = move.slice();
        for (let v = 0; v < count; v++) {
            if (!near[v].length) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of near[v]) mean += before[u * 3 + k];
                mean /= near[v].length;
                // Never less tucked than it needs to be.
                const own = before[v * 3 + k];
                move[v * 3 + k] =
                    Math.abs(own) > Math.abs(mean) ? own : (own + mean) / 2;
            }
        }
    }
    let moved = 0;
    let most = 0;
    for (let v = 0; v < count; v++) {
        const by = Math.hypot(move[v * 3], move[v * 3 + 1], move[v * 3 + 2]);
        if (by < 1e-5) continue;
        moved++;
        most = Math.max(most, by);
        for (let k = 0; k < 3; k++) posed[v * 3 + k] += move[v * 3 + k];
    }
    // Then relaxed there, as cloth pressed in a narrow place smooths
    // out: what was draped with room to fold has none now, and its folds
    // would be left crossing each other. Each vertex toward the middle
    // of its neighbours, by as much as it was tucked, and kept clear of
    // its own skin.
    const pressed = Float32Array.from({ length: count }, (_, v) =>
        Math.min(
            1,
            Math.hypot(move[v * 3], move[v * 3 + 1], move[v * 3 + 2]) / 0.004
        )
    );
    for (let pass = 0; pass < 10; pass++) {
        const before = posed.slice();
        for (let v = 0; v < count; v++) {
            if (pressed[v] < 0.05 || !near[v].length) continue;
            for (let k = 0; k < 3; k++) {
                let mean = 0;
                for (const u of near[v]) mean += before[u * 3 + k];
                posed[v * 3 + k] +=
                    (mean / near[v].length - before[v * 3 + k]) *
                    0.5 *
                    pressed[v];
            }
            if (pass % 3 !== 2) continue;
            const part = draped.part[v];
            const own = off(
                part < 2 ? [arms[part]] : ["body"],
                posed[v * 3],
                posed[v * 3 + 1],
                posed[v * 3 + 2]
            );
            if (!own || own.distance >= 0.003) continue;
            for (let k = 0; k < 3; k++)
                posed[v * 3 + k] += own.n[k] * (0.003 - own.distance);
        }
    }
    draped.positions.set(
        raiseArms(posed, draped.joints, draped.weights, figure, HANGING)
    );
    if (moved)
        console.log(
            `${draped.layer.name}: ${moved} vertices tucked under the arms, ` +
                `up to ${(most * 1000).toFixed(0)} mm`
        );
}

/**
 * How much brighter than its texture says the cloth may be: the texture
 * holds what to multiply the cloth's colour by, over this.
 */
export const DETAIL_GAIN = 1.25;

/**
 * The outfit's detail texture: what the cloth's own triangles are too few
 * to carry, painted once over the sewing pattern (each garment's pattern
 * in a square of its own, side by side). Grey: it multiplies the cloth's
 * colour, so one texture serves every colour the outfit is worn in.
 *
 * - Folds: the fine part of the shading worked out on the full drape,
 *   and a little light on ridges and shade in valleys.
 * - Sewing: a groove along every edge of every panel, and a line of
 *   stitching a few millimetres in from it, as on a made garment. A
 *   panel's edge on the pattern is where it is sewn or hemmed.
 */
async function detailTexture(
    garments: { draped: Draped; fine: Float32Array }[],
    tile: number
) {
    const width = tile * garments.length;
    const out = new Uint8Array(width * tile);
    garments.forEach(({ draped, fine }, g) => {
        const { positions, indices, uvs, uvIndices } = draped;
        const count = positions.length / 3;
        // Ridges and valleys: how far each vertex stands out of the
        // middle of its neighbours, along its normal.
        const normals = vertexNormals(positions, indices);
        const near = neighbours(indices, count);
        const relief = new Float32Array(count);
        for (let v = 0; v < count; v++) {
            if (!near[v].length) continue;
            let out2 = 0;
            for (const u of near[v])
                for (let k = 0; k < 3; k++)
                    out2 +=
                        (positions[v * 3 + k] - positions[u * 3 + k]) *
                        normals[v * 3 + k];
            relief[v] = out2 / near[v].length;
        }
        const value = Float32Array.from({ length: count }, (_, v) =>
            Math.min(
                1.2,
                Math.max(
                    0.6,
                    fine[v] *
                        (1 + Math.max(-0.1, Math.min(0.08, relief[v] * 40)))
                )
            )
        );
        // Each triangle drawn onto the pattern, its corners' values
        // spread across it.
        const shade = new Float32Array(tile * tile).fill(-1);
        const stitching = new Float32Array(tile * tile);
        let area3 = 0;
        let area2 = 0;
        for (let t = 0; t < indices.length; t += 3) {
            const p = [0, 1, 2].map((k) => [
                uvs[uvIndices[t + k] * 2] * tile,
                (1 - uvs[uvIndices[t + k] * 2 + 1]) * tile,
            ]);
            const w = [0, 1, 2].map((k) => value[indices[t + k]]);
            const sw = [0, 1, 2].map((k) => draped.seamShown[indices[t + k]]);
            const det =
                (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) -
                (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
            if (Math.abs(det) < 1e-9) continue;
            const a = [0, 1, 2].map((k) =>
                positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3)
            );
            const e1 = [0, 1, 2].map((k) => a[1][k] - a[0][k]);
            const e2 = [0, 1, 2].map((k) => a[2][k] - a[0][k]);
            area3 +=
                Math.hypot(
                    e1[1] * e2[2] - e1[2] * e2[1],
                    e1[2] * e2[0] - e1[0] * e2[2],
                    e1[0] * e2[1] - e1[1] * e2[0]
                ) / 2;
            area2 += Math.abs(det) / 2;
            const x0 = Math.max(
                0,
                Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))
            );
            const x1 = Math.min(
                tile - 1,
                Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]))
            );
            const y0 = Math.max(
                0,
                Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))
            );
            const y1 = Math.min(
                tile - 1,
                Math.ceil(Math.max(p[0][1], p[1][1], p[2][1]))
            );
            for (let y = y0; y <= y1; y++)
                for (let x = x0; x <= x1; x++) {
                    const px = x + 0.5;
                    const py = y + 0.5;
                    const b1 =
                        ((px - p[0][0]) * (p[2][1] - p[0][1]) -
                            (p[2][0] - p[0][0]) * (py - p[0][1])) /
                        det;
                    const b2 =
                        ((p[1][0] - p[0][0]) * (py - p[0][1]) -
                            (px - p[0][0]) * (p[1][1] - p[0][1])) /
                        det;
                    const b0 = 1 - b1 - b2;
                    // A little over the edge, so no pixel between two
                    // triangles is missed.
                    if (b0 < -0.02 || b1 < -0.02 || b2 < -0.02) continue;
                    shade[y * tile + x] = b0 * w[0] + b1 * w[1] + b2 * w[2];
                    stitching[y * tile + x] = Math.min(
                        1,
                        Math.max(0, b0 * sw[0] + b1 * sw[1] + b2 * sw[2])
                    );
                }
        }
        // Metres a pixel of the pattern is across.
        const pixel = Math.sqrt(area3 / (area2 || 1));
        // How far inside its panel each pixel is, in pixels (two sweeps
        // over the picture, each taking the least of its neighbours).
        const inside = new Float32Array(tile * tile);
        const far = 1e6;
        for (let i = 0; i < inside.length; i++)
            inside[i] = shade[i] < 0 ? 0 : far;
        const sweep = (from: number, to: number, step: number) => {
            for (let y = from; y !== to; y += step)
                for (let x = from; x !== to; x += step) {
                    const i = y * tile + x;
                    if (!inside[i]) continue;
                    const px = x - step;
                    const py = y - step;
                    let d = inside[i];
                    if (px >= 0 && px < tile)
                        d = Math.min(d, inside[i - step] + 1);
                    else d = Math.min(d, 1);
                    if (py >= 0 && py < tile)
                        d = Math.min(d, inside[i - step * tile] + 1);
                    else d = Math.min(d, 1);
                    if (px >= 0 && px < tile && py >= 0 && py < tile)
                        d = Math.min(d, inside[i - step * tile - step] + 1.414);
                    const qx = x + step;
                    if (qx >= 0 && qx < tile && py >= 0 && py < tile)
                        d = Math.min(d, inside[i - step * tile + step] + 1.414);
                    inside[i] = d;
                }
        };
        sweep(0, tile, 1);
        sweep(tile - 1, -1, -1);
        for (let i = 0; i < shade.length; i++) {
            if (shade[i] < 0) continue;
            const d = inside[i] * pixel;
            const groove = 0.07 * Math.exp(-d / 0.0018);
            const stitch = 0.09 * Math.exp(-(((d - 0.0065) / 0.0016) ** 2));
            shade[i] *= 1 - (groove + stitch) * stitching[i];
        }
        // Spread past each panel's edge, so a pixel half off it reads
        // the panel and not the empty pattern beside it.
        for (let pass = 0; pass < 8; pass++) {
            const before = shade.slice();
            for (let y = 0; y < tile; y++)
                for (let x = 0; x < tile; x++) {
                    const i = y * tile + x;
                    if (before[i] >= 0) continue;
                    let sum = 0;
                    let n = 0;
                    for (const [dx, dy] of [
                        [1, 0],
                        [-1, 0],
                        [0, 1],
                        [0, -1],
                    ]) {
                        const qx = x + dx;
                        const qy = y + dy;
                        if (qx < 0 || qy < 0 || qx >= tile || qy >= tile)
                            continue;
                        const q = before[qy * tile + qx];
                        if (q < 0) continue;
                        sum += q;
                        n++;
                    }
                    if (n) shade[i] = sum / n;
                }
        }
        // Stored as a picture's values are (the app reads them back as
        // the numbers they were).
        const encode = (value: number) => {
            const c = Math.min(1, Math.max(0, value / DETAIL_GAIN));
            return Math.round(
                255 *
                    (c <= 0.0031308
                        ? c * 12.92
                        : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
            );
        };
        const blank = encode(1);
        for (let y = 0; y < tile; y++)
            for (let x = 0; x < tile; x++) {
                const value = shade[y * tile + x];
                out[y * width + g * tile + x] =
                    value < 0 ? blank : encode(value);
            }
    });
    const webp: Buffer = await sharp(Buffer.from(out), {
        raw: { width, height: tile, channels: 1 },
    })
        .webp({ quality: 82 })
        .toBuffer();
    return new Uint8Array(webp);
}

export async function wear(options: {
    figure: Figure;
    figureFile: string;
    outfit: SewnOutfit;
    /** Where each layer was draped: `<name>/<name>_sim.obj` in here. */
    drapes: string;
    out: string;
}) {
    const { figure, outfit } = options;
    await MeshoptSimplifier.ready;
    await MeshoptEncoder.ready;
    const body = bodyField(figure, { cell: 0.004 });
    const lowered = lowerArms(figure, outfit.arms);
    const limb = limbsOf(figure);
    const layers = outfit.layers.map((layer) =>
        drapedLayer(
            layer,
            path.join(options.drapes, layer.name, `${layer.name}_sim.obj`),
            figure,
            lowered,
            limb,
            body,
            outfit.arms
        )
    );

    // Each garment was draped alone, so one worn over another may dip
    // into it: such places are brought out past the cloth beneath, and
    // their surroundings eased out with them.
    const reach = 0.06;
    for (let l = 1; l < layers.length; l++) {
        const under = treeOf(layers.slice(0, l));
        const { positions, indices } = layers[l];
        const count = positions.length / 3;
        const normals = vertexNormals(positions, indices);
        const dirs = new Float32Array(count * 3);
        const need = new Float32Array(count);
        for (let v = 0; v < count; v++) {
            const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
            const d =
                outward(body, x, y, z) ||
                Array.from(normals.subarray(v * 3, v * 3 + 3));
            dirs.set(d, v * 3);
            const hit = under.cast(x, y, z, d[0], d[1], d[2], reach);
            if (hit < reach)
                need[v] =
                    hit +
                    (layers[l].edge[v] < 0
                        ? 0.007
                        : EDGE_CLEAR - layers[l].edge[v] * 0.0015);
        }
        const near = neighbours(indices, count);
        for (let pass = 0; pass < 6; pass++) {
            const next = need.slice();
            for (let v = 0; v < count; v++)
                for (const u of near[v])
                    next[v] = Math.max(next[v], need[u] * 0.75);
            need.set(next);
        }
        let most = 0;
        let moved = 0;
        for (let v = 0; v < count; v++) {
            if (!need[v]) continue;
            moved++;
            most = Math.max(most, need[v]);
            for (let k = 0; k < 3; k++)
                positions[v * 3 + k] += dirs[v * 3 + k] * need[v];
        }
        if (moved)
            console.log(
                `${layers[l].layer.name}: ${moved} vertices brought out over ` +
                    `what is under it, up to ${(most * 1000).toFixed(0)} mm`
            );
    }

    for (const draped of layers) tuckUnderArms(draped, figure, limb);

    // Every open edge once more, after all that has moved the cloth
    // behind it: a collar or a cuff's end left zigzag reads as torn.
    // (Smoothed gently: a step in and a step out, to keep a cuff's girth
    // through more passes, makes a sparse edge zigzag worse.)
    for (const draped of layers) {
        const { positions, indices, edge } = draped;
        const count = positions.length / 3;
        const near = neighbours(indices, count);
        const amount = [0.6, 0.3, 0.15];
        for (let pass = 0; pass < 8; pass++) {
            const before = positions.slice();
            for (let v = 0; v < count; v++) {
                const ring = edge[v];
                if (ring < 0 || ring > 2) continue;
                const from = near[v].filter((u) =>
                    ring ? true : edge[u] === 0
                );
                if (from.length < 2) continue;
                for (let k = 0; k < 3; k++) {
                    let mean = 0;
                    for (const u of from) mean += before[u * 3 + k];
                    positions[v * 3 + k] +=
                        (mean / from.length - before[v * 3 + k]) * amount[ring];
                }
            }
        }
    }

    // Cloth under other cloth is never seen: left out before the
    // triangles are shared out.
    const visible = layers.map((draped, l) => {
        const triangles = draped.indices.length / 3;
        const seen = new Uint8Array(triangles).fill(1);
        // A hood lying down the back is a bag fallen flat: two sheets of
        // it, or more, a few millimetres apart, that cross wherever they
        // touch. What lies under more of the hood is drawn in toward the
        // body, a centimetre at most and eased into the cloth round it,
        // so the sheets keep apart. (Leaving the hidden sheet out cuts a
        // ragged line where it comes back into sight.)
        if (draped.hood.some((h) => h)) {
            const own = treeOf([draped]);
            const { positions, indices } = draped;
            const count = positions.length / 3;
            const sink = new Float32Array(count);
            const dirs = new Float32Array(count * 3);
            for (let v = 0; v < count; v++) {
                if (!draped.hood[v]) continue;
                const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
                const d = outward(body, x, y, z);
                if (!d) continue;
                dirs.set(d, v * 3);
                const from = 0.004;
                const hit = own.cast(
                    x + d[0] * from,
                    y + d[1] * from,
                    z + d[2] * from,
                    d[0],
                    d[1],
                    d[2],
                    0.05
                );
                if (hit < 0.05)
                    sink[v] = Math.min(
                        0.012,
                        Math.max(0, body.skin.eval(x, y, z) - 0.008)
                    );
            }
            const near = neighbours(indices, count);
            for (let pass = 0; pass < 3; pass++) {
                const before = sink.slice();
                for (let v = 0; v < count; v++) {
                    if (!draped.hood[v] || !near[v].length) continue;
                    let mean = 0;
                    for (const u of near[v]) mean += before[u];
                    sink[v] = Math.max(
                        before[v],
                        (mean / near[v].length) * 0.8
                    );
                }
            }
            for (let v = 0; v < count; v++)
                for (let k = 0; k < 3; k++)
                    positions[v * 3 + k] -= dirs[v * 3 + k] * sink[v];
            // And the hood lies on the back of its own garment, which is
            // cloth of the same piece and comes through it in patches:
            // the hood is brought out over it, as a garment over another
            // is, from a few centimetres away from where it is sewn on.
            const rest: number[] = [];
            for (let t = 0; t < indices.length; t += 3)
                if (
                    !draped.hood[indices[t]] &&
                    !draped.hood[indices[t + 1]] &&
                    !draped.hood[indices[t + 2]]
                )
                    rest.push(indices[t], indices[t + 1], indices[t + 2]);
            const back = new TriangleTree(positions, Uint32Array.from(rest));
            const sewnOn = new Int8Array(count).fill(-1);
            let ring: number[] = [];
            for (let v = 0; v < count; v++)
                if (draped.hood[v] && near[v].some((u) => !draped.hood[u])) {
                    sewnOn[v] = 0;
                    ring.push(v);
                }
            for (let step = 1; step <= 4 && ring.length; step++) {
                const next: number[] = [];
                for (const v of ring)
                    for (const u of near[v])
                        if (draped.hood[u] && sewnOn[u] < 0) {
                            sewnOn[u] = step;
                            next.push(u);
                        }
                ring = next;
            }
            const lift = new Float32Array(count);
            for (let v = 0; v < count; v++) {
                if (!draped.hood[v] || sewnOn[v] === 0) continue;
                const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
                const d = dirs.subarray(v * 3, v * 3 + 3);
                if (!d[0] && !d[1] && !d[2]) continue;
                const free = sewnOn[v] < 0 ? 1 : sewnOn[v] / 4;
                // The garment outside the hood here: out past it.
                const over = back.cast(x, y, z, d[0], d[1], d[2], 0.04);
                // Or just under it: clear of it.
                const below = back.cast(x, y, z, -d[0], -d[1], -d[2], 0.008);
                if (over < 0.04) lift[v] = (over + 0.008) * free;
                else if (below < 0.008) lift[v] = (0.008 - below) * free;
            }
            for (let pass = 0; pass < 4; pass++) {
                const before = lift.slice();
                for (let v = 0; v < count; v++) {
                    if (!draped.hood[v] || !near[v].length) continue;
                    let mean = 0;
                    for (const u of near[v]) mean += before[u];
                    lift[v] = Math.max(
                        before[v],
                        (mean / near[v].length) * 0.8
                    );
                    if (sewnOn[v] === 0) lift[v] = 0;
                }
            }
            for (let v = 0; v < count; v++)
                for (let k = 0; k < 3; k++)
                    positions[v * 3 + k] += dirs[v * 3 + k] * lift[v];
            // Near where it is sewn on the hood cannot be lifted, so
            // there the garment under it is drawn in instead.
            const hoodOnly: number[] = [];
            for (let t = 0; t < indices.length; t += 3)
                if (
                    draped.hood[indices[t]] ||
                    draped.hood[indices[t + 1]] ||
                    draped.hood[indices[t + 2]]
                )
                    hoodOnly.push(indices[t], indices[t + 1], indices[t + 2]);
            const over = new TriangleTree(
                positions,
                Uint32Array.from(hoodOnly)
            );
            const tuck = new Float32Array(count);
            const out = new Float32Array(count * 3);
            for (let v = 0; v < count; v++) {
                if (draped.hood[v] || draped.part[v] !== FOLLOWS.length)
                    continue;
                const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
                const d = outward(body, x, y, z);
                if (!d) continue;
                out.set(d, v * 3);
                // Not the vertices the hood is sewn to.
                if (near[v].some((u) => draped.hood[u])) continue;
                const from = 0.002;
                const hit = over.cast(
                    x + d[0] * from,
                    y + d[1] * from,
                    z + d[2] * from,
                    d[0],
                    d[1],
                    d[2],
                    0.03
                );
                const under = over.cast(x, y, z, -d[0], -d[1], -d[2], 0.01);
                if (hit < 0.03 || under < 0.01)
                    tuck[v] = Math.min(
                        0.012,
                        Math.max(0, body.skin.eval(x, y, z) - 0.008)
                    );
            }
            for (let pass = 0; pass < 3; pass++) {
                const before = tuck.slice();
                for (let v = 0; v < count; v++) {
                    if (draped.hood[v] || !near[v].length) continue;
                    let mean = 0;
                    for (const u of near[v]) mean += before[u];
                    tuck[v] = Math.max(
                        before[v],
                        (mean / near[v].length) * 0.8
                    );
                }
            }
            for (let v = 0; v < count; v++) {
                if (!tuck[v]) continue;
                const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
                const by = Math.min(
                    tuck[v],
                    Math.max(0, body.skin.eval(x, y, z) - 0.008)
                );
                for (let k = 0; k < 3; k++)
                    positions[v * 3 + k] -= out[v * 3 + k] * by;
            }
        }
        if (l === layers.length - 1) return seen;
        const over = treeOf(layers.slice(l + 1));
        const { positions, indices } = draped;
        const count = positions.length / 3;
        const normals = vertexNormals(positions, indices);
        const covered = new Uint8Array(count);
        for (let v = 0; v < count; v++) {
            const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
            const d =
                outward(body, x, y, z) ||
                Array.from(normals.subarray(v * 3, v * 3 + 3));
            const from = 0.001;
            const hit = over.cast(
                x + d[0] * from,
                y + d[1] * from,
                z + d[2] * from,
                d[0],
                d[1],
                d[2],
                0.1
            );
            // Covered too where the cloth over it dips under it, as it
            // may once it is drawn with fewer triangles.
            covered[v] =
                hit < 0.1 ||
                over.cast(x, y, z, -d[0], -d[1], -d[2], 0.025) < 0.025
                    ? 1
                    : 0;
        }
        // Left out: what is covered at all three corners; and, away from
        // the open edge of what is over it (where the cloth under has to
        // show right up to the hem), what is covered at any corner and
        // beside the cloth over it at the rest. A fold whose corner the
        // ray missed otherwise stays, and comes through.
        const overEdge = cellsOf(
            layers.slice(l + 1).map((upper) => {
                const at: number[] = [];
                for (let v = 0; v < upper.edge.length; v++)
                    if (upper.edge[v] >= 0 && upper.edge[v] <= 2)
                        at.push(...upper.positions.subarray(v * 3, v * 3 + 3));
                return Float32Array.from(at);
            }),
            0.03
        );
        const overCloth = cellsOf(
            layers.slice(l + 1).map((upper) => upper.positions),
            0.015
        );
        for (let t = 0; t < triangles; t++) {
            const tri = [
                indices[t * 3],
                indices[t * 3 + 1],
                indices[t * 3 + 2],
            ];
            const under = tri.filter((v) => covered[v]).length;
            if (
                under === 3 ||
                (under >= 1 &&
                    tri.every(
                        (v) =>
                            (covered[v] || overCloth.near(positions, v)) &&
                            !overEdge.near(positions, v)
                    ))
            )
                seen[t] = 0;
        }
        // What is covered and still drawn (the band of it beside a hem)
        // lies as close to the skin as it can: the two cloths move by
        // different bones and springs, and a fold of the one under comes
        // through the one over wherever they nearly touch.
        for (let v = 0; v < count; v++) {
            if (!covered[v]) continue;
            const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
            const d = outward(body, x, y, z);
            if (!d) continue;
            const sink = Math.min(
                0.008,
                Math.max(0, body.skin.eval(x, y, z) - 0.003)
            );
            for (let k = 0; k < 3; k++) positions[v * 3 + k] -= d[k] * sink;
        }
        return seen;
    });

    // Folds, and the places cloth meets cloth or skin, darker: worked out
    // on the cloth as it was draped, every fold of it, and carried by the
    // vertices that are kept.
    // With the arms down, as the cloth was draped and as the figure
    // mostly stands: folds pressed shut under a raised arm would be
    // dark, and show when it is lowered.
    const hanging = layers.map((draped) => ({
        positions: lowerPoints(
            draped.positions,
            draped.joints,
            draped.weights,
            figure,
            outfit.arms
        ),
        indices: draped.indices,
    }));
    const everything = treeOf([...hanging, lowered]);
    const shaded = layers.map((draped, l) => {
        const count = draped.positions.length / 3;
        const normals = vertexNormals(draped.positions, draped.indices);
        const each = {
            of: Uint32Array.from({ length: count }, (_, i) => i),
            count,
        };
        const surface = {
            positions: hanging[l].positions,
            normals: vertexNormals(hanging[l].positions, draped.indices),
            indices: draped.indices,
        };
        const broad = bakeOpenness(surface, each, everything, {
            samples: 64,
            reach: 0.08,
        });
        const fine = bakeOpenness(surface, each, everything, {
            samples: 64,
            reach: 0.02,
        });
        // Soft cloth hangs smooth, so its folds shade it only faintly:
        // each garment's own range is spread out, as a painter would.
        const spread = (values: Float32Array) => {
            const sorted = Float32Array.from(values).sort();
            const lo = sorted[Math.floor(count * 0.03)];
            const hi = sorted[Math.floor(count * 0.85)];
            return (v: number) => {
                const t = Math.min(
                    1,
                    Math.max(0, (values[v] - lo) / (hi - lo || 1))
                );
                return t * t * (3 - 2 * t);
            };
        };
        const wide = spread(broad);
        const close = spread(fine);
        const shade = Float32Array.from(
            { length: count },
            (_, v) => (0.66 + 0.34 * wide(v)) * (0.94 + 0.06 * close(v))
        );
        // A hood down the back is sheets of one cloth lying on each
        // other; where a sliver of the one under shows past the edge of
        // the one over, a deep shadow on it reads as a hole. Its
        // shadows are kept light.
        for (let v = 0; v < count; v++)
            if (draped.hood[v]) shade[v] += (0.93 - shade[v]) * 0.75;
        // Evened out a little: shading that changes from one vertex to
        // the next reads as blotches, not as folds.
        const beside = neighbours(draped.indices, count);
        const sharpShade = shade.slice();
        // The outfit is drawn with a quarter of these vertices, so what
        // they carry must change no faster than that mesh can show:
        // otherwise each kept vertex has a shade of its own and the
        // triangles between them come out as hard-edged bands.
        for (let pass = 0; pass < 16; pass++) {
            const before = shade.slice();
            for (let v = 0; v < count; v++) {
                if (!beside[v].length) continue;
                let mean = 0;
                for (const u of beside[v]) mean += before[u];
                shade[v] = (before[v] + mean / beside[v].length) / 2;
            }
        }
        // What the blur took out is not lost: it goes into the outfit's
        // detail texture, which has room for it.
        const fineShade = Float32Array.from(
            sharpShade,
            (value, v) => value / (shade[v] || 1)
        );
        return { normals, shade, fineShade };
    });

    // One piece a colour of a garment, cut down to its share of the
    // triangles. Its edges are kept as they are, so pieces sewn to each
    // other still meet along their seam. The vertices kept are the
    // simulator's own, so they keep their binding, and their normals
    // still carry the folds the lost triangles drew.
    const seenTotal = visible.reduce(
        (n, seen) => n + seen.reduce((a, b) => a + b, 0),
        0
    );
    const pieces: Piece[] = [];
    layers.forEach((draped, l) => {
        const { shade } = shaded[l];
        const first = pieces.length;
        const kept: number[] = [];
        const orders: number[][] = [];
        // A vertex on a seam is in two places on the pattern, so the mesh
        // that is drawn has it twice: once for each panel it is sewn
        // into ("wedges"). The thinning below knows the two are one
        // place and keeps them together.
        const wedgeOf = new Map<number, number>();
        const wedgeVertex: number[] = [];
        const wedgeUv: number[] = [];
        const wedges = Uint32Array.from(draped.indices, (v, corner) => {
            const uv = draped.uvIndices[corner];
            const key = v * draped.uvs.length + uv;
            let wedge = wedgeOf.get(key);
            if (wedge === undefined) {
                wedge = wedgeVertex.length;
                wedgeOf.set(key, wedge);
                wedgeVertex.push(v);
                wedgeUv.push(uv);
            }
            return wedge;
        });
        const wedgePositions = new Float32Array(wedgeVertex.length * 3);
        wedgeVertex.forEach((v, w) =>
            wedgePositions.set(
                draped.positions.subarray(v * 3, v * 3 + 3),
                w * 3
            )
        );
        draped.layer.colours.forEach(([, colour], g) => {
            const own: number[] = [];
            for (let t = 0; t < draped.group.length; t++)
                if (draped.group[t] === g && visible[l][t])
                    own.push(
                        wedges[t * 3],
                        wedges[t * 3 + 1],
                        wedges[t * 3 + 2]
                    );
            if (!own.length) return;
            const full = Uint32Array.from(own);
            const target =
                Math.round((outfit.triangles * (own.length / 3)) / seenTotal) *
                3;
            let indices = full;
            for (const error of [0.001, 0.002, 0.004, 0.008, 0.016]) {
                if (indices.length <= target) break;
                [indices] = MeshoptSimplifier.simplify(
                    full,
                    wedgePositions,
                    3,
                    target,
                    error,
                    ["LockBorder"]
                );
            }
            // Fewer, larger triangles cut corners the skin may come
            // through: any whose middle is nearer the skin than a few
            // millimetres is lifted off it.
            for (let pass = 0; pass < 3; pass++)
                for (let t = 0; t < indices.length; t += 3) {
                    const tri = [
                        wedgeVertex[indices[t]],
                        wedgeVertex[indices[t + 1]],
                        wedgeVertex[indices[t + 2]],
                    ];
                    const m = [0, 1, 2].map(
                        (k) =>
                            (draped.positions[tri[0] * 3 + k] +
                                draped.positions[tri[1] * 3 + k] +
                                draped.positions[tri[2] * 3 + k]) /
                            3
                    );
                    const d = body.skin.eval(m[0], m[1], m[2]);
                    if (d >= 0.004) continue;
                    const g = outward(body, m[0], m[1], m[2]);
                    if (!g) continue;
                    for (const v of tri)
                        for (let k = 0; k < 3; k++)
                            draped.positions[v * 3 + k] += g[k] * (0.004 - d);
                }
            const used = new Map<number, number>();
            const order: number[] = [];
            const own2 = Uint32Array.from(indices, (v) => {
                if (!used.has(v)) {
                    used.set(v, order.length);
                    order.push(v);
                }
                return used.get(v);
            });
            for (const w of indices) kept.push(wedgeVertex[w]);
            // From here on by the vertex each wedge is of.
            const wedgeOrder = order.slice();
            for (let i = 0; i < order.length; i++)
                order[i] = wedgeVertex[order[i]];
            orders.push(order);
            // Its place on the outfit's texture: the garment's tile of
            // it, the pattern's top at the top.
            const uvs = new Float32Array(order.length * 2);
            wedgeOrder.forEach((w, i) => {
                const u = draped.uvs[wedgeUv[w] * 2];
                const v = draped.uvs[wedgeUv[w] * 2 + 1];
                uvs[i * 2] = (l + u) / layers.length;
                uvs[i * 2 + 1] = 1 - v;
            });
            const pick = <T extends Float32Array | Uint16Array>(
                data: T,
                width: number
            ) => {
                const out = new (data.constructor as new (n: number) => T)(
                    order.length * width
                );
                order.forEach((v, i) => {
                    for (let k = 0; k < width; k++)
                        out[i * width + k] = data[v * width + k];
                });
                return out;
            };
            const rgb = hex(colour).map(toLinear);
            const colours = new Float32Array(order.length * 3);
            order.forEach((v, i) =>
                colours.set(
                    rgb.map((c) => c * shade[v]),
                    i * 3
                )
            );
            pieces.push({
                name:
                    draped.layer.colours.length > 1
                        ? `${draped.layer.name} ${g + 1}`
                        : draped.layer.name,
                positions: pick(draped.positions, 3),
                // Filled in below, from the mesh as it is drawn.
                normals: new Float32Array(order.length * 3),
                joints: pick(draped.joints, 4),
                weights: pick(draped.weights, 4),
                indices: own2,
                colours,
                kinds: new Float32Array(order.length).fill(CLOTH_KINDS.plain),
                cloth: pick(draped.cloth, 4),
                uvs,
            });
        });
        // Normals of the mesh that is drawn, over the garment's colours
        // together so they agree along the seam between two. The fine
        // mesh's own normals, taken at the few vertices kept, each tilt
        // with a wrinkle the kept triangles do not have, and light the
        // cloth in facets.
        const drawn = vertexNormals(draped.positions, Uint32Array.from(kept));
        orders.forEach((order, i) => {
            const out = pieces[first + i].normals;
            order.forEach((v, at) => {
                for (let k = 0; k < 3; k++) out[at * 3 + k] = drawn[v * 3 + k];
            });
        });
    });

    // The body's triangles under the cloth; and, where the figure bends,
    // skin and cloth part ways by a little, so also those with cloth
    // over most of them and right beside the rest (a shoulder under a
    // seam, the edge of a hem).
    const cloth = treeOf(pieces);
    const cells = cellsOf(layers.map((d) => d.positions));
    const beside = (v: number) => cells.near(figure.positions, v);
    // Cloth hides the skin under it from well off it (loose trousers
    // stand centimetres off a thigh, which comes through them at a stride
    // if it is still drawn); hands, feet and the head are kept whatever
    // hangs over them, further down.
    const COVERS = 0.08;
    const seenThrough = new Set(coveredBy(figure, pieces, COVERS));
    const memo = new Map<number, boolean>();
    const sees = (v: number) => {
        if (!memo.has(v)) {
            const p = figure.positions.subarray(v * 3, v * 3 + 3);
            const n = figure.normals.subarray(v * 3, v * 3 + 3);
            memo.set(
                v,
                cloth.cast(
                    p[0] + n[0] * 0.0005,
                    p[1] + n[1] * 0.0005,
                    p[2] + n[2] * 0.0005,
                    n[0],
                    n[1],
                    n[2],
                    COVERS
                ) < COVERS
            );
        }
        return memo.get(v);
    };
    for (let t = 0; t < figure.bodyTriangles; t++) {
        const tri = [0, 1, 2].map((k) => figure.indices[t * 3 + k]);
        if (
            tri.every((v) => sees(v) || beside(v)) &&
            tri.filter(sees).length >= 2
        )
            seenThrough.add(t);
    }
    // Hands, feet and the head are what shows beyond a cuff or a collar:
    // none of them is ever left out, however a cuff hangs over them.
    const ends = new Set<number>();
    figure.bones.forEach((name, index) => {
        if (/Hand|Foot|Toe|Head|Thumb|Index|Middle|Ring|Little/.test(name))
            ends.add(index);
    });
    const atEnd = (v: number) => {
        let share = 0;
        for (let k = 0; k < 4; k++)
            if (ends.has(figure.joints[v * 4 + k]))
                share += figure.weights[v * 4 + k];
        return share;
    };
    for (const t of [...seenThrough])
        if ([0, 1, 2].some((k) => atEnd(figure.indices[t * 3 + k]) > 0.5))
            seenThrough.delete(t);
    const hides = [...seenThrough].sort((a, b) => a - b);

    // Skin drawn in under the cloth. Where cloth ends (a cuff over a
    // hand, a trouser leg over a foot, a collar on a neck) the skin
    // beside it cannot be left out, and it lies millimetres under the
    // cloth: the first bend of the joint brings it through, and the
    // cloth's edge looks torn. So the skin that is still drawn and has
    // cloth over it is moved in along its normal until the cloth stands
    // a centimetre and a half off it, easing to nothing a little way out
    // past the cloth's edge, where it only makes the limb a touch slimmer
    // as it goes in. Fingers, toes and the head are left as they are.
    const SKIN_GAP = 0.016;
    const drawnSkin = new Uint8Array(figure.positions.length / 3);
    const hidden = new Set(hides);
    const skinNear: number[][] = Array.from(drawnSkin, () => []);
    for (let t = 0; t < figure.bodyTriangles; t++) {
        const tri = [0, 1, 2].map((k) => figure.indices[t * 3 + k]);
        for (let k = 0; k < 3; k++) {
            skinNear[tri[k]].push(tri[(k + 1) % 3], tri[(k + 2) % 3]);
            if (!hidden.has(t)) drawnSkin[tri[k]] = 1;
        }
    }
    const fixed = new Set<number>();
    for (const name of ["head", "leftToes", "rightToes"]) {
        try {
            const bone = figure.bone(name);
            if (bone >= 0) fixed.add(bone);
        } catch {
            // A figure without that bone has nothing to keep.
        }
    }
    figure.bones.forEach((name, index) => {
        if (/Thumb|Index|Middle|Ring|Little/.test(name)) fixed.add(index);
    });
    const inward = new Float32Array(drawnSkin.length);
    for (let v = 0; v < drawnSkin.length; v++) {
        if (!drawnSkin[v]) continue;
        let held = 0;
        for (let k = 0; k < 4; k++)
            if (fixed.has(figure.joints[v * 4 + k]))
                held += figure.weights[v * 4 + k];
        if (held > 0.3) continue;
        const p = figure.positions.subarray(v * 3, v * 3 + 3);
        const n = figure.normals.subarray(v * 3, v * 3 + 3);
        const over = cloth.cast(
            p[0] + n[0] * 0.0005,
            p[1] + n[1] * 0.0005,
            p[2] + n[2] * 0.0005,
            n[0],
            n[1],
            n[2],
            0.05
        );
        const under = cloth.cast(p[0], p[1], p[2], -n[0], -n[1], -n[2], 0.012);
        if (under < 0.012) inward[v] = Math.min(0.022, under + SKIN_GAP);
        else if (over < 0.05) inward[v] = Math.max(0, SKIN_GAP - over);
        inward[v] *= 1 - held / 0.3;
        // A hand or a foot is slim already: a little is all it can give.
        inward[v] = Math.min(inward[v], 0.022 - 0.014 * atEnd(v));
    }
    for (let pass = 0; pass < 3; pass++) {
        const before = inward.slice();
        for (let v = 0; v < drawnSkin.length; v++) {
            if (!drawnSkin[v]) continue;
            let most = 0;
            for (const u of skinNear[v]) most = Math.max(most, before[u]);
            inward[v] = Math.max(before[v], most * 0.6);
        }
    }
    // Evened out, so no one vertex is left standing among drawn-in ones.
    for (let pass = 0; pass < 2; pass++) {
        const before = inward.slice();
        for (let v = 0; v < drawnSkin.length; v++) {
            if (!drawnSkin[v] || !skinNear[v].length) continue;
            let mean = 0;
            for (const u of skinNear[v]) mean += before[u];
            inward[v] = (before[v] + mean / skinNear[v].length) / 2;
        }
    }
    const shrink: number[] = [];
    for (let v = 0; v < drawnSkin.length; v++)
        if (drawnSkin[v] && inward[v] > 0.0005)
            shrink.push(v, Math.round(inward[v] * 10000));
    const figureHash = createHash("sha256")
        .update(readFileSync(options.figureFile))
        .digest("hex");
    mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    const id = path.basename(options.out).replace(/\.glb$/, "");
    const tile = outfit.texture ?? 768;
    const webp = await detailTexture(
        layers.map((draped, l) => ({
            draped,
            fine: shaded[l].fineShade,
        })),
        tile
    );
    const glb = writeGlb(
        pieces,
        {
            name: id,
            bones: figure.bones,
            hides,
            shrink,
            figure: figureHash.slice(0, 16),
            sheet: true,
        },
        MeshoptEncoder,
        // No part of it is cut away (no alpha), and every piece has a
        // place on it.
        { webp, cutoff: 0, blank: [0, 0] }
    );
    writeFileSync(options.out, glb);
    console.log(
        `${id}: ${pieces
            .map((p) => `${p.name} ${p.indices.length / 3}`)
            .join(", ")} triangles (${pieces.reduce(
            (n, p) => n + p.indices.length / 3,
            0
        )} of ${seenTotal} seen); hides ${hides.length} of ${
            figure.bodyTriangles
        } body triangles, draws ${shrink.length / 2} skin vertices in; ${(
            glb.length / 1024
        ).toFixed(0)} kB`
    );
}
