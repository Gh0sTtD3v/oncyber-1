/**
 * A groom: hair as strands, one per follicle, each a line of places from
 * its root on the scalp to its tip. This is what strand-based hair
 * reconstruction from a photo exports, as USC-HairSalon `.data` files
 * and Cem Yuksel `.hair` files; both are read here.
 *
 * A groom here has the same number of places on every strand, so a
 * strand's places can be found on the graphics card by its number alone,
 * and its strands are in no order of place on the head, so the first `k`
 * of them are an even thinning of the whole (see strandHair.ts).
 */
export type V3 = [number, number, number];

export interface Groom {
    /** How many strands. */
    count: number;
    /** How many places each strand has, root first. */
    points: number;
    /** `count * points` places, three numbers each. */
    position: Float32Array;
    /**
     * How much light reaches each place, from 0 (deep in the hair) to 1
     * (on its outside): see `occlusion`. Absent until worked out.
     */
    light?: Float32Array;
}

/** Strands of any length, as a file has them. */
export type LooseStrands = Float32Array[];

/**
 * A USC-HairSalon `.data` file: a strand count, then for each strand its
 * number of places and those places (32-bit, little-endian).
 */
export function readUscData(buffer: ArrayBuffer): LooseStrands {
    const view = new DataView(buffer);
    let at = 0;
    const count = view.getInt32(at, true);
    at += 4;
    if (count < 0 || count > 10_000_000)
        throw new Error(`Not a strand file: it says ${count} strands`);
    const strands: LooseStrands = [];
    for (let s = 0; s < count; s++) {
        if (at + 4 > buffer.byteLength)
            throw new Error(`The file ends at strand ${s} of ${count}`);
        const points = view.getInt32(at, true);
        at += 4;
        if (points <= 0) continue;
        if (at + points * 12 > buffer.byteLength)
            throw new Error(`The file ends in strand ${s} of ${count}`);
        const strand = new Float32Array(points * 3);
        for (let k = 0; k < points * 3; k++)
            strand[k] = view.getFloat32(at + k * 4, true);
        at += points * 12;
        strands.push(strand);
    }
    return strands;
}

/**
 * A Cem Yuksel `.hair` file: a 128-byte header ("HAIR", strand count,
 * point count, which arrays follow, default segments), then segments per
 * strand (if given) and the points.
 */
export function readYukselHair(buffer: ArrayBuffer): LooseStrands {
    const view = new DataView(buffer);
    const magic = String.fromCharCode(
        ...new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength))
    );
    if (magic !== "HAIR") throw new Error("Not a .hair file");
    const count = view.getUint32(4, true);
    const total = view.getUint32(8, true);
    const flags = view.getUint32(12, true);
    const defaultSegments = view.getUint32(16, true);
    if (!(flags & 2)) throw new Error("The .hair file has no points");
    let at = 128;
    const segments = new Uint32Array(count).fill(defaultSegments);
    if (flags & 1) {
        for (let s = 0; s < count; s++)
            segments[s] = view.getUint16(at + s * 2, true);
        at += count * 2;
    }
    const strands: LooseStrands = [];
    let used = 0;
    for (let s = 0; s < count; s++) {
        const points = segments[s] + 1;
        if (used + points > total)
            throw new Error(`The .hair file ends in strand ${s} of ${count}`);
        const strand = new Float32Array(points * 3);
        for (let k = 0; k < points * 3; k++)
            strand[k] = view.getFloat32(at + (used * 3 + k) * 4, true);
        used += points;
        strands.push(strand);
    }
    return strands;
}

/** A groom as a USC-HairSalon `.data` file. */
export function writeUscData(groom: Groom): ArrayBuffer {
    const { count, points } = groom;
    const buffer = new ArrayBuffer(4 + count * (4 + points * 12));
    const view = new DataView(buffer);
    view.setInt32(0, count, true);
    let at = 4;
    for (let s = 0; s < count; s++) {
        view.setInt32(at, points, true);
        at += 4;
        for (let k = 0; k < points * 3; k++, at += 4)
            view.setFloat32(at, groom.position[s * points * 3 + k], true);
    }
    return buffer;
}

/** Read a strand file by its name: `.data` or `.hair`. */
export function readStrandFile(name: string, buffer: ArrayBuffer) {
    if (/\.hair$/i.test(name)) return readYukselHair(buffer);
    if (/\.data$/i.test(name)) return readUscData(buffer);
    throw new Error(`Strand files are .data or .hair, not ${name}`);
}

/**
 * Strands of any length made into a groom: each strand given `points`
 * places evenly along its length, and the strands put in an order of no
 * place (seeded, so the same file gives the same groom). Strands of one
 * place, or none, are left out.
 */
export function toGroom(
    strands: LooseStrands,
    points: number,
    seed = 1
): Groom {
    const kept = strands.filter((s) => s.length >= 6);
    const order = shuffledOrder(kept.length, seed);
    const position = new Float32Array(kept.length * points * 3);
    order.forEach((from, to) =>
        resampleInto(kept[from], points, position, to * points * 3)
    );
    return { count: kept.length, points, position };
}

/**
 * One strand's places set evenly along its length into `out` at `at`.
 */
export function resampleInto(
    strand: Float32Array,
    points: number,
    out: Float32Array,
    at: number
) {
    const n = strand.length / 3;
    const along = new Float64Array(n);
    for (let k = 1; k < n; k++)
        along[k] =
            along[k - 1] +
            Math.hypot(
                strand[k * 3] - strand[k * 3 - 3],
                strand[k * 3 + 1] - strand[k * 3 - 2],
                strand[k * 3 + 2] - strand[k * 3 - 1]
            );
    const length = along[n - 1];
    let k = 0;
    for (let p = 0; p < points; p++) {
        const want = (length * p) / (points - 1);
        while (k < n - 2 && along[k + 1] < want) k++;
        const span = along[k + 1] - along[k];
        const t = span > 0 ? Math.min(1, (want - along[k]) / span) : 0;
        for (let c = 0; c < 3; c++)
            out[at + p * 3 + c] =
                strand[k * 3 + c] +
                (strand[(k + 1) * 3 + c] - strand[k * 3 + c]) * t;
    }
}

/** 0..n-1 in an order of no meaning, the same for the same seed. */
export function shuffledOrder(n: number, seed: number) {
    const order = Array.from({ length: n }, (_, i) => i);
    let state = seed >>> 0 || 1;
    const next = () => {
        // xorshift32
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
    for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}

/** A strand's root. */
export const rootOf = (groom: Groom, strand: number): V3 => {
    const at = strand * groom.points * 3;
    return [groom.position[at], groom.position[at + 1], groom.position[at + 2]];
};

/** How long each strand is. */
export function lengthsOf(groom: Groom) {
    const lengths = new Float32Array(groom.count);
    const p = groom.position;
    for (let s = 0; s < groom.count; s++) {
        let sum = 0;
        for (let k = 1; k < groom.points; k++) {
            const a = (s * groom.points + k) * 3;
            sum += Math.hypot(
                p[a] - p[a - 3],
                p[a + 1] - p[a - 2],
                p[a + 2] - p[a - 1]
            );
        }
        lengths[s] = sum;
    }
    return lengths;
}

/**
 * How much light reaches each place of a groom, from how deep it lies
 * in the hair: places are sorted by the way they lie from `centre` into
 * a grid of ways, and a place as far out as the farthest in its way
 * (smoothed over neighbouring ways) is on the outside; one `depth`
 * further in gets about a third of the light. Cheap, and enough to give
 * a head of hair its form; there is no casting of shadows.
 */
export function occlusion(groom: Groom, centre: V3, depth: number) {
    const [across, up] = [96, 48];
    const outer = new Float32Array(across * up).fill(-Infinity);
    const total = groom.count * groom.points;
    const cell = new Int32Array(total);
    const radius = new Float32Array(total);
    const p = groom.position;
    for (let i = 0; i < total; i++) {
        const x = p[i * 3] - centre[0];
        const y = p[i * 3 + 1] - centre[1];
        const z = p[i * 3 + 2] - centre[2];
        const r = Math.hypot(x, y, z) || 1e-9;
        const a = Math.floor(((Math.atan2(x, z) / Math.PI + 1) / 2) * across);
        const b = Math.floor(
            (Math.acos(Math.max(-1, Math.min(1, y / r))) / Math.PI) * up
        );
        const c = Math.min(up - 1, b) * across + (a % across);
        cell[i] = c;
        radius[i] = r;
        if (r > outer[c]) outer[c] = r;
    }
    // Each way's outside as the farthest of it and its neighbours, so a
    // lone stray strand does not put everything under it in the dark.
    const smooth = new Float32Array(across * up);
    for (let b = 0; b < up; b++)
        for (let a = 0; a < across; a++) {
            let best = -Infinity;
            let sum = 0;
            let n = 0;
            for (let db = -1; db <= 1; db++)
                for (let da = -1; da <= 1; da++) {
                    const bb = b + db;
                    if (bb < 0 || bb >= up) continue;
                    const v = outer[bb * across + ((a + da + across) % across)];
                    if (v === -Infinity) continue;
                    best = Math.max(best, v);
                    sum += v;
                    n++;
                }
            smooth[b * across + a] = n ? (best + sum / n) / 2 : -Infinity;
        }
    const light = new Float32Array(total);
    for (let i = 0; i < total; i++) {
        const under = Math.max(0, smooth[cell[i]] - radius[i]);
        light[i] = Math.exp(-under / depth);
    }
    groom.light = light;
    return light;
}
