import * as THREE from "three/webgpu";
import type { CastOutfit } from "./cast";
import { cutByLevel, type TriangleCutter, type WhenIdle } from "./castOutfit";

/**
 * Hair worn from a file (hairFiles.ts), as a cast wears it (see cast.ts):
 * the file's one mesh for everyone in the cast who wears it, whatever
 * their head, carried by the head's bone alone. A cast takes it beside a
 * character's outfit, as something worn that covers none of its skin.
 *
 * The mesh's own colours are light and shade. `material` gives the hair
 * its colour, which is each wearer's: `cast.wearer.brows`, as a figure
 * that wears a file by itself takes its brows' (see wearHair.ts).
 */
export function castHairOf(
    id: string,
    file: THREE.BufferGeometry,
    /** Which of the figure's bones the head is. */
    head: number,
    material: THREE.NodeMaterial,
    /** As for an outfit: see `cutByLevel`. */
    cutter?: TriangleCutter,
    later?: WhenIdle
): CastOutfit {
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
