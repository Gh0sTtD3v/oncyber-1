import * as THREE from "three/webgpu";
import type { CastWorn } from "./cast";
import { LEVEL_COUNT, levelTolerance } from "./levels";

/**
 * Hair worn from its file (hairFiles.ts), as a cast wears it (see
 * cast.ts): the file's one mesh for everyone in the cast, whatever their
 * head, carried by the head's bone alone.
 *
 * The file says nothing of detail. Where asked to, the hair's coarser
 * levels are cut here, when a wearer is first drawn that small: the same
 * vertices, with fewer triangles between them, none further from the
 * whole mesh than the level allows (see levels.ts). A level that saves
 * too little is not kept: the one finer stands for it.
 */

/** Cuts a mesh's triangles down: `meshoptimizer`'s simplifier, or one like it. */
export interface TriangleCutter {
    simplify(
        indices: Uint32Array,
        positions: Float32Array,
        stride: number,
        target: number,
        error: number
    ): [Uint32Array, number];
    getScale(positions: Float32Array, stride: number): number;
}

/** A level is kept only if it saves this share of the one finer. */
const WORTH = 0.15;

/** Does a piece of work when the page has a moment for it. */
export type WhenIdle = (work: () => void) => void;
const whenIdle: WhenIdle = (work) => {
    const idle = (
        globalThis as { requestIdleCallback?: (run: () => void) => void }
    ).requestIdleCallback;
    if (idle) idle(work);
    else setTimeout(work, 0);
};

/**
 * A mesh's triangles at each level of detail (see levels.ts), over the
 * same vertices: `level(n)` gives the same list each time it is asked.
 * Without a cutter that is the whole mesh at every level.
 *
 * With one, a level is cut the first time it is asked for, when the page
 * next has a moment (`later`), one level at a time: cutting takes a few
 * milliseconds a level, which a frame being drawn cannot spare. Until a
 * level is cut, the finest one below it that has been stands for it. A
 * level that saves too little on the one finer is not kept.
 */
export function cutByLevel(
    geometry: THREE.BufferGeometry,
    cutter?: TriangleCutter,
    later: WhenIdle = whenIdle
) {
    const whole = geometry.index;
    /** Each level's triangles, once cut. */
    const lists = new Map<number, THREE.BufferAttribute>([[0, whole]]);
    let positions: Float32Array | undefined;
    let indices: Uint32Array | undefined;
    let size = 1;
    const cut = (at: number) => {
        if (lists.has(at)) return;
        if (!positions) {
            // Read through the attribute: it may be packed.
            const place = geometry.getAttribute("position");
            positions = new Float32Array(place.count * 3);
            for (let v = 0; v < place.count; v++) {
                positions[v * 3] = place.getX(v);
                positions[v * 3 + 1] = place.getY(v);
                positions[v * 3 + 2] = place.getZ(v);
            }
            indices = Uint32Array.from(whole.array as ArrayLike<number>);
            size = cutter.getScale(positions, 3) || 1;
        }
        // The cutter counts what it loses against the mesh's own size.
        const [kept] = cutter.simplify(
            indices,
            positions,
            3,
            0,
            levelTolerance(at) / size
        );
        // The finest level below it that there is.
        let finer = whole;
        for (let below = at - 1; below > 0; below--)
            if (lists.has(below)) {
                finer = lists.get(below);
                break;
            }
        lists.set(
            at,
            kept.length > finer.count * (1 - WORTH)
                ? finer
                : new THREE.BufferAttribute(
                      positions.length / 3 > 65535
                          ? kept
                          : Uint16Array.from(kept),
                      1
                  )
        );
    };
    /** Levels asked for and not yet cut, and whether a cut is due. */
    const wanted = new Set<number>();
    let due = false;
    const next = () => {
        due = false;
        // The finest first: the nearer wearers.
        const at = Math.min(...wanted);
        wanted.delete(at);
        cut(at);
        if (wanted.size && !due) {
            due = true;
            later(next);
        }
    };
    const level = (asked: number) => {
        const at = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(asked)));
        if (!cutter || lists.has(at)) return lists.get(at) ?? whole;
        wanted.add(at);
        if (!due) {
            due = true;
            later(next);
        }
        // (Where the page had a moment at once.)
        if (lists.has(at)) return lists.get(at);
        for (let below = at - 1; below > 0; below--)
            if (lists.has(below)) return lists.get(below);
        return whole;
    };
    return level;
}

/**
 * The hair for a cast, from its file as read.
 *
 * The mesh's own colours are light and shade. `material` gives the hair
 * its colour, which is each wearer's: `cast.wearer.brows`, as a figure
 * that wears the file by itself takes its brows' (see wearHair.ts).
 */
export function castHairOf(
    id: string,
    file: THREE.BufferGeometry,
    /** Which of the figure's bones the head is. */
    head: number,
    material: THREE.NodeMaterial,
    /** Without one it is drawn whole at every size: see `cutByLevel`. */
    cutter?: TriangleCutter,
    later?: WhenIdle
): CastWorn {
    const geometry = file.clone();
    const count = geometry.getAttribute("position").count;
    const bones = new Uint16Array(count * 4);
    const shares = new Float32Array(count * 4);
    for (let v = 0; v < count; v++) {
        bones[v * 4] = head;
        shares[v * 4] = 1;
    }
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(bones, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(shares, 4));
    return {
        key: `hair:${id}`,
        geometry,
        material,
        hides: [],
        level: cutByLevel(geometry, cutter, later),
    };
}
