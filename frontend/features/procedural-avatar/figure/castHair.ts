import * as THREE from "three/webgpu";
import type { CastWorn } from "./cast";
import { coarser } from "./detail";
import { DETAIL_ATTRIBUTE, affordable } from "./format";
import { LEVEL_COUNT, levelTolerance } from "./levels";

/**
 * Hair worn from its file (hairFiles.ts), as a cast wears it (see
 * cast.ts): the file's one mesh for everyone in the cast, whatever their
 * head, carried by the head's bone alone.
 *
 * A hair file says, as the figure's own file does, the order its
 * vertices can go in and what each going costs (`_DETAIL`: see detail.ts,
 * and `tasks/avatar-figure`'s `hair` command, which works it out). So
 * hair worn small is drawn with part of its triangles, by the same rule
 * as the body under it: the same vertices, with fewer triangles between
 * them, nothing drawn far from where the whole mesh puts it (levels.ts).
 * Vertices go by being folded along the surface, so no lock is ever
 * opened: each thins to a few triangles as long and as wide as it was.
 * Far off, on a head a few pixels wide, a lock that lies against other
 * locks goes whole, and what shows in its place is the hair it lay on.
 */

/**
 * A mesh's triangles at each level of detail, from the order its file
 * gives its vertices to go in: each level is the whole mesh with the
 * vertices that level does without folded into what they go into. The
 * same list each time it is asked for.
 */
export function orderedLevels(
    whole: THREE.BufferAttribute,
    stored: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
) {
    const parent = new Uint32Array(stored.count);
    const cost = new Uint16Array(stored.count);
    for (let v = 0; v < stored.count; v++) {
        parent[v] = stored.getX(v);
        cost[v] = stored.getY(v);
    }
    const lists = new Map<number, THREE.BufferAttribute>([[0, whole]]);
    return (asked: number) => {
        const at = Math.max(0, Math.min(LEVEL_COUNT - 1, Math.floor(asked)));
        let list = lists.get(at);
        if (!list) {
            const most = affordable(levelTolerance(at));
            const kept = coarser(whole.array, parent, (v) => cost[v] <= most);
            list = new THREE.BufferAttribute(
                stored.count > 65535
                    ? Uint32Array.from(kept)
                    : Uint16Array.from(kept),
                1
            );
            lists.set(at, list);
        }
        return list;
    };
}

/**
 * The hair for a cast, from its file as read.
 *
 * The mesh's own colours are light and shade. `material` gives the hair
 * its colour, which is each wearer's: `cast.wearer.brows`, as a figure
 * that wears the file by itself takes its brows' (see wearHair.ts).
 *
 * A file that says nothing of its vertices' order is drawn whole at
 * every size.
 */
export function castHairOf(
    id: string,
    file: THREE.BufferGeometry,
    /** Which of the figure's bones the head is. */
    head: number,
    material: THREE.NodeMaterial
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
    // The order is for choosing triangles, not for drawing.
    const name = DETAIL_ATTRIBUTE.toLowerCase();
    const stored = geometry.getAttribute(name);
    if (stored) geometry.deleteAttribute(name);
    return {
        key: `hair:${id}`,
        geometry,
        material,
        hides: [],
        level: stored ? orderedLevels(geometry.index, stored) : undefined,
    };
}
