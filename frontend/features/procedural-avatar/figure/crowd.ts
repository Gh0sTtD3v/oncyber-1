import * as THREE from "three/webgpu";
import {
    If,
    attribute,
    dot,
    float as f32,
    // As i32: the browser build leaves a bare `int` unbound.
    int as i32,
    mat4,
    normalLocal,
    positionLocal,
    texture,
    uniform,
    vec3,
    vec4,
} from "three/tsl";
import type { StyledFigure } from "./createFigure";
import { createFigureLooks, type FigureLooks } from "./looks";
import { LEVEL_COUNT, levelFor, pixelSize } from "./levels";
import {
    FACE_MOTION,
    beforePosition,
    blinkNode,
    createFigureMaterials,
    moveFace,
    tableCell,
} from "./shading";

/**
 * Many figures drawn as one. Every figure of a crowd is the same
 * character in the same three meshes, and a fourth if it has hair, so
 * the whole crowd is three draws or four however many stand in it (as
 * many again for each size on screen, where figures far off are drawn
 * with less of their mesh); what each figure has of its own is where it
 * stands, how it is posed, its look (skin, eyes, brows, hair, underwear:
 * see looks.ts) and its face (when it blinks, how open its mouth is).
 *
 * Nothing is lost by it: a figure of a crowd is drawn by the same shaders
 * from the same numbers as one drawn alone.
 *
 * Told who is looking, a crowd also leaves out every figure no part of
 * which can be in the picture, and draws the rest nearest first, so that
 * a figure behind another is not shaded only to be drawn over. Neither
 * changes the picture.
 *
 * A figure stands in a pose or between two. Each vertex makes one pose
 * of its figure's two for itself, reading eight cells of the table of
 * poses for each bone it hangs on. Asked to (`blend: "figure"`), a crowd
 * instead makes them one for the whole figure each time it is shown, in
 * a row of a table of its own, three cells a bone, and a vertex reads
 * three cells a bone: less for the card to do, more for the page.
 *
 * A crowd draws from a copy of the figure's vertices that is in the
 * order of the size they go at, those in every size first, so that each
 * size's meshes use a run of vertices from the start of it. The figure's
 * own are in the order their triangles come, and a coarser size's are
 * scattered all through them; there are cards, phones' above all, that
 * place every vertex between the first and the last a draw names.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * Poses for a crowd to stand in. Each is where every bone of the figure
 * is, kept as a row of a table the vertex shader reads; they are taken
 * from the figure itself, posed however the host likes (by hand, from an
 * animation), and shared by every figure of the crowd.
 */
export interface FigurePoses {
    /** One row a pose: four cells a bone, the columns of its matrix. */
    texture: THREE.DataTexture;
    /** Poses it has room for. */
    capacity: number;
    /** Bones in a pose. */
    bones: number;
    /**
     * Keep the figure's pose as it now stands in a row. Pose its bones
     * first (and call the VRM's `update(0)`, if they were posed through
     * its humanoid). Where the figure's scene is placed and turned in
     * what holds it is part of the pose.
     */
    capture(row: number): void;
    dispose(): void;
}

/** A table of `capacity` poses of a figure. */
export function createFigurePoses(
    figure: StyledFigure,
    capacity: number
): FigurePoses {
    if (!Number.isInteger(capacity) || capacity < 1)
        throw new RangeError("A table of poses holds one pose or more");
    const { body, face, ink } = figure.meshes;
    const { skeleton } = body;
    const bones = skeleton.bones.length;
    // One table poses all three meshes: they hang on the same bones.
    for (const mesh of [face, ink])
        if (
            mesh.skeleton.bones.length !== bones ||
            mesh.skeleton.bones.some((bone, i) => bone !== skeleton.bones[i])
        )
            throw new Error("The figure's meshes hang on different bones");
    const data = new Float32Array(capacity * bones * 16);
    const table = new THREE.DataTexture(
        data,
        bones * 4,
        capacity,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    table.name = "figure-poses";
    table.minFilter = table.magFilter = THREE.NearestFilter;
    table.generateMipmaps = false;
    table.needsUpdate = true;
    const fromRoot = new THREE.Matrix4();
    const toRoot = new THREE.Matrix4();
    const matrix = new THREE.Matrix4();
    return {
        texture: table,
        capacity,
        bones,
        capture(row) {
            if (!Number.isInteger(row) || row < 0 || row >= capacity)
                throw new RangeError(`The table has no row ${row}`);
            // Where each vertex a bone carries goes, in the space the
            // whole figure is placed in: a figure of the crowd that is
            // left where it is stands where this one does.
            // (Top down, the way that also brings each mesh's binding
            // up to date.)
            figure.root.updateWorldMatrix(true, false);
            figure.root.updateMatrixWorld(true);
            const placedIn = figure.root.parent;
            if (placedIn) fromRoot.copy(placedIn.matrixWorld).invert();
            else fromRoot.identity();
            toRoot
                .multiplyMatrices(fromRoot, body.matrixWorld)
                .multiply(body.bindMatrixInverse);
            skeleton.bones.forEach((bone, i) => {
                matrix
                    .copy(toRoot)
                    .multiply(bone.matrixWorld)
                    .multiply(skeleton.boneInverses[i])
                    .multiply(body.bindMatrix);
                matrix.toArray(data, (row * bones + i) * 16);
            });
            table.needsUpdate = true;
        },
        dispose() {
            table.dispose();
        },
    };
}

/**
 * No length comes out of a matrix's turning and scaling more than this
 * many times as long: 1 for one that only turns and moves.
 */
export function stretchOf(matrix: THREE.Matrix4) {
    // The largest row sum of the matrix times itself turned over, which
    // nothing it stretches by, squared, can exceed.
    const e = matrix.elements;
    let most = 0;
    for (let i = 0; i < 3; i++) {
        let sum = 0;
        for (let j = 0; j < 3; j++)
            sum += Math.abs(
                e[i * 4] * e[j * 4] +
                    e[i * 4 + 1] * e[j * 4 + 1] +
                    e[i * 4 + 2] * e[j * 4 + 2]
            );
        most = Math.max(most, sum);
    }
    return Math.sqrt(most);
}

/** What one figure of a crowd has of its own. Left out, it stays. */
export interface CrowdFigure {
    /** Where it stands and which way it faces, in the crowd's space. */
    matrix?: THREE.Matrix4;
    /** Its look: a row of the crowd's table of looks. */
    look?: number;
    /**
     * Its pose: a row of the crowd's poses, or two rows and how far it
     * is from the first to the second, 0 to 1.
     */
    pose?: number | [from: number, to: number, mix: number];
    /** 0 to 1: what sets its blinks apart from the others'. */
    seed?: number;
    /** How open its mouth is, 0 to 1. */
    talk?: number;
}

export interface FigureCrowdOptions {
    /** The most figures it will hold. */
    capacity: number;
    poses: FigurePoses;
    /** How many looks it has room for: one each, if left out. */
    looks?: number;
    /**
     * Where a figure's two poses are made one: `"vertex"` (unless given),
     * by each vertex for itself from the table of poses; `"figure"`, once
     * for the figure, as the note above has it. The same places either
     * way, to the last digit or so a card keeps: a picture of 200 figures
     * differs in a dozen pixels, by a hundredth of full brightness.
     */
    blend?: "figure" | "vertex";
    /**
     * `false` draws from the figure's own vertices, as they are, and
     * copies nothing: see the note above. The same picture either way.
     */
    packed?: boolean;
}

/** Who is looking at a crowd: what decides how fine each figure is drawn. */
export interface CrowdView {
    camera: THREE.Camera;
    /**
     * The height of the picture as it is shown, in the screen's own
     * pixels. Where a picture is drawn larger than it is shown and
     * brought down to size, this is the size it is shown at: what is
     * under a pixel there is not seen, however many were drawn.
     */
    height: number;
    /**
     * How much of a pixel a figure's coarser mesh may be off by:
     * `DETAIL_PIXELS` if left out. 0 draws every figure whole.
     */
    pixels?: number;
    /**
     * The most triangles any one figure is drawn with: `FIGURE_TRIANGLES`
     * if left out, 0 for as many as its size shows. (A cast's figures
     * only: a crowd of one character draws by size alone. And not where
     * `pixels` is 0: whole is whole.)
     */
    most?: number;
    /**
     * How many pixels a figure may be off by at worst, where that most
     * would leave it coarser: `WORST_PIXELS` if left out, 0 for however
     * many it comes to.
     */
    worst?: number;
    /**
     * `false` draws the figures that cannot be in the picture as well,
     * as a view that is not the only one looking would want.
     */
    cull?: boolean;
    /** `false` draws the figures in the order they were set. */
    sort?: boolean;
}

/**
 * How far off a coarser mesh may put anything, in pixels of the picture
 * as it is shown, unless a view says otherwise: one. What a vertex's
 * going costs is counted with every joint bent as far as it goes and in
 * every expression (detail.ts), so standing, walking and waving a figure
 * is drawn well within it; figures drawn so, and drawn whole, set side
 * by side at the sizes a lobby shows them, are not told apart. A
 * quarter of a pixel, which it was, draws three times the triangles for
 * the same picture.
 */
export const DETAIL_PIXELS = 1;

/**
 * The most triangles a cast draws one figure with, hair and all, unless
 * a view says otherwise. A figure a pixel can show more of than this is
 * drawn with this many all the same: across a room that is what most
 * figures are, and at their size the picture is not told apart (a figure
 * ten metres off, 175 pixels tall, is 4,100 triangles to the pixel and
 * 1,900 within this).
 */
export const FIGURE_TRIANGLES = 2000;

/**
 * But never so few that a figure is off by more than this many pixels
 * of the picture as shown: a figure that fills the picture is drawn
 * with what its size needs to stay within them, more than the most. On
 * a picture 1080 pixels high that is a figure nearer than six metres.
 */
export const WORST_PIXELS = 3;

/**
 * How many levels finer than its body and hair a figure's face is kept
 * where those two decide: a face is looked at, and is small. Three
 * levels is nearly three times as close, so a face stays within a pixel
 * while the rest is within three.
 */
export const FACE_AHEAD = 3;

/** Numbers each figure of a crowd has: its pose and look, then its face. */
const INSTANCE_SIZE = 6;
/** Kept for each figure: where it stands, then those. */
const RECORD_SIZE = 16 + INSTANCE_SIZE;
/** Roughly where a figure's middle is above its feet, metres. */
const MIDDLE = 0.9;
/** What a figure's reach is taken to be out by at most, metres. */
const REACH_SLACK = 1e-3;
/** The nearest a figure is taken to be, metres. */
const NEAREST = 0.05;
/** Steps of distance to a doubling of it, and how many steps there are. */
const STEPS_A_DOUBLING = 16;
const STEPS = 20 * STEPS_A_DOUBLING;

/**
 * A crowd of one character. `figure` must be in its basic form; it is
 * left as it is, and can still be drawn by itself.
 *
 * What is set for a figure shows from the next `update`. Given who is
 * looking, `update` also draws each figure with as much of its mesh as
 * its size in that view can show (see levels.ts): figures of a like size
 * are drawn together, three draws for each size in use. It leaves out
 * the figures that view cannot see any of, and lists the others nearest
 * first, the finer sizes before the coarser.
 */
export function createFigureCrowd(
    figure: StyledFigure,
    options: FigureCrowdOptions
) {
    if (figure.form !== "basic")
        throw new Error("Only a figure in its basic form makes a crowd");
    const { capacity, poses } = options;
    if (!Number.isInteger(capacity) || capacity < 1)
        throw new RangeError("A crowd holds one figure or more");
    const looks: FigureLooks = createFigureLooks(
        figure.frames,
        options.looks ?? capacity
    );
    for (let row = 0; row < looks.capacity; row++) looks.set(row, figure.style);

    // What each figure has: its matrix, then [pose, next pose, how far
    // between, look] and [blink seed, talk].
    const records = new Float32Array(capacity * RECORD_SIZE);
    const identity = new THREE.Matrix4();
    for (let i = 0; i < capacity; i++)
        identity.toArray(records, i * RECORD_SIZE);
    /** The level each figure is drawn at. */
    const chosen = new Uint8Array(capacity);

    const instance = attribute("figureInstance", "vec4");
    const faceOf = attribute("figureFace", "vec2");
    const seconds = uniform(0);
    const materials = createFigureMaterials(figure.style, figure.frames, {
        looks,
        row: i32(instance.w.add(0.5)),
    });

    // Each figure's pose, its two made one: a row a figure, three cells
    // a bone, which are the rows of the bone's matrix (the fourth row of
    // a matrix that places things says nothing).
    const blend = options.blend ?? "vertex";
    const posedAs =
        blend === "figure"
            ? new THREE.DataTexture(
                  new Float32Array(capacity * poses.bones * 12),
                  poses.bones * 3,
                  capacity,
                  THREE.RGBAFormat,
                  THREE.FloatType
              )
            : null;
    if (posedAs) {
        posedAs.name = "figure-crowd-posed";
        posedAs.minFilter = posedAs.magFilter = THREE.NearestFilter;
        posedAs.generateMipmaps = false;
        posedAs.needsUpdate = true;
    }

    // A vertex's place in a pose: its bones' matrices from the table,
    // by its weights.
    const table = texture(poses.texture);
    const indices = attribute("skinIndex", "uvec4");
    const weights = attribute("skinWeight", "vec4");
    // The installed types only declare a matrix from numbers; one from
    // four columns works the same.
    const columns = mat4 as unknown as (...columns: Node[]) => Node;
    const triple = vec3 as unknown as (...parts: Node[]) => Node;
    const bone = (index: Node, row: Node): Node =>
        columns(
            ...[0, 1, 2, 3].map((k) =>
                tableCell(table, i32(index).mul(4).add(k), row)
            )
        );
    // A vertex has room for four bones and seldom uses them all: the
    // face hangs on one, the body on two or so. A bone that is never
    // used is not fetched at all, and one a vertex does not use is
    // passed over, which changes nothing in the sum.
    const posed = (row: Node, bones: number): Node => {
        const matrix = bone(indices.x, row).mul(weights.x).toVar();
        for (const slot of (["y", "z", "w"] as const).slice(0, bones - 1))
            If(weights[slot].greaterThan(0), () => {
                matrix.addAssign(bone(indices[slot], row).mul(weights[slot]));
            });
        return matrix;
    };
    // The same from a figure's own row: the three rows of the matrix,
    // each a sum over the vertex's bones.
    const own = posedAs && texture(posedAs);
    const rowsOf = (bones: number): Node[] => {
        const figureRow = i32(instance.x.add(0.5));
        const cell = (index: Node, k: number): Node =>
            tableCell(own, i32(index).mul(3).add(k), figureRow);
        const rows = [0, 1, 2].map((k) =>
            cell(indices.x, k).mul(weights.x).toVar()
        );
        for (const slot of (["y", "z", "w"] as const).slice(0, bones - 1))
            If(weights[slot].greaterThan(0), () => {
                rows.forEach((row, k) =>
                    row.addAssign(cell(indices[slot], k).mul(weights[slot]))
                );
            });
        return rows;
    };
    const keys = ["body", "face", "ink"] as const;
    // Its hair, if it has any, is a fourth mesh, posed like the rest.
    const hair = figure.hairLevels;
    for (const key of [...keys, ...(hair ? (["hair"] as const) : [])]) {
        const source =
            key === "hair" ? hair.at(0) : figure.meshes[key].geometry;
        const material = materials[key];
        const normals = source.hasAttribute("normal");
        const bones = bonesUsed(source);
        beforePosition(material, `figure-crowd-${blend}-${bones}`, () => {
            if (posedAs) {
                const rows = rowsOf(bones);
                const from = vec4(positionLocal, 1);
                positionLocal.assign(
                    triple(...rows.map((row) => dot(row, from)))
                );
                if (normals)
                    normalLocal.assign(
                        triple(...rows.map((row) => dot(row.xyz, normalLocal)))
                    );
                return;
            }
            const matrix = posed(i32(instance.x.add(0.5)), bones);
            If(instance.z.greaterThan(0), () => {
                matrix.assign(
                    matrix
                        .mul(f32(1).sub(instance.z))
                        .add(
                            posed(i32(instance.y.add(0.5)), bones).mul(
                                instance.z
                            )
                        )
                );
            });
            positionLocal.assign(matrix.mul(vec4(positionLocal, 1)).xyz);
            if (normals)
                normalLocal.assign(matrix.mul(vec4(normalLocal, 0)).xyz);
        });
        // The face moves first, where the figure rests; then it is posed.
        if (key === "face" || key === "ink")
            moveFace(material, {
                blink: blinkNode(seconds, faceOf.x),
                talk: faceOf.y,
            });
    }

    // How far from its own place each bone carries anything (less than
    // nothing: it carries nothing). A vertex goes with its bones, so in
    // any pose it is no further from one of them than it is at rest, and
    // a ball round every bone's reach holds the whole figure.
    // (A bone's own place among the vertices is where the matrix it was
    // bound by puts it. The mesh's own inverse of that is not it once the
    // figure has been turned or moved: it follows the mesh.)
    const { skeleton, bindMatrix } = figure.meshes.body;
    const unbound = new THREE.Matrix4().copy(bindMatrix).invert();
    const atRest = skeleton.boneInverses.map((inverse) =>
        new THREE.Vector3()
            .setFromMatrixPosition(new THREE.Matrix4().copy(inverse).invert())
            .applyMatrix4(unbound)
    );
    const reach = new Float32Array(poses.bones).fill(-1);
    /** Counts each time a bone turns out to reach further. */
    let reaches = 0;
    const carried = (geometry: THREE.BufferGeometry) => {
        const place = geometry.getAttribute("position");
        const bones = geometry.getAttribute("skinIndex");
        const shares = geometry.getAttribute("skinWeight");
        // A face's vertices also travel to blink and to talk.
        const travels = [FACE_MOTION.blink, FACE_MOTION.talk]
            .map((name) => geometry.getAttribute(name))
            .filter(Boolean);
        const vertex = new THREE.Vector3();
        const moved = new THREE.Vector3();
        for (let v = 0; v < place.count; v++) {
            vertex.fromBufferAttribute(place, v);
            let travel = 0;
            for (const motion of travels)
                travel += moved.fromBufferAttribute(motion, v).length();
            for (let k = 0; k < 4; k++) {
                if (!(shares.getComponent(v, k) > 0)) continue;
                const bone = bones.getComponent(v, k);
                const far = vertex.distanceTo(atRest[bone]) + travel;
                if (far > reach[bone]) {
                    reach[bone] = far;
                    reaches++;
                }
            }
        }
    };
    for (const key of keys) carried(figure.meshes[key].geometry);
    // A ball that holds the figure in each pose: its middle and how far
    // it reaches, in the space the figure is placed in. Worked out from
    // the table of poses when asked for, and again when the table or a
    // bone's reach has changed.
    const balls = new Float32Array(poses.capacity * 4);
    const ballTable = new Int32Array(poses.capacity).fill(-1);
    const ballReaches = new Int32Array(poses.capacity).fill(-1);
    /** Where each bone's own place goes in a pose, and its reach there. */
    const joints = new Float32Array(poses.bones * 4);
    const posing = new THREE.Matrix4();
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
        for (let b = 0; b < poses.bones; b++) {
            if (reach[b] < 0) continue;
            posing.fromArray(table.image.data, (row * poses.bones + b) * 16);
            joint.copy(atRest[b]).applyMatrix4(posing);
            // What it carries comes out no longer than the pose
            // stretches it.
            const round = reach[b] * stretchOf(posing);
            joints.set([joint.x, joint.y, joint.z, round], b * 4);
            for (let k = 0; k < 3; k++) {
                low[k] = Math.min(low[k], joints[b * 4 + k] - round);
                high[k] = Math.max(high[k], joints[b * 4 + k] + round);
            }
        }
        for (let k = 0; k < 3; k++)
            balls[at + k] = low[k] <= high[k] ? (low[k] + high[k]) / 2 : 0;
        let radius = 0;
        for (let b = 0; b < poses.bones; b++) {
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

    // The figure's vertices in the order of the size they go at: counted
    // into their places, which leaves each lot in the order it was in.
    const packed = options.packed !== false && figure.levels.known;
    type Vertices = Record<
        string,
        THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    >;
    const inOrder = (key: (typeof keys)[number]) => {
        const gone = figure.levels.gone(key);
        const starts = new Uint32Array(LEVEL_COUNT + 2);
        for (let v = 0; v < gone.length; v++)
            starts[LEVEL_COUNT - gone[v] + 1]++;
        for (let at = 1; at <= LEVEL_COUNT; at++) starts[at] += starts[at - 1];
        const to = new Uint32Array(gone.length);
        for (let v = 0; v < gone.length; v++)
            to[v] = starts[LEVEL_COUNT - gone[v]]++;
        const move = (
            from: ArrayLike<number>,
            into: { [at: number]: number },
            width: number
        ) => {
            for (let v = 0; v < gone.length; v++)
                for (let k = 0; k < width; k++)
                    into[to[v] * width + k] = from[v * width + k];
        };
        const attributes: Vertices = {};
        // What shares a buffer on the figure shares one here.
        const moved = new Map<
            THREE.InterleavedBuffer,
            THREE.InterleavedBuffer
        >();
        for (const [name, data] of Object.entries(
            figure.meshes[key].geometry.attributes as Vertices
        )) {
            const shared = data as THREE.InterleavedBufferAttribute;
            if (!shared.isInterleavedBufferAttribute) {
                attributes[name] = (data as THREE.BufferAttribute).clone();
                move(data.array, attributes[name].array, data.itemSize);
                continue;
            }
            let buffer = moved.get(shared.data);
            if (!buffer) {
                const { array, stride } = shared.data;
                buffer = new THREE.InterleavedBuffer(
                    (array as Uint8Array).slice(),
                    stride
                );
                move(array, buffer.array, stride);
                moved.set(shared.data, buffer);
            }
            attributes[name] = new THREE.InterleavedBufferAttribute(
                buffer,
                shared.itemSize,
                shared.offset,
                shared.normalized
            );
        }
        // Each size's triangles, naming the vertices where they now are.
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
        return { attributes, index };
    };
    const ordered = packed
        ? { body: inOrder("body"), face: inOrder("face"), ink: inOrder("ink") }
        : null;

    const object = new THREE.Group();
    object.name = "figure-crowd";
    /** The figures drawn at one level: three meshes and what fills them. */
    const tierAt = (level: number) => {
        // One buffer for what each figure has, so it costs one vertex
        // buffer; the matrices beside it.
        const instances = new THREE.InstancedInterleavedBuffer(
            new Float32Array(capacity * INSTANCE_SIZE),
            INSTANCE_SIZE
        ).setUsage(THREE.DynamicDrawUsage);
        const own = new THREE.InterleavedBufferAttribute(instances, 4, 0);
        const ownFace = new THREE.InterleavedBufferAttribute(instances, 2, 4);
        const matrices = new THREE.InstancedBufferAttribute(
            new Float32Array(capacity * 16),
            16
        ).setUsage(THREE.DynamicDrawUsage);
        const make = (key: (typeof keys)[number] | "hair") => {
            // One set of vertex data for every level, with the crowd's
            // beside and this level's triangles. Its hair is another
            // mesh at each level, not other triangles of the one.
            const geometry = new THREE.BufferGeometry();
            if (key === "hair") {
                geometry.setIndex(hair.at(level).index);
                for (const [name, data] of Object.entries(
                    hair.at(level).attributes
                ))
                    geometry.setAttribute(name, data);
            } else {
                geometry.setIndex(
                    ordered
                        ? ordered[key].index(level)
                        : figure.levels.index(key, level)
                );
                for (const [name, data] of Object.entries(
                    ordered
                        ? ordered[key].attributes
                        : figure.meshes[key].geometry.attributes
                ))
                    geometry.setAttribute(name, data);
            }
            geometry.setAttribute("figureInstance", own);
            geometry.setAttribute("figureFace", ownFace);
            const mesh = new THREE.InstancedMesh(
                geometry,
                materials[key],
                capacity
            );
            mesh.name = `figure-crowd-${key}${level ? `-${level}` : ""}`;
            mesh.instanceMatrix = matrices;
            mesh.count = 0;
            // Its figures stand anywhere, in any pose: which of them are
            // in view is found figure by figure, in `update`.
            mesh.frustumCulled = false;
            // The finer sizes first: they are the nearer figures. Which
            // of a size's meshes comes first is left as it was, to the
            // renderer, which takes the nearer of them first: far off,
            // where hair and the skin under it can come out equally
            // deep, the one drawn later is the one that shows.
            mesh.renderOrder = level / LEVEL_COUNT;
            if (key === "hair") carried(geometry);
            return mesh;
        };
        const meshes: Record<(typeof keys)[number], THREE.InstancedMesh> & {
            hair?: THREE.InstancedMesh;
        } = {
            body: make("body"),
            face: make("face"),
            ink: make("ink"),
        };
        // Drawn after the faces it lies on, whatever their size.
        meshes.ink.renderOrder = 1;
        object.add(meshes.body, meshes.face, meshes.ink);
        if (hair) {
            meshes.hair = make("hair");
            object.add(meshes.hair);
        }
        return {
            level,
            meshes,
            instances,
            matrices,
            count: 0,
            triangles:
                figure.levels.triangles(level) + (hair?.triangles(level) ?? 0),
        };
    };
    type Tier = ReturnType<typeof tierAt>;
    const tiers = new Map<number, Tier>([[0, tierAt(0)]]);
    const whole = tiers.get(0);

    let count = 0;
    const drawn = { figures: 0, triangles: 0, draws: 0 };
    /** The figures that are drawn, in the order they are drawn in. */
    const order = new Uint32Array(capacity);
    let shown = 0;
    // Nearest first is by steps of distance, so many to a doubling, and
    // within a step as the figures were set: near enough for what it is
    // for, and it takes no comparing of one figure with another.
    const found = new Uint32Array(capacity);
    const step = new Uint16Array(capacity);
    const starts = new Uint32Array(STEPS + 1);
    const eye = new THREE.Vector3();
    const middle = new THREE.Vector3();
    const stands = new THREE.Matrix4();
    const seen = new THREE.Frustum();
    const seeing = new THREE.Matrix4();
    /**
     * The six sides of what the view holds, in the crowd's own space: for
     * each, which way is in and how far out it lies.
     */
    const sides = new Float64Array(24);
    const side = new THREE.Plane();
    const intoCrowd = new THREE.Matrix4();
    /** How much longer each figure's own placing can make anything. */
    const grownBy = new Float32Array(capacity).fill(1);
    /**
     * Whether any of figure `i` can be within those sides. A figure
     * between two poses lies between them, so it is out only where both
     * are, beyond the same side. (Written out number by number: it is
     * asked of every figure every time the crowd is shown.)
     */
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
    /**
     * Choose the figures a view draws, the level each is drawn at and
     * the order they are drawn in.
     */
    const choose = (view: CrowdView | undefined) => {
        const pixels = view ? view.pixels ?? DETAIL_PIXELS : 0;
        const levelled = pixels > 0 && figure.levels.known;
        shown = 0;
        if (!view) {
            chosen.fill(0, 0, count);
            while (shown < count) order[shown] = shown++;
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
            intoCrowd.copy(object.matrixWorld).invert();
            seen.planes.forEach((plane, at) => {
                side.copy(plane).applyMatrix4(intoCrowd);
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
            if (culled && !inView(i)) continue;
            stands
                .fromArray(records, i * RECORD_SIZE)
                .premultiply(object.matrixWorld);
            const scale = stands.getMaxScaleOnAxis() || 1;
            middle.set(0, MIDDLE, 0).applyMatrix4(stands);
            // To the nearest it comes, give or take: its middle, less
            // its reach.
            const distance = Math.max(
                NEAREST,
                middle.distanceTo(eye) - MIDDLE * scale
            );
            step[shown] = Math.min(
                STEPS - 1,
                Math.log2(distance / NEAREST) * STEPS_A_DOUBLING
            );
            // What the view can show, in the figure's own metres.
            chosen[i] = levelled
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
    /** Hand each level the figures drawn at it. */
    const pack = () => {
        for (const tier of tiers.values()) tier.count = 0;
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            let tier = tiers.get(chosen[i]);
            if (!tier) {
                tier = tierAt(chosen[i]);
                tiers.set(chosen[i], tier);
            }
            const from = i * RECORD_SIZE;
            for (let k = 0; k < 16; k++)
                tier.matrices.array[tier.count * 16 + k] = records[from + k];
            for (let k = 0; k < INSTANCE_SIZE; k++)
                tier.instances.array[tier.count * INSTANCE_SIZE + k] =
                    records[from + 16 + k];
            // Posed once for the whole figure, it is drawn from its own
            // row and not from the poses it stands between.
            if (posedAs) tier.instances.array[tier.count * INSTANCE_SIZE] = i;
            tier.count++;
        }
        drawn.figures = shown;
        drawn.triangles = 0;
        drawn.draws = 0;
        for (const tier of tiers.values()) {
            // A mesh with nothing left of it at this size (the ink of a
            // face a few pixels wide) is not drawn at all.
            let drawing = 0;
            for (const mesh of Object.values(tier.meshes)) {
                mesh.count = tier.count;
                mesh.visible = tier.count > 0 && mesh.geometry.index.count > 0;
                if (mesh.visible) drawing++;
            }
            if (!tier.count) continue;
            tier.matrices.needsUpdate = true;
            tier.instances.needsUpdate = true;
            drawn.triangles += tier.count * tier.triangles;
            drawn.draws += drawing;
        }
    };

    /** What each figure's row was last made from: its poses and the table. */
    const madeFrom = new Float64Array(capacity * 4).fill(-1);
    /** Make one pose of each drawn figure's two, in its row. */
    const pose = () => {
        const all = poses.texture.image.data as Float32Array;
        const out = posedAs.image.data as Float32Array;
        const version = poses.texture.version;
        const cells = poses.bones * 16;
        let changed = false;
        for (let n = 0; n < shown; n++) {
            const i = order[n];
            const own = i * RECORD_SIZE + 16;
            const from = records[own];
            const to = records[own + 1];
            const mix = records[own + 2];
            const made = i * 4;
            if (
                madeFrom[made] === from &&
                madeFrom[made + 1] === to &&
                madeFrom[made + 2] === mix &&
                madeFrom[made + 3] === version
            )
                continue;
            madeFrom[made] = from;
            madeFrom[made + 1] = to;
            madeFrom[made + 2] = mix;
            madeFrom[made + 3] = version;
            changed = true;
            const a = from * cells;
            const b = to * cells;
            const keep = 1 - mix;
            let at = i * poses.bones * 12;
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
        }
        if (changed) posedAs.needsUpdate = true;
    };

    return {
        /** Add this to the scene. */
        object,
        /** Where a figure's two poses are made one: see the options. */
        blend,
        /** Whether it draws from its own copy of the vertices, in order. */
        packed,
        /** Each figure's pose as it is drawn from, if they are made one. */
        posed: posedAs,
        /** The meshes that draw figures whole; coarser ones join them. */
        meshes: whole.meshes,
        materials,
        looks,
        poses,
        capacity,
        /** Triangles in one of its figures, drawn whole. */
        trianglesEach: figure.triangles,
        /** What the last `update` drew: figures, triangles and draws. */
        drawn,
        /** How many figures at each level the last `update` drew. */
        get levels() {
            return [...tiers.values()]
                .filter((tier) => tier.count)
                .map((tier) => ({
                    level: tier.level,
                    figures: tier.count,
                    triangles: tier.triangles,
                }))
                .sort((a, b) => a.level - b.level);
        },
        /** How many figures are drawn: the first `count` of them. */
        get count() {
            return count;
        },
        set count(value: number) {
            if (!Number.isInteger(value) || value < 0 || value > capacity)
                throw new RangeError(
                    `A crowd of ${capacity} cannot draw ${value}`
                );
            count = value;
        },
        /** Set what a figure has of its own. */
        set(index: number, own: CrowdFigure) {
            if (!Number.isInteger(index) || index < 0 || index >= capacity)
                throw new RangeError(`The crowd has no figure ${index}`);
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
            if (own.look !== undefined) {
                if (
                    !Number.isInteger(own.look) ||
                    own.look < 0 ||
                    own.look >= looks.capacity
                )
                    throw new RangeError(`There is no look ${own.look}`);
                records[at + 3] = own.look;
            }
            if (own.seed !== undefined) records[at + 4] = own.seed;
            if (own.talk !== undefined)
                records[at + 5] = Math.min(1, Math.max(0, own.talk));
        },
        /** What is kept for a figure: its matrix, pose and look, face. */
        get(index: number) {
            return records.subarray(
                index * RECORD_SIZE,
                (index + 1) * RECORD_SIZE
            );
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
            if (posedAs) pose();
            pack();
        },
        dispose() {
            object.removeFromParent();
            for (const tier of tiers.values())
                for (const mesh of Object.values(tier.meshes)) mesh.dispose();
            materials.dispose();
            looks.dispose();
            posedAs?.dispose();
        },
    };
}

/** A crowd of one character. */
export type FigureCrowd = ReturnType<typeof createFigureCrowd>;

/**
 * How many of the four bones a vertex has room for a mesh uses anywhere:
 * the last place any of its vertices has a weight in.
 */
export function bonesUsed(geometry: THREE.BufferGeometry) {
    const weights = geometry.getAttribute("skinWeight");
    let used = 1;
    for (let v = 0; v < weights.count && used < 4; v++)
        for (let k = 3; k >= used; k--)
            if (weights.getComponent(v, k) > 0) {
                used = k + 1;
                break;
            }
    return used;
}
