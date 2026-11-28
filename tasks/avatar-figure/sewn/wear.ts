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
import path from "node:path";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import {
    TriangleTree,
    bakeOpenness,
} from "../../../frontend/features/procedural-avatar/figure/bake";
import { CLOTH_KINDS } from "../../../frontend/features/procedural-avatar/figure/outfitFiles";
import { bodyField, type BodyField } from "../clothes/bodyField";
import { bind, coveredBy } from "../clothes/fit";
import type { Figure } from "../clothes/figure";
import { writeGlb, type Piece } from "../clothes/glb";
import { fromSim, limbsOf } from "./body";
import { lowerArms, lowerPoints, raiseArms } from "./pose";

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
const WORN_ON = {
    top: ["body", "left_arm", "right_arm"],
    bottom: ["body", "left_leg", "right_leg"],
};

/** Positions and triangles of an OBJ (its other lines are not needed). */
function readObj(file: string) {
    const positions: number[] = [];
    const indices: number[] = [];
    for (const line of readFileSync(file, "utf8").split("\n")) {
        if (line.startsWith("v ")) {
            const p = line.split(/\s+/);
            positions.push(Number(p[1]), Number(p[2]), Number(p[3]));
        } else if (line.startsWith("f ")) {
            const f = line
                .trim()
                .split(/\s+/)
                .slice(1)
                .map((c) => parseInt(c, 10) - 1);
            for (let k = 2; k < f.length; k++)
                indices.push(f[0], f[k - 1], f[k]);
        }
    }
    return {
        positions: Float32Array.from(positions),
        indices: Uint32Array.from(indices),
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
    const cloth = readObj(file);
    const count = cloth.positions.length / 3;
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
    const panel: string[] = readFileSync(
        file.replace(/_sim\.obj$/, "_sim_segmentation.txt"),
        "utf8"
    )
        .split("\n")
        .slice(0, count)
        .map((l) => l.trim());
    const seam = (name: string) => !name || name.startsWith("stitch");
    const colours = layer.colours.map(([re]) => new RegExp(re));
    const triangles = cloth.indices.length / 3;
    const group = new Int8Array(triangles).fill(-1);
    for (let pass = 0; pass < 4; pass++)
        for (let t = 0; t < triangles; t++) {
            const tri = [0, 1, 2].map((k) => cloth.indices[t * 3 + k]);
            const from = tri.find((v) => !seam(panel[v]));
            if (from === undefined) continue;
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
    const skin = bind(
        cloth.positions,
        lowered,
        undefined,
        (v) => masks[maskOf[v]]
    );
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
    const near = neighbours(cloth.indices, count);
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
    const clear = 0.008;
    for (let pass = 0; pass < 4; pass++)
        for (let v = 0; v < count; v++) {
            const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
            const d = body.skin.eval(x, y, z);
            if (d >= clear) continue;
            const g = outward(body, x, y, z);
            if (!g) continue;
            for (let k = 0; k < 3; k++)
                positions[v * 3 + k] += g[k] * (clear - d);
        }
    return {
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
            if (hit < reach) need[v] = hit + 0.007;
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

    // Cloth under other cloth is never seen: left out before the
    // triangles are shared out.
    const visible = layers.map((draped, l) => {
        const triangles = draped.indices.length / 3;
        const seen = new Uint8Array(triangles).fill(1);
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
        for (let t = 0; t < triangles; t++)
            if (
                covered[indices[t * 3]] &&
                covered[indices[t * 3 + 1]] &&
                covered[indices[t * 3 + 2]]
            )
                seen[t] = 0;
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
            (_, v) => (0.6 + 0.4 * wide(v)) * (0.78 + 0.22 * close(v))
        );
        return { normals, shade };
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
        const { normals, shade } = shaded[l];
        draped.layer.colours.forEach(([, colour], g) => {
            const own: number[] = [];
            for (let t = 0; t < draped.group.length; t++)
                if (draped.group[t] === g && visible[l][t])
                    own.push(
                        draped.indices[t * 3],
                        draped.indices[t * 3 + 1],
                        draped.indices[t * 3 + 2]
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
                    draped.positions,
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
                    const tri = [indices[t], indices[t + 1], indices[t + 2]];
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
            const kept = Uint32Array.from(indices, (v) => {
                if (!used.has(v)) {
                    used.set(v, order.length);
                    order.push(v);
                }
                return used.get(v);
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
                normals: pick(normals, 3),
                joints: pick(draped.joints, 4),
                weights: pick(draped.weights, 4),
                indices: kept,
                colours,
                kinds: new Float32Array(order.length).fill(CLOTH_KINDS.plain),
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
    const seenThrough = new Set(coveredBy(figure, pieces));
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
                    0.08
                ) < 0.08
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
    const hides = [...seenThrough].sort((a, b) => a - b);
    const figureHash = createHash("sha256")
        .update(readFileSync(options.figureFile))
        .digest("hex");
    mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    const id = path.basename(options.out).replace(/\.glb$/, "");
    const glb = writeGlb(
        pieces,
        {
            name: id,
            bones: figure.bones,
            hides,
            figure: figureHash.slice(0, 16),
            sheet: true,
        },
        MeshoptEncoder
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
        } body triangles; ${(glb.length / 1024).toFixed(0)} kB`
    );
}
