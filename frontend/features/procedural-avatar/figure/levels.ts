import * as THREE from "three/webgpu";
import { coarser } from "./detail";
import { DETAIL_ATTRIBUTE, affordable } from "./format";

/**
 * A figure at the detail a view can show.
 *
 * A figure's file says, for every vertex, what a view loses by drawing the
 * figure without it (see detail.ts): a length, in metres. A view cannot
 * show anything much smaller than one of its pixels, so a figure far off
 * can be drawn with every vertex that costs less than a part of a pixel
 * left out, and the picture is the same to within that part of a pixel.
 * Close to, nothing costs that little and the whole mesh is drawn.
 *
 * The meshes come in steps, the levels below, so that a figure moving
 * off changes mesh now and then and not all the time.
 */

/** The meshes a figure is made of. */
export type FigureMesh = "body" | "face" | "ink";

/**
 * The steps: level 0 is the whole mesh; level `n` leaves out what costs
 * no more than `LEVEL_BASE` times `LEVEL_RATIO` to the power `n - 1`
 * metres. The last is for a figure a few pixels tall.
 */
export const LEVEL_BASE = 0.00025;
export const LEVEL_RATIO = Math.SQRT2;
export const LEVEL_COUNT = 18;

/** What a level leaves out: anything costing this much or less, metres. */
export const levelTolerance = (level: number) =>
    level <= 0 ? 0 : LEVEL_BASE * LEVEL_RATIO ** (level - 1);

/** The coarsest level that leaves out nothing costing more than this. */
export function levelFor(tolerance: number) {
    if (!(tolerance >= LEVEL_BASE)) return 0;
    return Math.min(
        LEVEL_COUNT - 1,
        // A hair over, so that a level's own tolerance finds that level.
        Math.floor(
            Math.log(tolerance / LEVEL_BASE) / Math.log(LEVEL_RATIO) + 1e-9
        ) + 1
    );
}

/**
 * The finest level each of a figure's parts may be drawn at for the whole
 * of it to come to no more than `most` triangles. `parts` say how many
 * triangles each has at a level; `ahead` how many levels finer than the
 * coarsest of them each is kept (a face is looked at more closely than a
 * back). Where even the coarsest is more than `most`, the coarsest.
 */
export function levelsWithin(
    parts: ((level: number) => number)[],
    ahead: number[],
    most: number
) {
    const last = LEVEL_COUNT - 1;
    const furthest = Math.max(0, ...ahead);
    const at = (cap: number) =>
        ahead.map((by) => Math.max(0, Math.min(last, cap - by)));
    // From the coarsest towards the finest, as far as it stays within:
    // only the levels on the way are ever asked for, which are the
    // small ones.
    let within = at(last + furthest);
    for (let cap = last + furthest - 1; cap >= 0; cap--) {
        const levels = at(cap);
        let all = 0;
        for (let k = 0; k < parts.length; k++) all += parts[k](levels[k]);
        if (all > most) break;
        within = levels;
    }
    return within;
}

/**
 * How much of a figure a pixel of a view covers, metres, at a distance
 * from the camera: what a view "can show" is counted in these. `height`
 * is the height of the picture, pixels.
 */
export function pixelSize(
    camera: THREE.Camera,
    distance: number,
    height: number
) {
    const lens = camera as THREE.PerspectiveCamera;
    if (lens.isPerspectiveCamera)
        return (
            (2 * distance * Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2)) /
            lens.zoom /
            height
        );
    const flat = camera as THREE.OrthographicCamera;
    return (flat.top - flat.bottom) / flat.zoom / height;
}

/** A figure's meshes at each level. */
export interface FigureLevels {
    /** Whether the figure's file says anything about detail. */
    known: boolean;
    /**
     * The triangles of one mesh at a level. The same list each time it
     * is asked for; level 0 is the mesh's own.
     */
    index(mesh: FigureMesh, level: number): THREE.BufferAttribute;
    /**
     * Which of the whole mesh's triangles each of a level's was made
     * from: a level's triangles are the whole mesh's, each with the
     * vertices that level does without folded into what they go into.
     * The same list each time it is asked for.
     */
    origins(mesh: FigureMesh, level: number): Uint32Array;
    /** Triangles in the whole figure at a level. */
    triangles(level: number): number;
    /**
     * The first level each vertex of a mesh is left out at: `LEVEL_COUNT`
     * for one that is in them all.
     */
    gone(mesh: FigureMesh): Uint8Array;
}

/**
 * Read what a figure's meshes say about detail, and take it off them: it
 * is for choosing triangles, not for drawing.
 */
export function createFigureLevels(
    meshes: Record<FigureMesh, THREE.Mesh>
): FigureLevels {
    const name = DETAIL_ATTRIBUTE.toLowerCase();
    let known = true;
    const read = (mesh: THREE.Mesh) => {
        const { geometry } = mesh;
        const stored = geometry.getAttribute(name);
        const whole = geometry.index;
        if (!stored) {
            known = false;
            return { whole, parent: null, cost: null };
        }
        const parent = new Uint16Array(stored.count);
        const cost = new Uint16Array(stored.count);
        for (let v = 0; v < stored.count; v++) {
            parent[v] = stored.getX(v);
            cost[v] = stored.getY(v);
        }
        geometry.deleteAttribute(name);
        return { whole, parent, cost };
    };
    const of = {
        body: read(meshes.body),
        face: read(meshes.face),
        ink: read(meshes.ink),
    };
    const made = new Map<string, THREE.BufferAttribute>();
    const madeFrom = new Map<string, Uint32Array>();
    const index = (mesh: FigureMesh, level: number) => {
        const { whole, parent, cost } = of[mesh];
        const at = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(level)));
        if (!at || !parent) return whole;
        const key = `${mesh} ${at}`;
        let list = made.get(key);
        if (!list) {
            const most = affordable(levelTolerance(at));
            const from: number[] = [];
            const kept = coarser(
                whole.array,
                parent,
                (v) => cost[v] <= most,
                from
            );
            list = new THREE.BufferAttribute(Uint16Array.from(kept), 1);
            made.set(key, list);
            madeFrom.set(key, Uint32Array.from(from));
        }
        return list;
    };
    const origins = (mesh: FigureMesh, level: number) => {
        const list = index(mesh, level);
        const at = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(level)));
        const key = list === of[mesh].whole ? `${mesh} 0` : `${mesh} ${at}`;
        let from = madeFrom.get(key);
        if (!from) {
            // The whole mesh: each triangle is its own.
            from = Uint32Array.from({ length: list.count / 3 }, (_, t) => t);
            madeFrom.set(key, from);
        }
        return from;
    };
    const goneAt = new Map<FigureMesh, Uint8Array>();
    const gone = (mesh: FigureMesh) => {
        let list = goneAt.get(mesh);
        if (!list) {
            const { cost } = of[mesh];
            list = new Uint8Array(
                meshes[mesh].geometry.getAttribute("position").count
            ).fill(LEVEL_COUNT);
            if (cost)
                for (let level = LEVEL_COUNT - 1; level > 0; level--) {
                    const most = affordable(levelTolerance(level));
                    for (let v = 0; v < list.length; v++)
                        if (cost[v] <= most) list[v] = level;
                }
            goneAt.set(mesh, list);
        }
        return list;
    };
    return {
        get known() {
            return known;
        },
        index,
        origins,
        gone,
        triangles: (level) =>
            (index("body", level).count +
                index("face", level).count +
                index("ink", level).count) /
            3,
    };
}
