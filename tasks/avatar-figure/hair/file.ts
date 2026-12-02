/**
 * A hair file: one mesh in the figure's bind pose, with light and shade
 * for colours, and the order its vertices can go in for a view that
 * shows it small. Shared by ./make.ts, which makes a file from a model,
 * and ./order.ts, which gives the order to a file as it lies.
 */
import { collapseOrder } from "../../../frontend/features/procedural-avatar/figure/detail";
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
 * The order hair's vertices can go in, and what each going costs, as a
 * figure file keeps it: two numbers a vertex (what it is folded into,
 * and its cost as `encodeCost` stores one).
 *
 * Hair is many locks, each a closed piece, and a lock that thinned by
 * losing whole pieces of its surface would open a hole to the scalp.
 * This is the figure's own way of thinning (figure/detail.ts): vertices
 * are folded along the surface, no piece is ever closed up or lost, and
 * each going is priced by how far it moves what is drawn. So far off a
 * lock is a few triangles as long and as wide as it was, and the hair
 * keeps its outline and its cover.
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
