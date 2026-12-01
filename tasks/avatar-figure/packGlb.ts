/**
 * Packs a GLB's lists with meshopt's coders (EXT_meshopt_compression),
 * every number as it went in: what ./pack.ts writes the figure's copy
 * with, and ./hair/make.ts the hair files. See ./pack.ts.
 */
import { createHash } from "node:crypto";
import { MeshoptEncoder } from "meshoptimizer";

/** Steps to a metre: a vertex's place, and how far an expression moves it. */
const PLACE_STEPS = 65536;
const REACH_STEPS = 131072;
/** Low bits dropped from each number of a normal, and of a place on a sheet. */
const NORMAL_BITS = 10;
const SHEET_BITS = 8;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const BYTES: Record<number, number> = {
    5120: 1,
    5121: 1,
    5122: 2,
    5123: 2,
    5125: 4,
    5126: 4,
};
const WIDTH: Record<string, number> = {
    SCALAR: 1,
    VEC2: 2,
    VEC3: 3,
    VEC4: 4,
    MAT4: 16,
};

/** To the nearest step of a grid. */
function toGrid(values: Float32Array, steps: number) {
    for (let i = 0; i < values.length; i++)
        values[i] = Math.round(values[i] * steps) / steps;
}
/** Zero the lowest `bits` of each float's mantissa, rounding to nearest. */
function trim(values: Float32Array, bits: number) {
    const words = new Uint32Array(
        values.buffer,
        values.byteOffset,
        values.length
    );
    const half = 1 << (bits - 1);
    const mask = ~((1 << bits) - 1) >>> 0;
    for (let i = 0; i < words.length; i++)
        words[i] = ((words[i] + half) & mask) >>> 0;
}

/**
 * A GLB packed. `stamp` notes in it what it was packed from, for a copy
 * kept beside its file; a file packed where it lies has nothing to note.
 */
export function pack(file: Buffer, round = false, stamp = true) {
    const jsonLength = file.readUInt32LE(12);
    const json: Json = JSON.parse(
        file.subarray(20, 20 + jsonLength).toString("utf8")
    );
    const bin = file.subarray(20 + jsonLength + 8);
    /** The bytes of a list, tightly packed, as a copy. */
    const bytesOf = (
        view: number,
        offset: number,
        count: number,
        size: number
    ) => {
        const from = json.bufferViews[view];
        const stride = from.byteStride || size;
        const start = (from.byteOffset || 0) + offset;
        const out = new Uint8Array(count * size);
        for (let i = 0; i < count; i++)
            out.set(
                bin.subarray(start + i * stride, start + i * stride + size),
                i * size
            );
        return out;
    };

    // --- Every list, packed, in a file of its own making.
    const views: Json[] = [];
    const stored: Uint8Array[] = [];
    let length = 0;
    let unpacked = 0;
    const store = (
        data: Uint8Array,
        count: number,
        size: number,
        mode: "ATTRIBUTES" | "TRIANGLES" | "INDICES"
    ) => {
        const packed = MeshoptEncoder.encodeGltfBuffer(data, count, size, mode);
        const view: Json = {
            // The view stands in the empty fallback buffer; the packed
            // bytes sit in the real one.
            buffer: 1,
            byteOffset: unpacked,
            byteLength: data.length,
            extensions: {
                EXT_meshopt_compression: {
                    buffer: 0,
                    byteOffset: length,
                    byteLength: packed.length,
                    byteStride: size,
                    mode,
                    count,
                },
            },
        };
        if (mode === "ATTRIBUTES") view.byteStride = size;
        unpacked += Math.ceil(data.length / 4) * 4;
        length += Math.ceil(packed.length / 4) * 4;
        stored.push(packed);
        return views.push(view) - 1;
    };
    /**
     * What the expressions move: which vertices (by the width of their
     * numbers) and how far, each gathered into one list.
     */
    const which = new Map<number, { parts: Uint8Array[]; count: number }>();
    const reach = { parts: [] as Uint8Array[], count: 0 };
    /** Filled in when the lists are stored. */
    const gathered: { into: Json; from: "reach" | number }[] = [];
    const accessors: Json[] = [];
    const moved = new Map<string, number>();
    /** An accessor of the new file for one of the old, read as `what`. */
    const take = (
        index: number,
        what: "place" | "normal" | "sheet" | "reach" | "triangles" | "plain"
    ) => {
        const key = `${index} ${what}`;
        if (moved.has(key)) return moved.get(key);
        const from = json.accessors[index];
        const size = BYTES[from.componentType] * WIDTH[from.type];
        const float = from.componentType === 5126;
        const treat = (data: Uint8Array) => {
            if (!float || !round) return data;
            const values = new Float32Array(
                data.buffer,
                data.byteOffset,
                data.length / 4
            );
            if (what === "place") toGrid(values, PLACE_STEPS);
            if (what === "reach") toGrid(values, REACH_STEPS);
            if (what === "normal") trim(values, NORMAL_BITS);
            if (what === "sheet") trim(values, SHEET_BITS);
            return data;
        };
        const to: Json = { ...from };
        delete to.bufferView;
        delete to.byteOffset;
        delete to.sparse;
        if (from.bufferView !== undefined) {
            const data = treat(
                bytesOf(from.bufferView, from.byteOffset || 0, from.count, size)
            );
            to.bufferView = store(
                data,
                from.count,
                size,
                what === "triangles" ? "INDICES" : "ATTRIBUTES"
            );
            if (what === "place" && round) {
                // A place's bounds are part of the format.
                const values = new Float32Array(data.buffer);
                to.min = [Infinity, Infinity, Infinity];
                to.max = [-Infinity, -Infinity, -Infinity];
                for (let i = 0; i < values.length; i++) {
                    to.min[i % 3] = Math.min(to.min[i % 3], values[i]);
                    to.max[i % 3] = Math.max(to.max[i % 3], values[i]);
                }
            }
        }
        if (from.sparse) {
            const { count, indices, values } = from.sparse;
            const wide = BYTES[indices.componentType];
            const list = which.get(wide) ?? { parts: [], count: 0 };
            which.set(wide, list);
            to.sparse = {
                count,
                indices: {
                    componentType: indices.componentType,
                    byteOffset: list.count * wide,
                },
                values: { byteOffset: reach.count * size },
            };
            list.parts.push(
                bytesOf(
                    indices.bufferView,
                    indices.byteOffset || 0,
                    count,
                    wide
                )
            );
            list.count += count;
            reach.parts.push(
                treat(
                    bytesOf(
                        values.bufferView,
                        values.byteOffset || 0,
                        count,
                        size
                    )
                )
            );
            reach.count += count;
            gathered.push(
                { into: to.sparse.indices, from: wide },
                { into: to.sparse.values, from: "reach" }
            );
            if (round) {
                // How far it reaches at most, as the format asks to be
                // told: over the vertices it moves, and none at all for
                // the rest.
                const moves = new Float32Array(
                    reach.parts[reach.parts.length - 1].buffer
                );
                const still = count < from.count ? 0 : Infinity;
                to.min = [still, still, still].map((at) => Math.min(at, 0));
                to.max = [-still, -still, -still].map((at) => Math.max(at, 0));
                if (count >= from.count) {
                    to.min = [Infinity, Infinity, Infinity];
                    to.max = [-Infinity, -Infinity, -Infinity];
                }
                for (let i = 0; i < moves.length; i++) {
                    to.min[i % 3] = Math.min(to.min[i % 3], moves[i]);
                    to.max[i % 3] = Math.max(to.max[i % 3], moves[i]);
                }
            }
        }
        moved.set(key, accessors.push(to) - 1);
        return moved.get(key);
    };
    const READ: Record<string, Parameters<typeof take>[1]> = {
        POSITION: "place",
        NORMAL: "normal",
        TEXCOORD_0: "sheet",
    };
    for (const mesh of json.meshes)
        for (const primitive of mesh.primitives) {
            for (const [name, index] of Object.entries(primitive.attributes))
                primitive.attributes[name] = take(
                    index as number,
                    READ[name] ?? "plain"
                );
            if (primitive.indices !== undefined)
                primitive.indices = take(primitive.indices, "triangles");
            for (const target of primitive.targets ?? [])
                for (const [name, accessor] of Object.entries(target))
                    target[name] = take(accessor as number, "reach");
        }
    for (const skin of json.skins ?? [])
        skin.inverseBindMatrices = take(skin.inverseBindMatrices, "plain");
    // The gathered lists, each one view.
    const joined = (parts: Uint8Array[]) => {
        const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let at = 0;
        for (const part of parts) {
            out.set(part, at);
            at += part.length;
        }
        return out;
    };
    const lists = new Map<"reach" | number, number>();
    if (reach.count)
        lists.set(
            "reach",
            store(joined(reach.parts), reach.count, 12, "ATTRIBUTES")
        );
    for (const [wide, list] of which)
        lists.set(wide, store(joined(list.parts), list.count, wide, "INDICES"));
    for (const { into, from } of gathered) into.bufferView = lists.get(from);
    // A list of vertices by number is not handed to the card as a
    // vertex's own: it says so by having no stride.
    for (const index of lists.values())
        if (views[index].extensions.EXT_meshopt_compression.mode === "INDICES")
            delete views[index].byteStride;

    const packed = new Uint8Array(length);
    let at = 0;
    for (const data of stored) {
        packed.set(data, at);
        at += Math.ceil(data.length / 4) * 4;
    }
    json.accessors = accessors;
    json.bufferViews = views;
    json.buffers = [
        { byteLength: length },
        {
            byteLength: unpacked,
            extensions: { EXT_meshopt_compression: { fallback: true } },
        },
    ];
    const uses = new Set<string>(json.extensionsUsed ?? []);
    uses.add("EXT_meshopt_compression");
    json.extensionsUsed = [...uses];
    json.extensionsRequired = [
        ...new Set([
            ...(json.extensionsRequired ?? []),
            "EXT_meshopt_compression",
        ]),
    ];
    if (stamp)
        json.asset = {
            ...json.asset,
            extras: {
                ...json.asset?.extras,
                // What it was packed from: the copy is stale when this is
                // not the figure's file as it stands.
                packedFrom: createHash("sha256").update(file).digest("hex"),
                ...(round ? { rounded: true } : {}),
            },
        };

    const text = Buffer.from(JSON.stringify(json), "utf8");
    const chunk = (type: number, data: Uint8Array, fill: number) => {
        const padded = Math.ceil(data.length / 4) * 4;
        const out = Buffer.alloc(8 + padded, fill);
        out.writeUInt32LE(padded, 0);
        out.writeUInt32LE(type, 4);
        out.set(data, 8);
        return out;
    };
    const body = Buffer.concat([
        chunk(0x4e4f534a, text, 0x20),
        chunk(0x004e4942, packed, 0),
    ]);
    const head = Buffer.alloc(12);
    head.writeUInt32LE(0x46546c67, 0);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + body.length, 8);
    return Buffer.concat([head, body]);
}

/** Whether a GLB's lists are packed already. */
export const isPacked = (file: Buffer) =>
    (
        JSON.parse(
            file.subarray(20, 20 + file.readUInt32LE(12)).toString("utf8")
        ).extensionsUsed ?? []
    ).includes("EXT_meshopt_compression");
