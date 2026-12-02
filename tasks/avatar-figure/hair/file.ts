/**
 * A hair file: one mesh in the figure's bind pose, with light and shade
 * for colours, and the order its vertices can go in for a view that
 * shows it small. Shared by ./make.ts, which makes a file from a model,
 * and ./order.ts, which gives the order to a file as it lies.
 */
import {
    collapseOrder,
    goesWhole,
    type DetailOrder,
} from "../../../frontend/features/procedural-avatar/figure/detail";
import {
    DETAIL_ATTRIBUTE,
    encodeCost,
} from "../../../frontend/features/procedural-avatar/figure/format";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** Plain triangles in the figure's bind pose. */
export interface Mesh {
    positions: Float32Array;
    normals: Float32Array;
    /** Light and shade, 0 to 1, to be tinted. */
    shade: Float32Array;
    indices: Uint32Array;
}

/**
 * What a difference is worth as a change of shade when working out
 * which of hair's vertices a view can do without (see the figure's own
 * in ../build.ts): facing a radian another way, and a whole step of the
 * light and shade stored on it. Hair is locks, light and dark by turns,
 * so its shade counts for less than smooth skin's: with more, a head a
 * few pixels wide keeps hundreds of triangles to no visible end; with
 * none, the locks' own shading goes patchy as they thin.
 */
const HAIR_SHADE = { turned: 0.05, shade: 0.05 };

/**
 * When a whole lock can go. Thinned as far as it will go a lock is still
 * four or five triangles, and a head of eighty locks four hundred, on a
 * head a few pixels wide. But most locks lie on other locks: without
 * one, what shows where it was is the hair under it, or over it.
 *
 * So a lock goes whole once the rest of the hair lies near enough to
 * all of it: within a level's tolerance divided by `cover`, measured
 * along the line out from the middle of the head (hair straight over it
 * or under it: nothing but hair shows in its place), or `beside` times
 * nearer than that where the rest only lies next to it (there what was
 * under it may show, a sliver that much narrower). Locks further than
 * `reach` from the rest stay for good.
 */
const LOCKS = { cover: 2, beside: 2, reach: 0.04 };

/** The pieces a mesh is in: which piece each vertex is of, and how many. */
function piecesOf(mesh: Mesh) {
    const count = mesh.positions.length / 3;
    const above = Int32Array.from({ length: count }, (_, v) => v);
    const top = (v: number): number => {
        while (above[v] !== v) v = above[v] = above[above[v]];
        return v;
    };
    for (let t = 0; t < mesh.indices.length; t += 3) {
        above[top(mesh.indices[t])] = top(mesh.indices[t + 1]);
        above[top(mesh.indices[t])] = top(mesh.indices[t + 2]);
    }
    const named = new Map<number, number>();
    const of = new Int32Array(count);
    for (let v = 0; v < count; v++) {
        const root = top(v);
        if (!named.has(root)) named.set(root, named.size);
        of[v] = named.get(root);
    }
    return { of, count: named.size };
}

/**
 * How near the rest of the hair lies to each lock, lock by lock: for
 * every place on lock `l` (its vertices and the middle of each of its
 * triangles), `near[l][m]` holds how far lock `m` is from it, as `LOCKS`
 * counts it. Infinity where it is out of reach.
 */
function nearness(mesh: Mesh, pieces: ReturnType<typeof piecesOf>) {
    const { positions: p, indices } = mesh;
    const locks = pieces.count;
    const triangles: number[][] = Array.from({ length: locks }, () => []);
    for (let t = 0; t < indices.length; t += 3)
        triangles[pieces.of[indices[t]]].push(t);
    // Where each lock lies, to pass over those out of reach at once.
    const box = new Float64Array(locks * 6);
    for (let l = 0; l < locks; l++) {
        box.fill(Infinity, l * 6, l * 6 + 3);
        box.fill(-Infinity, l * 6 + 3, l * 6 + 6);
    }
    const middle = [0, 0, 0];
    const [low, high] = [
        [Infinity, Infinity, Infinity],
        [-Infinity, -Infinity, -Infinity],
    ];
    for (let v = 0; v < p.length / 3; v++)
        for (let k = 0; k < 3; k++) {
            const c = p[v * 3 + k];
            const at = pieces.of[v] * 6 + k;
            if (c < box[at]) box[at] = c;
            if (c > box[at + 3]) box[at + 3] = c;
            if (c < low[k]) low[k] = c;
            if (c > high[k]) high[k] = c;
        }
    for (let k = 0; k < 3; k++) middle[k] = (low[k] + high[k]) / 2;
    const places: number[][] = Array.from({ length: locks }, () => []);
    for (let v = 0; v < p.length / 3; v++)
        places[pieces.of[v]].push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
    for (let l = 0; l < locks; l++)
        for (const t of triangles[l]) {
            const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
            for (let k = 0; k < 3; k++)
                places[l].push((p[a + k] + p[b + k] + p[c + k]) / 3);
        }
    /**
     * How far triangle `t` is from a place, and how far along the line
     * through the place out from the middle of the head (Infinity if
     * that line misses it).
     */
    const far = [0, 0];
    const measure = (x: number, y: number, z: number, t: number) => {
        const [a, b, c] = [
            indices[t] * 3,
            indices[t + 1] * 3,
            indices[t + 2] * 3,
        ];
        const [ax, ay, az] = [p[a], p[a + 1], p[a + 2]];
        const [ux, uy, uz] = [p[b] - ax, p[b + 1] - ay, p[b + 2] - az];
        const [vx, vy, vz] = [p[c] - ax, p[c + 1] - ay, p[c + 2] - az];
        const [wx, wy, wz] = [x - ax, y - ay, z - az];
        // The nearest place of the triangle: by its corners' shares.
        const uu = ux * ux + uy * uy + uz * uz;
        const uv = ux * vx + uy * vy + uz * vz;
        const vv = vx * vx + vy * vy + vz * vz;
        const wu = wx * ux + wy * uy + wz * uz;
        const wv = wx * vx + wy * vy + wz * vz;
        const size = uu * vv - uv * uv;
        let s = size > 1e-20 ? (vv * wu - uv * wv) / size : 0;
        let r = size > 1e-20 ? (uu * wv - uv * wu) / size : 0;
        if (s < 0 || r < 0 || s + r > 1) {
            // Outside it: the nearest place on its three edges.
            let best = Infinity;
            const edge = (
                ox: number,
                oy: number,
                oz: number,
                ex: number,
                ey: number,
                ez: number
            ) => {
                const long = ex * ex + ey * ey + ez * ez;
                const along =
                    long > 1e-20
                        ? Math.min(
                              1,
                              Math.max(
                                  0,
                                  ((x - ox) * ex +
                                      (y - oy) * ey +
                                      (z - oz) * ez) /
                                      long
                              )
                          )
                        : 0;
                const d = Math.hypot(
                    ox + ex * along - x,
                    oy + ey * along - y,
                    oz + ez * along - z
                );
                if (d < best) best = d;
            };
            edge(ax, ay, az, ux, uy, uz);
            edge(ax, ay, az, vx, vy, vz);
            edge(p[b], p[b + 1], p[b + 2], vx - ux, vy - uy, vz - uz);
            far[0] = best;
        } else
            far[0] = Math.hypot(
                ux * s + vx * r - wx,
                uy * s + vy * r - wy,
                uz * s + vz * r - wz
            );
        // Along the line out from the middle.
        let [dx, dy, dz] = [x - middle[0], y - middle[1], z - middle[2]];
        const out = Math.hypot(dx, dy, dz) || 1;
        dx /= out;
        dy /= out;
        dz /= out;
        // Möller and Trumbore's test, for a line both ways.
        const [hx, hy, hz] = [
            dy * vz - dz * vy,
            dz * vx - dx * vz,
            dx * vy - dy * vx,
        ];
        const det = ux * hx + uy * hy + uz * hz;
        far[1] = Infinity;
        if (Math.abs(det) > 1e-14) {
            s = (wx * hx + wy * hy + wz * hz) / det;
            if (s >= 0 && s <= 1) {
                const [qx, qy, qz] = [
                    wy * uz - wz * uy,
                    wz * ux - wx * uz,
                    wx * uy - wy * ux,
                ];
                r = (dx * qx + dy * qy + dz * qz) / det;
                if (r >= 0 && s + r <= 1)
                    far[1] = Math.abs((vx * qx + vy * qy + vz * qz) / det);
            }
        }
        return far;
    };
    const reach = LOCKS.reach * LOCKS.beside;
    const near: Float32Array[][] = [];
    for (let l = 0; l < locks; l++) {
        const count = places[l].length / 3;
        near.push([]);
        for (let m = 0; m < locks; m++) {
            const row = new Float32Array(count).fill(Infinity);
            near[l].push(row);
            if (m === l) continue;
            for (let i = 0; i < count; i++) {
                const [x, y, z] = [
                    places[l][i * 3],
                    places[l][i * 3 + 1],
                    places[l][i * 3 + 2],
                ];
                // Further off than counts: every way further than reach.
                if (
                    x < box[m * 6] - reach ||
                    y < box[m * 6 + 1] - reach ||
                    z < box[m * 6 + 2] - reach ||
                    x > box[m * 6 + 3] + reach ||
                    y > box[m * 6 + 4] + reach ||
                    z > box[m * 6 + 5] + reach
                )
                    continue;
                let best = Infinity;
                for (const t of triangles[m]) {
                    const [beside, over] = measure(x, y, z, t);
                    const is = Math.min(over, beside * LOCKS.beside);
                    if (is < best) best = is;
                }
                row[i] = best;
            }
        }
    }
    return near;
}

/**
 * Have the locks that lie near enough to the rest of a head of hair go
 * whole (see `LOCKS`), the nearest-lying first: each is priced by what
 * is still there when its turn comes, so two locks that cover one
 * another do not both go on the strength of each other. Says how many
 * can go at all.
 */
export function locksGo(mesh: Mesh, order: DetailOrder) {
    const pieces = piecesOf(mesh);
    if (pieces.count < 2) return 0;
    const near = nearness(mesh, pieces);
    const vertices: number[][] = Array.from({ length: pieces.count }, () => []);
    pieces.of.forEach((lock, v) => vertices[lock].push(v));
    const left = new Set(vertices.keys());
    /** How far the rest that is left lies from the furthest place of a lock. */
    const costOf = (lock: number) => {
        let worst = 0;
        const rows = near[lock];
        for (let i = 0; i < rows[lock].length && worst < Infinity; i++) {
            let best = Infinity;
            for (const other of left)
                if (other !== lock && rows[other][i] < best)
                    best = rows[other][i];
            if (best > worst) worst = best;
        }
        return worst;
    };
    let [gone, floor] = [0, 0];
    while (left.size > 1) {
        let [next, least] = [-1, Infinity];
        for (const lock of left) {
            const cost = costOf(lock);
            if (cost < least) [next, least] = [lock, cost];
        }
        if (!(least <= LOCKS.reach)) break;
        // No sooner than those before it: what it lay near has gone.
        floor = Math.max(floor, least);
        left.delete(next);
        gone++;
        // Into the vertex of it the order keeps longest.
        const into = vertices[next].reduce(
            (kept, v) => (order.cost[v] > order.cost[kept] ? v : kept),
            vertices[next][0]
        );
        goesWhole(order, vertices[next], into, floor * LOCKS.cover, false);
    }
    return gone;
}

/**
 * The order hair's vertices can go in, and what each going costs, as a
 * figure file keeps it: two numbers a vertex (what it is folded into,
 * and its cost as `encodeCost` stores one).
 *
 * Hair is many locks, each a closed piece, and a lock that thinned by
 * losing whole pieces of its surface would open a hole to the scalp.
 * This is the figure's own way of thinning (figure/detail.ts): vertices
 * are folded along the surface, no piece is ever closed up or opened,
 * and each going is priced by how far it moves what is drawn. So a lock
 * thins to a few triangles as long and as wide as it was; and far off,
 * where a head is a few pixels wide, the locks that lie against other
 * locks go whole (`locksGo`), and the hair keeps its outline and its
 * cover with what is left.
 */
export function orderOf(mesh: Mesh) {
    const count = mesh.positions.length / 3;
    const order = collapseOrder({
        position: mesh.positions,
        indices: mesh.indices,
        normal: mesh.normals,
        turned: HAIR_SHADE.turned,
        fields: [{ data: mesh.shade, width: 1, shade: HAIR_SHADE.shade }],
    });
    locksGo(mesh, order);
    const stored = new Uint16Array(count * 2);
    for (let v = 0; v < count; v++) {
        stored[v * 2] = order.parent[v];
        stored[v * 2 + 1] = encodeCost(order.cost[v]);
    }
    return stored;
}

/**
 * A GLB holding one mesh: positions, normals, shade (as a grey colour),
 * and the order its vertices can go in.
 */
export function glb(mesh: Mesh, name: string) {
    const count = mesh.positions.length / 3;
    if (count > 65535)
        throw new Error("Hair of over 65,535 vertices cannot say its order");
    const order = orderOf(mesh);
    const colours = new Uint8Array(count * 4);
    mesh.shade.forEach((s, i) => {
        const v = Math.round(Math.min(1, Math.max(0, s)) * 255);
        colours.set([v, v, v, 255], i * 4);
    });
    const wide = count > 65535;
    const index = wide
        ? Uint32Array.from(mesh.indices)
        : Uint16Array.from(mesh.indices);
    const chunks = [mesh.positions, mesh.normals, colours, index, order].map(
        (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    );
    const views: Json[] = [];
    let length = 0;
    for (const chunk of chunks) {
        views.push({ buffer: 0, byteOffset: length, byteLength: chunk.length });
        length += Math.ceil(chunk.length / 4) * 4;
    }
    const bin = new Uint8Array(length);
    chunks.forEach((chunk, i) => bin.set(chunk, views[i].byteOffset));
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++)
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], mesh.positions[i * 3 + k]);
            max[k] = Math.max(max[k], mesh.positions[i * 3 + k]);
        }
    const json = {
        asset: { version: "2.0", generator: "tasks/avatar-figure hair" },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ name, mesh: 0 }],
        meshes: [
            {
                name,
                primitives: [
                    {
                        attributes: {
                            POSITION: 0,
                            NORMAL: 1,
                            COLOR_0: 2,
                            [DETAIL_ATTRIBUTE]: 4,
                        },
                        indices: 3,
                    },
                ],
            },
        ],
        accessors: [
            {
                bufferView: 0,
                componentType: 5126,
                count,
                type: "VEC3",
                min,
                max,
            },
            { bufferView: 1, componentType: 5126, count, type: "VEC3" },
            {
                bufferView: 2,
                componentType: 5121,
                normalized: true,
                count,
                type: "VEC4",
            },
            {
                bufferView: 3,
                componentType: wide ? 5125 : 5123,
                count: mesh.indices.length,
                type: "SCALAR",
            },
            { bufferView: 4, componentType: 5123, count, type: "VEC2" },
        ],
        bufferViews: views,
        buffers: [{ byteLength: length }],
    };
    let text = Buffer.from(JSON.stringify(json));
    if (text.length % 4)
        text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), " ")]);
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
    const chunk = (type: number, data: Uint8Array) => {
        const head = Buffer.alloc(8);
        head.writeUInt32LE(data.length, 0);
        head.writeUInt32LE(type, 4);
        return [head, Buffer.from(data)];
    };
    return Buffer.concat([
        header,
        ...chunk(0x4e4f534a, text),
        ...chunk(0x004e4942, bin),
    ]);
}
