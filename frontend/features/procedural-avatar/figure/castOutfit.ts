import * as THREE from "three/webgpu";
import type { CastOutfit, FigureCast } from "./cast";
import { paintOf, pictureReader, type PaintedBody } from "./clothPaint";
import { LEVEL_COUNT, levelTolerance } from "./levels";
import { OUTFIT_FILES, type OutfitFile } from "./outfitFiles";
import { createClothMaterial } from "./shading";
import { outfitFile, type LoadedOutfit } from "./wearClothes";

/**
 * An outfit as a cast wears it (see cast.ts): the file's one mesh, for
 * everyone in the cast who wears it.
 *
 * An outfit's file says nothing of detail. Where asked to, its coarser
 * levels are cut here, when a wearer is first drawn that small: the same
 * vertices, with fewer triangles between them, none further from the
 * whole mesh than the level allows (see levels.ts). A level that saves
 * too little is not kept: the one finer stands for it.
 *
 * Cloth does not swing in a cast: its springs are a wearer's own (see
 * wearClothes.ts), and a cast keeps nothing of the kind for each figure.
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
 * Make an outfit for a cast from its file as read. `bones` are the names
 * of the figure's bones, in its skeleton's order; `wearer` is what the
 * cast says of each wearer (`cast.wearer`). Without a cutter it is drawn
 * whole at every size: see `cutByLevel`.
 */
export function castOutfitOf(
    outfit: OutfitFile,
    file: LoadedOutfit,
    bones: string[],
    wearer: Pick<FigureCast["wearer"], "axes">,
    cutter?: TriangleCutter,
    later: WhenIdle = whenIdle,
    /** Keep a sewn outfit's texture at one byte a pixel: see `leanFolds`. */
    lean = false,
    /**
     * The figure's own body at rest, for a cast that draws small
     * wearers' clothes as paint on it (clothPaint.ts): the outfit then
     * says how it is painted. Worked out when first asked for, when the
     * page next has a moment.
     */
    body?: PaintedBody
): CastOutfit {
    const geometry = file.geometry.clone();
    // The file counts joints in the figure's own order; map by name in
    // case the order ever differs.
    const remap = file.bones.map((name) => Math.max(0, bones.indexOf(name)));
    const joints = geometry.getAttribute("skinIndex");
    if (remap.some((to, from) => to !== from)) {
        const out = new Uint16Array(joints.count * 4);
        for (let v = 0; v < joints.count; v++)
            for (let k = 0; k < 4; k++)
                out[v * 4 + k] = remap[joints.getComponent(v, k)] ?? 0;
        geometry.setAttribute("skinIndex", new THREE.BufferAttribute(out, 4));
    }
    const sewn = geometry.hasAttribute("_cloth");
    // What a sewn garment's weave is wrapped round is each wearer's own.
    const material = createClothMaterial(
        outfit.stripes,
        file.map,
        sewn,
        wearer.axes,
        lean
    );
    if (file.sheet) material.side = THREE.DoubleSide;

    const level = cutByLevel(geometry, cutter, later);
    let painted: Uint8Array | null = null;
    let asked = false;
    return {
        key: outfit.id,
        geometry,
        material,
        hides: file.hides,
        shrink: file.shrink,
        level,
        paint: body
            ? () => {
                  if (!asked) {
                      asked = true;
                      later(() => {
                          painted = paintOf(
                              {
                                  geometry,
                                  hides: file.hides,
                                  stripes: outfit.stripes,
                                  // A sewn outfit's picture is its
                                  // folds, in grey: no colour of its own.
                                  picture: sewn
                                      ? undefined
                                      : pictureReader(file.map),
                              },
                              body
                          );
                      });
                  }
                  return painted;
              }
            : undefined,
    };
}

export interface CastOutfitOptions {
    /**
     * Whether to draw the outfit with fewer triangles the smaller its
     * wearer is on screen. Not unless asked: the cut-down mesh keeps to
     * the figure's rule for where the surface is, but cloth's folds show
     * by how they catch the light more than by their depth, and they
     * soften with the triangles that carried them.
     */
    levels?: boolean;
    /**
     * Whether to keep a sewn outfit's texture on the card at one byte a
     * pixel, not four: see `leanFolds`. Not unless asked.
     */
    leanFolds?: boolean;
    /**
     * The figure's body at rest, for a cast that paints small wearers'
     * clothes on it: see `castOutfitOf`.
     */
    paintOn?: PaintedBody;
}

/**
 * Fetch an outfit and make it ready for a cast: `bones` and `wearer` as
 * for `castOutfitOf`. Null for no outfit, or one that is not listed.
 */
export async function loadCastOutfit(
    bones: string[],
    wearer: Pick<FigureCast["wearer"], "axes">,
    id: string | null,
    options: CastOutfitOptions = {}
): Promise<CastOutfit | null> {
    const outfit = id ? OUTFIT_FILES[id] : undefined;
    if (!outfit) return null;
    const [file, cutter] = await Promise.all([
        outfitFile(outfit.file),
        options.levels
            ? // Optional: without it everyone's clothes are drawn whole.
              import("meshoptimizer")
                  .then(async ({ MeshoptSimplifier }) => {
                      await MeshoptSimplifier.ready;
                      return MeshoptSimplifier as TriangleCutter;
                  })
                  .catch(() => undefined)
            : undefined,
    ]);
    return castOutfitOf(
        outfit,
        file,
        bones,
        wearer,
        cutter,
        undefined,
        options.leanFolds,
        options.paintOn
    );
}
