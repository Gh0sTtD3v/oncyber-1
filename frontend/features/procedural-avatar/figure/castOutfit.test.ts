/** @jest-environment node */
import * as THREE from "three/webgpu";
import { vec4 } from "three/tsl";
import { castOutfitOf, type TriangleCutter, type WhenIdle } from "./castOutfit";
import { LEVEL_COUNT, levelTolerance } from "./levels";
import { OUTFIT_FILES } from "./outfitFiles";
import { leanFolds } from "./shading";
import type { LoadedOutfit } from "./wearClothes";

/** A strip of cloth: a row of squares, each two triangles. */
function strip(squares = 8): LoadedOutfit {
    const geometry = new THREE.BufferGeometry();
    const at: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= squares; i++) at.push(i * 0.1, 1, 0, i * 0.1, 1.1, 0);
    for (let i = 0; i < squares; i++) {
        const a = i * 2;
        index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const count = at.length / 3;
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(1), 4)
    );
    geometry.setAttribute(
        "skinIndex",
        new THREE.Uint16BufferAttribute(
            Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)),
            4
        )
    );
    geometry.setAttribute(
        "skinWeight",
        new THREE.Float32BufferAttribute(
            Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)),
            4
        )
    );
    geometry.setIndex(index);
    return {
        geometry,
        bones: ["hips", "spine"],
        hides: [4, 2],
        shrink: [7, 30],
        sheet: true,
    };
}
const wearer = { axes: vec4(1, 0, 0.1, 0) };
/** Cuts to a share of the triangles that falls as more may be lost. */
const cutter = (): TriangleCutter & { asked: number[] } => {
    const asked: number[] = [];
    return {
        asked,
        getScale: () => 2,
        simplify(indices, _positions, _stride, _target, error) {
            asked.push(error);
            const keep = Math.max(1, Math.floor(8 - error * 2000));
            return [indices.slice(0, Math.min(indices.length, keep * 6)), 0];
        },
    };
};

describe("an outfit for a cast", () => {
    it("is the file's mesh on the figure's own bones, with what the file says of the body", () => {
        const file = strip();
        const outfit = castOutfitOf(
            OUTFIT_FILES.stagehand,
            file,
            ["root", "spine", "hips"],
            wearer
        );
        expect(outfit.key).toBe("stagehand");
        expect(outfit.hides).toEqual([4, 2]);
        expect(outfit.shrink).toEqual([7, 30]);
        // Bones go by name: the file's second is the figure's second,
        // its first the figure's third.
        const joints = outfit.geometry.getAttribute("skinIndex");
        expect([joints.getX(0), joints.getY(0)]).toEqual([1, 2]);
        // The file's own mesh is left as it was.
        expect(file.geometry.getAttribute("skinIndex").getY(0)).toBe(0);
        // A single sheet is seen from both sides.
        expect(outfit.material.side).toBe(THREE.DoubleSide);
        // Without a cutter it is whole at every size.
        expect(outfit.level(0)).toBe(outfit.geometry.index);
        expect(outfit.level(9)).toBe(outfit.geometry.index);
    });

    it("is cut down for a level when the page next has a moment, and whole until then", () => {
        const cuts = cutter();
        const waiting: (() => void)[] = [];
        const later: WhenIdle = (work) => waiting.push(work);
        const outfit = castOutfitOf(
            OUTFIT_FILES.stagehand,
            strip(),
            ["hips", "spine"],
            wearer,
            cuts,
            later
        );
        const whole = outfit.geometry.index;
        expect(outfit.level(0)).toBe(whole);
        expect(outfit.level(12)).toBe(whole);
        expect(outfit.level(10)).toBe(whole);
        // One piece of work is due, however much was asked for.
        expect(waiting).toHaveLength(1);
        expect(cuts.asked).toEqual([]);
        // It cuts the finer first, one level a moment, by what the level
        // allows against the mesh's own size.
        waiting.shift()();
        expect(cuts.asked).toEqual([levelTolerance(10) / 2]);
        expect(waiting).toHaveLength(1);
        const ten = outfit.level(10);
        expect(ten).not.toBe(whole);
        expect(ten.count).toBeLessThan(whole.count);
        // The finest there is below a level stands in for it.
        expect(outfit.level(12)).toBe(ten);
        waiting.shift()();
        expect(waiting).toHaveLength(0);
        const twelve = outfit.level(12);
        expect(twelve.count).toBeLessThan(ten.count);
        // The same list each time.
        expect(outfit.level(12)).toBe(twelve);
        expect(outfit.level(LEVEL_COUNT + 5)).toBe(
            outfit.level(LEVEL_COUNT - 1)
        );
    });

    it("keeps a level only if it saves enough on the one finer", () => {
        const cuts = cutter();
        const outfit = castOutfitOf(
            OUTFIT_FILES.stagehand,
            strip(),
            ["hips", "spine"],
            wearer,
            cuts,
            (work) => work()
        );
        // Level 1 allows too little to lose a triangle: the whole mesh.
        expect(outfit.level(1)).toBe(outfit.geometry.index);
        const coarse = outfit.level(12);
        expect(coarse.count).toBeLessThan(outfit.geometry.index.count);
        // A level that would lose nothing more is the one before it.
        const all: TriangleCutter = {
            getScale: () => 1,
            simplify: (indices) => [indices.slice(0, 12), 0],
        };
        const same = castOutfitOf(
            OUTFIT_FILES.stagehand,
            strip(),
            ["hips", "spine"],
            wearer,
            all,
            (work) => work()
        );
        expect(same.level(4).count).toBe(12);
        expect(same.level(5)).toBe(same.level(4));
    });

    it("says how it is painted on a body, for a cast that paints, when the page has a moment", () => {
        const waiting: (() => void)[] = [];
        const later: WhenIdle = (work) => waiting.push(work);
        const file = strip();
        // A body of two triangles: the strip covers the first.
        const body = {
            positions: [0, 1, 0, 0.1, 1, 0, 0, 1.1, 0, 0.1, 1.1, 0],
            index: [0, 1, 2, 2, 1, 3],
        };
        const outfit = castOutfitOf(
            OUTFIT_FILES.stagehand,
            { ...file, hides: [0, 1] },
            ["hips", "spine"],
            wearer,
            undefined,
            later,
            false,
            body
        );
        // Not yet: it is worked out when there is a moment, once.
        expect(outfit.paint()).toBeNull();
        expect(outfit.paint()).toBeNull();
        expect(waiting).toHaveLength(1);
        waiting.shift()();
        const paint = outfit.paint();
        // Four numbers a vertex of the body: the strip is white cloth.
        expect(Array.from(paint)).toEqual([
            ...[255, 255, 255, 255],
            ...[255, 255, 255, 255],
            ...[255, 255, 255, 255],
            ...[0, 0, 0, 0],
        ]);
        expect(outfit.paint()).toBe(paint);
        expect(waiting).toHaveLength(0);
        // Given no body, it says nothing of paint: it is always a mesh.
        expect(
            castOutfitOf(
                OUTFIT_FILES.stagehand,
                file,
                ["hips", "spine"],
                wearer
            ).paint
        ).toBeUndefined();
    });

    /** The pixel stage of what a mesh would be drawn with, as text. */
    const fragmentOf = (mesh: THREE.Mesh) => {
        const canvas = {
            style: {},
            width: 1,
            height: 1,
            addEventListener() {},
            removeEventListener() {},
            getContext: () => null,
        };
        const gpu = new THREE.WebGPURenderer({
            canvas: canvas as unknown as HTMLCanvasElement,
        });
        gpu.hasFeature = () => false;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const backend = gpu.backend as any;
        backend.device = { limits: { maxUniformBufferBindingSize: 65536 } };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (gpu as any)._bindings = {
            getSharedBindGroup: (group: unknown) => group,
        };
        backend.utils.getTextureSampleData = () => ({ primarySamples: 1 });
        const builder = backend.createNodeBuilder(mesh, gpu);
        builder.camera = new THREE.PerspectiveCamera();
        builder.scene = new THREE.Scene();
        builder.build();
        return builder.fragmentShader as string;
    };

    it("keeps a sewn outfit's folds on the card at one byte a pixel, where asked to", () => {
        // A sewn strip: its vertices say what their cloth is like, and
        // its folds are painted in a picture.
        const sewn = (): LoadedOutfit => {
            const file = strip();
            const count = file.geometry.getAttribute("position").count;
            for (const [name, width] of [
                ["_cloth", 4],
                ["normal", 3],
                ["uv", 2],
            ] as const)
                file.geometry.setAttribute(
                    name,
                    new THREE.Float32BufferAttribute(
                        new Float32Array(count * width).fill(0.5),
                        width
                    )
                );
            const map = new THREE.Texture({
                width: 8,
                height: 4,
            } as unknown as HTMLImageElement);
            map.colorSpace = THREE.SRGBColorSpace;
            map.wrapS = THREE.RepeatWrapping;
            map.minFilter = THREE.LinearMipmapLinearFilter;
            map.flipY = false;
            return { ...file, map };
        };
        const file = sewn();
        // The same picture, its red alone, as stored.
        const lean = leanFolds(file.map);
        expect(lean).not.toBe(file.map);
        expect(lean.image).toBe(file.map.image);
        expect(lean.format).toBe(THREE.RedFormat);
        expect(lean.colorSpace).toBe(THREE.NoColorSpace);
        expect([lean.wrapS, lean.minFilter, lean.flipY]).toEqual([
            THREE.RepeatWrapping,
            THREE.LinearMipmapLinearFilter,
            false,
        ]);
        // Made once, for all who read it so.
        expect(leanFolds(file.map)).toBe(lean);
        const drawn = (asked: boolean) => {
            const outfit = castOutfitOf(
                OUTFIT_FILES.street,
                file,
                ["hips", "spine"],
                wearer,
                undefined,
                undefined,
                asked
            );
            return fragmentOf(new THREE.Mesh(outfit.geometry, outfit.material));
        };
        // Its stored value is turned to light in the shader: the curve a
        // card applies to a picture's own values.
        const TO_LIGHT = "0.9478672986";
        expect(drawn(true)).toContain(TO_LIGHT);
        // Not unless asked.
        expect(drawn(false)).not.toContain(TO_LIGHT);
        // A painted outfit's picture is its colours: it stays as it is.
        const painted = strip();
        painted.geometry.setAttribute(
            "uv",
            file.geometry.getAttribute("uv").clone()
        );
        painted.geometry.setAttribute(
            "normal",
            file.geometry.getAttribute("normal").clone()
        );
        const outfit = castOutfitOf(
            OUTFIT_FILES.stagehand,
            { ...painted, map: file.map },
            ["hips", "spine"],
            wearer,
            undefined,
            undefined,
            true
        );
        expect(
            fragmentOf(new THREE.Mesh(outfit.geometry, outfit.material))
        ).not.toContain(TO_LIGHT);
    });
});
