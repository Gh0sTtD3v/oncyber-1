/**
 * Fitting cloth to the figure: which bones each vertex of a garment
 * follows, and which of the body's triangles a garment covers.
 */
import { TriangleTree } from "../../../frontend/features/procedural-avatar/figure/bake";
import type { Figure, V3 } from "./figure";

/** Body triangles under the donor garments: each corner sees cloth along its normal. */
export function coveredBy(
    figure: Figure,
    garments: { positions: Float32Array; indices: Uint32Array }[],
    /** How far off the skin cloth still covers it, metres. */
    reach = 0.08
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
                reach
            );
            memo.set(v, hit < reach);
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
    /** The nearest skin vertex it may be bound by, and how far it is. */
    const nearest = new Int32Array(count).fill(-1);
    const distance = new Float32Array(count).fill(Infinity);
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
        nearest[v] = bestAt[0];
        distance[v] = Math.sqrt(best[0]);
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
    return { joints, weights, nearest, distance };
}

/**
 * Skin weights for cloth, by transfer and inpainting (after Abdrashitov
 * et al., "Robust Skin Weights Transfer via Weight Inpainting", 2023).
 *
 * Taking every cloth vertex's weights from the nearest skin is right
 * where the cloth lies on the body and wrong where it hangs off it: under
 * an arm, a point of the sleeve and its neighbour on the trunk's side
 * take theirs from different limbs, and the cloth between them tears
 * into spikes when the arm moves. So only vertices that lie close to the
 * skin and face the way it does (`trusted`) keep the weights of `bound`;
 * every other vertex takes weights that vary as smoothly as they can
 * over the cloth's own surface between those (the harmonic fill, solved
 * by relaxation), and the whole is then smoothed a little, as cloth that
 * is one sheet moves.
 */
export function inpaintWeights(
    bound: { joints: Uint16Array; weights: Float32Array },
    trusted: Uint8Array,
    /** Each vertex's neighbours on the cloth. */
    near: number[][],
    options: { passes?: number; smooth?: number } = {}
) {
    const count = trusted.length;
    // The bones in play, and each vertex's weight for each, side by side.
    const bones = [...new Set(bound.joints)].sort((a, b) => a - b);
    const slot = new Map(bones.map((bone, i) => [bone, i]));
    const B = bones.length;
    const dense = new Float32Array(count * B);
    for (let v = 0; v < count; v++)
        for (let k = 0; k < 4; k++)
            dense[v * B + slot.get(bound.joints[v * 4 + k])] +=
                bound.weights[v * 4 + k];
    // Relaxation in place (each vertex toward its neighbours' mean, the
    // trusted ones held): starts from the nearest-skin weights, so a
    // stretch it has not yet reached is no worse than it was.
    const relax = (held: boolean, amount: number) => {
        for (let v = 0; v < count; v++) {
            if ((held && trusted[v]) || !near[v].length) continue;
            const at = v * B;
            const inv = amount / near[v].length;
            for (let b = 0; b < B; b++) {
                let mean = 0;
                for (const u of near[v]) mean += dense[u * B + b];
                dense[at + b] = dense[at + b] * (1 - amount) + mean * inv;
            }
        }
    };
    for (let pass = 0; pass < (options.passes ?? 300); pass++) relax(true, 1);
    for (let pass = 0; pass < (options.smooth ?? 6); pass++) relax(false, 0.5);
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    const order = Array.from({ length: B }, (_, i) => i);
    for (let v = 0; v < count; v++) {
        const at = v * B;
        order.sort((a, b) => dense[at + b] - dense[at + a]);
        let total = 0;
        for (let k = 0; k < 4; k++) total += dense[at + order[k]];
        for (let k = 0; k < 4; k++) {
            joints[v * 4 + k] = bones[order[k]];
            weights[v * 4 + k] = dense[at + order[k]] / (total || 1);
        }
    }
    return { joints, weights };
}
