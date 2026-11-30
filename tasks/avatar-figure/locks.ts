/**
 * Reads the locks of another model's hair into a cut a figure can grow
 * (frontend/features/procedural-avatar/figure/hair.ts).
 *
 *   cd tasks/avatar-figure
 *   npm run locks -- /path/to/model.vrm <id> "<Name>"
 *
 * The model is a VRM 0.x whose hair is modelled lock by lock, each a
 * strip or a tube of rings along a line, laid out along its texture
 * (most hair made in the usual avatar tools is). For every lock this
 * finds its line, and how wide and how thick it is along it, and writes
 * them as the cut stores a lock: where each place of the line lies from
 * the middle of that model's head, and how far off that head's skin. No
 * triangle and no image is kept: a figure grows the cut again on its own
 * head, with as many triangles as its view needs.
 *
 * Writes frontend/features/procedural-avatar/figure/cuts/<id>.ts, and
 * prints what it found, with the model's own name, author and terms as
 * its metadata gives them: read them before keeping the cut, and add a
 * row for it to frontend/public/models/LICENSE.md. Then list the cut in
 * figure/hairCuts.ts.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TriangleTree } from "../../frontend/features/procedural-avatar/figure/bake.ts";
import {
    packLock,
    scalpOf,
    type HairLock,
    type LockPoint,
} from "../../frontend/features/procedural-avatar/figure/hair.ts";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(ROOT, "frontend/features/procedural-avatar/figure/cuts");

type Json = Record<string, any>;
type V3 = [number, number, number];

// --- Reading -------------------------------------------------------------

const READ: Record<number, [number, (v: DataView, at: number) => number]> = {
    5120: [1, (v, at) => v.getInt8(at)],
    5121: [1, (v, at) => v.getUint8(at)],
    5122: [2, (v, at) => v.getInt16(at, true)],
    5123: [2, (v, at) => v.getUint16(at, true)],
    5125: [4, (v, at) => v.getUint32(at, true)],
    5126: [4, (v, at) => v.getFloat32(at, true)],
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readGlb(file: Buffer) {
    if (file.readUInt32LE(0) !== 0x46546c67) throw new Error("Not a GLB file");
    const jsonLength = file.readUInt32LE(12);
    const json: Json = JSON.parse(
        file.subarray(20, 20 + jsonLength).toString("utf8")
    );
    const start = 20 + jsonLength + 8;
    const bin = file.subarray(
        start,
        start + file.readUInt32LE(20 + jsonLength)
    );
    const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const accessor = (index: number): Float64Array => {
        const a = json.accessors[index];
        const width = WIDTH[a.type];
        const [bytes, read] = READ[a.componentType];
        const bv = json.bufferViews[a.bufferView];
        const stride = bv.byteStride || bytes * width;
        const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
        const out = new Float64Array(a.count * width);
        for (let row = 0; row < a.count; row++)
            for (let column = 0; column < width; column++)
                out[row * width + column] = read(
                    view,
                    base + row * stride + column * bytes
                );
        return out;
    };
    return { json, accessor };
}

/** Where each node is, as the file stands: its rest pose. */
function placesOf(json: Json) {
    const parent = new Map<number, number>();
    json.nodes.forEach((node: Json, i: number) =>
        (node.children || []).forEach((c: number) => parent.set(c, i))
    );
    const turned = (q: number[], v: V3): V3 => {
        const [x, y, z, w] = q;
        const [ux, uy, uz] = [
            y * v[2] - z * v[1],
            z * v[0] - x * v[2],
            x * v[1] - y * v[0],
        ];
        const [vx, vy, vz] = [
            y * uz - z * uy,
            z * ux - x * uz,
            x * uy - y * ux,
        ];
        return [
            v[0] + 2 * (w * ux + vx),
            v[1] + 2 * (w * uy + vy),
            v[2] + 2 * (w * uz + vz),
        ];
    };
    /** A place in a node's own space, in the file's. */
    const out = (node: number, p: V3): V3 => {
        let at = p;
        for (let i: number | undefined = node; i !== undefined; ) {
            const n = json.nodes[i];
            const s = n.scale || [1, 1, 1];
            at = turned(n.rotation || [0, 0, 0, 1], [
                at[0] * s[0],
                at[1] * s[1],
                at[2] * s[2],
            ]);
            const t = n.translation || [0, 0, 0];
            at = [at[0] + t[0], at[1] + t[1], at[2] + t[2]];
            i = parent.get(i);
        }
        return at;
    };
    return out;
}

// --- The model -----------------------------------------------------------

const [source, id, name] = process.argv.slice(2);
if (!source || !id)
    throw new Error(
        'Give the model, an id for the cut and its name: m.vrm crop "Crop"'
    );
if (!/^[a-z][a-z0-9-]*$/.test(id))
    throw new Error("The id is lower-case letters, digits and hyphens");
const bytes = readFileSync(path.resolve(source));
const { json, accessor } = readGlb(bytes);
const vrm = json.extensions?.VRM;
if (!vrm) throw new Error("Not a VRM 0.x file");
const bones: Record<string, number> = Object.fromEntries(
    vrm.humanoid.humanBones.map((b: Json) => [b.bone, b.node])
);
const placed = placesOf(json);
const jointOf = (bone: string): V3 => {
    if (bones[bone] === undefined) throw new Error(`The model has no ${bone}`);
    return placed(bones[bone], [0, 0, 0]);
};
const joint = jointOf("head");
const [leftEye, rightEye] = [jointOf("leftEye"), jointOf("rightEye")];
const eyes: V3 = [
    (leftEye[0] + rightEye[0]) / 2,
    (leftEye[1] + rightEye[1]) / 2,
    (leftEye[2] + rightEye[2]) / 2,
];
const left = Math.sign(leftEye[0] - rightEye[0]) || 1;
const forward = Math.sign(eyes[2] - joint[2]) || 1;
const reach = Math.hypot(
    eyes[0] - joint[0],
    eyes[1] - joint[1],
    eyes[2] - joint[2]
);

/** Is this the hair's own mesh: locks, not a cap painted on the head. */
const isLocks = (mesh: Json, primitive: Json) =>
    /hair/i.test(mesh.name || "") &&
    /hair/i.test(json.materials[primitive.material]?.name || "");

// The head's skin: everything that is not a lock, from the neck up.
const skin: { positions: number[]; indices: number[] } = {
    positions: [],
    indices: [],
};
const meshNode = (mesh: number) =>
    json.nodes.findIndex((node: Json) => node.mesh === mesh);
json.meshes.forEach((mesh: Json, m: number) => {
    const node = meshNode(m);
    // A skinned mesh is where its vertices say, whatever its node.
    const fixed = node < 0 || json.nodes[node].skin !== undefined;
    for (const primitive of mesh.primitives) {
        if (isLocks(mesh, primitive)) continue;
        const p = accessor(primitive.attributes.POSITION);
        const index = accessor(primitive.indices);
        const base = skin.positions.length / 3;
        for (let v = 0; v < p.length; v += 3) {
            const at: V3 = [p[v], p[v + 1], p[v + 2]];
            skin.positions.push(...(fixed ? at : placed(node, at)));
        }
        for (let t = 0; t < index.length; t += 3) {
            const corners = [index[t], index[t + 1], index[t + 2]];
            if (
                corners.every(
                    (c) => skin.positions[(base + c) * 3 + 1] > joint[1] - reach
                )
            )
                skin.indices.push(...corners.map((c) => base + c));
        }
    }
});
const scalp = scalpOf(
    new TriangleTree(
        Float32Array.from(skin.positions),
        Uint32Array.from(skin.indices)
    ),
    joint,
    eyes,
    left,
    forward
);

// --- Its locks -----------------------------------------------------------

interface Ring {
    /** How far along the lock's texture the ring is. */
    v: number;
    centre: V3;
    width: number;
    outer: number;
    inner: number;
}

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const far = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const along = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The rings of each lock in a primitive, root first. */
function ringsOf(primitive: Json, node: number): Ring[][] {
    const p = accessor(primitive.attributes.POSITION);
    const uv = accessor(primitive.attributes.TEXCOORD_0);
    const index = accessor(primitive.indices);
    const fixed = node < 0 || json.nodes[node].skin !== undefined;
    const at = (v: number): V3 => {
        const here: V3 = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
        return fixed ? here : placed(node, here);
    };
    // One lock is whatever hangs together, its seams closed.
    const key = (v: number) =>
        at(v)
            .map((c) => Math.round(c * 1e5))
            .join();
    const of = new Map<string, number>();
    const parent: number[] = [];
    const find = (a: number): number => {
        while (parent[a] !== a) a = parent[a] = parent[parent[a]];
        return a;
    };
    const place = (v: number) => {
        const k = key(v);
        if (!of.has(k)) {
            of.set(k, parent.length);
            parent.push(parent.length);
        }
        return of.get(k);
    };
    const used = new Set<number>();
    for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
        for (const v of [a, b, c]) used.add(v);
        const [ra, rb, rc] = [a, b, c].map((v) => find(place(v)));
        parent[rb] = ra;
        parent[find(rc)] = ra;
    }
    const pieces = new Map<number, number[]>();
    for (const v of used) {
        const root = find(place(v));
        if (!pieces.has(root)) pieces.set(root, []);
        pieces.get(root).push(v);
    }
    const locks: Ring[][] = [];
    for (const vertices of pieces.values()) {
        // Its rings: the vertices at each step along its texture.
        const steps = new Map<number, V3[]>();
        for (const v of vertices) {
            const step = Math.round(uv[v * 2 + 1] * 1e4);
            if (!steps.has(step)) steps.set(step, []);
            const here = at(v);
            const ring = steps.get(step);
            if (!ring.some((q) => far(minus(q, here)) < 1e-6)) ring.push(here);
        }
        if (steps.size < 3) continue;
        const rings: Ring[] = [];
        for (const [step, points] of [...steps].sort((a, b) => a[0] - b[0])) {
            // Its two edges are the two points furthest apart.
            let [a, b, most] = [points[0], points[0], 0];
            for (const q of points)
                for (const r of points) {
                    const apart = far(minus(q, r));
                    if (apart > most) [a, b, most] = [q, r, apart];
                }
            const centre: V3 = [
                (a[0] + b[0]) / 2,
                (a[1] + b[1]) / 2,
                (a[2] + b[2]) / 2,
            ];
            // How far it stands out of that line, away from the head's
            // middle, and into it.
            const out = minus(centre, scalp.centre);
            const size = far(out) || 1;
            const outwards: V3 = [out[0] / size, out[1] / size, out[2] / size];
            let [outer, inner] = [0, 0];
            for (const q of points) {
                const stands = along(minus(q, centre), outwards);
                outer = Math.max(outer, stands);
                inner = Math.max(inner, -stands);
            }
            rings.push({ v: step, centre, width: most / 2, outer, inner });
        }
        locks.push(rings);
    }
    return locks;
}

/** How far off the head's skin a place is, in head sizes, and which way. */
function fromHead(p: V3): { way: V3; off: number } {
    const out = minus(p, scalp.centre);
    const way: V3 = [out[0] * left, out[1], out[2] * forward];
    const size = far(way) || 1;
    return {
        way: [way[0] / size, way[1] / size, way[2] / size],
        off: (size - scalp.skin(way)) / scalp.size,
    };
}

/** As few of a lock's rings as say its line to within `near` metres. */
function fewer(rings: Ring[], near: number): Ring[] {
    const kept = new Set([0, rings.length - 1]);
    const split = (a: number, b: number) => {
        if (b - a < 2) return;
        const span = minus(rings[b].centre, rings[a].centre);
        const length = far(span) || 1;
        let [worst, where] = [0, -1];
        for (let i = a + 1; i < b; i++) {
            const to = minus(rings[i].centre, rings[a].centre);
            const t = Math.min(1, Math.max(0, along(to, span) / length ** 2));
            const off = far(minus(to, [span[0] * t, span[1] * t, span[2] * t]));
            const wide = Math.abs(
                rings[i].width -
                    (rings[a].width + (rings[b].width - rings[a].width) * t)
            );
            if (off + wide * 0.5 > worst)
                [worst, where] = [off + wide * 0.5, i];
        }
        if (worst > near && where > 0) {
            kept.add(where);
            split(a, where);
            split(where, b);
        }
    };
    split(0, rings.length - 1);
    return [...kept].sort((a, b) => a - b).map((i) => rings[i]);
}

const locks: HairLock[] = [];
let [triangles, ringsRead] = [0, 0];
json.meshes.forEach((mesh: Json, m: number) => {
    for (const primitive of mesh.primitives) {
        if (!isLocks(mesh, primitive)) continue;
        triangles += json.accessors[primitive.indices].count / 3;
        for (let rings of ringsOf(primitive, meshNode(m))) {
            ringsRead += rings.length;
            // Root first: a lock tapers to its tip, so its root is its
            // wider end.
            const [first, last] = [rings[0], rings[rings.length - 1]];
            if (first.width < last.width * 0.6) rings = [...rings].reverse();
            // A lock can start deep inside the head and come out
            // through the skin: what of it never shows is left out, but
            // for one ring to root it by.
            const shows = rings.findIndex(
                (ring) => fromHead(ring.centre).off > -0.12
            );
            if (shows < 0) continue;
            rings = rings.slice(Math.max(0, shows - 1));
            let length = 0;
            for (let i = 1; i < rings.length; i++)
                length += far(minus(rings[i].centre, rings[i - 1].centre));
            if (length < 0.004) continue;
            const points: LockPoint[] = fewer(rings, 0.0012).map((ring) => {
                // A strip with no thickness is given a little.
                const flat = ring.outer + ring.inner < ring.width * 0.08;
                return {
                    ...fromHead(ring.centre),
                    width: ring.width / scalp.size,
                    outer: (flat ? ring.width * 0.22 : ring.outer) / scalp.size,
                    inner: (flat ? ring.width * 0.12 : ring.inner) / scalp.size,
                };
            });
            locks.push({ points, group: -1 });
        }
    }
});
if (!locks.length) throw new Error("Found no hair modelled lock by lock");

// --- Writing -------------------------------------------------------------

const meta = vrm.meta || {};
const terms = [
    meta.licenseName && `licence "${meta.licenseName}"`,
    meta.otherLicenseUrl && `terms at ${meta.otherLicenseUrl}`,
    meta.commercialUssageName &&
        `commercial use "${meta.commercialUssageName}"`,
]
    .filter(Boolean)
    .join("; ");
const sha = createHash("sha256").update(bytes).digest("hex");
const constant = `${id.replace(/-/g, "_").toUpperCase()}_CUT`;
const packed = locks.map(packLock);
const text = `import type { HairCut } from "../hair";

/**
 * A cut read off another model's hair, lock by lock, by
 * \`tasks/avatar-figure\`'s \`locks\` command: ${locks.length} locks, where
 * each one's line lies and how wide and thick it is along it. Nothing
 * of that model's mesh or images is here.
 *
 * The model, its author and its terms are in
 * \`frontend/public/models/LICENSE.md\`. Its file's sha256 is
 * ${sha}.
 */
export const ${constant}: HairCut = {
    id: ${JSON.stringify(id)},
    name: ${JSON.stringify(name || id)},
    from: ${JSON.stringify(meta.title || path.basename(source))},
    given: ${JSON.stringify(packed)},
};
`;
mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, `${id}.ts`);
writeFileSync(file, text);
spawnSync("npx", ["prettier", "--write", file], { cwd: ROOT, stdio: "ignore" });
const places = packed.reduce((sum, lock) => sum + lock.length / 6, 0);
console.log(
    `"${meta.title}" by ${meta.author}: ${terms || "no terms in the file"}`
);
console.log(
    `Its head: ${(scalp.size * 100).toFixed(
        1
    )} cm from its middle to its skin; ` +
        `its hair: ${triangles} triangles in ${ringsRead} rings.`
);
console.log(
    `Read ${locks.length} locks as ${places} places ` +
        `(${(places / locks.length).toFixed(1)} a lock).`
);
console.log(`Wrote ${path.relative(ROOT, file)}`);
