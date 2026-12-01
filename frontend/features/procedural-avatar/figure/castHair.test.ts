/** @jest-environment node */
import * as THREE from "three/webgpu";
import { castHairOf } from "./castHair";
import type { TriangleCutter } from "./castOutfit";

/** A cap of hair: a fan of triangles over the crown. */
function cap() {
    const geometry = new THREE.BufferGeometry();
    const at = [0, 1.75, 0];
    for (let i = 0; i < 8; i++) {
        const turn = (i / 8) * Math.PI * 2;
        at.push(Math.cos(turn) * 0.1, 1.65, Math.sin(turn) * 0.1);
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(new Float32Array(27).fill(0.8), 3)
    );
    const index: number[] = [];
    for (let i = 0; i < 8; i++) index.push(0, 1 + i, 1 + ((i + 1) % 8));
    geometry.setIndex(index);
    return geometry;
}

describe("hair worn from a file, for a cast", () => {
    it("is the file's mesh on the head's bone alone, covering no skin", () => {
        const file = cap();
        const material = new THREE.MeshLambertNodeMaterial();
        const hair = castHairOf("bob", file, 15, material);
        expect(hair.key).toBe("hair:bob");
        expect(hair.material).toBe(material);
        expect(hair.hides).toEqual([]);
        expect(hair.shrink).toBeUndefined();
        const bones = hair.geometry.getAttribute("skinIndex");
        const shares = hair.geometry.getAttribute("skinWeight");
        for (const v of [0, 4, 8]) {
            expect([
                bones.getX(v),
                bones.getY(v),
                shares.getX(v),
                shares.getY(v),
            ]).toEqual([15, 0, 1, 0]);
        }
        // The file's own mesh is left as it was, for the next cast.
        expect(file.hasAttribute("skinIndex")).toBe(false);
        // Whole at every size, with nothing to cut it down.
        expect(hair.level(9)).toBe(hair.geometry.index);
    });

    it("is cut down by size as clothes are", () => {
        const cutter: TriangleCutter = {
            getScale: () => 1,
            simplify: (indices) => [indices.slice(0, 12), 0],
        };
        const hair = castHairOf(
            "bob",
            cap(),
            15,
            new THREE.MeshLambertNodeMaterial(),
            cutter,
            (work) => work()
        );
        expect(hair.level(0)).toBe(hair.geometry.index);
        expect(hair.level(8).count).toBe(12);
    });
});
