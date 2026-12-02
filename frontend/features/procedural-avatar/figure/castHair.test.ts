/** @jest-environment node */
import * as THREE from "three/webgpu";
import { castHairOf, type TriangleCutter, type WhenIdle } from "./castHair";
import { LEVEL_COUNT, levelTolerance } from "./levels";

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
        const hair = castHairOf("sakurada", file, 15, material);
        expect(hair.key).toBe("hair:sakurada");
        expect(hair.material).toBe(material);
        expect(hair.hides).toEqual([]);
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

    it("is cut down by size", () => {
        const cutter: TriangleCutter = {
            getScale: () => 1,
            simplify: (indices) => [indices.slice(0, 12), 0],
        };
        const hair = castHairOf(
            "sakurada",
            cap(),
            15,
            new THREE.MeshLambertNodeMaterial(),
            cutter,
            (work) => work()
        );
        expect(hair.level(0)).toBe(hair.geometry.index);
        expect(hair.level(8).count).toBe(12);
    });

    /** A long lock: a row of squares, each two triangles. */
    const lock = (squares = 8) => {
        const geometry = new THREE.BufferGeometry();
        const at: number[] = [];
        const index: number[] = [];
        for (let i = 0; i <= squares; i++)
            at.push(i * 0.1, 1, 0, i * 0.1, 1.1, 0);
        for (let i = 0; i < squares; i++) {
            const a = i * 2;
            index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(at, 3)
        );
        geometry.setIndex(index);
        return geometry;
    };
    /** Cuts to a share of the triangles that falls as more may be lost. */
    const cutting = (): TriangleCutter & { asked: number[] } => {
        const asked: number[] = [];
        return {
            asked,
            getScale: () => 2,
            simplify(indices, _positions, _stride, _target, error) {
                asked.push(error);
                const keep = Math.max(1, Math.floor(8 - error * 2000));
                return [
                    indices.slice(0, Math.min(indices.length, keep * 6)),
                    0,
                ];
            },
        };
    };
    const material = () => new THREE.MeshLambertNodeMaterial();

    it("is cut down for a level when the page next has a moment, and whole until then", () => {
        const cuts = cutting();
        const waiting: (() => void)[] = [];
        const later: WhenIdle = (work) => waiting.push(work);
        const hair = castHairOf("long", lock(), 1, material(), cuts, later);
        const whole = hair.geometry.index;
        expect(hair.level(0)).toBe(whole);
        expect(hair.level(12)).toBe(whole);
        expect(hair.level(10)).toBe(whole);
        // One piece of work is due, however much was asked for.
        expect(waiting).toHaveLength(1);
        expect(cuts.asked).toEqual([]);
        // It cuts the finer first, one level a moment, by what the level
        // allows against the mesh's own size.
        waiting.shift()();
        expect(cuts.asked).toEqual([levelTolerance(10) / 2]);
        expect(waiting).toHaveLength(1);
        const ten = hair.level(10);
        expect(ten).not.toBe(whole);
        expect(ten.count).toBeLessThan(whole.count);
        // The finest there is below a level stands in for it.
        expect(hair.level(12)).toBe(ten);
        waiting.shift()();
        expect(waiting).toHaveLength(0);
        const twelve = hair.level(12);
        expect(twelve.count).toBeLessThan(ten.count);
        // The same list each time.
        expect(hair.level(12)).toBe(twelve);
        expect(hair.level(LEVEL_COUNT + 5)).toBe(hair.level(LEVEL_COUNT - 1));
    });

    it("keeps a level only if it saves enough on the one finer", () => {
        const now: WhenIdle = (work) => work();
        const hair = castHairOf("long", lock(), 1, material(), cutting(), now);
        // Level 1 allows too little to lose a triangle: the whole mesh.
        expect(hair.level(1)).toBe(hair.geometry.index);
        const coarse = hair.level(12);
        expect(coarse.count).toBeLessThan(hair.geometry.index.count);
        // A level that would lose nothing more is the one before it.
        const all: TriangleCutter = {
            getScale: () => 1,
            simplify: (indices) => [indices.slice(0, 12), 0],
        };
        const same = castHairOf("long", lock(), 1, material(), all, now);
        expect(same.level(4).count).toBe(12);
        expect(same.level(5)).toBe(same.level(4));
    });
});
