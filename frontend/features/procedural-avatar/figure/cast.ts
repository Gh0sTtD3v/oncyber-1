import * as THREE from "three/webgpu";
import {
    attribute,
    dot,
    float as f32,
    // As i32: the browser build leaves a bare `int` unbound.
    int as i32,
    ivec2,
    ivec4,
    max,
    normalLocal,
    positionLocal,
    positionView,
    positionWorld,
    step,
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
    FRAME_AXES,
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
 * and one more for each head of hair and each outfit worn at that size,
 * however many characters stand in it and however unlike they are.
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
 * whose hair came out the same: the same cut grown on the same head. An
 * outfit is a mesh of its own too, one for all who wear it; the skin it
 * covers is left out of its wearers' bodies, which are then drawn apart
 * from the bare ones, a draw for each outfit worn.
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
    /**
     * Its mesh for a level of detail (see levels.ts): 0 is whole. While a
     * level is still being made, the nearest there is may stand in for
     * it; a cast takes the level's own when it has come.
     */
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

/**
 * Clothes a cast can put on its figures: one mesh, on the figure's bones,
 * for everyone who wears it.
 */
export interface CastOutfit {
    /** The same for the same outfit, and for no other. */
    key: string;
    /**
     * Its mesh as it is worn whole: where each vertex rests on the
     * resting figure, and which of the figure's bones carry it
     * (`skinIndex`, `skinWeight`).
     */
    geometry: THREE.BufferGeometry;
    /**
     * What it is drawn with. The cast adds its wearers' poses to it, so
     * an outfit is made for one cast.
     */
    material: THREE.NodeMaterial;
    /** The body's triangles it covers, as [first, count] runs. */
    hides: readonly number[];
    /**
     * The body's vertices to draw in under it, so that a bending wrist or
     * neck does not come through a cuff or collar: pairs, the vertex and
     * how far in along the way it faces, in tenths of a millimetre.
     */
    shrink?: readonly number[];
    /**
     * Its triangles at a level of detail, over the same vertices: the
     * same list each time it is asked for, or nothing while that level
     * has not been made (it is then drawn whole).
     */
    level?(level: number): THREE.BufferAttribute | null | undefined;
    /**
     * Its colours as paint on the body it covers, for wearers drawn
     * small (see `FigureCastOptions.paintUnder`): for each of the
     * figure's body vertices, in the figure's own order, four numbers 0
     * to 255, as `paintOf` gives them (clothPaint.ts). Asked for when a
     * wearer is first drawn that small, and again each frame until it
     * gives some: nothing means not yet, and its mesh is drawn meanwhile.
     * Left out, it is drawn as its mesh at every size.
     */
    paint?(): Uint8Array | null | undefined;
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

/** The bone of a figure's skeleton whose name ends so, or -1. */
const boneNamed = (skeleton: THREE.Skeleton, ending: string) =>
    skeleton.bones.findIndex((bone) => bone.name.endsWith(ending));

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
    // What sewn cloth's weave is wrapped round on this character: an
    // arm's height and depth, a leg's distance from the middle, and the
    // trunk's depth, where its bones rest.
    const [arm, thigh, spine] = ["_L_UpperArm", "_L_UpperLeg", "_C_Spine"].map(
        (ending) => boneNamed(skeleton, ending)
    );
    if (arm >= 0 && thigh >= 0 && spine >= 0)
        frames.set(
            [
                joints[arm * 3 + 1],
                joints[arm * 3 + 2],
                Math.abs(joints[thigh * 3]),
                joints[spine * 3 + 2],
            ],
            FRAME_AXES * 4
        );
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

/**
 * Poses a cast draws from: `capacity` rows, each every bone's matrix,
 * sixteen numbers a bone, as `createFigurePoses` keeps them. A cast reads
 * them on the page and never hands them to the card, so they need not be
 * a texture; rows may be added, and `version` changes when any row does.
 */
export interface CastPoses {
    bones: number;
    capacity: number;
    data: Float32Array;
    version: number;
}

/**
 * Sets the stage for compiling what a cast is drawn with: see
 * `rehearse`. It runs `run` with the cast's object, and gives back what
 * `run` gives.
 */
export type CastStage = <T>(run: (object: THREE.Object3D) => T) => T;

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
     * Its pose: a row of the cast's poses; two rows and how far it is
     * from the first to the second, 0 to 1; or up to four rows and how
     * much of each (shares of a whole).
     */
    pose?:
        | number
        | [from: number, to: number, mix: number]
        | { rows: ArrayLike<number>; weights: ArrayLike<number> };
    /** 0 to 1: what sets its blinks apart from the others'. */
    seed?: number;
    /** How open its mouth is, 0 to 1. */
    talk?: number;
    /**
     * For a cast that shows arrivals (`reveal`): the height, in the
     * world, below which it has appeared, and how deep the band is in
     * which it is appearing. Nothing given, it is all there.
     */
    reveal?: [front: number, band: number] | null;
    /** Whether it is drawn at all. It keeps what it has while it is not. */
    shown?: boolean;
}

export interface FigureCastOptions {
    /** The most figures it will hold. */
    capacity: number;
    /** The most shapes at once: as many as figures, if left out. */
    characters?: number;
    /**
     * Poses of the figure the cast is made from: see `createFigurePoses`,
     * or any rows kept the same way.
     */
    poses: FigurePoses | CastPoses;
    /**
     * Whether figures can be shown arriving, built up from the feet (see
     * `CastFigure.reveal`): it costs every pixel a test, so only if so.
     */
    reveal?: boolean;
    /**
     * Have bodies, and hair grown or worn, read their figure's look once
     * a vertex and not once a pixel: the same picture (see
     * `FigureMaterialOptions.looksOnce`). Not unless asked.
     */
    looksOnce?: boolean;
    /**
     * Draw what a figure wears as paint on its body's own surface while
     * the figure is under this many pixels tall, where everything it
     * wears over its skin says how (`CastOutfit.paint`). The cloth's own
     * mesh is then not drawn and no skin is left out, so a dressed
     * figure drawn small is as light as a bare one, and bodies of a size
     * are one draw whatever each wears. It is another look, not a
     * coarser one (paint hangs nowhere: a wide sleeve is as narrow as
     * the arm in it), so not unless asked.
     */
    paintUnder?: number;
}

/** Numbers each figure hands the meshes: itself, its shape, its arrival, its face. */
const INSTANCE_SIZE = 6;
/** The most poses a figure stands between. */
const POSES = 4;
/** Kept for each figure: where it stands, and the poses it stands between. */
const RECORD_SIZE = 16 + POSES;
const MIDDLE = 0.9;
const REACH_SLACK = 1e-3;
const NEAREST = 0.05;
const STEPS_A_DOUBLING = 16;
const STEPS = 20 * STEPS_A_DOUBLING;
/** The most layers a table of vertices may have, on any card. */
const MOST_CHARACTERS = 256;
/** An arrival's front far above anyone: the figure is all there. */
const ARRIVED = 1e5;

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
    const { capacity } = options;
    if (!Number.isInteger(capacity) || capacity < 1)
        throw new RangeError("A cast holds one figure or more");
    const room = options.characters ?? Math.min(capacity, MOST_CHARACTERS);
    if (!Number.isInteger(room) || room < 1 || room > MOST_CHARACTERS)
        throw new RangeError(
            `A cast holds from one to ${MOST_CHARACTERS} characters`
        );
    const { skeleton, bindMatrix } = figure.meshes.body;
    const bones = skeleton.bones.length;
    const given = options.poses;
    const poses: CastPoses =
        "texture" in given
            ? {
                  bones: given.bones,
                  get capacity() {
                      return given.capacity;
                  },
                  get data() {
                      return given.texture.image.data as Float32Array;
                  },
                  get version() {
                      return given.texture.version;
                  },
              }
            : given;
    if (poses.bones !== bones)
        throw new Error("These poses are of another figure");
    const arriving = !!options.reveal;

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
            const held = from as THREE.InterleavedBufferAttribute;
            const [raw, stride, offset] = held.isInterleavedBufferAttribute
                ? [held.data.array, held.data.stride, held.offset]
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

    // --- The tables. Each shape's vertices: a layer of each mesh's. A
    // layer of all three is a third of a megabyte, so there are only as
    // many as there have been shapes at once, and more as more come.
    let layers = Math.min(room, 4);
    const layered = (key: MeshKey, depth: number) => {
        const table = new THREE.DataArrayTexture(
            new Float32Array(ACROSS * meshOf[key].rows * depth * 4),
            ACROSS,
            meshOf[key].rows,
            depth
        );
        table.name = `figure-cast-${key}`;
        table.format = THREE.RGBAFormat;
        table.type = THREE.FloatType;
        table.minFilter = table.magFilter = THREE.NearestFilter;
        table.generateMipmaps = false;
        table.needsUpdate = true;
        return table;
    };
    const vertices = {
        body: layered("body", layers),
        face: layered("face", layers),
        ink: layered("ink", layers),
    };
    /** What the shaders read each table through: it follows the table. */
    const reads = {
        body: texture(vertices.body) as Node,
        face: texture(vertices.face) as Node,
        ink: texture(vertices.ink) as Node,
    };
    const layersFor = (layer: number) => {
        if (layer < layers) return;
        let next = layers;
        while (next <= layer) next *= 2;
        next = Math.min(room, next);
        for (const key of KEYS) {
            const grown = layered(key, next);
            (grown.image.data as Float32Array).set(
                vertices[key].image.data as Float32Array
            );
            // A table told which layers are new sends the card those
            // alone, the first time too: so tell it of all it took over.
            for (let at = 0; at < layers; at++) grown.addLayerUpdate(at);
            vertices[key].dispose();
            vertices[key] = grown;
            reads[key].value = grown;
        }
        layers = next;
    };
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
    /**
     * Each figure's pose, its several made one: a row, three cells a
     * bone. All of it goes to the card whenever a pose changes, so it has
     * rows only as far as figures have been set, and grows as they are.
     */
    let posedAs = table2(
        "figure-cast-posed",
        bones * 3,
        Math.min(capacity, 16)
    );

    // --- What the shaders read. A figure says which it is and which
    // shape; a vertex says which vertex.
    const instance = attribute("figureInstance", "vec4");
    const faceOf = attribute("figureFace", "vec2");
    const seconds = uniform(0);
    const self = i32(instance.x.add(0.5));
    const who = i32(instance.y.add(0.5));
    /** A cell of this vertex's, of this figure's character. */
    const kept = (key: MeshKey, cell: number): Node => {
        const at = i32(vertexIndex).mul(CHARACTER_CELLS[key]).add(cell);
        // (The installed types do not know a layered table's layer.)
        const read = reads[key]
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
    const looksOnce = !!options.looksOnce;
    // --- Paint: what figures drawn small wear, on their bodies' own
    // surface. A layer of the table for each set of things worn so; the
    // first is no paint at all, which every other body reads.
    const paintUnder = options.paintUnder > 0 ? options.paintUnder : 0;
    const paintRows = Math.ceil(meshOf.body.count / ACROSS);
    const painted = (depth: number) => {
        const table = new THREE.DataArrayTexture(
            new Uint8Array(ACROSS * paintRows * depth * 4),
            ACROSS,
            paintRows,
            depth
        );
        table.name = "figure-cast-paint";
        table.format = THREE.RGBAFormat;
        table.type = THREE.UnsignedByteType;
        // Colours as a picture keeps them: the card turns them to light.
        table.colorSpace = THREE.SRGBColorSpace;
        table.minFilter = table.magFilter = THREE.NearestFilter;
        table.generateMipmaps = false;
        table.needsUpdate = true;
        return table;
    };
    let paints = paintUnder ? painted(2) : null;
    const paintRead = paints ? (texture(paints) as Node) : null;
    /** Which layer of paint a body is drawn with: its own, by instance. */
    const paintOn = attribute("figurePaint", "float");
    const paint = paintRead
        ? (() => {
              const at = i32(vertexIndex);
              const cell: Node = paintRead
                  .load(
                      ivec2(at.bitAnd(ACROSS - 1), at.shiftRight(ACROSS_BITS))
                  )
                  .depth(i32(paintOn.add(0.5)));
              cell.updateMatrix = false;
              cell.updateType = "none";
              return {
                  cloth: varying(cell.xyz) as Node,
                  covered: varying(cell.w) as Node,
              };
          })()
        : undefined;
    const materials = createFigureMaterials(figure.style, figure.frames, {
        looks,
        row: self,
        looksOnce,
        paint,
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
    const roomFor = (index: number) => {
        let rows = posedAs.image.height;
        if (index < rows) return;
        while (rows <= index) rows *= 2;
        const next = table2(
            "figure-cast-posed",
            bones * 3,
            Math.min(capacity, rows)
        );
        (next.image.data as Float32Array).set(
            posedAs.image.data as Float32Array
        );
        posedAs.dispose();
        posedAs = next;
        own.value = next;
    };
    const triple = vec3 as unknown as (...parts: Node[]) => Node;
    /** Which bones carry a vertex, as whole numbers, and how much each. */
    interface Carried {
        bones: Node;
        shares: Node;
    }
    /** As the mesh says itself, vertex by vertex. */
    const said: Carried = {
        bones: attribute("skinIndex", "uvec4"),
        shares: attribute("skinWeight", "vec4"),
    };
    const rowsOf = (used: number, by: Carried): Node[] => {
        const cell = (index: Node, k: number): Node =>
            tableCell(own, i32(index).mul(3).add(k), self);
        const rows = [0, 1, 2].map((k) =>
            cell(by.bones.x, k).mul(by.shares.x).toVar()
        );
        for (const slot of (["y", "z", "w"] as const).slice(0, used - 1))
            rows.forEach((row, k) =>
                row.addAssign(cell(by.bones[slot], k).mul(by.shares[slot]))
            );
        return rows;
    };
    const posing = (
        material: THREE.NodeMaterial,
        used: number,
        normals: boolean,
        /** Where a vertex's bones are read, if not from the mesh. */
        kept?: THREE.DataTexture
    ) =>
        beforePosition(
            material,
            `figure-cast-${kept ? "kept-" : ""}${used}`,
            () => {
                let by = said;
                if (kept) {
                    // Two cells a vertex: its bones, and how much each.
                    const at = i32(vertexIndex).mul(2);
                    const cell = (k: number): Node => {
                        const read: Node = texture(kept).load(
                            ivec2(
                                at.add(k).bitAnd(ACROSS - 1),
                                at.add(k).shiftRight(ACROSS_BITS)
                            )
                        );
                        read.updateMatrix = false;
                        read.updateType = "none";
                        return read;
                    };
                    by = {
                        bones: ivec4(cell(0).add(0.5)).toVar(),
                        shares: cell(1).toVar(),
                    };
                }
                const rows = rowsOf(used, by);
                const from = vec4(positionLocal, 1);
                positionLocal.assign(
                    triple(...rows.map((row) => dot(row, from)))
                );
                if (normals)
                    normalLocal.assign(
                        triple(...rows.map((row) => dot(row.xyz, normalLocal)))
                    );
            }
        );
    /**
     * An arrival: a figure is built up from its feet, in small cubes at
     * the front. What is above the front is not drawn (as the lobby draws
     * its own crowd's arrivals: see lobby/webgpu/avatarCrowd.ts).
     */
    const arrives = (material: THREE.NodeMaterial) => {
        if (!arriving) return;
        const cell = positionView
            .negate()
            .mod(0.016)
            .sub(0.008)
            .abs()
            .div(0.008);
        const threshold = max(max(cell.x, cell.y), cell.z);
        const hidden = step(
            instance.z.sub(instance.w.mul(threshold)),
            positionWorld.y
        );
        material.opacityNode = f32(1)
            .sub(hidden)
            .mul(material.opacityNode || f32(material.opacity));
        material.alphaTest = Math.max(material.alphaTest, 0.001);
    };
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
        arrives(material);
    }
    // Hair is carried by the head alone.
    posing(materials.hair, 1, true);
    arrives(materials.hair);

    // --- The shapes and the characters.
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
    const headBone = Math.max(0, boneNamed(skeleton, "_C_Head"));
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
    /** A character: a shape, the hair on it and what it wears. */
    interface Cast {
        character: FigureCharacter;
        shape: number;
        outfit: string;
        /** What else it wears: each a key. */
        also: string[];
        /** What it wears over its skin, together: a key of `unders`. */
        under: string;
        /** What it is known by: see `fullKey`. */
        full: string;
        /**
         * What it wears as paint when drawn small: the keys of all that
         * covers its skin, joined, if each of them can be painted and
         * the cast paints at all; otherwise nothing.
         */
        paint: string;
        uses: number;
    }
    const cast: (Cast | null)[] = [];
    const numbered = new Map<string, number>();
    const fullKey = (
        character: FigureCharacter,
        outfit: CastOutfit | undefined,
        also: readonly CastOutfit[]
    ) =>
        [
            character.key,
            character.hair?.key ?? "",
            outfit?.key ?? "",
            ...also.map((worn) => worn.key),
        ].join("/");

    // How far each bone carries anything, over every character, head of
    // hair and outfit there has been (see crowd.ts): the most any does,
    // so a ball round the figure's own bones holds whichever stands
    // there. A bone that rests elsewhere than the figure's own is found,
    // in a pose, no further from where the figure's own would be than
    // the bones above it were moved along the way: that much is added.
    const carries = new Float32Array(bones).fill(-1);
    const astray = new Float32Array(bones);
    const reach = new Float32Array(bones).fill(-1);
    let reaches = 0;
    const widen = (far: Float32Array | null, slack: Float32Array | null) => {
        let changed = false;
        for (let b = 0; b < bones; b++) {
            if (far && far[b] > carries[b]) {
                carries[b] = far[b];
                changed = true;
            }
            if (slack && slack[b] > astray[b]) {
                astray[b] = slack[b];
                changed = true;
            }
        }
        if (!changed) return;
        for (let b = 0; b < bones; b++)
            reach[b] = carries[b] < 0 ? -1 : carries[b] + astray[b];
        reaches++;
    };
    const atRest = Array.from({ length: bones }, (_, b) =>
        new THREE.Vector3().fromArray(jointsOwn, b * 3).applyMatrix4(unbound)
    );
    /** How far each bone carries the vertices of a mesh bound to them. */
    const carried = (
        rests: THREE.Vector3[],
        count: number,
        place: (v: number, into: THREE.Vector3) => void,
        bone: (v: number, k: number) => number,
        share: (v: number, k: number) => number,
        travel: (v: number) => number = () => 0,
        into = new Float32Array(bones).fill(-1)
    ) => {
        const vertex = new THREE.Vector3();
        for (let v = 0; v < count; v++) {
            place(v, vertex);
            const moves = travel(v);
            for (let k = 0; k < 4; k++) {
                if (!(share(v, k) > 0)) continue;
                const b = bone(v, k);
                into[b] = Math.max(
                    into[b],
                    vertex.distanceTo(rests[b]) + moves
                );
            }
        }
        return into;
    };
    const reachOf = (
        character: FigureCharacter,
        moved: Float32Array | null
    ) => {
        const far = new Float32Array(bones).fill(-1);
        const joint = new THREE.Vector3();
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
            // A face's vertices also travel to blink and to talk.
            const [blink, talk] =
                key === "face" ? [12, 16] : key === "ink" ? [4, 8] : [-1, -1];
            carried(
                rests,
                meshOf[key].count,
                (v, into) => into.fromArray(data, v * per),
                (v, k) => skinIndex.getComponent(v, k),
                (v, k) => skinWeight.getComponent(v, k),
                blink < 0
                    ? undefined
                    : (v) =>
                          Math.hypot(
                              data[v * per + blink],
                              data[v * per + blink + 1],
                              data[v * per + blink + 2]
                          ) +
                          Math.hypot(
                              data[v * per + talk],
                              data[v * per + talk + 1],
                              data[v * per + talk + 2]
                          ),
                far
            );
        }
        const slack = new Float32Array(bones);
        if (moved)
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
        return { far, rests, slack };
    };

    // A ball that holds a figure in each pose (see crowd.ts): worked out
    // when asked for, and again when the poses or a bone's reach change.
    let balls = new Float32Array(0);
    let ballPoses = new Int32Array(0);
    let ballReaches = new Int32Array(0);
    const joints = new Float32Array(bones * 4);
    const posingBone = new THREE.Matrix4();
    const joint = new THREE.Vector3();
    const ballOf = (row: number) => {
        if (row >= ballPoses.length) {
            // More poses than there were: room for them all.
            const rows = Math.max(poses.capacity, row + 1);
            const grown = new Float32Array(rows * 4);
            grown.set(balls);
            balls = grown;
            const [was, were] = [ballPoses, ballReaches];
            ballPoses = new Int32Array(rows).fill(-1);
            ballPoses.set(was);
            ballReaches = new Int32Array(rows).fill(-1);
            ballReaches.set(were);
        }
        const at = row * 4;
        if (ballPoses[row] === poses.version && ballReaches[row] === reaches)
            return at;
        ballPoses[row] = poses.version;
        ballReaches[row] = reaches;
        const all = poses.data;
        const low = [Infinity, Infinity, Infinity];
        const high = [-Infinity, -Infinity, -Infinity];
        for (let b = 0; b < bones; b++) {
            if (reach[b] < 0) continue;
            posingBone.fromArray(all, (row * bones + b) * 16);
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
        /** Where the head it was grown on rests. */
        rest: THREE.Vector3;
    }
    const hairs = new Map<string, Hair>();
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
            const far = new Float32Array(bones).fill(-1);
            for (let v = 0; v < count; v++)
                far[headBone] = Math.max(
                    far[headBone],
                    vertex.fromArray(data.position, v * 3).distanceTo(hair.rest)
                );
            widen(far, null);
        }
        return geometry;
    };

    // --- Outfits: a mesh for each, at each level it is worn at, and the
    // body's triangles without what it covers.
    interface Worn {
        outfit: CastOutfit;
        uses: number;
        /** Which of the body's own triangles it covers. */
        hidden: Uint8Array;
        /** What its meshes are drawn from: all but which bones carry it. */
        attributes: Record<
            string,
            THREE.BufferAttribute | THREE.InterleavedBufferAttribute
        >;
        /** Which bones carry each of its vertices: see `dress`. */
        carriers: THREE.DataTexture;
    }
    const outfits = new Map<string, Worn>();
    /**
     * What is worn together over the skin (an outfit, and shoes beside
     * it, say), by the keys of each: which of the body's own triangles
     * they cover between them, and the body's triangles at each level
     * without those.
     */
    interface Under {
        hidden: Uint8Array;
        lists: Map<number, THREE.BufferAttribute>;
        uses: number;
    }
    const unders = new Map<string, Under>();
    /** The outfits' materials posed here, each with its table of bones. */
    const posedHere = new WeakMap<THREE.Material, THREE.DataTexture>();
    const dress = (outfit: CastOutfit) => {
        let worn = outfits.get(outfit.key);
        if (worn) return worn;
        const { geometry, material } = outfit;
        const place = geometry.getAttribute("position");
        const carriers = geometry.getAttribute("skinIndex");
        const shares = geometry.getAttribute("skinWeight");
        if (!place || !carriers || !shares || !geometry.index)
            throw new Error("An outfit needs vertices, bones and triangles");
        // Which bones carry each vertex is kept in a table and read by
        // the vertex's number, not handed over with the vertex: cloth
        // says a good deal about each vertex already, and the engine
        // builds a mesh's shader afresh for every mesh that says more
        // than seven things (see crowd.ts).
        // Its material is posed here once, however often it is worn.
        let kept = posedHere.get(material);
        if (!kept) {
            const rows = Math.ceil((place.count * 2) / ACROSS);
            kept = table2(`figure-cast-worn-${outfit.key}`, ACROSS, rows);
            const cells = kept.image.data as Float32Array;
            for (let v = 0; v < place.count; v++)
                for (let k = 0; k < 4; k++) {
                    cells[v * 8 + k] = carriers.getComponent(v, k);
                    cells[v * 8 + 4 + k] = shares.getComponent(v, k);
                }
            posedHere.set(material, kept);
            posing(
                material,
                bonesUsed(geometry),
                geometry.hasAttribute("normal"),
                kept
            );
            arrives(material);
        }
        const attributes = Object.fromEntries(
            Object.entries(geometry.attributes).filter(
                ([name]) => name !== "skinIndex" && name !== "skinWeight"
            )
        );
        // Which of the body's triangles it covers.
        const triangles = meshOf.body.index(0).count / 3;
        const hidden = new Uint8Array(triangles);
        for (let i = 0; i < outfit.hides.length; i += 2)
            hidden.fill(
                1,
                outfit.hides[i],
                Math.min(triangles, outfit.hides[i] + outfit.hides[i + 1])
            );
        worn = {
            outfit,
            uses: 0,
            hidden,
            attributes,
            carriers: kept,
        };
        outfits.set(outfit.key, worn);
        // How far each bone carries its cloth.
        widen(
            carried(
                atRest,
                place.count,
                (v, into) => into.fromBufferAttribute(place, v),
                (v, k) => carriers.getComponent(v, k),
                (v, k) => shares.getComponent(v, k)
            ),
            null
        );
        return worn;
    };
    /**
     * The body's triangles under what is worn at a level: the level's own
     * without those made from triangles that are covered. So what shows
     * of the skin at any size is what shows of it whole, as coarse as
     * that size is drawn.
     */
    const bodyUnder = (under: Under, level: number) => {
        let list = under.lists.get(level);
        if (!list) {
            const all = meshOf.body.index(level).array;
            const from = figure.levels.origins("body", level);
            const kept: number[] = [];
            for (let t = 0; t < from.length; t++)
                if (!under.hidden[from[t]])
                    kept.push(all[t * 3], all[t * 3 + 1], all[t * 3 + 2]);
            list = new THREE.BufferAttribute(Uint16Array.from(kept), 1);
            under.lists.set(level, list);
        }
        return list;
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
    /** A mesh of the cast: its geometry over shared vertices, and who it draws. */
    const drawing = (
        attributes: Record<
            string,
            THREE.BufferAttribute | THREE.InterleavedBufferAttribute
        >,
        index: THREE.BufferAttribute,
        filled: Filled,
        face: boolean
    ) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(index);
        for (const [name, data] of Object.entries(attributes))
            geometry.setAttribute(name, data);
        geometry.setAttribute("figureInstance", filled.own);
        // Only a face blinks and talks.
        if (face) geometry.setAttribute("figureFace", filled.ownFace);
        return geometry;
    };
    /** A body's geometry: where the cast paints, with each figure's paint. */
    const bodyDrawing = (list: THREE.BufferAttribute, filled: Filled) => {
        const geometry = drawing(meshOf.body.attributes, list, filled, false);
        // Kept where a face keeps how it blinks: a body has no use for that.
        if (paintUnder)
            geometry.setAttribute(
                "figurePaint",
                new THREE.InterleavedBufferAttribute(filled.instances, 1, 4)
            );
        return geometry;
    };
    const meshFor = (
        geometry: THREE.BufferGeometry,
        material: THREE.Material,
        filled: Filled,
        name: string,
        level: number
    ) => {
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
    interface Drawn {
        filled: Filled;
        mesh: THREE.InstancedMesh;
        triangles: number;
        /** The list of triangles it is drawn from now. */
        list: THREE.BufferAttribute;
    }
    const named = (what: string, level: number) =>
        `figure-cast-${what}${level ? `-${level}` : ""}`;
    const tierAt = (level: number) => {
        // Every figure of the tier: its face and its ink.
        const filled = instancesFor();
        const make = (key: "face" | "ink") =>
            meshFor(
                drawing(
                    meshOf[key].attributes,
                    meshOf[key].index(level),
                    filled,
                    true
                ),
                materials[key],
                filled,
                named(key, level),
                level
            );
        const meshes = { face: make("face"), ink: make("ink") };
        // Drawn after the faces it lies on, whatever their size.
        meshes.ink.renderOrder = 1;
        return {
            level,
            filled,
            meshes,
            triangles:
                (meshOf.face.index(level).count +
                    meshOf.ink.index(level).count) /
                3,
            /** Bodies: the bare ones (""), and those under each outfit. */
            bodies: new Map<string, Drawn>(),
            /** The heads of hair worn at this level, each a mesh. */
            hair: new Map<string, Drawn & { source: THREE.BufferGeometry }>(),
            /** The outfits worn at this level, each a mesh. */
            worn: new Map<string, Drawn>(),
        };
    };
    type Tier = ReturnType<typeof tierAt>;
    const tiers = new Map<number, Tier>();
    const tierOf = (level: number) => {
        let tier = tiers.get(level);
        if (!tier) {
            tier = tierAt(level);
            tiers.set(level, tier);
        }
        return tier;
    };
    const bodyAt = (tier: Tier, outfit: string) => {
        let body = tier.bodies.get(outfit);
        if (!body) {
            const list = outfit
                ? bodyUnder(unders.get(outfit), tier.level)
                : meshOf.body.index(tier.level);
            const filled = instancesFor();
            body = {
                filled,
                mesh: meshFor(
                    bodyDrawing(list, filled),
                    materials.body,
                    filled,
                    named(outfit ? `body-${outfit}` : "body", tier.level),
                    tier.level
                ),
                triangles: list.count / 3,
                list,
            };
            tier.bodies.set(outfit, body);
        }
        return body;
    };
    const hairAt = (tier: Tier, key: string) => {
        let worn = tier.hair.get(key);
        if (!worn) {
            const source = hairGeometry(hairs.get(key), tier.level);
            const filled = instancesFor();
            worn = {
                filled,
                mesh: meshFor(
                    drawing(source.attributes, source.index, filled, false),
                    materials.hair,
                    filled,
                    named(`hair-${key}`, tier.level),
                    tier.level
                ),
                triangles: source.index.count / 3,
                list: source.index,
                source,
            };
            tier.hair.set(key, worn);
        }
        return worn;
    };
    const outfitAt = (tier: Tier, key: string) => {
        let worn = tier.worn.get(key);
        if (!worn) {
            const { outfit, attributes } = outfits.get(key);
            const list = outfit.level?.(tier.level) || outfit.geometry.index;
            const filled = instancesFor();
            worn = {
                filled,
                mesh: meshFor(
                    drawing(attributes, list, filled, false),
                    outfit.material,
                    filled,
                    named(`worn-${key}`, tier.level),
                    tier.level
                ),
                triangles: list.count / 3,
                list,
            };
            tier.worn.set(key, worn);
        }
        return worn;
    };
    /**
     * Hair and clothes may be drawn from a nearby level's mesh, or whole,
     * while their own is being made (see maker.ts): when their own has
     * come, they take it.
     */
    const renew = (tier: Tier) => {
        for (const [key, worn] of tier.hair) {
            const hair = hairs.get(key);
            if (!worn.filled.count || !hair) continue;
            const source = hairGeometry(hair, tier.level);
            if (source === worn.source) continue;
            worn.mesh.geometry.dispose();
            worn.mesh.geometry = drawing(
                source.attributes,
                source.index,
                worn.filled,
                false
            );
            worn.triangles = source.index.count / 3;
            worn.list = source.index;
            worn.source = source;
        }
        for (const [key, worn] of tier.worn) {
            const outfit = outfits.get(key)?.outfit;
            if (!worn.filled.count || !outfit) continue;
            const list = outfit.level?.(tier.level) || outfit.geometry.index;
            if (list === worn.list) continue;
            worn.mesh.geometry.setIndex(list);
            worn.triangles = list.count / 3;
            worn.list = list;
        }
    };
    tierOf(0);
    bodyAt(tiers.get(0), "");

    // --- Compiling ahead. The first time anything is drawn the card must
    // have compiled what it is drawn with, and drawing waits on that.
    // Asked to beforehand, the engine has it done in the background.
    /** What has been made ready, or is being: by what it is drawn with. */
    const rehearsed = new Map<string, Promise<void>>();
    /** What is to be made ready by the next compiling, when it begins. */
    const waiting = new Set<string>();
    let coming: Promise<void> | null = null;
    /** The mesh that stands for what is drawn so, whole; none if it has gone. */
    const standsFor = (key: string): THREE.InstancedMesh | undefined => {
        const tier = tierOf(0);
        // Bare or under clothes, a body is drawn alike.
        if (key === "body") return bodyAt(tier, "").mesh;
        if (key === "face" || key === "ink") return tier.meshes[key];
        // So is every head of hair grown on a character.
        if (key === "hair") {
            const [any] = hairs.keys();
            return any === undefined ? undefined : hairAt(tier, any).mesh;
        }
        const worn = key.slice("worn-".length);
        return outfits.has(worn) ? outfitAt(tier, worn).mesh : undefined;
    };
    /**
     * Set the stage for a compiling: while `run` runs, nothing of the
     * cast shows but the meshes that stand for what is waiting, each
     * with no figure in it.
     */
    const stage: CastStage = (run) => {
        const all = object.children as THREE.InstancedMesh[];
        const asked = new Set(
            [...waiting].map(standsFor).filter((mesh) => mesh !== undefined)
        );
        // Whatever is asked for from now on is the next compiling's.
        waiting.clear();
        coming = null;
        for (const mesh of all) mesh.visible = asked.has(mesh);
        try {
            return run(object);
        } finally {
            // As `update` leaves them: showing where anyone is.
            for (const mesh of all) mesh.visible = mesh.count > 0;
        }
    };

    // --- The figures.
    const records = new Float32Array(capacity * RECORD_SIZE);
    const identity = new THREE.Matrix4();
    /**
     * How much of each of its poses a figure has. Kept whole (a share
     * rounded on the way in would show, a level of colour here and
     * there, against a crowd that mixes the same two poses).
     */
    const shares = new Float64Array(capacity * POSES);
    for (let i = 0; i < capacity; i++) {
        identity.toArray(records, i * RECORD_SIZE);
        shares[i * POSES] = 1;
    }
    /** Which character each figure is, its face and its arrival. */
    const playing = new Int16Array(capacity).fill(-1);
    const faces = new Float32Array(capacity * 2);
    const fronts = new Float32Array(capacity * 2);
    for (let i = 0; i < capacity; i++) fronts[i * 2] = ARRIVED;
    const chosen = new Uint8Array(capacity);
    /** Whether each figure is drawn small enough for its clothes to be paint. */
    const small = new Uint8Array(capacity);
    const showing = new Uint8Array(capacity).fill(1);
    let count = 0;
    const drawn = { figures: 0, triangles: 0, draws: 0 };
    const order = new Uint32Array(capacity);
    let shown = 0;
    const found = new Uint32Array(capacity);
    const stepOf = new Uint16Array(capacity);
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
    /** Each of a figure's poses' balls, where the figure stands. */
    const round = new Float64Array(POSES * 4);
    /**
     * Whether any of figure `i` can be within the view's sides. A figure
     * between poses lies between them, so it is out only where all of
     * them are, beyond the same side.
     */
    const inView = (i: number) => {
        const m = i * RECORD_SIZE;
        const grown = grownBy[i];
        let between = 0;
        for (let k = 0; k < POSES; k++) {
            if (!(shares[i * POSES + k] > 0)) continue;
            const ball = ballOf(records[m + 16 + k]);
            const x = balls[ball];
            const y = balls[ball + 1];
            const z = balls[ball + 2];
            const at = between++ * 4;
            round[at] =
                records[m] * x + records[m + 4] * y + records[m + 8] * z;
            round[at + 1] =
                records[m + 1] * x + records[m + 5] * y + records[m + 9] * z;
            round[at + 2] =
                records[m + 2] * x + records[m + 6] * y + records[m + 10] * z;
            round[at + 3] = balls[ball + 3] * grown + REACH_SLACK;
        }
        const ox = records[m + 12];
        const oy = records[m + 13];
        const oz = records[m + 14];
        for (let k = 0; k < 24; k += 4) {
            const nx = sides[k];
            const ny = sides[k + 1];
            const nz = sides[k + 2];
            const out = nx * ox + ny * oy + nz * oz + sides[k + 3];
            let beyond = true;
            for (let at = 0; at < between * 4 && beyond; at += 4)
                beyond =
                    out +
                        nx * round[at] +
                        ny * round[at + 1] +
                        nz * round[at + 2] <
                    -round[at + 3];
            if (beyond) return false;
        }
        return true;
    };
    const choose = (view: CrowdView | undefined) => {
        const pixels = view ? view.pixels ?? DETAIL_PIXELS : 0;
        shown = 0;
        if (!view) {
            for (let i = 0; i < count; i++)
                if (playing[i] >= 0 && showing[i]) {
                    chosen[i] = 0;
                    small[i] = 0;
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
            if (playing[i] < 0 || !showing[i]) continue;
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
            stepOf[shown] = Math.min(
                STEPS - 1,
                Math.log2(distance / NEAREST) * STEPS_A_DOUBLING
            );
            const pixel = pixelSize(camera, distance, view.height);
            chosen[i] = pixels > 0 ? levelFor((pixels * pixel) / scale) : 0;
            // How tall it stands on screen: twice its middle's height.
            small[i] =
                paintUnder && (2 * MIDDLE * scale) / pixel < paintUnder ? 1 : 0;
            found[shown++] = i;
        }
        if (view.sort === false) {
            order.set(found.subarray(0, shown));
            return;
        }
        starts.fill(0);
        for (let n = 0; n < shown; n++) starts[stepOf[n] + 1]++;
        for (let at = 1; at < STEPS; at++) starts[at] += starts[at - 1];
        for (let n = 0; n < shown; n++) order[starts[stepOf[n]]++] = found[n];
    };
    /**
     * Put figure `i` among those a mesh draws. A body's, where the cast
     * paints, says which layer of paint it is drawn with (`layer`), in
     * the place a face keeps what it blinks by.
     */
    const fill = (filled: Filled, i: number, layer?: number) => {
        const from = i * RECORD_SIZE;
        const at = filled.count++;
        for (let k = 0; k < 16; k++)
            filled.matrices.array[at * 16 + k] = records[from + k];
        const own = filled.instances.array;
        own[at * INSTANCE_SIZE] = i;
        own[at * INSTANCE_SIZE + 1] = cast[playing[i]].shape;
        own[at * INSTANCE_SIZE + 2] = fronts[i * 2];
        own[at * INSTANCE_SIZE + 3] = fronts[i * 2 + 1];
        own[at * INSTANCE_SIZE + 4] = layer ?? faces[i * 2];
        own[at * INSTANCE_SIZE + 5] = faces[i * 2 + 1];
    };
    /** The layers of paint there are, by what is worn so; and those free. */
    const paintLayers = new Map<string, number>();
    const paintUses = new Map<string, number>();
    const paintFree: number[] = [];
    /**
     * The layer of paint for what is worn together, by its keys joined;
     * 0 while any of it has yet to say how it is painted.
     */
    const paintLayerOf = (key: string): number => {
        const known = paintLayers.get(key);
        if (known !== undefined) return known;
        const cells = meshOf.body.count * 4;
        const parts: Uint8Array[] = [];
        for (const worn of key.split("+")) {
            const made = outfits.get(worn)?.outfit.paint?.();
            if (!made || made.length !== cells) return 0;
            parts.push(made);
        }
        let layer = paintFree.pop();
        if (layer === undefined) layer = paintLayers.size + 1;
        const depth = paints.image.depth;
        if (layer >= depth) {
            // More layers: as the tables of vertices grow.
            const grown = painted(Math.max(layer + 1, depth * 2));
            (grown.image.data as Uint8Array).set(
                paints.image.data as Uint8Array
            );
            for (let at = 0; at < depth; at++) grown.addLayerUpdate(at);
            paints.dispose();
            paints = grown;
            paintRead.value = grown;
        }
        // Each vertex where the cast keeps it; what is worn later in the
        // list lies over what is worn before it.
        const size = ACROSS * paintRows * 4;
        const into = (paints.image.data as Uint8Array).subarray(
            layer * size,
            (layer + 1) * size
        );
        into.fill(0);
        const { to } = meshOf.body;
        for (const made of parts)
            for (let v = 0; v < meshOf.body.count; v++)
                if (made[v * 4 + 3])
                    into.set(made.subarray(v * 4, v * 4 + 4), to[v] * 4);
        paints.addLayerUpdate(layer);
        paints.needsUpdate = true;
        paintLayers.set(key, layer);
        return layer;
    };
    const pack = () => {
        for (const tier of tiers.values()) {
            tier.filled.count = 0;
            for (const body of tier.bodies.values()) body.filled.count = 0;
            for (const worn of tier.hair.values()) worn.filled.count = 0;
            for (const worn of tier.worn.values()) worn.filled.count = 0;
        }
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            const tier = tierOf(chosen[i]);
            const one = cast[playing[i]];
            fill(tier.filled, i);
            // Drawn small, what it wears is paint on a whole body, where
            // its paint has come; otherwise cloth over what skin shows.
            const layer = small[i] && one.paint ? paintLayerOf(one.paint) : 0;
            if (layer) fill(bodyAt(tier, "").filled, i, layer);
            else
                fill(
                    bodyAt(tier, one.under).filled,
                    i,
                    paintUnder ? 0 : undefined
                );
            if (one.character.hair)
                fill(hairAt(tier, one.character.hair.key).filled, i);
            // What is painted on is not drawn as a mesh as well.
            if (one.outfit && !(layer && outfits.get(one.outfit).outfit.paint))
                fill(outfitAt(tier, one.outfit).filled, i);
            for (const key of one.also)
                if (!(layer && outfits.get(key).outfit.paint))
                    fill(outfitAt(tier, key).filled, i);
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
            // Only what was filled goes to the card, not room for all.
            filled.matrices.clearUpdateRanges();
            filled.matrices.addUpdateRange(0, filled.count * 16);
            filled.matrices.needsUpdate = true;
            filled.instances.clearUpdateRanges();
            filled.instances.addUpdateRange(0, filled.count * INSTANCE_SIZE);
            filled.instances.needsUpdate = true;
            drawn.triangles += filled.count * triangles;
            drawn.draws += meshes.length;
        };
        for (const tier of tiers.values()) {
            renew(tier);
            show(Object.values(tier.meshes), tier.filled, tier.triangles);
            for (const each of [tier.bodies, tier.hair, tier.worn])
                for (const one of each.values())
                    show([one.mesh], one.filled, one.triangles);
        }
    };

    /** What each figure's row was last made from. */
    const MADE = POSES * 2 + 2;
    const madeFrom = new Float64Array(capacity * MADE).fill(-1);
    /** Counts each change of who a character number is. */
    let castings = 0;
    const castAt = new Int32Array(capacity).fill(-1);
    /** How far each bone of the figure being posed has come to be moved. */
    const carriedTo = new Float32Array(bones * 3);
    /** The poses the figure being posed has any of, and how much. */
    const fromRow = new Float64Array(POSES);
    const byShare = new Float64Array(POSES);
    /** Make one pose of each drawn figure's several, in its row. */
    const pose = () => {
        const all = poses.data;
        const out = posedAs.image.data as Float32Array;
        const version = poses.version;
        const cells = bones * 16;
        let changed = false;
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            const own = i * RECORD_SIZE + 16;
            const share = i * POSES;
            const made = i * MADE;
            let same =
                madeFrom[made + POSES * 2] === version &&
                madeFrom[made + POSES * 2 + 1] === castAt[i];
            for (let k = 0; k < POSES && same; k++)
                same =
                    madeFrom[made + k] === records[own + k] &&
                    madeFrom[made + POSES + k] === shares[share + k];
            if (same) continue;
            for (let k = 0; k < POSES; k++) {
                madeFrom[made + k] = records[own + k];
                madeFrom[made + POSES + k] = shares[share + k];
            }
            madeFrom[made + POSES * 2] = version;
            madeFrom[made + POSES * 2 + 1] = castAt[i];
            changed = true;
            let between = 0;
            for (let k = 0; k < POSES; k++) {
                if (!(shares[share + k] > 0)) continue;
                fromRow[between] = records[own + k] * cells;
                byShare[between++] = shares[share + k];
            }
            const first = i * bones * 12;
            let at = first;
            const a = fromRow[0];
            const keep = byShare[0];
            // A matrix is kept by its columns; a row of it is every
            // fourth number.
            if (between === 1 && keep === 1)
                for (let bone = 0; bone < cells; bone += 16)
                    for (let row = 0; row < 3; row++) {
                        const p = a + bone + row;
                        out[at] = all[p];
                        out[at + 1] = all[p + 4];
                        out[at + 2] = all[p + 8];
                        out[at + 3] = all[p + 12];
                        at += 4;
                    }
            else if (between === 2) {
                const b = fromRow[1];
                const mix = byShare[1];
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
            } else
                for (let bone = 0; bone < cells; bone += 16)
                    for (let row = 0; row < 3; row++)
                        for (let column = 0; column < 16; column += 4) {
                            let sum = 0;
                            for (let k = 0; k < between; k++)
                                sum +=
                                    all[fromRow[k] + bone + row + column] *
                                    byShare[k];
                            out[at++] = sum;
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
    /** The rows a figure stands between must be poses there are. */
    const posed = (row: number) => {
        if (!Number.isInteger(row) || row < 0 || row >= poses.capacity)
            throw new RangeError(`There is no pose ${row}`);
        return row;
    };

    return {
        /** Add this to the scene. */
        object,
        /** The meshes that draw figures whole; coarser ones join them. */
        meshes: {
            body: tiers.get(0).bodies.get("").mesh,
            ...tiers.get(0).meshes,
        },
        materials,
        /**
         * What it keeps in tables: each shape's vertices (a layer of each
         * mesh's) and measurements (a row), and each figure's look.
         */
        tables: {
            vertices,
            frames,
            looks: lookTable,
            /** What small figures wear, as paint: where the cast paints. */
            get paint() {
                return paints;
            },
        },
        /** Where it keeps each of a mesh's vertices, by the figure's own. */
        placeOf: (key: "body" | "face" | "ink") => meshOf[key].to,
        /**
         * What the material of something worn may read of the figure
         * that wears it: what sewn cloth's weave is wrapped round (see
         * `createClothMaterial`), and its brows' colour.
         */
        wearer: {
            axes: tableCell(texture(frames), FRAME_AXES, who) as Node,
            /** Its brows' colour, as light: what hair worn from a file takes. */
            brows: ((): Node => {
                const read = tableCell(
                    texture(lookTable),
                    LOOK_CELLS.findIndex(([colour]) => colour === "brow"),
                    self
                );
                return (
                    looksOnce
                        ? (varying(read) as Node).setInterpolation(
                              "flat",
                              "either"
                          )
                        : read
                ).xyz;
            })(),
        },
        /** The poses it was given, as they were given. */
        poses: given,
        capacity,
        /** How many shapes it has room for. */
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
         * Take a character in, dressed in an outfit if one is given, and
         * say which number it is here. `also` is what else it wears (hair
         * that is not grown on it but worn from a file; shoes beside an
         * outfit that has none): each one mesh for all who wear it, as an
         * outfit is, and the skin they cover between them is left out.
         * One that is already in (the same shape, hair and
         * clothes, whatever it was made from) keeps its number. Each
         * `add` wants a `remove` when whoever asked no longer needs it.
         */
        add(
            character: FigureCharacter,
            outfit?: CastOutfit | null,
            also: readonly CastOutfit[] = []
        ) {
            const full = fullKey(character, outfit ?? undefined, also);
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
            if (
                character.joints.length !== bones * 3 ||
                character.frames.length !== FRAME_CELLS * 4
            )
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
            // same shape has one. Under clothes that draw its skin in,
            // its shape is another.
            const wears = [outfit, ...also].filter(Boolean);
            const shrinks = wears.filter((worn) => worn.shrink?.length);
            const shapeKey = shrinks.length
                ? `${character.key}~${shrinks
                      .map((worn) => worn.key)
                      .sort()
                      .join("+")}`
                : character.key;
            let layer = shapeOf.get(shapeKey);
            if (layer === undefined) {
                layer = shapes.indexOf(null);
                if (layer < 0)
                    throw new RangeError(
                        `The cast has no room for more than ${room} shapes`
                    );
                layersFor(layer);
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
                    // The skin beside the cloth's edges, in under it.
                    if (key === "body")
                        for (const { shrink } of shrinks)
                            for (let i = 0; i < shrink.length; i += 2) {
                                if (shrink[i] >= vertexCount) continue;
                                const at = to[shrink[i]] * per;
                                const by = shrink[i + 1] / 10000;
                                for (let k = 0; k < 3; k++)
                                    into[at + k] -= into[at + 4 + k] * by;
                            }
                    vertices[key].addLayerUpdate(layer);
                    vertices[key].needsUpdate = true;
                }
                (frames.image.data as Float32Array).set(
                    character.frames,
                    layer * FRAME_CELLS * 4
                );
                frames.needsUpdate = true;
                shapes[layer] = { key: shapeKey, moved, uses: 0 };
                shapeOf.set(shapeKey, layer);
            }
            shapes[layer].uses++;
            const { far, rests, slack } = reachOf(character, moved);
            widen(far, slack);
            if (character.hair) {
                let hair = hairs.get(character.hair.key);
                if (!hair) {
                    hair = {
                        source: character.hair,
                        uses: 0,
                        made: new Map(),
                        rest: rests[headBone].clone(),
                    };
                    hairs.set(character.hair.key, hair);
                }
                hair.uses++;
                hairGeometry(hair, 0);
            }
            for (const worn of wears) dress(worn).uses++;
            // What they cover of the skin between them.
            const covering = wears
                .filter((worn) => worn.hides.length)
                .map((worn) => worn.key)
                .sort();
            const underKey = covering.join("+");
            if (underKey) {
                let under = unders.get(underKey);
                if (!under) {
                    const hidden = new Uint8Array(
                        meshOf.body.index(0).count / 3
                    );
                    for (const key of covering) {
                        const covers = outfits.get(key).hidden;
                        for (let t = 0; t < hidden.length; t++)
                            if (covers[t]) hidden[t] = 1;
                    }
                    under = { hidden, lists: new Map(), uses: 0 };
                    unders.set(underKey, under);
                }
                under.uses++;
            }
            // Painted when drawn small, if all that covers its skin can be.
            const hiding = wears.filter((worn) => worn.hides.length);
            const paintKey =
                paintUnder &&
                hiding.length &&
                hiding.every((worn) => worn.paint)
                    ? wears
                          .filter((worn) => worn.paint)
                          .map((worn) => worn.key)
                          .join("+")
                    : "";
            if (paintKey)
                paintUses.set(paintKey, (paintUses.get(paintKey) ?? 0) + 1);
            let number = cast.indexOf(null);
            if (number < 0) number = cast.length;
            cast[number] = {
                character,
                shape: layer,
                outfit: outfit?.key ?? "",
                also: also.map((worn) => worn.key),
                under: underKey,
                full,
                paint: paintKey,
                uses: 1,
            };
            numbered.set(full, number);
            castings++;
            return number;
        },
        /** Give a character's number back: see `add`. */
        remove(number: number) {
            const held = cast[number];
            if (!held) throw new RangeError(`There is no character ${number}`);
            if (--held.uses > 0) return;
            const gone = (drawn: Drawn | undefined) => {
                if (!drawn) return;
                drawn.mesh.removeFromParent();
                drawn.mesh.geometry.dispose();
            };
            const { hair } = held.character;
            if (hair) {
                const worn = hairs.get(hair.key);
                if (--worn.uses === 0) {
                    for (const tier of tiers.values()) {
                        gone(tier.hair.get(hair.key));
                        tier.hair.delete(hair.key);
                    }
                    for (const geometry of worn.made.values())
                        geometry.dispose();
                    hairs.delete(hair.key);
                    // No hair is left for the card to keep ready.
                    if (!hairs.size) {
                        rehearsed.delete("hair");
                        waiting.delete("hair");
                    }
                }
            }
            for (const key of [held.outfit, ...held.also]) {
                const worn = key && outfits.get(key);
                if (!worn || --worn.uses > 0) continue;
                for (const tier of tiers.values()) {
                    gone(tier.worn.get(key));
                    tier.worn.delete(key);
                }
                // Off the card; it goes back if it is worn again.
                worn.carriers.dispose();
                outfits.delete(key);
                rehearsed.delete(`worn-${key}`);
                waiting.delete(`worn-${key}`);
            }
            if (held.paint) {
                const left = paintUses.get(held.paint) - 1;
                if (left > 0) paintUses.set(held.paint, left);
                else {
                    paintUses.delete(held.paint);
                    // Its layer is the next set's to take.
                    const freed = paintLayers.get(held.paint);
                    if (freed !== undefined) paintFree.push(freed);
                    paintLayers.delete(held.paint);
                }
            }
            const under = held.under && unders.get(held.under);
            if (under && --under.uses === 0) {
                for (const tier of tiers.values()) {
                    gone(tier.bodies.get(held.under));
                    tier.bodies.delete(held.under);
                }
                unders.delete(held.under);
            }
            const shape = shapes[held.shape];
            if (--shape.uses === 0) {
                shapeOf.delete(shape.key);
                shapes[held.shape] = null;
            }
            numbered.delete(held.full);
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
            roomFor(index);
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
                const { pose: stood } = own;
                const share = index * POSES;
                if (typeof stood === "number") {
                    posed(stood);
                    records.fill(0, at, at + POSES);
                    shares.fill(0, share, share + POSES);
                    records[at] = stood;
                    shares[share] = 1;
                } else if (Array.isArray(stood)) {
                    posed(stood[0]);
                    posed(stood[1]);
                    // As a crowd keeps how far it is between its two.
                    const mix = Math.fround(Math.min(1, Math.max(0, stood[2])));
                    records.fill(0, at, at + POSES);
                    shares.fill(0, share, share + POSES);
                    records[at] = stood[0];
                    records[at + 1] = stood[1];
                    shares[share] = 1 - mix;
                    shares[share + 1] = mix;
                } else {
                    const { rows, weights: given } = stood as {
                        rows: ArrayLike<number>;
                        weights: ArrayLike<number>;
                    };
                    if (rows.length > POSES || rows.length !== given.length)
                        throw new RangeError(
                            `A figure stands between ${POSES} poses at most`
                        );
                    let whole = 0;
                    for (let k = 0; k < rows.length; k++) {
                        posed(rows[k]);
                        whole += Math.max(0, given[k]) || 0;
                    }
                    if (!(whole > 0))
                        throw new RangeError(
                            "A figure must have some share of a pose"
                        );
                    records.fill(0, at, at + POSES);
                    shares.fill(0, share, share + POSES);
                    for (let k = 0; k < rows.length; k++) {
                        records[at + k] = rows[k];
                        shares[share + k] = Math.max(0, given[k]) || 0;
                    }
                }
            }
            if (own.shown !== undefined) showing[index] = own.shown ? 1 : 0;
            if (own.seed !== undefined) faces[index * 2] = own.seed;
            if (own.talk !== undefined)
                faces[index * 2 + 1] = Math.min(1, Math.max(0, own.talk));
            if (own.reveal !== undefined) {
                fronts[index * 2] = own.reveal ? own.reveal[0] : ARRIVED;
                fronts[index * 2 + 1] = own.reveal ? own.reveal[1] : 0;
            }
        },
        /** Take a figure out of what is drawn, until it is cast again. */
        clear(index: number) {
            if (!Number.isInteger(index) || index < 0 || index >= capacity)
                throw new RangeError(`The cast has no figure ${index}`);
            playing[index] = -1;
        },
        /** Each figure's pose as it is drawn from: a row, three cells a bone. */
        get posed() {
            return posedAs;
        },
        /**
         * Have the card ready for a character before a figure of it is
         * first drawn, so that drawing it does not wait on shaders being
         * compiled: the meshes such a figure is drawn with, whole, or
         * with no character the three every figure has.
         *
         * `compile` has the engine compile them (its `compileAsync`),
         * and what it returns is waited on. It is given the stage to set
         * for that: a function to call, when the engine is free to
         * begin, with what begins it. While that runs nothing of the
         * cast shows but the meshes to compile, no figure in any, and it
         * is handed the cast's object. (The engine compiles one call at
         * a time, so a caller may have to wait its turn before it sets
         * the stage; whatever else has been asked for by then is
         * compiled with it.) What has been made ready is not made ready
         * again while it is in use.
         */
        async rehearse(
            compile: (stage: CastStage) => PromiseLike<unknown>,
            number?: number
        ): Promise<void> {
            const needed = ["body", "face", "ink"];
            if (number !== undefined) {
                const held = cast[number];
                if (!held)
                    throw new RangeError(`There is no character ${number}`);
                if (held.character.hair) needed.push("hair");
                for (const key of [held.outfit, ...held.also])
                    if (key) needed.push(`worn-${key}`);
            }
            const fresh = needed.filter((key) => !rehearsed.has(key));
            if (fresh.length) {
                if (!coming) {
                    const made: Promise<void> = Promise.resolve()
                        .then(() => compile(stage))
                        .then(() => {
                            // A compiling that never set the stage
                            // compiled nothing of this.
                            if (coming === made)
                                throw new Error("Nothing was compiled");
                        });
                    coming = made;
                    // Not ready after all: whoever asks next tries again.
                    made.catch(() => {
                        for (const [key, by] of rehearsed)
                            if (by === made) rehearsed.delete(key);
                        if (coming === made) {
                            waiting.clear();
                            coming = null;
                        }
                    });
                }
                for (const key of fresh) {
                    waiting.add(key);
                    rehearsed.set(key, coming);
                }
            }
            await Promise.all(needed.map((key) => rehearsed.get(key)));
        },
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
                for (const each of [tier.bodies, tier.hair, tier.worn])
                    for (const one of each.values()) {
                        one.mesh.geometry.dispose();
                        one.mesh.dispose();
                    }
            }
            for (const hair of hairs.values())
                for (const geometry of hair.made.values()) geometry.dispose();
            for (const worn of outfits.values()) worn.carriers.dispose();
            materials.dispose();
            for (const key of KEYS) vertices[key].dispose();
            paints?.dispose();
            frames.dispose();
            posedAs.dispose();
        },
    };
}

/** A cast of the characters made from one figure. */
export type FigureCast = ReturnType<typeof createFigureCast>;
