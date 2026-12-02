/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { styleFigure } from "./createFigure";
import type { FigureInfo } from "./format";
import {
    LEVEL_BASE,
    LEVEL_COUNT,
    levelFor,
    levelTolerance,
    levelsWithin,
    pixelSize,
} from "./levels";
import { STAGEHAND_STYLE, type FigureStyle } from "./style";

const FILE = path.join(__dirname, "../../../public/models/figure_male.vrm");

async function load() {
    const file = readFileSync(FILE);
    const loader = new GLTFLoader();
    loader.register(
        (parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true })
    );
    const gltf = await loader.parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        ""
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return gltf.userData.vrm as any;
}

/** The Stagehand without his hair: the figure's own three meshes. */
const BALD: FigureStyle = {
    ...STAGEHAND_STYLE,
    shape: { ...STAGEHAND_STYLE.shape, hair: undefined },
};

describe("the levels a figure is drawn at", () => {
    it("are steps of what a view can show, the first the whole mesh", () => {
        expect(levelTolerance(0)).toBe(0);
        expect(levelTolerance(1)).toBe(LEVEL_BASE);
        expect(levelTolerance(3)).toBeCloseTo(LEVEL_BASE * 2, 12);
        // A view is given the coarsest level that leaves out nothing it
        // could show.
        expect(levelFor(0)).toBe(0);
        expect(levelFor(LEVEL_BASE * 0.99)).toBe(0);
        for (let level = 1; level < LEVEL_COUNT; level++) {
            expect(levelFor(levelTolerance(level))).toBe(level);
            expect(levelFor(levelTolerance(level) * 1.2)).toBe(level);
            expect(levelFor(levelTolerance(level) * 0.99)).toBe(level - 1);
        }
        expect(levelFor(1e9)).toBe(LEVEL_COUNT - 1);
        expect(levelFor(NaN)).toBe(0);
    });

    it("go by the size of a pixel where the figure stands", () => {
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
        // Ten metres off, a picture 1080 pixels high takes in 9.33 m.
        expect(pixelSize(camera, 10, 1080)).toBeCloseTo(9.326 / 1080, 5);
        expect(pixelSize(camera, 20, 1080)).toBeCloseTo(
            2 * pixelSize(camera, 10, 1080),
            12
        );
        camera.zoom = 2;
        expect(pixelSize(camera, 10, 1080)).toBeCloseTo(4.663 / 1080, 5);
        // A flat view's pixels are one size at any distance.
        const flat = new THREE.OrthographicCamera(-2, 2, 1, -1, 0.1, 100);
        expect(pixelSize(flat, 3, 500)).toBeCloseTo(0.004, 12);
        expect(pixelSize(flat, 30, 500)).toBeCloseTo(0.004, 12);
    });

    it("are the finest that keep a figure within so many triangles, some parts ahead of others", () => {
        // Two parts that halve with every level: 4,096 and 1,024 whole.
        const body = (level: number) => 4096 >> level;
        const face = (level: number) => 1024 >> level;
        expect(levelsWithin([body, face], [0, 0], 5120)).toEqual([0, 0]);
        expect(levelsWithin([body, face], [0, 0], 5119)).toEqual([1, 1]);
        expect(levelsWithin([body, face], [0, 0], 700)).toEqual([3, 3]);
        // The face kept two levels finer: the body gives way first, and
        // the face only once the body is two levels down.
        expect(levelsWithin([body, face], [0, 2], 5119)).toEqual([1, 0]);
        expect(levelsWithin([body, face], [0, 2], 3071)).toEqual([2, 0]);
        expect(levelsWithin([body, face], [0, 2], 2047)).toEqual([3, 1]);
        // What is ahead is never coarser than what it is ahead of.
        for (let most = 0; most < 5200; most += 97) {
            const [rest, ahead] = levelsWithin([body, face], [0, 2], most);
            expect(ahead).toBeLessThanOrEqual(rest);
            if (rest < LEVEL_COUNT - 1)
                expect(body(rest) + face(ahead)).toBeLessThanOrEqual(most);
        }
        // Where nothing is few enough, the coarsest there is.
        const last = LEVEL_COUNT - 1;
        expect(levelsWithin([() => 50, () => 50], [0, 2], 99)).toEqual([
            last,
            last,
        ]);
    });

    it("are read from the figure's file and kept off its meshes", async () => {
        const untouched = await load();
        let stored = 0;
        untouched.scene.traverse((object: THREE.Object3D) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const detail = mesh.geometry.getAttribute("_detail");
            expect(detail.itemSize).toBe(2);
            expect(detail.count).toBe(mesh.geometry.attributes.position.count);
            stored++;
        });
        expect(stored).toBe(3);
        const figure = styleFigure(await load(), BALD);
        expect(figure.levels.known).toBe(true);
        for (const mesh of Object.values(figure.meshes))
            expect(mesh.geometry.hasAttribute("_detail")).toBe(false);
    });

    it("leave out more the less a view can show, and hold an eye until it is a few pixels wide", async () => {
        const vrm = await load();
        const figure = styleFigure(vrm, BALD);
        const { levels } = figure;
        // The whole mesh first: the very list the mesh has.
        expect(levels.index("face", 0)).toBe(figure.meshes.face.geometry.index);
        expect(levels.triangles(0)).toBe(11348);
        let before = Infinity;
        for (let level = 0; level < LEVEL_COUNT; level++) {
            const triangles = levels.triangles(level);
            expect(triangles).toBeLessThanOrEqual(before);
            before = triangles;
            // The same list each time it is asked for.
            expect(levels.index("body", level)).toBe(
                levels.index("body", level)
            );
        }
        // Nothing can go for a quarter of a millimetre...
        expect(levels.triangles(1)).toBeGreaterThan(11348 * 0.98);
        // ...more than half of it for half a centimetre, seven eighths
        // for a centimetre and a half, and nearly all by the last.
        expect(levels.triangles(levelFor(0.005))).toBeLessThan(11348 * 0.45);
        expect(levels.triangles(levelFor(0.016))).toBeLessThan(11348 * 0.14);
        expect(before).toBeLessThan(11348 * 0.06);
        // Every level is a list of whole triangles over the same
        // vertices. The rims of the eyes and the mouth are all there
        // while a view shows three millimetres...
        const { eyes, mouth } = (vrm.scene.userData.figure as FigureInfo)
            .landmarks;
        const rims = [...eyes.left.loop, ...eyes.right.loop, ...mouth.loop];
        const usedAt = (mesh: "face" | "ink", level: number) =>
            new Set(Array.from(levels.index(mesh, level).array));
        const held = usedAt("face", levelFor(0.003));
        for (const v of rims) expect(held.has(v)).toBe(true);
        // ...thinner, never gone, while it shows two centimetres (an eye
        // is then a pixel and a half wide)...
        const thin = usedAt("face", levelFor(0.02));
        const eye = eyes.left.loop.filter((v) => thin.has(v)).length;
        expect(eye).toBeGreaterThanOrEqual(3);
        expect(eye).toBeLessThan(eyes.left.loop.length / 2);
        expect(usedAt("ink", levelFor(0.02)).size).toBeGreaterThan(20);
        // ...and closed over, with nothing of the ink left, once an eye
        // is under a pixel: the face is then skin alone.
        const coarsest = levels.index("face", LEVEL_COUNT - 1);
        const used = new Set(Array.from(coarsest.array));
        expect(coarsest.count % 3).toBe(0);
        expect(rims.filter((v) => used.has(v)).length).toBeLessThanOrEqual(3);
        for (const level of [levelFor(0.032), LEVEL_COUNT - 1])
            expect(levels.index("ink", level).count).toBe(0);
        for (let t = 0; t < coarsest.count; t += 3)
            expect(
                new Set([
                    coarsest.getX(t),
                    coarsest.getX(t + 1),
                    coarsest.getX(t + 2),
                ]).size
            ).toBe(3);
    });

    it("say at which level each vertex is first left out", async () => {
        const vrm = await load();
        const { levels, meshes } = styleFigure(vrm, BALD);
        for (const key of ["body", "face", "ink"] as const) {
            const gone = levels.gone(key);
            expect(gone).toHaveLength(
                meshes[key].geometry.getAttribute("position").count
            );
            // The same list each time.
            expect(levels.gone(key)).toBe(gone);
            // Some of the skin is in every level; the ink has all gone
            // by the last (see `goesWhole` in detail.ts). Something
            // goes at most levels.
            expect(gone.filter((at) => at === LEVEL_COUNT).length > 0).toBe(
                key !== "ink"
            );
            expect(new Set(gone).size).toBeGreaterThan(4);
            for (let level = 0; level < LEVEL_COUNT; level++) {
                // A level's triangles name only vertices still in it,
                // and nearly all of those.
                const used = new Set(
                    Array.from(levels.index(key, level).array)
                );
                for (const v of used) expect(gone[v]).toBeGreaterThan(level);
                expect(used.size).toBeGreaterThanOrEqual(
                    gone.filter((at) => at > level).length * 0.97
                );
            }
        }
    });

    it("say which of the whole mesh's triangles each of a level's was made from", async () => {
        const vrm = await load();
        const { levels } = styleFigure(vrm, BALD);
        const whole = levels.index("body", 0);
        const own = levels.origins("body", 0);
        expect(own).toHaveLength(whole.count / 3);
        expect(Array.from(own.subarray(0, 4))).toEqual([0, 1, 2, 3]);
        const level = 9;
        const coarse = levels.index("body", level);
        const from = levels.origins("body", level);
        // The same list each time; one for each triangle, in order.
        expect(levels.origins("body", level)).toBe(from);
        expect(from).toHaveLength(coarse.count / 3);
        expect(from.length).toBeLessThan(own.length);
        for (let t = 1; t < from.length; t++)
            expect(from[t]).toBeGreaterThan(from[t - 1]);
        // A triangle keeps every corner its own had that is still there.
        const gone = levels.gone("body");
        for (const t of [0, 17, from.length - 1])
            for (let k = 0; k < 3; k++) {
                const was = whole.getX(from[t] * 3 + k);
                if (gone[was] > level) expect(coarse.getX(t * 3 + k)).toBe(was);
            }
    });

    it("can be set on a figure by itself", async () => {
        const figure = styleFigure(await load(), BALD);
        const whole = figure.meshes.body.geometry.index;
        const drawn = figure.setDetail(0.004);
        expect(drawn).toBe(figure.levels.triangles(levelFor(0.004)));
        expect(drawn).toBeLessThan(11348 * 0.6);
        expect(figure.meshes.body.geometry.index).not.toBe(whole);
        expect(
            (figure.meshes.body.geometry.index.count +
                figure.meshes.face.geometry.index.count +
                figure.meshes.ink.geometry.index.count) /
                3
        ).toBe(drawn);
        // The figure is still all there to go back to.
        expect(figure.triangles).toBe(11348);
        expect(figure.setDetail(0)).toBe(11348);
        expect(figure.meshes.body.geometry.index).toBe(whole);
    });

    it("draws a figure's hair coarser with the rest of it", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const hair = figure.hairLevels;
        const whole = figure.hair.geometry;
        expect(hair.at(0)).toBe(whole);
        expect(figure.triangles).toBe(11348 + whole.index.count / 3);
        // Nothing of it can go for a view that shows a millimetre...
        expect(hair.at(levelFor(0.001))).toBe(whole);
        // ...and for one that shows no less than a centimetre, most.
        const drawn = figure.setDetail(0.01);
        const coarse = figure.hair.geometry;
        expect(coarse).not.toBe(whole);
        expect(coarse).toBe(hair.at(levelFor(0.01)));
        expect(coarse.index.count).toBeLessThan(whole.index.count * 0.5);
        expect(drawn).toBe(
            figure.levels.triangles(levelFor(0.01)) + coarse.index.count / 3
        );
        // Its vertices still say whose they are and where on a lock.
        for (const name of ["position", "normal", "strand", "skinIndex"])
            expect(coarse.hasAttribute(name)).toBe(true);
        // From the level that first leaves out more than hair is true
        // to, each is coarser than the one before: hair is thinned in
        // step with the rest of the figure, not some levels later.
        for (let level = 7; level <= 14; level++)
            expect(hair.triangles(level)).toBeLessThan(
                hair.triangles(level - 1)
            );
        // Levels that would lose the same share one mesh.
        expect(hair.at(LEVEL_COUNT - 1)).toBe(hair.at(LEVEL_COUNT - 2));
        expect(figure.setDetail(0)).toBe(figure.triangles);
        expect(figure.hair.geometry).toBe(whole);
        // A figure with no hair has none at any level.
        const bald = styleFigure(await load(), BALD);
        expect(bald.hair).toBeNull();
        expect(bald.hairLevels).toBeNull();
    });
});
