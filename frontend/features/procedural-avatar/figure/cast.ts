import * as THREE from "three/webgpu";
import {
    attribute,
    dot,
    // As i32: the browser build leaves a bare `int` unbound.
    int as i32,
    ivec2,
    normalLocal,
    positionLocal,
    texture,
    uniform,
    varying,
    vec2,
    vec3,
    vec4,
    vertexIndex,
} from "three/tsl";
import type { StyledFigure } from "./createFigure";
import {
    DETAIL_PIXELS,
    bonesUsed,
    stretchOf,
    type CrowdView,
    type FigurePoses,
} from "./crowd";
import { LEVEL_COUNT, levelFor, pixelSize } from "./levels";
import { LOOK_CELLS, LOOK_SIZE, lookOf } from "./looks";
import {
    FACE_MOTION,
    FRAME_CELLS,
    beforePosition,
    blinkNode,
    createFigureMaterials,
    moveFace,
    shapeRowOf,
    tableCell,
    type FigureFrames,
} from "./shading";
import type { FigureStyle } from "./style";

/**
 * Many characters drawn as one. Every character made from a figure has
 * the figure's own triangles, at every size it is drawn at: what makes it
 * that character is where its vertices are, what is kept beside them, and
 * a few dozen measurements its face is drawn by. A cast keeps those as
 * rows of tables, one row a character, and draws every figure of every
 * character from one set of meshes: three draws for each size on screen,
 * and one more for each head of hair worn at that size, however many
 * characters stand in it and however unlike they are.
 *
 * What a figure has of its own is which character it is, its look (a row
 * of the table of looks, taken on that character's measurements), where
 * it stands, how it is posed and its face.
 *
 * Poses are the figure's own, the one it was made from: one table for
 * every character. A character built to other proportions has its bones
 * elsewhere, and each of its figures' poses is put right for that when
 * the figure is posed, once for the whole figure (as a crowd asked to
 * blend by the figure does: see crowd.ts). So a cast always poses that
 * way, and a vertex reads three cells a bone.
 *
 * Hair is a mesh of its own, as in a crowd, and is shared by the figures
 * whose hair came out the same: the same cut grown on the same head.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

type MeshKey = "body" | "face" | "ink";
const KEYS = ["body", "face", "ink"] as const;

/**
 * Cells kept for each vertex of a character, mesh by mesh, four numbers
 * a cell. Body: where it rests; which way it faces. Face: where it rests
 * and which part it is; which way it faces; what was baked for it; how
 * far it travels to blink; to talk. Ink: where it rests and which part it
 * is; how far it travels to blink, and across its sheet; to talk, and up
 * its sheet.
 */
export const CHARACTER_CELLS = { body: 2, face: 5, ink: 3 } as const;

/** Cells across a table of vertices: a whole power of two. */
const ACROSS_BITS = 7;
const ACROSS = 1 << ACROSS_BITS;

/** One level of a head of hair, as plain numbers. */
export interface HairLevelData {
    position: Float32Array;
    normal: Float32Array;
    strand: Float32Array;
    index: Uint16Array | Uint32Array;
}

/** A character's hair: what tells it from other hair, and its meshes. */
export interface CharacterHair {
    /** The same for hair that came out the same, and for no other. */
    key: string;
    /** Its mesh for a level of detail (see levels.ts): 0 is whole. */
    level(level: number): HairLevelData;
}

/**
 * A character as a cast keeps it: plain numbers, which can be made
 * anywhere (off the page's own thread too) and handed over.
 */
export interface FigureCharacter {
    /** The same for characters of the same shape, and for no other. */
    key: string;
    /** Each mesh's vertices, `CHARACTER_CELLS` cells a vertex. */
    body: Float32Array;
    face: Float32Array;
    ink: Float32Array;
    /** Its measurements, a row as `shapeRowOf` makes one. */
    frames: Float32Array;
    /** What a look needs to know of its shape: see `lookOf`. */
    sizes: Pick<FigureFrames, "eyeWidth" | "mouthWidth" | "hips" | "forwardZ">;
    /** Where each bone rests, as the figure was bound: three a bone. */
    joints: Float32Array;
    hair: CharacterHair | null;
}

/** A short name for a run of numbers: the same for the same numbers. */
function nameOf(...runs: ArrayBufferView[]) {
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (const run of runs) {
        const bytes = new Uint8Array(
            run.buffer,
            run.byteOffset,
            run.byteLength
        );
        for (let i = 0; i < bytes.length; i++) {
            a = Math.imul(a ^ bytes[i], 0x01000193);
            b = Math.imul(b + bytes[i], 0x85ebca6b) ^ (b >>> 13);
        }
    }
    return (a >>> 0).toString(16) + (b >>> 0).toString(16);
}

/**
 * What a cast keeps of a figure made into a character. The figure must be
 * in its basic form; it is left as it is.
 */
export function characterOf(figure: StyledFigure): FigureCharacter {
    if (figure.form !== "basic")
        throw new Error("Only a figure in its basic form joins a cast");
    const cells = (key: MeshKey) => {
        const { attributes } = figure.meshes[key].geometry;
        const count = attributes.position.count;
        const per = CHARACTER_CELLS[key] * 4;
        const out = new Float32Array(count * per);
        const put = (name: string, cell: number, width: number, place = 0) => {
            const from = attributes[name];
            if (!from)
                throw new Error(`The figure's ${key} has no ${name} to keep`);
            for (let v = 0; v < count; v++)
                for (let k = 0; k < width; k++)
                    out[v * per + cell * 4 + place + k] = from.getComponent(
                        v,
                        k
                    );
        };
        put("position", 0, 3);
        if (key !== "body") {
            // Which part it is, as a whole number.
            const part = attributes.part;
            for (let v = 0; v < count; v++)
                out[v * per + 3] = Math.round(part.getX(v) * 255);
        }
        if (key === "ink") {
            put(FACE_MOTION.blink, 1, 3);
            put(FACE_MOTION.talk, 2, 3);
            put("uv", 1, 1, 3);
            const { uv } = attributes;
            for (let v = 0; v < count; v++) out[v * per + 11] = uv.getY(v);
            return out;
        }
        put("normal", 1, 3);
        if (key === "face") {
            put("bake", 2, 4);
            put(FACE_MOTION.blink, 3, 3);
            put(FACE_MOTION.talk, 4, 3);
        }
        return out;
    };
    const [body, face, ink] = KEYS.map(cells);
    const { skeleton } = figure.meshes.body;
    const joints = new Float32Array(skeleton.bones.length * 3);
    const rest = new THREE.Matrix4();
    const at = new THREE.Vector3();
    skeleton.boneInverses.forEach((inverse, i) => {
        at.setFromMatrixPosition(rest.copy(inverse).invert());
        at.toArray(joints, i * 3);
    });
    const frames = shapeRowOf(figure.style, figure.frames);
    const grown = figure.hairLevels;
    const data = new WeakMap<THREE.BufferGeometry, HairLevelData>();
    return {
        key: nameOf(body, face, ink, frames, joints),
        body,
        face,
        ink,
        frames,
        sizes: {
            eyeWidth: figure.frames.eyeWidth,
            mouthWidth: figure.frames.mouthWidth,
            hips: figure.frames.hips,
            forwardZ: figure.frames.forwardZ,
        },
        joints,
        hair: grown && {
            key: nameOf(
                grown.at(0).attributes.position.array as Float32Array,
                grown.at(0).attributes.strand.array as Float32Array
            ),
            level(level) {
                const geometry = grown.at(level);
                let made = data.get(geometry);
                if (!made) {
                    made = {
                        position: geometry.attributes.position
                            .array as Float32Array,
                        normal: geometry.attributes.normal
                            .array as Float32Array,
                        strand: geometry.attributes.strand
                            .array as Float32Array,
                        index: geometry.index.array as Uint16Array,
                    };
                    data.set(geometry, made);
                }
                return made;
            },
        },
    };
}

/** What one figure of a cast has of its own. Left out, it stays. */
export interface CastFigure {
    /** Which character it is: the number `add` gave. */
    character?: number;
    /**
     * Its look: the colours and drawn features of a style, taken on its
     * character's measurements. Set its character first, or with it.
     */
    look?: FigureStyle;
    /** Where it stands and which way it faces, in the cast's space. */
    matrix?: THREE.Matrix4;
    /**
     * Its pose: a row of the cast's poses, or two rows and how far it is
     * from the first to the second, 0 to 1.
     */
    pose?: number | [from: number, to: number, mix: number];
    /** 0 to 1: what sets its blinks apart from the others'. */
    seed?: number;
    /** How open its mouth is, 0 to 1. */
    talk?: number;
}

export interface FigureCastOptions {
    /** The most figures it will hold. */
    capacity: number;
    /** The most characters at once: as many as figures, if left out. */
    characters?: number;
    /** Poses of the figure the cast is made from: see `createFigurePoses`. */
    poses: FigurePoses;
}

/** Numbers each figure hands the meshes: itself, its character, its face. */
const INSTANCE_SIZE = 6;
/** Kept for each figure: where it stands, its two poses and how far between. */
const RECORD_SIZE = 16 + 3;
const MIDDLE = 0.9;
const REACH_SLACK = 1e-3;
const NEAREST = 0.05;
const STEPS_A_DOUBLING = 16;
const STEPS = 20 * STEPS_A_DOUBLING;
/** The most layers a table of vertices may have, on any card. */
const MOST_CHARACTERS = 256;

/**
 * A cast of the characters made from one figure. `figure` is that figure
 * in its basic form, made into any character at all (it says what every
 * character shares: the triangles at each size, which bones carry each
 * vertex, which way the figure faces); it is left as it is.
 *
 * Characters are added as `characterOf` gives them; each figure is then
 * set to be one of them. What is set shows from the next `update`, which
 * draws as a crowd's does: with a view, the figures in it, nearest first,
 * each as fine as its size there can show.
 */
export function createFigureCast(
    figure: StyledFigure,
    options: FigureCastOptions
) {
    if (figure.form !== "basic")
        throw new Error("Only a figure in its basic form makes a cast");
    if (!figure.levels.known)
        throw new Error("A cast needs a figure that says what each size keeps");
    const { capacity, poses } = options;
    if (!Number.isInteger(capacity) || capacity < 1)
        throw new RangeError("A cast holds one figure or more");
    const room = options.characters ?? Math.min(capacity, MOST_CHARACTERS);
    if (!Number.isInteger(room) || room < 1 || room > MOST_CHARACTERS)
        throw new RangeError(
            `A cast holds from one to ${MOST_CHARACTERS} characters`
        );
    const { skeleton, bindMatrix } = figure.meshes.body;
    const bones = skeleton.bones.length;
    if (poses.bones !== bones)
        throw new Error("These poses are of another figure");

    // --- What every character shares: each mesh's vertices in the order
    // of the size they go at (see crowd.ts), and its triangles at each.
    const shared = (key: MeshKey) => {
        const gone = figure.levels.gone(key);
        const count = gone.length;
        const starts = new Uint32Array(LEVEL_COUNT + 2);
        for (let v = 0; v < count; v++) starts[LEVEL_COUNT - gone[v] + 1]++;
        for (let at = 1; at <= LEVEL_COUNT; at++) starts[at] += starts[at - 1];
        /** Where each of the figure's vertices is kept. */
        const to = new Uint32Array(count);
        for (let v = 0; v < count; v++) to[v] = starts[LEVEL_COUNT - gone[v]]++;
        const { attributes } = figure.meshes[key].geometry;
        // Each as the figure keeps it, number for number.
        const moved = (name: string) => {
            const from = attributes[name] as
                | THREE.BufferAttribute
                | THREE.InterleavedBufferAttribute;
            const width = from.itemSize;
            const shared = from as THREE.InterleavedBufferAttribute;
            const [raw, stride, offset] = shared.isInterleavedBufferAttribute
                ? [shared.data.array, shared.data.stride, shared.offset]
                : [from.array, width, 0];
            const Kind = raw.constructor as Float32ArrayConstructor;
            const array = new Kind(count * width);
            for (let v = 0; v < count; v++)
                for (let k = 0; k < width; k++)
                    array[to[v] * width + k] = raw[v * stride + offset + k];
            return new THREE.BufferAttribute(array, width, from.normalized);
        };
        const kept: Record<string, THREE.BufferAttribute> = {
            // Nothing is drawn from these: a vertex's place is its
            // character's. They say how many vertices there are.
            position: moved("position"),
            skinIndex: moved("skinIndex"),
            skinWeight: moved("skinWeight"),
        };
        // The engine shades a mesh that keeps no normals as if it were
        // flat, so these are kept too, though none is drawn from.
        if (key !== "ink") kept.normal = moved("normal");
        // What is baked into the body is the figure's, whatever is made
        // of it.
        if (key === "body") kept.bake = moved("bake");
        const lists = new Map<number, THREE.BufferAttribute>();
        const index = (level: number) => {
            let list = lists.get(level);
            if (!list) {
                const { array } = figure.levels.index(key, level);
                list = new THREE.BufferAttribute(
                    (array as Uint16Array).map((v) => to[v]),
                    1
                );
                lists.set(level, list);
            }
            return list;
        };
        const cells = CHARACTER_CELLS[key];
        return {
            count,
            to,
            attributes: kept,
            index,
            bones: bonesUsed(figure.meshes[key].geometry),
            /** Rows of a character's layer of the table of vertices. */
            rows: Math.ceil((count * cells) / ACROSS),
        };
    };
    const meshOf = {
        body: shared("body"),
        face: shared("face"),
        ink: shared("ink"),
    };

    // --- The tables. Each character's vertices: a layer of each mesh's.
    const vertices = {} as Record<MeshKey, THREE.DataArrayTexture>;
    for (const key of KEYS) {
        const table = new THREE.DataArrayTexture(
            new Float32Array(ACROSS * meshOf[key].rows * room * 4),
            ACROSS,
            meshOf[key].rows,
            room
        );
        table.name = `figure-cast-${key}`;
        table.format = THREE.RGBAFormat;
        table.type = THREE.FloatType;
        table.minFilter = table.magFilter = THREE.NearestFilter;
        table.generateMipmaps = false;
        table.needsUpdate = true;
        vertices[key] = table;
    }
    const table2 = (name: string, across: number, rows: number) => {
        const table = new THREE.DataTexture(
            new Float32Array(across * rows * 4),
            across,
            rows,
            THREE.RGBAFormat,
            THREE.FloatType
        );
        table.name = name;
        table.minFilter = table.magFilter = THREE.NearestFilter;
        table.generateMipmaps = false;
        table.needsUpdate = true;
        return table;
    };
    /** Each character's measurements: a row. */
    const frames = table2("figure-cast-frames", FRAME_CELLS, room);
    /** Each figure's look: a row. */
    const lookTable = table2("figure-cast-looks", LOOK_CELLS.length, capacity);
    /** Each figure's pose, its two made one: a row, three cells a bone. */
    const posedAs = table2("figure-cast-posed", bones * 3, capacity);

    // --- What the shaders read. A figure says which it is and which
    // character; a vertex says which vertex.
    const instance = attribute("figureInstance", "vec4");
    const faceOf = attribute("figureFace", "vec2");
    const seconds = uniform(0);
    const self = i32(instance.x.add(0.5));
    const who = i32(instance.y.add(0.5));
    /** A cell of this vertex's, of this figure's character. */
    const kept = (key: MeshKey, cell: number): Node => {
        const at = i32(vertexIndex).mul(CHARACTER_CELLS[key]).add(cell);
        // (The installed types do not know a layered table's layer.)
        const table: Node = texture(vertices[key]);
        const read = table
            .load(ivec2(at.bitAnd(ACROSS - 1), at.shiftRight(ACROSS_BITS)))
            .depth(who);
        read.updateMatrix = false;
        read.updateType = "none";
        return read;
    };
    const cellsOf = (key: MeshKey) =>
        Array.from({ length: CHARACTER_CELLS[key] }, (_, cell) =>
            kept(key, cell)
        );
    const read = {
        body: cellsOf("body"),
        face: cellsOf("face"),
        ink: cellsOf("ink"),
    };
    const looks = {
        texture: lookTable,
        capacity,
        set() {
            throw new Error("A cast's looks are set figure by figure");
        },
        dispose() {
            lookTable.dispose();
        },
    };
    const materials = createFigureMaterials(figure.style, figure.frames, {
        looks,
        row: self,
        shapes: { table: frames, row: who },
        vertex: {
            body: { rest: varying(read.body[0].xyz) },
            face: {
                rest: varying(read.face[0].xyz),
                part: varying(read.face[0].w),
                normal: varying(read.face[1].xyz),
                bake: varying(read.face[2]),
                blink: read.face[3].xyz,
                talk: read.face[4].xyz,
            },
            ink: {
                rest: varying(read.ink[0].xyz),
                part: varying(read.ink[0].w),
                uv: varying(vec2(read.ink[1].w, read.ink[2].w)),
                blink: read.ink[1].xyz,
                talk: read.ink[2].xyz,
            },
        },
    });

    // A vertex's place in its figure's pose: the three rows of each of
    // its bones' matrices, from the figure's own row, by its weights.
    const own = texture(posedAs);
    const indices = attribute("skinIndex", "uvec4");
    const weights = attribute("skinWeight", "vec4");
    const triple = vec3 as unknown as (...parts: Node[]) => Node;
    const rowsOf = (used: number): Node[] => {
        const cell = (index: Node, k: number): Node =>
            tableCell(own, i32(index).mul(3).add(k), self);
        const rows = [0, 1, 2].map((k) =>
            cell(indices.x, k).mul(weights.x).toVar()
        );
        for (const slot of (["y", "z", "w"] as const).slice(0, used - 1))
            rows.forEach((row, k) =>
                row.addAssign(cell(indices[slot], k).mul(weights[slot]))
            );
        return rows;
    };
    const posing = (
        material: THREE.NodeMaterial,
        used: number,
        normals: boolean
    ) =>
        beforePosition(material, `figure-cast-${used}`, () => {
            const rows = rowsOf(used);
            const from = vec4(positionLocal, 1);
            positionLocal.assign(triple(...rows.map((row) => dot(row, from))));
            if (normals)
                normalLocal.assign(
                    triple(...rows.map((row) => dot(row.xyz, normalLocal)))
                );
        });
    for (const key of KEYS) {
        const material = materials[key];
        posing(material, meshOf[key].bones, key !== "ink");
        // The face moves first, where the figure rests; then it is posed.
        if (key !== "body")
            moveFace(
                material,
                { blink: blinkNode(seconds, faceOf.x), talk: faceOf.y },
                materials.vertex[key]
            );
        // And before either, it is put where its character has it.
        beforePosition(material, "figure-cast-kept", () => {
            positionLocal.assign(read[key][0].xyz);
            if (key !== "ink") normalLocal.assign(read[key][1].xyz);
        });
    }
    // Hair is carried by the head alone.
    posing(materials.hair, 1, true);

    // --- The characters.
    const unbound = new THREE.Matrix4().copy(bindMatrix).invert();
    /** The same for a length and a way, which have no place. */
    const unturned = new THREE.Matrix3().setFromMatrix4(unbound);
    /** Where each bone rests among the figure's own vertices. */
    const jointsOwn = new Float32Array(bones * 3);
    {
        const rest = new THREE.Matrix4();
        const at = new THREE.Vector3();
        skeleton.boneInverses.forEach((inverse, i) => {
            at.setFromMatrixPosition(rest.copy(inverse).invert());
            at.toArray(jointsOwn, i * 3);
        });
    }
    /** The bone each bone hangs from, or -1; and bones, those above first. */
    const above = skeleton.bones.map((bone) =>
        skeleton.bones.indexOf(bone.parent as THREE.Bone)
    );
    const depth = (b: number): number =>
        above[b] < 0 ? 0 : depth(above[b]) + 1;
    const downward = [...above.keys()].sort((a, b) => depth(a) - depth(b));
    /** A shape the tables keep: a layer of each, a row of measurements. */
    interface Shape {
        key: string;
        /**
         * How far each of its bones rests from the figure's own, among
         * the vertices; null if none does.
         */
        moved: Float32Array | null;
        uses: number;
    }
    const shapes: (Shape | null)[] = new Array(room).fill(null);
    const shapeOf = new Map<string, number>();
    /** A character: a shape, and the hair on it. */
    interface Cast {
        character: FigureCharacter;
        shape: number;
        uses: number;
    }
    const cast: (Cast | null)[] = [];
    const numbered = new Map<string, number>();
    const fullKey = (character: FigureCharacter) =>
        `${character.key}/${character.hair?.key ?? ""}`;

    // How far each bone carries anything, over every character there has
    // been (see crowd.ts): the most any does, so a ball round the figure's
    // own bones holds whichever character stands there.
    const reach = new Float32Array(bones).fill(-1);
    let reaches = 0;
    const atRest = Array.from({ length: bones }, (_, b) =>
        new THREE.Vector3().fromArray(jointsOwn, b * 3).applyMatrix4(unbound)
    );
    const reachOf = (
        character: FigureCharacter,
        moved: Float32Array | null
    ) => {
        const far = new Float32Array(bones).fill(-1);
        const joint = new THREE.Vector3();
        const vertex = new THREE.Vector3();
        const rests = Array.from({ length: bones }, (_, b) =>
            joint
                .fromArray(character.joints, b * 3)
                .applyMatrix4(unbound)
                .clone()
        );
        for (const key of KEYS) {
            const per = CHARACTER_CELLS[key] * 4;
            const data = character[key];
            const { skinIndex, skinWeight } =
                figure.meshes[key].geometry.attributes;
            const count = meshOf[key].count;
            for (let v = 0; v < count; v++) {
                vertex.fromArray(data, v * per);
                let travel = 0;
                if (key === "face")
                    travel =
                        Math.hypot(
                            data[v * per + 12],
                            data[v * per + 13],
                            data[v * per + 14]
                        ) +
                        Math.hypot(
                            data[v * per + 16],
                            data[v * per + 17],
                            data[v * per + 18]
                        );
                else if (key === "ink")
                    travel =
                        Math.hypot(
                            data[v * per + 4],
                            data[v * per + 5],
                            data[v * per + 6]
                        ) +
                        Math.hypot(
                            data[v * per + 8],
                            data[v * per + 9],
                            data[v * per + 10]
                        );
                for (let k = 0; k < 4; k++) {
                    if (!(skinWeight.getComponent(v, k) > 0)) continue;
                    const bone = skinIndex.getComponent(v, k);
                    far[bone] = Math.max(
                        far[bone],
                        vertex.distanceTo(rests[bone]) + travel
                    );
                }
            }
        }
        // A bone that rests elsewhere than the figure's own is found, in
        // a pose, no further from where the figure's own would be than
        // the bones above it were moved along the way.
        const slack = new Float32Array(bones);
        if (moved) {
            for (const b of downward) {
                const up = above[b];
                if (up < 0) continue;
                slack[b] =
                    slack[up] +
                    Math.hypot(
                        moved[b * 3] - moved[up * 3],
                        moved[b * 3 + 1] - moved[up * 3 + 1],
                        moved[b * 3 + 2] - moved[up * 3 + 2]
                    );
            }
            for (let b = 0; b < bones; b++) if (far[b] >= 0) far[b] += slack[b];
        }
        return { far, rests, slack };
    };
    const widen = (far: Float32Array) => {
        for (let b = 0; b < bones; b++)
            if (far[b] > reach[b]) {
                reach[b] = far[b];
                reaches++;
            }
    };

    // A ball that holds a figure in each pose (see crowd.ts).
    const balls = new Float32Array(poses.capacity * 4);
    const ballTable = new Int32Array(poses.capacity).fill(-1);
    const ballReaches = new Int32Array(poses.capacity).fill(-1);
    const joints = new Float32Array(bones * 4);
    const posingBone = new THREE.Matrix4();
    const joint = new THREE.Vector3();
    const ballOf = (row: number) => {
        const at = row * 4;
        const table = poses.texture;
        if (ballTable[row] === table.version && ballReaches[row] === reaches)
            return at;
        ballTable[row] = table.version;
        ballReaches[row] = reaches;
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];
        for (let b = 0; b < bones; b++) {
            if (reach[b] < 0) continue;
            posingBone.fromArray(table.image.data, (row * bones + b) * 16);
            joint.copy(atRest[b]).applyMatrix4(posingBone);
            const round = reach[b] * stretchOf(posingBone);
            joints.set([joint.x, joint.y, joint.z, round], b * 4);
            for (let k = 0; k < 3; k++) {
                low[k] = Math.min(low[k], joints[b * 4 + k] - round);
                high[k] = Math.max(high[k], joints[b * 4 + k] + round);
            }
        }
        for (let k = 0; k < 3; k++)
            balls[at + k] = low[k] <= high[k] ? (low[k] + high[k]) / 2 : 0;
        let radius = 0;
        for (let b = 0; b < bones; b++) {
            if (reach[b] < 0) continue;
            radius = Math.max(
                radius,
                Math.hypot(
                    joints[b * 4] - balls[at],
                    joints[b * 4 + 1] - balls[at + 1],
                    joints[b * 4 + 2] - balls[at + 2]
                ) + joints[b * 4 + 3]
            );
        }
        balls[at + 3] = radius;
        return at;
    };

    // --- Hair: a mesh for each head of hair, at each level it is worn at.
    interface Hair {
        source: CharacterHair;
        uses: number;
        /** A geometry for each of its levels' own meshes. */
        made: Map<HairLevelData, THREE.BufferGeometry>;
        /**
         * Where the head it was grown on rests, and how far that head may
         * be from where the figure's own would be in a pose.
         */
        rest: THREE.Vector3;
        slack: number;
    }
    const hairs = new Map<string, Hair>();
    const headBone = (() => {
        const head = skeleton.bones.findIndex((bone) =>
            /head$/i.test(bone.name)
        );
        return head < 0 ? 0 : head;
    })();
    const hairGeometry = (hair: Hair, level: number) => {
        const data = hair.source.level(level);
        let geometry = hair.made.get(data);
        if (!geometry) {
            geometry = new THREE.BufferGeometry();
            geometry.setAttribute(
                "position",
                new THREE.BufferAttribute(data.position, 3)
            );
            geometry.setAttribute(
                "normal",
                new THREE.BufferAttribute(data.normal, 3)
            );
            geometry.setAttribute(
                "strand",
                new THREE.BufferAttribute(data.strand, 4)
            );
            const count = data.position.length / 3;
            const skinIndex = new Uint16Array(count * 4);
            const skinWeight = new Float32Array(count * 4);
            for (let v = 0; v < count; v++) {
                skinIndex[v * 4] = headBone;
                skinWeight[v * 4] = 1;
            }
            geometry.setAttribute(
                "skinIndex",
                new THREE.BufferAttribute(skinIndex, 4)
            );
            geometry.setAttribute(
                "skinWeight",
                new THREE.BufferAttribute(skinWeight, 4)
            );
            geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
            hair.made.set(data, geometry);
            // How far the head carries it.
            const vertex = new THREE.Vector3();
            let far = 0;
            for (let v = 0; v < count; v++)
                far = Math.max(
                    far,
                    vertex.fromArray(data.position, v * 3).distanceTo(hair.rest)
                );
            if (far + hair.slack > reach[headBone]) {
                reach[headBone] = far + hair.slack;
                reaches++;
            }
        }
        return geometry;
    };

    // --- The meshes.
    const object = new THREE.Group();
    object.name = "figure-cast";
    const instancesFor = () => {
        const instances = new THREE.InstancedInterleavedBuffer(
            new Float32Array(capacity * INSTANCE_SIZE),
            INSTANCE_SIZE
        ).setUsage(THREE.DynamicDrawUsage);
        return {
            instances,
            own: new THREE.InterleavedBufferAttribute(instances, 4, 0),
            ownFace: new THREE.InterleavedBufferAttribute(instances, 2, 4),
            matrices: new THREE.InstancedBufferAttribute(
                new Float32Array(capacity * 16),
                16
            ).setUsage(THREE.DynamicDrawUsage),
            count: 0,
        };
    };
    type Filled = ReturnType<typeof instancesFor>;
    const meshFor = (
        geometry: THREE.BufferGeometry,
        material: THREE.Material,
        filled: Filled,
        name: string,
        level: number
    ) => {
        geometry.setAttribute("figureInstance", filled.own);
        geometry.setAttribute("figureFace", filled.ownFace);
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.name = name;
        mesh.instanceMatrix = filled.matrices;
        mesh.count = 0;
        // Its figures stand anywhere, in any pose: which of them are in
        // view is found figure by figure, in `update`.
        mesh.frustumCulled = false;
        // The finer sizes first: they are the nearer figures (see
        // crowd.ts for why a size's meshes share their turn).
        mesh.renderOrder = level / LEVEL_COUNT;
        object.add(mesh);
        return mesh;
    };
    const tierAt = (level: number) => {
        const filled = instancesFor();
        const make = (key: MeshKey) => {
            const geometry = new THREE.BufferGeometry();
            geometry.setIndex(meshOf[key].index(level));
            for (const [name, data] of Object.entries(meshOf[key].attributes))
                geometry.setAttribute(name, data);
            return meshFor(
                geometry,
                materials[key],
                filled,
                `figure-cast-${key}${level ? `-${level}` : ""}`,
                level
            );
        };
        const meshes = {
            body: make("body"),
            face: make("face"),
            ink: make("ink"),
        };
        // Drawn after the faces it lies on, whatever their size.
        meshes.ink.renderOrder = 1;
        return {
            level,
            filled,
            meshes,
            triangles: figure.levels.triangles(level),
            /** The heads of hair worn at this level, each a mesh. */
            hair: new Map<
                string,
                {
                    filled: Filled;
                    mesh: THREE.InstancedMesh;
                    triangles: number;
                    /** The hair's own mesh this one draws from. */
                    source: THREE.BufferGeometry;
                }
            >(),
        };
    };
    type Tier = ReturnType<typeof tierAt>;
    const tiers = new Map<number, Tier>([[0, tierAt(0)]]);
    /** Hair's own mesh for a level, with the figures it is to draw. */
    const wearing = (hair: Hair, level: number, filled: Filled) => {
        // A copy of its own: each level's mesh has its own figures.
        const source = hairGeometry(hair, level);
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(source.index);
        for (const [name, data] of Object.entries(source.attributes))
            geometry.setAttribute(name, data);
        geometry.setAttribute("figureInstance", filled.own);
        geometry.setAttribute("figureFace", filled.ownFace);
        return { geometry, source, triangles: source.index.count / 3 };
    };
    const hairAt = (tier: Tier, key: string) => {
        let worn = tier.hair.get(key);
        if (!worn) {
            const hair = hairs.get(key);
            const filled = instancesFor();
            const { geometry, source, triangles } = wearing(
                hair,
                tier.level,
                filled
            );
            worn = {
                filled,
                mesh: meshFor(
                    geometry,
                    materials.hair,
                    filled,
                    `figure-cast-hair-${key}${
                        tier.level ? `-${tier.level}` : ""
                    }`,
                    tier.level
                ),
                triangles,
                source,
            };
            tier.hair.set(key, worn);
        }
        return worn;
    };
    /**
     * Hair may be drawn from a nearby level's mesh while its own is
     * being made (see maker.ts): when its own has come, it takes it.
     */
    const renew = (tier: Tier, key: string) => {
        const worn = tier.hair.get(key);
        const hair = hairs.get(key);
        if (!worn || !hair) return;
        if (hairGeometry(hair, tier.level) === worn.source) return;
        const { geometry, source, triangles } = wearing(
            hair,
            tier.level,
            worn.filled
        );
        worn.mesh.geometry.dispose();
        worn.mesh.geometry = geometry;
        worn.triangles = triangles;
        worn.source = source;
    };

    // --- The figures.
    const records = new Float32Array(capacity * RECORD_SIZE);
    const identity = new THREE.Matrix4();
    for (let i = 0; i < capacity; i++)
        identity.toArray(records, i * RECORD_SIZE);
    /** Which character each figure is, and its face. */
    const playing = new Int16Array(capacity).fill(-1);
    const faces = new Float32Array(capacity * 2);
    const chosen = new Uint8Array(capacity);
    let count = 0;
    const drawn = { figures: 0, triangles: 0, draws: 0 };
    const order = new Uint32Array(capacity);
    let shown = 0;
    const found = new Uint32Array(capacity);
    const step = new Uint16Array(capacity);
    const starts = new Uint32Array(STEPS + 1);
    const eye = new THREE.Vector3();
    const middle = new THREE.Vector3();
    const stands = new THREE.Matrix4();
    const seen = new THREE.Frustum();
    const seeing = new THREE.Matrix4();
    const sides = new Float64Array(24);
    const side = new THREE.Plane();
    const intoCast = new THREE.Matrix4();
    const grownBy = new Float32Array(capacity).fill(1);
    /** Whether any of figure `i` can be within the view's sides. */
    const inView = (i: number) => {
        const m = i * RECORD_SIZE;
        const own = m + 16;
        const both = records[own + 2] > 0;
        const grown = grownBy[i];
        let ball = ballOf(records[own]);
        let x = balls[ball];
        let y = balls[ball + 1];
        let z = balls[ball + 2];
        const ax = records[m] * x + records[m + 4] * y + records[m + 8] * z;
        const ay = records[m + 1] * x + records[m + 5] * y + records[m + 9] * z;
        const az =
            records[m + 2] * x + records[m + 6] * y + records[m + 10] * z;
        const ar = balls[ball + 3] * grown + REACH_SLACK;
        let bx = ax;
        let by = ay;
        let bz = az;
        let br = ar;
        if (both) {
            ball = ballOf(records[own + 1]);
            x = balls[ball];
            y = balls[ball + 1];
            z = balls[ball + 2];
            bx = records[m] * x + records[m + 4] * y + records[m + 8] * z;
            by = records[m + 1] * x + records[m + 5] * y + records[m + 9] * z;
            bz = records[m + 2] * x + records[m + 6] * y + records[m + 10] * z;
            br = balls[ball + 3] * grown + REACH_SLACK;
        }
        const ox = records[m + 12];
        const oy = records[m + 13];
        const oz = records[m + 14];
        for (let k = 0; k < 24; k += 4) {
            const nx = sides[k];
            const ny = sides[k + 1];
            const nz = sides[k + 2];
            const out = nx * ox + ny * oy + nz * oz + sides[k + 3];
            if (
                out + nx * ax + ny * ay + nz * az < -ar &&
                (!both || out + nx * bx + ny * by + nz * bz < -br)
            )
                return false;
        }
        return true;
    };
    const choose = (view: CrowdView | undefined) => {
        const pixels = view ? view.pixels ?? DETAIL_PIXELS : 0;
        shown = 0;
        if (!view) {
            for (let i = 0; i < count; i++)
                if (playing[i] >= 0) {
                    chosen[i] = 0;
                    order[shown++] = i;
                }
            return;
        }
        const { camera } = view;
        object.updateWorldMatrix(true, false);
        camera.updateWorldMatrix(true, false);
        eye.setFromMatrixPosition(camera.matrixWorld);
        const culled = view.cull !== false;
        if (culled) {
            seen.setFromProjectionMatrix(
                seeing.multiplyMatrices(
                    camera.projectionMatrix,
                    camera.matrixWorldInverse
                ),
                camera.coordinateSystem,
                camera.reversedDepth
            );
            intoCast.copy(object.matrixWorld).invert();
            seen.planes.forEach((plane, at) => {
                side.copy(plane).applyMatrix4(intoCast);
                sides.set(
                    [
                        side.normal.x,
                        side.normal.y,
                        side.normal.z,
                        side.constant,
                    ],
                    at * 4
                );
            });
        }
        for (let i = 0; i < count; i++) {
            if (playing[i] < 0) continue;
            if (culled && !inView(i)) continue;
            stands
                .fromArray(records, i * RECORD_SIZE)
                .premultiply(object.matrixWorld);
            const scale = stands.getMaxScaleOnAxis() || 1;
            middle.set(0, MIDDLE, 0).applyMatrix4(stands);
            const distance = Math.max(
                NEAREST,
                middle.distanceTo(eye) - MIDDLE * scale
            );
            step[shown] = Math.min(
                STEPS - 1,
                Math.log2(distance / NEAREST) * STEPS_A_DOUBLING
            );
            chosen[i] =
                pixels > 0
                    ? levelFor(
                          (pixels * pixelSize(camera, distance, view.height)) /
                              scale
                      )
                    : 0;
            found[shown++] = i;
        }
        if (view.sort === false) {
            order.set(found.subarray(0, shown));
            return;
        }
        starts.fill(0);
        for (let n = 0; n < shown; n++) starts[step[n] + 1]++;
        for (let at = 1; at < STEPS; at++) starts[at] += starts[at - 1];
        for (let n = 0; n < shown; n++) order[starts[step[n]]++] = found[n];
    };
    const fill = (filled: Filled, i: number) => {
        const from = i * RECORD_SIZE;
        const at = filled.count++;
        for (let k = 0; k < 16; k++)
            filled.matrices.array[at * 16 + k] = records[from + k];
        const own = filled.instances.array;
        own[at * INSTANCE_SIZE] = i;
        own[at * INSTANCE_SIZE + 1] = cast[playing[i]].shape;
        own[at * INSTANCE_SIZE + 4] = faces[i * 2];
        own[at * INSTANCE_SIZE + 5] = faces[i * 2 + 1];
    };
    const pack = () => {
        for (const tier of tiers.values()) {
            tier.filled.count = 0;
            for (const worn of tier.hair.values()) worn.filled.count = 0;
        }
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            let tier = tiers.get(chosen[i]);
            if (!tier) {
                tier = tierAt(chosen[i]);
                tiers.set(chosen[i], tier);
            }
            fill(tier.filled, i);
            const hair = cast[playing[i]].character.hair;
            if (hair) fill(hairAt(tier, hair.key).filled, i);
        }
        drawn.figures = shown;
        drawn.triangles = 0;
        drawn.draws = 0;
        const show = (
            meshes: THREE.InstancedMesh[],
            filled: Filled,
            triangles: number
        ) => {
            for (const mesh of meshes) {
                mesh.count = filled.count;
                mesh.visible = filled.count > 0;
            }
            if (!filled.count) return;
            filled.matrices.needsUpdate = true;
            filled.instances.needsUpdate = true;
            drawn.triangles += filled.count * triangles;
            drawn.draws += meshes.length;
        };
        for (const tier of tiers.values()) {
            show(Object.values(tier.meshes), tier.filled, tier.triangles);
            for (const [key, worn] of tier.hair) {
                if (worn.filled.count) renew(tier, key);
                show([worn.mesh], worn.filled, worn.triangles);
            }
        }
    };

    /** What each figure's row was last made from. */
    const madeFrom = new Float64Array(capacity * 5).fill(-1);
    /** Counts each change of who a character number is. */
    let castings = 0;
    const castAt = new Int32Array(capacity).fill(-1);
    /** How far each bone of the figure being posed has come to be moved. */
    const carriedTo = new Float32Array(bones * 3);
    /** Make one pose of each drawn figure's two, in its row. */
    const pose = () => {
        const all = poses.texture.image.data as Float32Array;
        const out = posedAs.image.data as Float32Array;
        const version = poses.texture.version;
        const cells = bones * 16;
        let changed = false;
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            const own = i * RECORD_SIZE + 16;
            const from = records[own];
            const to = records[own + 1];
            const mix = records[own + 2];
            const made = i * 5;
            if (
                madeFrom[made] === from &&
                madeFrom[made + 1] === to &&
                madeFrom[made + 2] === mix &&
                madeFrom[made + 3] === version &&
                madeFrom[made + 4] === castAt[i]
            )
                continue;
            madeFrom[made] = from;
            madeFrom[made + 1] = to;
            madeFrom[made + 2] = mix;
            madeFrom[made + 3] = version;
            madeFrom[made + 4] = castAt[i];
            changed = true;
            const a = from * cells;
            const b = to * cells;
            const keep = 1 - mix;
            const first = i * bones * 12;
            let at = first;
            // A matrix is kept by its columns; a row of it is every
            // fourth number.
            if (mix > 0)
                for (let bone = 0; bone < cells; bone += 16)
                    for (let row = 0; row < 3; row++) {
                        const p = a + bone + row;
                        const q = b + bone + row;
                        out[at] = all[p] * keep + all[q] * mix;
                        out[at + 1] = all[p + 4] * keep + all[q + 4] * mix;
                        out[at + 2] = all[p + 8] * keep + all[q + 8] * mix;
                        out[at + 3] = all[p + 12] * keep + all[q + 12] * mix;
                        at += 4;
                    }
            else
                for (let bone = 0; bone < cells; bone += 16)
                    for (let row = 0; row < 3; row++) {
                        const p = a + bone + row;
                        out[at] = all[p];
                        out[at + 1] = all[p + 4];
                        out[at + 2] = all[p + 8];
                        out[at + 3] = all[p + 12];
                        at += 4;
                    }
            // A character whose bones rest elsewhere: each bone has been
            // carried on by the bones above it, by as much as they turn
            // what lies between where it rested and where it rests now;
            // and what it carries starts from where it rests now.
            const moved = shapes[cast[playing[i]].shape].moved;
            if (!moved) continue;
            for (const bone of downward) {
                const up = above[bone];
                const to3 = bone * 3;
                if (up < 0) {
                    carriedTo[to3] =
                        carriedTo[to3 + 1] =
                        carriedTo[to3 + 2] =
                            0;
                } else {
                    const lx = moved[to3] - moved[up * 3];
                    const ly = moved[to3 + 1] - moved[up * 3 + 1];
                    const lz = moved[to3 + 2] - moved[up * 3 + 2];
                    const upper = first + up * 12;
                    for (let row = 0; row < 3; row++)
                        carriedTo[to3 + row] =
                            carriedTo[up * 3 + row] +
                            out[upper + row * 4] * lx +
                            out[upper + row * 4 + 1] * ly +
                            out[upper + row * 4 + 2] * lz;
                }
                const mine = first + bone * 12;
                for (let row = 0; row < 3; row++)
                    out[mine + row * 4 + 3] +=
                        carriedTo[to3 + row] -
                        (out[mine + row * 4] * moved[to3] +
                            out[mine + row * 4 + 1] * moved[to3 + 1] +
                            out[mine + row * 4 + 2] * moved[to3 + 2]);
            }
        }
        if (changed) posedAs.needsUpdate = true;
    };

    const sizesOf = (character: FigureCharacter) =>
        character.sizes as unknown as FigureFrames;

    return {
        /** Add this to the scene. */
        object,
        /** The meshes that draw figures whole; coarser ones join them. */
        meshes: tiers.get(0).meshes,
        materials,
        /**
         * What it keeps in tables: each shape's vertices (a layer of each
         * mesh's) and measurements (a row), and each figure's look.
         */
        tables: { vertices, frames, looks: lookTable },
        /** Where it keeps each of a mesh's vertices, by the figure's own. */
        placeOf: (key: "body" | "face" | "ink") => meshOf[key].to,
        poses,
        capacity,
        /** How many characters it has room for. */
        room,
        /** What the last `update` drew: figures, triangles and draws. */
        drawn,
        /** How many figures at each level the last `update` drew. */
        get levels() {
            return [...tiers.values()]
                .filter((tier) => tier.filled.count)
                .map((tier) => ({
                    level: tier.level,
                    figures: tier.filled.count,
                    triangles: tier.triangles,
                }))
                .sort((a, b) => a.level - b.level);
        },
        /** How many characters it holds now, and how many shapes they are. */
        get characters() {
            return numbered.size;
        },
        get shapes() {
            return shapeOf.size;
        },
        /** How many figures are drawn: those of the first `count` that are cast. */
        get count() {
            return count;
        },
        set count(value: number) {
            if (!Number.isInteger(value) || value < 0 || value > capacity)
                throw new RangeError(
                    `A cast of ${capacity} cannot draw ${value}`
                );
            count = value;
        },
        /**
         * Take a character in, and say which number it is here. One that
         * is already in (the same shape, whatever it was made from) keeps
         * its number. Each `add` wants a `remove` when whoever asked no
         * longer needs it.
         */
        add(character: FigureCharacter) {
            const full = fullKey(character);
            const known = numbered.get(full);
            if (known !== undefined) {
                cast[known].uses++;
                return known;
            }
            for (const key of KEYS)
                if (
                    character[key].length !==
                    meshOf[key].count * CHARACTER_CELLS[key] * 4
                )
                    throw new Error("This character is of another figure");
            if (character.joints.length !== bones * 3)
                throw new Error("This character is of another figure");
            // Where its bones rest against the figure's own, among the
            // vertices.
            let moved: Float32Array | null = new Float32Array(bones * 3);
            const by = new THREE.Vector3();
            let any = false;
            for (let b = 0; b < bones; b++) {
                by.set(
                    character.joints[b * 3] - jointsOwn[b * 3],
                    character.joints[b * 3 + 1] - jointsOwn[b * 3 + 1],
                    character.joints[b * 3 + 2] - jointsOwn[b * 3 + 2]
                ).applyMatrix3(unturned);
                if (by.lengthSq() > 1e-16) {
                    any = true;
                    if (above[b] < 0)
                        throw new Error(
                            "A character's topmost bone must rest where the figure's does"
                        );
                }
                by.toArray(moved, b * 3);
            }
            if (!any) moved = null;
            // Its shape: a layer of each table, unless a character of the
            // same shape has one.
            let layer = shapeOf.get(character.key);
            if (layer === undefined) {
                layer = shapes.indexOf(null);
                if (layer < 0)
                    throw new RangeError(
                        `The cast has no room for more than ${room} shapes`
                    );
                // Its vertices, each where the cast keeps that vertex.
                for (const key of KEYS) {
                    const { to, count: vertexCount, rows } = meshOf[key];
                    const per = CHARACTER_CELLS[key] * 4;
                    const size = ACROSS * rows * 4;
                    const into = (
                        vertices[key].image.data as Float32Array
                    ).subarray(layer * size, (layer + 1) * size);
                    const from = character[key];
                    for (let v = 0; v < vertexCount; v++)
                        into.set(
                            from.subarray(v * per, (v + 1) * per),
                            to[v] * per
                        );
                    vertices[key].addLayerUpdate(layer);
                    vertices[key].needsUpdate = true;
                }
                (frames.image.data as Float32Array).set(
                    character.frames,
                    layer * FRAME_CELLS * 4
                );
                frames.needsUpdate = true;
                shapes[layer] = { key: character.key, moved, uses: 0 };
                shapeOf.set(character.key, layer);
            }
            shapes[layer].uses++;
            const { far, rests, slack } = reachOf(character, moved);
            widen(far);
            if (character.hair) {
                let hair = hairs.get(character.hair.key);
                if (!hair) {
                    hair = {
                        source: character.hair,
                        uses: 0,
                        made: new Map(),
                        rest: rests[headBone].clone(),
                        slack: slack[headBone],
                    };
                    hairs.set(character.hair.key, hair);
                }
                hair.uses++;
                hair.slack = Math.max(hair.slack, slack[headBone]);
                hairGeometry(hair, 0);
            }
            let number = cast.indexOf(null);
            if (number < 0) number = cast.length;
            cast[number] = { character, shape: layer, uses: 1 };
            numbered.set(full, number);
            castings++;
            return number;
        },
        /** Give a character's number back: see `add`. */
        remove(number: number) {
            const held = cast[number];
            if (!held) throw new RangeError(`There is no character ${number}`);
            if (--held.uses > 0) return;
            const { hair } = held.character;
            if (hair) {
                const worn = hairs.get(hair.key);
                if (--worn.uses === 0) {
                    for (const tier of tiers.values()) {
                        const at = tier.hair.get(hair.key);
                        if (!at) continue;
                        at.mesh.removeFromParent();
                        at.mesh.geometry.dispose();
                        tier.hair.delete(hair.key);
                    }
                    for (const geometry of worn.made.values())
                        geometry.dispose();
                    hairs.delete(hair.key);
                }
            }
            const shape = shapes[held.shape];
            if (--shape.uses === 0) {
                shapeOf.delete(shape.key);
                shapes[held.shape] = null;
            }
            numbered.delete(fullKey(held.character));
            cast[number] = null;
            for (let i = 0; i < capacity; i++)
                if (playing[i] === number) playing[i] = -1;
            castings++;
        },
        /** The character a number stands for, or null. */
        character(number: number) {
            return cast[number]?.character ?? null;
        },
        /** Set what a figure has of its own. */
        set(index: number, own: CastFigure) {
            if (!Number.isInteger(index) || index < 0 || index >= capacity)
                throw new RangeError(`The cast has no figure ${index}`);
            if (own.character !== undefined) {
                if (!cast[own.character])
                    throw new RangeError(
                        `There is no character ${own.character}`
                    );
                playing[index] = own.character;
                castAt[index] = castings++;
            }
            if (own.look !== undefined) {
                const held = cast[playing[index]];
                if (!held)
                    throw new Error("Set a figure's character before its look");
                (lookTable.image.data as Float32Array).set(
                    lookOf(own.look, sizesOf(held.character)),
                    index * LOOK_SIZE
                );
                lookTable.needsUpdate = true;
            }
            const at = index * RECORD_SIZE + 16;
            if (own.matrix) {
                own.matrix.toArray(records, index * RECORD_SIZE);
                grownBy[index] = stretchOf(own.matrix);
            }
            if (own.pose !== undefined) {
                const [from, to, mix] =
                    typeof own.pose === "number"
                        ? [own.pose, own.pose, 0]
                        : own.pose;
                for (const row of [from, to])
                    if (
                        !Number.isInteger(row) ||
                        row < 0 ||
                        row >= poses.capacity
                    )
                        throw new RangeError(`There is no pose ${row}`);
                records[at] = from;
                records[at + 1] = to;
                records[at + 2] = Math.min(1, Math.max(0, mix));
            }
            if (own.seed !== undefined) faces[index * 2] = own.seed;
            if (own.talk !== undefined)
                faces[index * 2 + 1] = Math.min(1, Math.max(0, own.talk));
        },
        /** Take a figure out of what is drawn, until it is cast again. */
        clear(index: number) {
            if (!Number.isInteger(index) || index < 0 || index >= capacity)
                throw new RangeError(`The cast has no figure ${index}`);
            playing[index] = -1;
        },
        /** Each figure's pose as it is drawn from: a row, three cells a bone. */
        posed: posedAs,
        /**
         * Show what has been set, at a time in seconds (what the figures
         * blink by). With `view`, the figures in that view are drawn,
         * nearest first, each as fine as its size there can show;
         * without, every figure, whole.
         */
        update(time: number, view?: CrowdView) {
            seconds.value = time;
            choose(view);
            pose();
            pack();
        },
        dispose() {
            object.removeFromParent();
            for (const tier of tiers.values()) {
                for (const mesh of Object.values(tier.meshes)) {
                    mesh.geometry.dispose();
                    mesh.dispose();
                }
                for (const worn of tier.hair.values()) {
                    worn.mesh.geometry.dispose();
                    worn.mesh.dispose();
                }
            }
            for (const hair of hairs.values())
                for (const geometry of hair.made.values()) geometry.dispose();
            materials.dispose();
            for (const key of KEYS) vertices[key].dispose();
            frames.dispose();
            posedAs.dispose();
        },
    };
}

/** A cast of the characters made from one figure. */
export type FigureCast = ReturnType<typeof createFigureCast>;
