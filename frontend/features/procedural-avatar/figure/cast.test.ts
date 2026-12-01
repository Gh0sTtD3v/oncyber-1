/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CHARACTER_CELLS, characterOf, createFigureCast } from "./cast";
import { styleFigure } from "./createFigure";
import { createFigureCrowd, createFigurePoses } from "./crowd";
import { LOOK_SIZE, lookOf } from "./looks";
import { FRAME_CELLS } from "./shading";
import { STANCES, standFigure } from "./stances";
import { PLAIN_STYLE, STAGEHAND_STYLE, type FigureStyle } from "./style";
import { variedLook } from "./vary";

const FILE = path.join(__dirname, "../../../public/models/figure_male.vrm");

/** The file as the app loads it, made into a character. */
async function made(style: FigureStyle) {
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
    const vrm = gltf.userData.vrm as any;
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.updateMatrixWorld(true);
    return {
        vrm,
        figure: styleFigure(vrm, JSON.parse(JSON.stringify(style)), {
            form: "basic",
        }),
    };
}

const BALD: FigureStyle = {
    ...STAGEHAND_STYLE,
    shape: { ...STAGEHAND_STYLE.shape, hair: undefined },
};
const CROP: FigureStyle = {
    ...STAGEHAND_STYLE,
    shape: { ...STAGEHAND_STYLE.shape, hair: "crop" },
};
const PLAIN: FigureStyle = {
    ...PLAIN_STYLE,
    shape: { ...PLAIN_STYLE.shape, hair: undefined },
};

const stances = Object.values(STANCES);
/** A figure's own poses: every stance, a row each. */
function posesOf({ vrm, figure }: Awaited<ReturnType<typeof made>>) {
    const poses = createFigurePoses(figure, stances.length);
    stances.forEach((stance, row) => {
        standFigure(vrm, stance, figure.frames.forwardZ);
        poses.capture(row);
    });
    return poses;
}

/** The shaders a mesh would be drawn with on WebGPU, as text. */
function shadersOf(mesh: THREE.Mesh) {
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
    (gpu as any)._bindings = { getSharedBindGroup: (group: unknown) => group };
    backend.utils.getTextureSampleData = () => ({ primarySamples: 1 });
    const builder = backend.createNodeBuilder(mesh, gpu);
    builder.camera = new THREE.PerspectiveCamera();
    builder.scene = new THREE.Scene();
    builder.build();
    return {
        vertex: builder.vertexShader as string,
        fragment: builder.fragmentShader as string,
        shared: builder.objectSpecific === false,
    };
}
const fetches = (shader: string) => shader.split("textureLoad(").length - 1;

describe("a character as a cast keeps it", () => {
    it("is plain numbers: its vertices, its measurements, where its bones rest", async () => {
        const { figure } = await made(STAGEHAND_STYLE);
        const character = characterOf(figure);
        for (const key of ["body", "face", "ink"] as const) {
            const count = figure.meshes[key].geometry.attributes.position.count;
            expect(character[key]).toBeInstanceOf(Float32Array);
            expect(character[key].length).toBe(
                count * CHARACTER_CELLS[key] * 4
            );
            // Each vertex's place comes first.
            const per = CHARACTER_CELLS[key] * 4;
            const place = figure.meshes[key].geometry.attributes.position;
            for (const v of [0, 7, count - 1])
                expect(
                    Array.from(character[key].subarray(v * per, v * per + 3))
                ).toEqual([place.getX(v), place.getY(v), place.getZ(v)]);
        }
        expect(character.frames.length).toBe(FRAME_CELLS * 4);
        expect(character.joints.length).toBe(
            figure.meshes.body.skeleton.bones.length * 3
        );
        expect(character.sizes.eyeWidth).toBe(figure.frames.eyeWidth);
        // The face says which part each vertex is, as a whole number.
        const part = figure.meshes.face.geometry.attributes.part;
        for (const v of [0, 100, 1000])
            expect(character.face[v * 20 + 3]).toBe(
                Math.round(part.getX(v) * 255)
            );
        // Its hair is named by what came out, and gives each level.
        expect(character.hair.key).toMatch(/^[0-9a-f]+$/);
        const whole = character.hair.level(0);
        expect(whole.index.length / 3).toBe(figure.hairLevels.triangles(0));
        expect(character.hair.level(0)).toBe(whole);
    });

    it("is named by its shape: the same for the same, whatever its hair", async () => {
        const [a, b, crop, plain] = await Promise.all(
            [STAGEHAND_STYLE, STAGEHAND_STYLE, CROP, PLAIN].map(made)
        );
        const [one, same, cropped, other] = [a, b, crop, plain].map((m) =>
            characterOf(m.figure)
        );
        expect(same.key).toBe(one.key);
        expect(same.hair.key).toBe(one.hair.key);
        expect(cropped.key).toBe(one.key);
        expect(cropped.hair.key).not.toBe(one.hair.key);
        expect(other.key).not.toBe(one.key);
        expect(other.hair).toBeNull();
        // A look moves no vertex: it is the same shape.
        const looked = await made(variedLook(STAGEHAND_STYLE, 5));
        expect(characterOf(looked.figure).key).toBe(one.key);
    });

    it("needs a figure in its basic form", async () => {
        const file = await made(STAGEHAND_STYLE);
        const full = { ...file.figure, form: "full" as const };
        expect(() => characterOf(full)).toThrow(/basic form/);
    });
});

describe("a cast", () => {
    it("keeps one row for characters of one shape, and gives rows back", async () => {
        const base = await made(PLAIN);
        const poses = posesOf(base);
        const cast = createFigureCast(base.figure, { capacity: 8, poses });
        const [stage, crop, plain] = (
            await Promise.all([STAGEHAND_STYLE, CROP, PLAIN].map(made))
        ).map((m) => characterOf(m.figure));
        const a = cast.add(stage);
        const b = cast.add(crop);
        const c = cast.add(plain);
        expect(new Set([a, b, c]).size).toBe(3);
        expect(cast.characters).toBe(3);
        // The Stagehand and his cropped self are one shape.
        expect(cast.shapes).toBe(2);
        // The same character again is the same number.
        expect(cast.add(stage)).toBe(a);
        expect(cast.characters).toBe(3);
        cast.remove(a);
        expect(cast.character(a)).toBe(stage);
        cast.remove(a);
        expect(cast.character(a)).toBeNull();
        expect(cast.characters).toBe(2);
        expect(cast.shapes).toBe(2);
        cast.remove(b);
        expect(cast.shapes).toBe(1);
        expect(() => cast.remove(b)).toThrow(/no character/);
        // A freed row is used again.
        expect(cast.add(crop)).toBe(a);
    });

    it("puts each vertex of a character where its meshes look for it", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            characters: 3,
            poses: posesOf(base),
        });
        const plain = characterOf(base.figure);
        const stage = characterOf((await made(BALD)).figure);
        cast.add(plain);
        const second = cast.add(stage);
        for (const key of ["body", "face", "ink"] as const) {
            const table = cast.tables.vertices[key];
            const data = table.image.data as Float32Array;
            const layer = table.image.width * table.image.height * 4;
            const per = CHARACTER_CELLS[key] * 4;
            const to = cast.placeOf(key);
            expect(table.image.depth).toBe(3);
            for (const v of [0, 1, 500, to.length - 1])
                expect(
                    Array.from(
                        data.subarray(
                            second * layer + to[v] * per,
                            second * layer + (to[v] + 1) * per
                        )
                    )
                ).toEqual(
                    Array.from(stage[key].subarray(v * per, (v + 1) * per))
                );
            // The meshes name vertices where they are kept: every
            // level's triangles are a run from the start.
            const whole = cast.meshes[key].geometry;
            expect(whole.attributes.position.count).toBe(to.length);
        }
        const rows = cast.tables.frames.image.data as Float32Array;
        expect(
            Array.from(
                rows.subarray(
                    second * FRAME_CELLS * 4,
                    (second + 1) * FRAME_CELLS * 4
                )
            )
        ).toEqual(Array.from(stage.frames));
    });

    it("takes a figure's look on its own character's measurements", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            poses: posesOf(base),
        });
        const stage = await made(BALD);
        const who = cast.add(characterOf(stage.figure));
        expect(() => cast.set(0, { look: STAGEHAND_STYLE })).toThrow(
            /character before its look/
        );
        const look = variedLook(STAGEHAND_STYLE, 3);
        cast.set(2, { character: who, look });
        const rows = cast.tables.looks.image.data as Float32Array;
        expect(Array.from(rows.subarray(2 * LOOK_SIZE, 3 * LOOK_SIZE))).toEqual(
            Array.from(lookOf(look, stage.figure.frames))
        );
    });

    it("poses a character built to other proportions from the figure's own poses", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 6,
            poses: posesOf(base),
        });
        // The Stagehand has a build of his own: his bones rest elsewhere.
        const stage = await made(BALD);
        const own = posesOf(stage);
        const crowd = createFigureCrowd(stage.figure, {
            capacity: 6,
            poses: own,
            blend: "figure",
        });
        const who = cast.add(characterOf(stage.figure));
        const plain = cast.add(characterOf(base.figure));
        const stands: (number | [number, number, number])[] = [
            0,
            3,
            [1, 2, 0.4],
            [4, 5, 0.75],
            5,
        ];
        stands.forEach((pose, i) => {
            cast.set(i, { character: who, look: STAGEHAND_STYLE, pose });
            crowd.set(i, { pose });
        });
        cast.set(5, { character: plain, look: PLAIN_STYLE, pose: 3 });
        cast.count = 6;
        crowd.count = 5;
        cast.update(0);
        crowd.update(0);
        const mine = cast.posed.image.data as Float32Array;
        const theirs = crowd.posed.image.data as Float32Array;
        const row = stage.figure.meshes.body.skeleton.bones.length * 12;
        let most = 0;
        let moved = 0;
        const plainRows = base.figure.meshes.body.skeleton.bones.length * 12;
        for (let at = 0; at < 5 * row; at++) {
            most = Math.max(most, Math.abs(mine[at] - theirs[at]));
        }
        // To a few millionths of a metre: what 32-bit numbers keep.
        expect(most).toBeLessThan(5e-6);
        // And it is his build that the poses were put right for: the
        // figure's own poses, as they are, are centimetres off his.
        const baseCrowd = createFigureCrowd(base.figure, {
            capacity: 1,
            poses: cast.poses,
            blend: "figure",
        });
        baseCrowd.set(0, { pose: 3 });
        baseCrowd.count = 1;
        baseCrowd.update(0);
        const plainPosed = baseCrowd.posed.image.data as Float32Array;
        for (let at = 0; at < plainRows; at++)
            moved = Math.max(
                moved,
                Math.abs(plainPosed[at] - theirs[row + at])
            );
        expect(moved).toBeGreaterThan(0.01);
        // A character with the figure's own bones is posed as the
        // figure is, number for number.
        expect(Array.from(mine.subarray(5 * row, 6 * row))).toEqual(
            Array.from(plainPosed.subarray(0, plainRows))
        );
    });

    it("draws every character from three meshes a size, and one more for each head of hair", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 12,
            poses: posesOf(base),
        });
        const characters = (
            await Promise.all([STAGEHAND_STYLE, CROP, PLAIN, BALD].map(made))
        ).map((m) => characterOf(m.figure));
        const numbers = characters.map((character) => cast.add(character));
        for (let i = 0; i < 12; i++)
            cast.set(i, {
                character: numbers[i % 4],
                look: STAGEHAND_STYLE,
                pose: i % stances.length,
            });
        cast.count = 12;
        cast.update(0);
        // Whole: body, face and ink once for all twelve, and the two
        // heads of hair that are worn.
        expect(cast.drawn).toEqual({
            figures: 12,
            draws: 5,
            triangles:
                12 * base.figure.triangles +
                (3 * characters[0].hair.level(0).index.length) / 3 +
                (3 * characters[1].hair.level(0).index.length) / 3,
        });
        const meshes = cast.object.children as THREE.InstancedMesh[];
        expect(meshes.filter((mesh) => mesh.visible).length).toBe(5);
        expect(cast.meshes.body.count).toBe(12);
        // A figure that is not cast is not drawn; one taken out is not.
        cast.clear(3);
        cast.update(0);
        expect(cast.drawn.figures).toBe(11);
        // A character given back takes its figures with it.
        cast.remove(numbers[0]);
        cast.update(0);
        expect(cast.drawn.figures).toBe(8);
        expect(cast.drawn.draws).toBe(4);
    });

    it("leaves out the figures a view cannot show, as a crowd does", async () => {
        const base = await made(PLAIN);
        const stage = await made(STAGEHAND_STYLE);
        const count = 120;
        const cast = createFigureCast(base.figure, {
            capacity: count,
            poses: posesOf(base),
        });
        const crowd = createFigureCrowd(stage.figure, {
            capacity: count,
            poses: posesOf(stage),
        });
        const who = cast.add(characterOf(stage.figure));
        const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 100);
        camera.position.set(0, 2.6, 4.8);
        camera.lookAt(0, 1.2, 0);
        camera.updateMatrixWorld(true);
        const place = new THREE.Object3D();
        let seed = 11;
        const random = () =>
            ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
        for (let i = 0; i < count; i++) {
            const far = 16 * Math.sqrt(random());
            const round = random() * Math.PI * 2;
            place.position.set(Math.cos(round) * far, 0, Math.sin(round) * far);
            place.rotation.y = random() * Math.PI * 2;
            place.updateMatrix();
            const own = {
                matrix: place.matrix.clone(),
                pose: i % stances.length,
            };
            cast.set(i, { ...own, character: who, look: STAGEHAND_STYLE });
            crowd.set(i, own);
        }
        cast.count = crowd.count = count;
        const view = { camera, height: 1080 };
        cast.update(0, view);
        crowd.update(0, view);
        // The cast's test is a little looser (one ball serves every
        // character), never tighter.
        expect(cast.drawn.figures).toBeGreaterThanOrEqual(crowd.drawn.figures);
        expect(cast.drawn.figures).toBeLessThan(crowd.drawn.figures + 8);
        expect(cast.drawn.figures).toBeLessThan(count * 0.7);
        expect(cast.drawn.triangles).toBeLessThan(
            cast.drawn.figures * stage.figure.triangles
        );
        // Told not to, it leaves none out.
        cast.update(0, { ...view, cull: false });
        expect(cast.drawn.figures).toBe(count);
    });

    it("has shaders the engine can share between sizes and between characters", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            poses: posesOf(base),
        });
        const stage = await made(STAGEHAND_STYLE);
        const who = cast.add(characterOf(stage.figure));
        cast.set(0, { character: who, look: STAGEHAND_STYLE });
        cast.count = 1;
        cast.update(0);
        const meshes = cast.object.children as THREE.InstancedMesh[];
        expect(meshes.length).toBe(4);
        const reads: Record<string, number[]> = {};
        for (const mesh of meshes) {
            // A mesh with more than seven lists of its own has a shader
            // written for it alone.
            const lists = Object.keys(mesh.geometry.attributes).length;
            expect(lists).toBeLessThanOrEqual(7);
            const { vertex, fragment, shared } = shadersOf(mesh);
            expect(shared).toBe(true);
            // No picture is sampled: every read is a cell of a table.
            expect(fragment).not.toContain("textureSample(");
            reads[mesh.name.replace(/^figure-cast-/, "").replace(/-.*/, "")] = [
                fetches(vertex),
                fetches(fragment),
            ];
        }
        // A vertex reads its place and its figure's pose: three cells a
        // bone it hangs on, and what its character keeps for it.
        expect(reads.body[0]).toBe(2 + 4 * 3);
        expect(reads.face[0]).toBe(5 + 3);
        expect(reads.ink[0]).toBe(3 + 3);
        expect(reads.hair[0]).toBe(3);
        // The body's pixels read its look's five cells and nothing of
        // its character; hair its two.
        expect(reads.body[1]).toBe(5);
        expect(reads.hair[1]).toBe(2);
    });

    it("says what it cannot hold", async () => {
        const base = await made(PLAIN);
        const poses = posesOf(base);
        expect(() =>
            createFigureCast(base.figure, { capacity: 0, poses })
        ).toThrow(/one figure or more/);
        expect(() =>
            createFigureCast(base.figure, {
                capacity: 4,
                characters: 300,
                poses,
            })
        ).toThrow(/256 characters/);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            characters: 1,
            poses,
        });
        cast.add(characterOf(base.figure));
        const other = characterOf((await made(BALD)).figure);
        expect(() => cast.add(other)).toThrow(/no room/);
        expect(() => cast.set(9, {})).toThrow(/no figure 9/);
        expect(() => cast.set(0, { character: 5 })).toThrow(/no character 5/);
        expect(() => cast.set(0, { pose: 99 })).toThrow(/no pose 99/);
        expect(() =>
            cast.add({ ...other, body: other.body.subarray(8) })
        ).toThrow(/another figure/);
    });
});
