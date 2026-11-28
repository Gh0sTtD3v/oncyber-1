/**
 * Fitting cloth to the figure: which bones each vertex of a garment
 * follows, and which of the body's triangles a garment covers.
 */
import { TriangleTree } from "../../../frontend/features/procedural-avatar/figure/bake";
import type { Figure, V3 } from "./figure";

/** Body triangles under the donor garments: each corner sees cloth along its normal. */
export function coveredBy(
    figure: Figure,
    garments: { positions: Float32Array; indices: Uint32Array }[]
) {
    if (!garments.length) return [];
    const total = garments.reduce((n, g) => n + g.positions.length, 0);
    const positions = new Float32Array(total);
    const indices: number[] = [];
    let base = 0;
    for (const g of garments) {
        positions.set(g.positions, base * 3);
        for (const i of g.indices) indices.push(i + base);
        base += g.positions.length / 3;
    }
    const tree = new TriangleTree(positions, Uint32Array.from(indices));
    const p = figure.positions;
    const n = figure.normals;
    const memo = new Map<number, boolean>();
    const under = (v: number) => {
        if (!memo.has(v)) {
            const hit = tree.cast(
                p[v * 3] + n[v * 3] * 0.0005,
                p[v * 3 + 1] + n[v * 3 + 1] * 0.0005,
                p[v * 3 + 2] + n[v * 3 + 2] * 0.0005,
                n[v * 3],
                n[v * 3 + 1],
                n[v * 3 + 2],
                0.08
            );
            memo.set(v, hit < 0.08);
        }
        return memo.get(v);
    };
    const hidden: number[] = [];
    for (let t = 0; t < figure.bodyTriangles; t++)
        if (
            under(figure.indices[t * 3]) &&
            under(figure.indices[t * 3 + 1]) &&
            under(figure.indices[t * 3 + 2])
        )
            hidden.push(t);
    return hidden;
}

/**
 * Bind each vertex to the bones of the skin nearest it, so the cloth moves
 * with what it covers: the six nearest skin vertices, by inverse square
 * distance, their bones summed and the four strongest kept.
 */
export function bind(
    positions: Float32Array,
    figure: Figure,
    side?: (p: V3) => -1 | 1 | 0,
    /** Skin vertices vertex `v` may be bound by, if not all (1 = may). */
    allowed?: (v: number) => Uint8Array | undefined
) {
    const count = positions.length / 3;
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    const skin = figure.positions;
    const skinCount = skin.length / 3;
    const K = 6;
    const best = new Float64Array(K);
    const bestAt = new Int32Array(K);
    for (let v = 0; v < count; v++) {
        const x = positions[v * 3];
        const y = positions[v * 3 + 1];
        const z = positions[v * 3 + 2];
        const s = side ? side([x, y, z]) : 0;
        const may = allowed?.(v);
        best.fill(Infinity);
        bestAt.fill(-1);
        for (let u = 0; u < skinCount; u++) {
            const sx = skin[u * 3];
            if (s && sx * s < 0) continue;
            if (may && !may[u]) continue;
            const dx = sx - x;
            const dy = skin[u * 3 + 1] - y;
            const dz = skin[u * 3 + 2] - z;
            const d = dx * dx + dy * dy + dz * dz;
            if (d >= best[K - 1]) continue;
            let at = K - 1;
            while (at > 0 && best[at - 1] > d) {
                best[at] = best[at - 1];
                bestAt[at] = bestAt[at - 1];
                at--;
            }
            best[at] = d;
            bestAt[at] = u;
        }
        const sum = new Map<number, number>();
        for (let k = 0; k < K; k++) {
            const u = bestAt[k];
            if (u < 0) continue;
            const w = 1 / (best[k] + 1e-6);
            for (let j = 0; j < 4; j++) {
                const bone = figure.joints[u * 4 + j];
                const bw = figure.weights[u * 4 + j] * w;
                if (bw > 0) sum.set(bone, (sum.get(bone) || 0) + bw);
            }
        }
        const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const total = top.reduce((n, [, w]) => n + w, 0) || 1;
        top.forEach(([bone, w], k) => {
            joints[v * 4 + k] = bone;
            weights[v * 4 + k] = w / total;
        });
    }
    return { joints, weights };
}
