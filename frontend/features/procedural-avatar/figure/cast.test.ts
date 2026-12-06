/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    CHARACTER_CELLS,
    characterOf,
    createFigureCast,
    type CastStage,
    type CastWorn,
} from "./cast";
import { styleFigure, type StyledFigure } from "./createFigure";
import {
    FACE_AHEAD,
    FIGURE_TRIANGLES,
    WORST_PIXELS,
    createFigureCrowd,
    createFigurePoses,
} from "./crowd";
import { LEVEL_COUNT, levelFor, pixelSize } from "./levels";
import { LOOK_CELLS, LOOK_SIZE, lookOf } from "./looks";
import { FRAME_CELLS } from "./shading";
import { STANCES, standFigure } from "./stances";
import {
    BODYSUIT,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    type FigureStyle,
} from "./style";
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

    it("fits a figure's bodysuit to its own character's limbs", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            poses: posesOf(base),
        });
        // Two characters of different builds, in the same suit; and one
        // of them again without.
        const stage = await made(BALD);
        const [plain, built] = [
            cast.add(characterOf(base.figure)),
            cast.add(characterOf(stage.figure)),
        ];
        const suit = { ...BODYSUIT };
        cast.set(0, { character: plain, look: { ...PLAIN, suit } });
        cast.set(1, { character: built, look: { ...BALD, suit } });
        cast.set(2, { character: built, look: BALD });
        const rows = cast.tables.looks.image.data as Float32Array;
        const row = (figure: number) =>
            rows.subarray(figure * LOOK_SIZE, (figure + 1) * LOOK_SIZE);
        const number = (figure: number, name: string) =>
            row(figure)[
                LOOK_CELLS.findIndex((cell) => cell[1] === name) * 4 + 3
            ];
        const triple = (figure: number, name: string) => {
            const at = LOOK_CELLS.findIndex((cell) => cell[0] === name);
            return Array.from(row(figure).subarray(at * 4, at * 4 + 3));
        };
        // As each figure on its own would wear it.
        const within = (a: number, b: number) =>
            expect(Math.abs(a - b)).toBeLessThan(1e-6);
        for (const [figure, own] of [
            [0, base.figure],
            [1, stage.figure],
        ] as const) {
            const alone = lookOf(
                { ...own.style, suit },
                own.frames
            ) as Float32Array;
            Array.from(row(figure)).forEach((value, i) =>
                within(value, alone[i])
            );
        }
        // The same cloth, cut to arms of different lengths.
        expect(triple(1, "suit")).toEqual(triple(0, "suit"));
        expect(number(1, "suitWrist")).toBeGreaterThan(
            number(0, "suitWrist") + 0.02
        );
        expect(number(1, "suitSleeve")).toBeGreaterThan(
            number(0, "suitSleeve") + 0.02
        );
        // And the one without wears none.
        expect(triple(2, "suitArm")).toEqual([0, 0, 0]);
        expect(number(2, "suitSleeve")).toBe(0);
    });

    it("keeps for each character how far its suit was eased over each vertex of its body", async () => {
        const bare = characterOf((await made(BALD)).figure);
        const suited = (await made({ ...BALD, suit: BODYSUIT })).figure;
        const worn = characterOf(suited);
        // Another shape: its seat lies as cloth does.
        expect(worn.key).not.toBe(bare.key);
        const per = CHARACTER_CELLS.body * 4;
        let eased = 0;
        for (let v = 0; v < suited.eased.length; v++) {
            // Beside which way the vertex faces, in the second cell.
            expect(worn.body[v * per + 7]).toBe(suited.eased[v]);
            expect(bare.body[v * per + 7]).toBe(0);
            if (suited.eased[v]) eased++;
        }
        expect(eased).toBeGreaterThan(6);
        // A cast takes such a character as any other.
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        cast.set(0, {
            character: cast.add(worn),
            look: { ...BALD, suit: BODYSUIT },
        });
        cast.count = 1;
        cast.update(0);
        expect(cast.drawn.figures).toBe(1);
    });

    it("poses a character built to other proportions from the figure's own poses", async () => {
        const base = await made(PLAIN);
        const basePoses = posesOf(base);
        const cast = createFigureCast(base.figure, {
            capacity: 6,
            poses: basePoses,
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
            poses: basePoses,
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

    it("draws no figure with more triangles than it may have, its face kept finer than the rest", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const who = cast.add(characterOf(base.figure));
        cast.set(0, { character: who, look: PLAIN_STYLE, pose: 0 });
        cast.count = 1;
        const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 200);
        const from = (distance: number) => {
            camera.position.set(0, 0.9, distance);
            camera.lookAt(0, 0.9, 0);
            camera.updateMatrixWorld(true);
            // What a pixel of the picture covers of the figure there.
            return pixelSize(camera, distance - 0.9, 1080);
        };
        /** The level the one figure's body, and its face, are drawn at. */
        const drawnAt = () => {
            const level = (start: string) => {
                const [mesh, ...more] = (
                    cast.object.children as THREE.InstancedMesh[]
                ).filter(
                    (child) =>
                        child.visible &&
                        child.count === 1 &&
                        child.name.startsWith(start)
                );
                expect(more).toEqual([]);
                return Number(mesh.name.slice(start.length + 1)) || 0;
            };
            return {
                body: level("figure-cast-body"),
                face: level("figure-cast-face"),
            };
        };
        const { levels } = base.figure;
        const view = { camera, height: 1080 };

        // Six metres off it shows more than a thousand triangles can
        // draw: by its size alone it has a few thousand.
        const pixel = from(6);
        cast.update(0, { ...view, most: 0 });
        const bySize = levelFor(pixel);
        expect(drawnAt()).toEqual({ body: bySize, face: bySize });
        expect(cast.drawn.triangles).toBe(levels.triangles(bySize));
        expect(cast.drawn.triangles).toBeGreaterThan(2500);

        // Given a most, it has no more, however large it shows; and what
        // it has goes to its face first, so many levels finer.
        cast.update(0, { ...view, most: 1200, worst: 0 });
        const within = drawnAt();
        expect(cast.drawn.triangles).toBeLessThanOrEqual(1200);
        expect(within.body).toBeGreaterThan(bySize);
        expect(within.face).toBe(within.body - FACE_AHEAD);
        expect(cast.drawn.triangles).toBe(
            (levels.index("body", within.body).count +
                levels.index("face", within.face).count +
                levels.index("ink", within.face).count) /
                3
        );
        // The finest that fits: a level finer would be over.
        expect(
            (levels.index("body", within.body - 1).count +
                levels.index("face", within.face - 1).count +
                levels.index("ink", within.face - 1).count) /
                3
        ).toBeGreaterThan(1200);

        // But never so coarse that it is off by more than so many
        // pixels: near, that is what decides, and it has more.
        cast.update(0, { ...view, most: 1200, worst: 2 });
        expect(drawnAt()).toEqual({
            body: levelFor(2 * pixel),
            face: Math.max(bySize, levelFor(2 * pixel) - FACE_AHEAD),
        });
        expect(levelFor(2 * pixel)).toBeLessThan(within.body);
        expect(cast.drawn.triangles).toBeGreaterThan(1200);

        // Far off its size shows fewer than the most: it is drawn by its
        // size, as if there were none.
        const far = levelFor(from(60));
        cast.update(0, { ...view, most: 1200, worst: 0 });
        expect(drawnAt()).toEqual({ body: far, face: far });
        expect(cast.drawn.triangles).toBe(levels.triangles(far));
        expect(cast.drawn.triangles).toBeLessThan(1200);

        // Too small a most for even the coarsest: the coarsest.
        from(6);
        cast.update(0, { ...view, most: 10, worst: 0 });
        expect(drawnAt()).toEqual({
            body: LEVEL_COUNT - 1,
            face: LEVEL_COUNT - 1,
        });

        // Told nothing, a view has the cast's own most and worst.
        cast.update(0, view);
        const own = { ...drawnAt(), triangles: cast.drawn.triangles };
        cast.update(0, {
            ...view,
            most: FIGURE_TRIANGLES,
            worst: WORST_PIXELS,
        });
        expect({ ...drawnAt(), triangles: cast.drawn.triangles }).toEqual(own);
        // With no view at all, every figure whole.
        cast.update(0);
        expect(cast.drawn.triangles).toBe(base.figure.triangles);
    });

    it("counts what a figure wears in what it may have", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        // Something worn that is a thousand triangles at any size.
        const band = bandFor(base.figure);
        const heavy = new Uint16Array(3000);
        for (let i = 0; i < heavy.length; i++)
            heavy[i] = band.geometry.index.getX(i % band.geometry.index.count);
        band.geometry.setIndex(new THREE.BufferAttribute(heavy, 1));
        const bare = cast.add(character);
        const worn = cast.add(character, [{ ...band, hides: [] }]);
        cast.set(0, { character: bare, look: PLAIN_STYLE, pose: 0 });
        cast.set(1, { character: worn, look: PLAIN_STYLE, pose: 0 });
        const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 200);
        camera.position.set(0, 0.9, 6);
        camera.lookAt(0, 0.9, 0);
        camera.updateMatrixWorld(true);
        const view = { camera, height: 1080, most: 2400, worst: 0 };
        const alone = (index: number) => {
            cast.set(0, { shown: index === 0 });
            cast.set(1, { shown: index === 1 });
            cast.count = 2;
            cast.update(0, view);
            return cast.drawn.triangles;
        };
        const [without, wearing] = [alone(0), alone(1)];
        expect(without).toBeLessThanOrEqual(2400);
        expect(wearing).toBeLessThanOrEqual(2400);
        // So the one that wears it has fewer of its own.
        expect(wearing - 1000).toBeLessThan(without);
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
        // The body's pixels read its look's twelve cells (five, and its
        // bodysuit's seven) and nothing of its character; hair its two.
        expect(reads.body[1]).toBe(12);
        expect(reads.hair[1]).toBe(2);
    });

    it("reads a figure's look once a vertex where asked to: the body's pixels and the hair's read no table", async () => {
        const base = await made(PLAIN);
        const stage = await made(STAGEHAND_STYLE);
        const readsOf = (looksOnce: boolean) => {
            const cast = createFigureCast(base.figure, {
                capacity: 4,
                poses: posesOf(base),
                looksOnce,
            });
            const who = cast.add(characterOf(stage.figure));
            cast.set(0, { character: who, look: STAGEHAND_STYLE });
            cast.count = 1;
            cast.update(0);
            const reads: Record<string, number[]> = {};
            const texts: Record<string, string> = {};
            for (const mesh of cast.object.children as THREE.InstancedMesh[]) {
                const { vertex, fragment, shared } = shadersOf(mesh);
                // Still one shader for every size and character.
                expect(shared).toBe(true);
                const name = mesh.name
                    .replace(/^figure-cast-/, "")
                    .replace(/-.*/, "");
                reads[name] = [fetches(vertex), fetches(fragment)];
                texts[name] = fragment;
            }
            return { reads, texts, brows: cast.wearer.brows };
        };
        const [each, once] = [readsOf(false), readsOf(true)];
        // What the pixels read, the vertices read in their place: all
        // but a bodysuit's seven cells, which with the rest would be
        // more than a vertex may hand its pixels on every card.
        expect(once.reads.body).toEqual([each.reads.body[0] + 5, 7]);
        expect(once.reads.hair).toEqual([each.reads.hair[0] + 2, 0]);
        // Handed on as read, not blended between a triangle's corners.
        expect(once.texts.body).toContain("@interpolate( flat, either )");
        // The face and its ink read too many cells for it: as they were.
        expect(once.reads.face).toEqual(each.reads.face);
        expect(once.reads.ink).toEqual(each.reads.ink);
        expect(once.texts.face).toBe(each.texts.face);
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

/**
 * Something worn on the trunk: a band of four triangles carried by two
 * bones, which covers some of the body's triangles.
 */
function bandFor(figure: StyledFigure, key = "band"): CastWorn {
    const { bones } = figure.meshes.body.skeleton;
    const bone = (ending: string) =>
        bones.findIndex((one) => one.name.endsWith(ending));
    const [spine, chest] = [bone("_C_Spine"), bone("_C_Chest")];
    const at = [
        [-0.2, 1.0, 0.15],
        [0.2, 1.0, 0.15],
        [-0.2, 1.2, 0.15],
        [0.2, 1.2, 0.15],
        [0, 1.1, 0.2],
    ];
    const geometry = new THREE.BufferGeometry();
    const list = (name: string, width: number, of: (i: number) => number[]) =>
        geometry.setAttribute(
            name,
            new THREE.Float32BufferAttribute(
                at.flatMap((_, i) => of(i)),
                width
            )
        );
    list("position", 3, (i) => at[i]);
    list("normal", 3, () => [0, 0, 1]);
    list("color", 4, () => [0.2, 0.3, 0.8, 1]);
    list("skinWeight", 4, (i) => (i === 4 ? [0.5, 0.5, 0, 0] : [1, 0, 0, 0]));
    geometry.setAttribute(
        "skinIndex",
        new THREE.Uint16BufferAttribute(
            at.flatMap((_, i) => [i < 2 ? spine : chest, spine, 0, 0]),
            4
        )
    );
    geometry.setIndex([0, 1, 4, 1, 3, 4, 3, 2, 4, 2, 0, 4]);
    return {
        key,
        geometry,
        material: new THREE.MeshBasicNodeMaterial(),
        hides: [0, 10, 40, 5],
    };
}
/** Whether the band covers one of the body's own triangles. */
const covered = (t: number) => t < 10 || (t >= 40 && t < 45);

describe("a cast whose figures wear things", () => {
    const meshOf = (cast: ReturnType<typeof createFigureCast>, name: string) =>
        cast.object.children.find(
            (child) => child.name === name
        ) as THREE.InstancedMesh;

    it("draws a thing worn as one mesh for all its wearers, and leaves out the skin under it", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        const bare = cast.add(character);
        const banded = cast.add(character, [bandFor(base.figure)]);
        expect(banded).not.toBe(bare);
        expect(cast.add(character, [bandFor(base.figure)])).toBe(banded);
        cast.remove(banded);
        expect(cast.characters).toBe(2);
        [bare, banded, banded].forEach((who, i) =>
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: 0 })
        );
        cast.count = 3;
        cast.update(0);
        // The face and its ink for all; a body for the bare, one for the
        // band's wearers; and the band.
        expect(cast.drawn.draws).toBe(5);
        expect(meshOf(cast, "figure-cast-body").count).toBe(1);
        const under = meshOf(cast, "figure-cast-body-band");
        expect(under.count).toBe(2);
        const worn = meshOf(cast, "figure-cast-worn-band");
        expect(worn.count).toBe(2);
        expect(worn.geometry.index.count).toBe(12);
        // Under the band: the body's own triangles, all but the covered,
        // in their order.
        const whole = base.figure.levels.index("body", 0);
        const to = cast.placeOf("body");
        const kept: number[] = [];
        for (let t = 0; t < whole.count / 3; t++)
            if (!covered(t))
                for (let k = 0; k < 3; k++)
                    kept.push(to[whole.getX(t * 3 + k)]);
        expect(Array.from(under.geometry.index.array)).toEqual(kept);
        const rest = base.figure.levels.triangles(0) - whole.count / 3;
        expect(cast.drawn.triangles).toBe(
            3 * rest + whole.count / 3 + 2 * (kept.length / 3) + 2 * 4
        );
    });

    it("leaves out, at a coarser level, what was made from the skin it covers", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const banded = cast.add(characterOf(base.figure), [
            bandFor(base.figure),
        ]);
        cast.set(0, { character: banded, look: PLAIN_STYLE, pose: 0 });
        cast.count = 1;
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
        camera.position.set(0, 1, 24);
        camera.lookAt(0, 1, 0);
        camera.updateMatrixWorld(true);
        cast.update(0, { camera, height: 720 });
        const [{ level }] = cast.levels;
        expect(level).toBeGreaterThan(3);
        const under = meshOf(cast, `figure-cast-body-band-${level}`);
        const from = base.figure.levels.origins("body", level);
        const all = base.figure.levels.index("body", level);
        expect(from).toHaveLength(all.count / 3);
        const to = cast.placeOf("body");
        const kept: number[] = [];
        from.forEach((origin, t) => {
            if (!covered(origin))
                for (let k = 0; k < 3; k++) kept.push(to[all.getX(t * 3 + k)]);
        });
        expect(kept.length).toBeLessThan(all.count);
        expect(Array.from(under.geometry.index.array)).toEqual(kept);
    });

    it("does not draw a mesh of which a size has nothing left", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const who = cast.add(characterOf(base.figure));
        cast.set(0, { character: who, look: PLAIN_STYLE, pose: 0 });
        cast.count = 1;
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
        camera.position.set(0, 1, 200);
        camera.lookAt(0, 1, 0);
        camera.updateMatrixWorld(true);
        cast.update(0, { camera, height: 720 });
        const [{ level }] = cast.levels;
        // A face of a few pixels has no ink (figure/detail.ts,
        // `goesWhole`): its body and its face are all that is drawn.
        expect(base.figure.levels.index("ink", level).count).toBe(0);
        expect(cast.drawn).toMatchObject({ figures: 1, draws: 2 });
        const ink = meshOf(cast, `figure-cast-ink-${level}`);
        expect(ink.count).toBe(1);
        expect(ink.visible).toBe(false);
        // Nearer, it is drawn again.
        camera.position.set(0, 1, 6);
        camera.updateMatrixWorld(true);
        cast.update(0, { camera, height: 720 });
        expect(cast.drawn.draws).toBe(3);
    });

    it("reads which bones carry a thing worn from a table, so that one shader draws it at every size", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const band = bandFor(base.figure);
        const banded = cast.add(characterOf(base.figure), [band]);
        cast.set(0, { character: banded, look: PLAIN_STYLE, pose: 0 });
        cast.count = 1;
        cast.update(0);
        const worn = meshOf(cast, "figure-cast-worn-band");
        const lists = Object.keys(worn.geometry.attributes);
        expect(lists).not.toContain("skinIndex");
        expect(lists).not.toContain("skinWeight");
        expect(lists.length).toBeLessThanOrEqual(7);
        // The band's own mesh keeps them: it is the cast that does
        // without.
        expect(band.geometry.hasAttribute("skinIndex")).toBe(true);
        const { vertex, shared } = shadersOf(worn);
        expect(shared).toBe(true);
        // Its bones and their shares, and three cells for each of the
        // two bones a vertex hangs on.
        expect(fetches(vertex)).toBe(2 + 2 * 3);
    });

    it("wears what covers no skin beside what does: hair from a file, say", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 3,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        const band = bandFor(base.figure);
        const wig = { ...bandFor(base.figure, "wig"), hides: [] };
        const plain = cast.add(character, [band]);
        const wigged = cast.add(character, [band, wig]);
        const bare = cast.add(character, [wig]);
        expect(new Set([plain, wigged, bare]).size).toBe(3);
        // The same things worn are the same character here.
        expect(cast.add(character, [band, wig])).toBe(wigged);
        cast.remove(wigged);
        [plain, wigged, bare].forEach((who, i) =>
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: 0 })
        );
        cast.count = 3;
        cast.update(0);
        // Face, ink; a body under the band and a bare one; the band and
        // the wig.
        expect(cast.drawn.draws).toBe(6);
        expect(meshOf(cast, "figure-cast-worn-band").count).toBe(2);
        expect(meshOf(cast, "figure-cast-worn-wig").count).toBe(2);
        expect(meshOf(cast, "figure-cast-body-band").count).toBe(2);
        expect(meshOf(cast, "figure-cast-body").count).toBe(1);
        // What covers no skin leaves the body whole; and whatever is
        // worn, the shape is the character's own.
        expect(meshOf(cast, "figure-cast-body-wig")).toBeUndefined();
        expect(cast.shapes).toBe(1);
        // It can read its wearer's brow colour, as hair from a file does.
        expect(cast.wearer.brows).toBeTruthy();
        cast.remove(wigged);
        cast.remove(bare);
        cast.update(0);
        expect(meshOf(cast, "figure-cast-worn-wig")).toBeUndefined();
        expect(cast.drawn.draws).toBe(4);
    });

    it("leaves out what two things worn cover between them", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 3,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        const band = bandFor(base.figure);
        // A cuff: it covers other triangles, some of them the band's too.
        const cuff = {
            ...bandFor(base.figure, "cuff"),
            hides: [5, 10, 200, 4],
        };
        const both = cast.add(character, [band, cuff]);
        const cuffed = cast.add(character, [cuff]);
        const banded = cast.add(character, [band]);
        [both, cuffed, banded].forEach((who, i) =>
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: 0 })
        );
        cast.count = 3;
        cast.update(0);
        const whole = base.figure.levels.index("body", 0).count / 3;
        const count = (name: string) =>
            meshOf(cast, name).geometry.index.count / 3;
        // The band covers 0 to 9 and 40 to 44; the cuff 5 to 14 and 200
        // to 203.
        expect(count("figure-cast-body-band")).toBe(whole - 15);
        expect(count("figure-cast-body-cuff")).toBe(whole - 14);
        expect(count("figure-cast-body-band+cuff")).toBe(whole - 24);
        // One mesh of each for all who wear it.
        expect(meshOf(cast, "figure-cast-worn-cuff").count).toBe(2);
        expect(meshOf(cast, "figure-cast-worn-band").count).toBe(2);
        // Whatever is worn, one shape.
        expect(cast.shapes).toBe(1);
        cast.remove(both);
        cast.update(0);
        expect(meshOf(cast, "figure-cast-body-band+cuff")).toBeUndefined();
        expect(meshOf(cast, "figure-cast-body-cuff").count).toBe(1);
    });

    it("gives a thing worn back when no one wears it", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        const band = bandFor(base.figure);
        const bare = cast.add(character);
        const banded = cast.add(character, [band]);
        cast.set(0, { character: banded, look: PLAIN_STYLE, pose: 0 });
        cast.set(1, { character: bare, look: PLAIN_STYLE, pose: 0 });
        cast.count = 2;
        cast.update(0);
        expect(cast.drawn.draws).toBe(5);
        cast.remove(banded);
        expect(cast.characters).toBe(1);
        expect(cast.shapes).toBe(1);
        cast.update(0);
        expect(cast.drawn).toMatchObject({ figures: 1, draws: 3 });
        expect(meshOf(cast, "figure-cast-worn-band")).toBeUndefined();
        expect(meshOf(cast, "figure-cast-body-band")).toBeUndefined();
        // And it can be worn again.
        const again = cast.add(character, [band]);
        cast.set(0, { character: again, look: PLAIN_STYLE, pose: 0 });
        cast.update(0);
        expect(cast.drawn).toMatchObject({ figures: 2, draws: 5 });
    });

    /** Let what was promised come about. */
    const settle = async () => {
        for (let i = 0; i < 8; i++) await Promise.resolve();
    };
    /**
     * An engine that compiles what it finds showing when the stage is
     * set for it, and is done when told: `asked` is what was showing
     * each time.
     */
    const engine = (cast: ReturnType<typeof createFigureCast>) => {
        const asked: string[][] = [];
        const finishing: (() => void)[] = [];
        const run = (object: THREE.Object3D) => {
            expect(object).toBe(cast.object);
            asked.push(
                object.children
                    .filter((child) => child.visible)
                    .map((child) => child.name)
                    .sort()
            );
            return new Promise<void>((done) => finishing.push(done));
        };
        return {
            asked,
            run,
            compile: jest.fn((stage: CastStage) => stage(run)),
            finish: () => finishing.shift()?.(),
        };
    };

    it("has what a character is drawn with compiled before any is drawn, once", async () => {
        const base = await made(CROP);
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses: posesOf(base),
        });
        const { asked, compile, finish } = engine(cast);
        // What every figure has: before there is anyone.
        let ready = false;
        const first = cast.rehearse(compile).then(() => (ready = true));
        await settle();
        expect(asked).toEqual([
            ["figure-cast-body", "figure-cast-face", "figure-cast-ink"],
        ]);
        // Nothing of it is drawn meanwhile: no one is there.
        expect(cast.object.children.some((child) => child.visible)).toBe(false);
        expect(ready).toBe(false);
        finish();
        await first;
        expect(ready).toBe(true);
        // A character with hair grown on it, wearing a band: what is new.
        const character = characterOf(base.figure);
        const band = bandFor(base.figure);
        const banded = cast.add(character, [band]);
        const second = cast.rehearse(compile, banded);
        // Asked again meanwhile, it waits on the same.
        const again = cast.rehearse(compile, banded);
        await settle();
        expect(compile).toHaveBeenCalledTimes(2);
        expect(asked[1]).toHaveLength(2);
        expect(asked[1][0]).toMatch(/^figure-cast-hair-/);
        expect(asked[1][1]).toBe("figure-cast-worn-band");
        finish();
        await Promise.all([second, again]);
        await cast.rehearse(compile, banded);
        expect(compile).toHaveBeenCalledTimes(2);
        // Figures that are there go on showing while more is compiled.
        cast.set(0, { character: banded, look: CROP, pose: 0 });
        cast.count = 1;
        cast.update(0);
        const wig = { ...bandFor(base.figure, "wig"), hides: [] };
        const wigged = cast.add(character, [band, wig]);
        const third = cast.rehearse(compile, wigged);
        await settle();
        expect(asked[2]).toEqual(["figure-cast-worn-wig"]);
        expect(meshOf(cast, "figure-cast-worn-band").visible).toBe(true);
        expect(meshOf(cast, "figure-cast-worn-wig").visible).toBe(false);
        finish();
        await third;
        // What no one wears any more is made ready again when it is worn.
        cast.remove(wigged);
        const back = cast.add(character, [band, wig]);
        const fourth = cast.rehearse(compile, back);
        await settle();
        expect(asked[3]).toEqual(["figure-cast-worn-wig"]);
        finish();
        await fourth;
        await expect(cast.rehearse(compile, 99)).rejects.toThrow(
            /no character 99/
        );
    });

    it("compiles together whatever is asked for while the engine is busy", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 4,
            poses: posesOf(base),
        });
        const { asked, run, finish } = engine(cast);
        // An engine that takes one call at a time: the stage is set when
        // its turn comes.
        const turns: (() => void)[] = [];
        const compile = jest.fn(
            (stage: CastStage) =>
                new Promise<void>((done) => turns.push(() => done(stage(run))))
        );
        const character = characterOf(base.figure);
        const band = cast.add(character, [bandFor(base.figure)]);
        const sash = cast.add(character, [bandFor(base.figure, "sash")]);
        const cape = cast.add(character, [bandFor(base.figure, "cape")]);
        const all = [
            cast.rehearse(compile),
            cast.rehearse(compile, band),
            cast.rehearse(compile, sash),
        ];
        await settle();
        // One compiling for the three of them, not yet begun.
        expect(compile).toHaveBeenCalledTimes(1);
        expect(asked).toEqual([]);
        // What goes before its turn comes is not compiled.
        cast.remove(sash);
        turns.shift()();
        expect(asked).toEqual([
            [
                "figure-cast-body",
                "figure-cast-face",
                "figure-cast-ink",
                "figure-cast-worn-band",
            ],
        ]);
        // What is asked for from then on is the next compiling's.
        const later = cast.rehearse(compile, cape);
        await settle();
        expect(compile).toHaveBeenCalledTimes(2);
        finish();
        await Promise.all(all);
        turns.shift()();
        expect(asked[1]).toEqual(["figure-cast-worn-cape"]);
        finish();
        await later;
    });

    it("tries again to compile what could not be compiled", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 1,
            poses: posesOf(base),
        });
        const nothingShows = () =>
            expect(cast.object.children.some((child) => child.visible)).toBe(
                false
            );
        const failing = jest.fn((stage: CastStage) =>
            stage(() => Promise.reject(new Error("lost")))
        );
        await expect(cast.rehearse(failing)).rejects.toThrow("lost");
        // And it is left as it was: nothing showing that draws no one.
        nothingShows();
        const thrown = jest.fn((stage: CastStage) =>
            stage(() => {
                throw new Error("gone");
            })
        );
        await expect(cast.rehearse(thrown)).rejects.toThrow("gone");
        nothingShows();
        // One that never set the stage compiled nothing.
        const idle = jest.fn(() => Promise.resolve());
        await expect(cast.rehearse(idle)).rejects.toThrow(/Nothing/);
        const working = jest.fn((stage: CastStage) =>
            stage(() => Promise.resolve())
        );
        await cast.rehearse(working);
        expect(working).toHaveBeenCalledTimes(1);
        await cast.rehearse(working);
        expect(working).toHaveBeenCalledTimes(1);
    });
});

describe("a cast in a room", () => {
    it("stands a figure between up to four poses, by their shares", async () => {
        const base = await made(PLAIN);
        const poses = posesOf(base);
        const cast = createFigureCast(base.figure, { capacity: 2, poses });
        const who = cast.add(characterOf(base.figure));
        const shares = [0.1, 0.2, 0.3, 0.4];
        cast.set(0, {
            character: who,
            look: PLAIN_STYLE,
            pose: { rows: [0, 1, 2, 3], weights: shares },
        });
        cast.count = 1;
        cast.update(0);
        const all = poses.texture.image.data as Float32Array;
        const posed = cast.posed.image.data as Float32Array;
        const bones = base.figure.meshes.body.skeleton.bones.length;
        let most = 0;
        for (let bone = 0; bone < bones; bone++)
            for (let row = 0; row < 3; row++)
                for (let column = 0; column < 4; column++) {
                    let mixed = 0;
                    shares.forEach((share, k) => {
                        mixed +=
                            all[(k * bones + bone) * 16 + column * 4 + row] *
                            share;
                    });
                    most = Math.max(
                        most,
                        Math.abs(posed[bone * 12 + row * 4 + column] - mixed)
                    );
                }
        expect(most).toBeLessThan(1e-6);
        expect(() =>
            cast.set(0, {
                pose: { rows: [0, 1, 2, 3, 4], weights: [1, 0, 0, 0, 0] },
            })
        ).toThrow(/4 poses at most/);
        expect(() =>
            cast.set(0, { pose: { rows: [0, 1], weights: [0, 0] } })
        ).toThrow(/some share/);
        expect(() =>
            cast.set(0, { pose: { rows: [0, 99], weights: [1, 0] } })
        ).toThrow(/no pose 99/);
    });

    it("takes poses kept as plain rows, and more of them as they come", async () => {
        const base = await made(PLAIN);
        const kept = posesOf(base);
        const bones = base.figure.meshes.body.skeleton.bones.length;
        const rows = {
            bones,
            capacity: 2,
            data: (kept.texture.image.data as Float32Array).slice(),
            version: 0,
        };
        const plain = createFigureCast(base.figure, {
            capacity: 1,
            poses: rows,
        });
        const textured = createFigureCast(base.figure, {
            capacity: 1,
            poses: kept,
        });
        for (const cast of [plain, textured]) {
            const who = cast.add(characterOf(base.figure));
            cast.set(0, {
                character: who,
                look: PLAIN_STYLE,
                pose: [0, 1, 0.3],
            });
            cast.count = 1;
            cast.update(0);
        }
        expect(Array.from(plain.posed.image.data as Float32Array)).toEqual(
            Array.from(textured.posed.image.data as Float32Array)
        );
        // There are only the rows it was told of, until it is told of more.
        expect(() => plain.set(0, { pose: 3 })).toThrow(/no pose 3/);
        rows.capacity = 4;
        rows.version++;
        plain.set(0, { pose: 3 });
        textured.set(0, { pose: 3 });
        plain.update(0);
        textured.update(0);
        expect(Array.from(plain.posed.image.data as Float32Array)).toEqual(
            Array.from(textured.posed.image.data as Float32Array)
        );
    });

    it("draws a figure or not as it is told, and keeps what it has meanwhile", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 3,
            poses: posesOf(base),
        });
        const who = cast.add(characterOf(base.figure));
        for (let i = 0; i < 3; i++)
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: i });
        cast.count = 3;
        cast.set(1, { shown: false });
        cast.update(0);
        expect(cast.drawn.figures).toBe(2);
        cast.set(1, { shown: true });
        cast.update(0);
        expect(cast.drawn.figures).toBe(3);
    });

    it("shows a figure arriving only where it was asked to", async () => {
        const base = await made(PLAIN);
        const poses = posesOf(base);
        const still = createFigureCast(base.figure, { capacity: 2, poses });
        expect(still.materials.body.opacityNode).toBeFalsy();
        const cast = createFigureCast(base.figure, {
            capacity: 2,
            poses,
            reveal: true,
        });
        expect(still.arrivingMaterials).toBeNull();
        // Figures that are all there are drawn with materials that leave
        // no pixel out; arrivals with twins of them that do.
        for (const key of ["body", "face", "ink", "hair"] as const) {
            expect(cast.materials[key].opacityNode).toBeFalsy();
            expect(cast.materials[key].alphaTest).toBe(0);
            expect(cast.arrivingMaterials[key].opacityNode).toBeTruthy();
            expect(cast.arrivingMaterials[key].alphaTest).toBeGreaterThan(0);
        }
        const who = cast.add(characterOf(base.figure));
        cast.set(0, { character: who, look: PLAIN_STYLE, pose: 0 });
        cast.set(1, {
            character: who,
            look: PLAIN_STYLE,
            pose: 0,
            reveal: [1.25, 0.5],
        });
        cast.count = 2;
        cast.update(0);
        // Each figure hands the meshes how far it has arrived: all the
        // way, unless it was told otherwise.
        const own = cast.meshes.body.geometry.getAttribute(
            "figureInstance"
        ) as THREE.InterleavedBufferAttribute;
        expect([own.getZ(0), own.getW(0)]).toEqual([1e5, 0]);
        expect([own.getZ(1), own.getW(1)]).toEqual([1.25, 0.5]);
        // While one arrives, every mesh is drawn with the arrival on it.
        expect(cast.meshes.body.material).toBe(cast.arrivingMaterials.body);
        expect(cast.meshes.face.material).toBe(cast.arrivingMaterials.face);
        cast.set(1, { reveal: null });
        cast.update(0);
        expect([own.getZ(1), own.getW(1)]).toEqual([1e5, 0]);
        // Once all are there, with none.
        expect(cast.meshes.body.material).toBe(cast.materials.body);
        expect(cast.meshes.ink.material).toBe(cast.materials.ink);
    });

    it("sends the card only the figures it drew, not room for all it can hold", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 200,
            poses: posesOf(base),
        });
        const who = cast.add(characterOf(base.figure));
        for (let i = 0; i < 3; i++)
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: 0 });
        cast.count = 3;
        cast.update(0);
        const { geometry, instanceMatrix } = cast.meshes.body;
        const own = (
            geometry.getAttribute(
                "figureInstance"
            ) as THREE.InterleavedBufferAttribute
        ).data;
        expect(instanceMatrix.updateRanges).toEqual([
            { start: 0, count: 3 * 16 },
        ]);
        expect(own.updateRanges).toEqual([{ start: 0, count: 3 * own.stride }]);
        // The same again next time, not more each time.
        cast.update(1);
        expect(instanceMatrix.updateRanges).toHaveLength(1);
    });

    it("keeps its tables of vertices only as deep as its shapes need", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 8,
            poses: posesOf(base),
        });
        const character = characterOf(base.figure);
        const first = cast.add(character);
        expect(cast.room).toBe(8);
        expect(cast.tables.vertices.body.image.depth).toBe(4);
        const per = CHARACTER_CELLS.body * 4;
        const row = Array.from(
            (cast.tables.vertices.body.image.data as Float32Array).subarray(
                0,
                per
            )
        );
        // Shapes of its own: characters known by other names.
        const numbers = [first];
        for (let i = 0; i < 5; i++)
            numbers.push(
                cast.add({ ...character, key: `${character.key}~${i}` })
            );
        expect(cast.shapes).toBe(6);
        for (const key of ["body", "face", "ink"] as const) {
            expect(cast.tables.vertices[key].image.depth).toBe(8);
            // The card is to be sent every layer in use, those the new
            // table took over from the old among them.
            expect([...cast.tables.vertices[key].layerUpdates].sort()).toEqual([
                0, 1, 2, 3, 4, 5,
            ]);
        }
        // What was there is there still, and the meshes read the new.
        expect(
            Array.from(
                (cast.tables.vertices.body.image.data as Float32Array).subarray(
                    0,
                    per
                )
            )
        ).toEqual(row);
        numbers.forEach((who, i) =>
            cast.set(i, { character: who, look: PLAIN_STYLE, pose: 0 })
        );
        cast.count = numbers.length;
        cast.update(0);
        expect(cast.drawn.figures).toBe(6);
    });

    it("keeps its table of poses only as long as its figures need", async () => {
        const base = await made(PLAIN);
        const cast = createFigureCast(base.figure, {
            capacity: 200,
            poses: posesOf(base),
        });
        const who = cast.add(characterOf(base.figure));
        cast.set(0, { character: who, look: PLAIN_STYLE, pose: 2 });
        cast.count = 1;
        cast.update(0);
        const first = cast.posed;
        const row = Array.from(
            (first.image.data as Float32Array).subarray(0, 12)
        );
        expect(first.image.height).toBe(16);
        cast.set(40, { character: who, look: PLAIN_STYLE, pose: 1 });
        expect(cast.posed.image.height).toBe(64);
        // What was posed is still there.
        expect(
            Array.from((cast.posed.image.data as Float32Array).subarray(0, 12))
        ).toEqual(row);
        cast.set(199, { character: who, look: PLAIN_STYLE, pose: 1 });
        expect(cast.posed.image.height).toBe(200);
    });
});
