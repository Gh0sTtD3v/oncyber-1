/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { supportsNativeAvatarMaterial } from "../../lobby/webgpu/avatarMaterials";
import { styleFigure } from "./createFigure";
import {
    bonesUsed,
    createFigureCrowd,
    createFigurePoses,
    stretchOf,
} from "./crowd";
import { morphName, type FigureInfo } from "./format";
import { LOOK_CELLS, LOOK_SIZE, createFigureLooks, lookOf } from "./looks";
import { FACE_MOTION, blinkAt } from "./shading";
import { STANCES, standFigure } from "./stances";
import {
    BODYSUIT,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    type FigureStyle,
} from "./style";
import { fitSuit } from "./suit";
import { DEEPEST_SKIN, FAIREST_SKIN, variedLook } from "./vary";

const FILE = path.join(__dirname, "../../../public/models/figure_male.vrm");

/** The file as the app loads it. */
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

/**
 * The Stagehand without his hair: the figure's own three meshes, which
 * most of what a crowd does is about.
 */
const BALD: FigureStyle = {
    ...STAGEHAND_STYLE,
    shape: { ...STAGEHAND_STYLE.shape, hair: undefined },
};

const basic = async (style = BALD) => {
    const vrm = await load();
    return { vrm, figure: styleFigure(vrm, style, { form: "basic" }) };
};

/** A row's cell by what it holds: its three numbers, then its one. */
const cellOf = (row: Float32Array, name: string) => {
    const at = LOOK_CELLS.findIndex((cell) => cell[0] === name);
    return Array.from(row.subarray(at * 4, at * 4 + 3));
};
const numberOf = (row: Float32Array, name: string) =>
    row[LOOK_CELLS.findIndex((cell) => cell[1] === name) * 4 + 3];

/** The area an opening's rim takes up, seen from the front. */
const areaOf = (
    position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    loop: number[],
    moved?: (v: number) => [number, number]
) => {
    const at = (v: number) => {
        const by = moved ? moved(v) : [0, 0];
        return [position.getX(v) + by[0], position.getY(v) + by[1]];
    };
    let twice = 0;
    loop.forEach((v, i) => {
        const [a, b] = [at(v), at(loop[(i + 1) % loop.length])];
        twice += a[0] * b[1] - a[1] * b[0];
    });
    return Math.abs(twice) / 2;
};

describe("the basic form", () => {
    it("is the same character at rest, vertex for vertex", async () => {
        const whole = styleFigure(await load(), BALD);
        const { figure } = await basic();
        expect(whole.form).toBe("full");
        expect(figure.form).toBe("basic");
        expect(figure.triangles).toBe(whole.triangles);
        for (const key of ["body", "face", "ink"] as const) {
            const [a, b] = [whole.meshes[key], figure.meshes[key]].map(
                (mesh) => mesh.geometry
            );
            expect(b.attributes.position.array).toEqual(
                a.attributes.position.array
            );
            expect(b.index.array).toEqual(a.index.array);
            if (key !== "ink")
                expect(b.attributes.normal.array).toEqual(
                    a.attributes.normal.array
                );
            else expect(b.attributes.uv.array).toEqual(a.attributes.uv.array);
        }
    });

    it("carries no morph targets, and nothing plays expressions on it", async () => {
        const { vrm, figure } = await basic();
        for (const mesh of Object.values(figure.meshes)) {
            expect(Object.keys(mesh.geometry.morphAttributes)).toEqual([]);
            expect(mesh.morphTargetInfluences).toBeUndefined();
        }
        expect(vrm.expressionManager).toBeUndefined();
        // Posing it still works.
        expect(() => vrm.update(1 / 60)).not.toThrow();
        // The full form keeps all of them.
        const whole = styleFigure(await load(), BALD);
        expect(whole.face).toBeNull();
        expect(
            whole.meshes.face.geometry.morphAttributes.position
        ).toHaveLength(42);
    });

    it("blinks and opens its mouth as the full form does", async () => {
        const fullVrm = await load();
        const whole = styleFigure(fullVrm, BALD);
        const { figure } = await basic();
        expect(figure.face.blink.value).toBe(0);
        expect(figure.face.talk.value).toBe(0);
        for (const key of ["face", "ink"] as const) {
            const full = whole.meshes[key];
            const names = (full.userData.targetNames as string[]).map(
                morphName
            );
            const morph = (name: string) =>
                full.geometry.morphAttributes.position[names.indexOf(name)];
            const { geometry } = figure.meshes[key];
            const blink = geometry.getAttribute(FACE_MOTION.blink);
            const talk = geometry.getAttribute(FACE_MOTION.talk);
            const [left, right, mouth] = [
                morph("EYE_Close_L"),
                morph("EYE_Close_R"),
                morph("MTH_A"),
            ];
            let furthest = 0;
            for (let v = 0; v < blink.count; v++)
                for (let k = 0; k < 3; k++) {
                    expect(blink.getComponent(v, k)).toBeCloseTo(
                        left.getComponent(v, k) + right.getComponent(v, k),
                        6
                    );
                    expect(talk.getComponent(v, k)).toBeCloseTo(
                        mouth.getComponent(v, k),
                        6
                    );
                    furthest = Math.max(
                        furthest,
                        Math.abs(blink.getComponent(v, k))
                    );
                }
            // Both travel in one buffer.
            expect((blink as THREE.InterleavedBufferAttribute).data).toBe(
                (talk as THREE.InterleavedBufferAttribute).data
            );
            expect(furthest).toBeGreaterThan(0.002);
        }
        // The body has no face to move.
        expect(
            figure.meshes.body.geometry.hasAttribute(FACE_MOTION.blink)
        ).toBe(false);
    });

    it("shuts its eyes when it blinks and parts its lips when it talks", async () => {
        const { vrm, figure } = await basic(PLAIN_STYLE);
        const { geometry } = figure.meshes.face;
        const position = geometry.attributes.position;
        const { eyes, mouth } = (vrm.scene.userData.figure as FigureInfo)
            .landmarks;
        const by =
            (name: string) =>
            (v: number): [number, number] =>
                [
                    geometry.getAttribute(name).getX(v),
                    geometry.getAttribute(name).getY(v),
                ];
        for (const eye of [eyes.left, eyes.right]) {
            const open = areaOf(position, eye.loop);
            expect(open).toBeGreaterThan(1e-4);
            expect(
                areaOf(position, eye.loop, by(FACE_MOTION.blink))
            ).toBeLessThan(open * 0.05);
        }
        expect(
            areaOf(position, mouth.loop, by(FACE_MOTION.talk))
        ).toBeGreaterThan(areaOf(position, mouth.loop) + 1e-4);
    });

    it("keeps what its vertices know in one buffer, and no normals for the ink", async () => {
        const { figure } = await basic();
        const { face, ink, body } = figure.meshes;
        const bake = face.geometry.getAttribute("bake");
        const part = face.geometry.getAttribute("part");
        expect((bake as THREE.InterleavedBufferAttribute).data).toBe(
            (part as THREE.InterleavedBufferAttribute).data
        );
        // As the file has them: skin first, in the open.
        expect(Math.round(part.getX(0) * 255)).toBe(0);
        expect(bake.getX(0)).toBeGreaterThan(0);
        expect(bake.getX(0)).toBeLessThanOrEqual(1);
        for (const mesh of [face, ink, body]) {
            expect(mesh.geometry.hasAttribute("_bake")).toBe(false);
            expect(mesh.geometry.hasAttribute("_part")).toBe(false);
        }
        expect(ink.geometry.hasAttribute("normal")).toBe(false);
        expect(body.geometry.hasAttribute("bake")).toBe(true);
        expect(body.geometry.hasAttribute("part")).toBe(false);
    });

    it("is something the lobby's crowd takes", async () => {
        const { vrm, figure } = await basic();
        // What the lobby asks of an avatar before it draws it in a batch.
        expect(vrm.springBoneManager?.joints?.size || 0).toBe(0);
        const meshes: THREE.SkinnedMesh[] = [];
        vrm.scene.traverse((object: THREE.Object3D) => {
            if ((object as THREE.Mesh).isMesh)
                meshes.push(object as THREE.SkinnedMesh);
        });
        expect(meshes).toHaveLength(3);
        for (const mesh of meshes) {
            expect(Array.isArray(mesh.material)).toBe(false);
            expect(
                supportsNativeAvatarMaterial(mesh.material as THREE.Material)
            ).toBe(true);
            expect(
                Object.values(mesh.geometry.morphAttributes).some(
                    (targets) => targets.length
                )
            ).toBe(false);
            expect(mesh.geometry.getAttribute("skinIndex")).toBeDefined();
            expect(mesh.geometry.getAttribute("skinWeight")).toBeDefined();
            expect(mesh.skeleton.bones.length).toBeLessThanOrEqual(256);
            expect(mesh.skeleton.boneInverses).toHaveLength(
                mesh.skeleton.bones.length
            );
        }
        // The full form's materials would pass too; its morphs keep it out.
        const whole = styleFigure(await load(), BALD);
        expect(supportsNativeAvatarMaterial(whole.materials.face)).toBe(true);
        expect(
            whole.meshes.face.geometry.morphAttributes.position.length
        ).toBeGreaterThan(0);
    });
});

describe("a figure's look", () => {
    it("is a row of numbers: colours as they are lit, lengths in metres", async () => {
        const { figure } = await basic();
        const { frames } = figure;
        const row = lookOf(STAGEHAND_STYLE, frames);
        expect(row).toHaveLength(LOOK_SIZE);
        const tone = new THREE.Color(STAGEHAND_STYLE.skin.tone);
        expect(cellOf(row, "tone")).toEqual(
            [tone.r, tone.g, tone.b].map(Math.fround)
        );
        expect(numberOf(row, "flush")).toBeCloseTo(STAGEHAND_STYLE.skin.flush);
        // Only the colour of the light inside the skin is kept.
        expect(Math.max(...cellOf(row, "scatter"))).toBeCloseTo(1);
        expect(numberOf(row, "irisRadius")).toBeCloseTo(
            STAGEHAND_STYLE.eyes.radius * frames.eyeWidth
        );
        expect(cellOf(row, "lidUpper")[1]).toBeCloseTo(
            STAGEHAND_STYLE.lids.upper[1] * frames.eyeWidth
        );
        expect(numberOf(row, "waist")).toBeCloseTo(
            STAGEHAND_STYLE.underwear.waist * frames.hips
        );
        // A catchlight is mirrored with the way the figure faces.
        expect(cellOf(row, "glint0")[0]).toBeCloseTo(
            STAGEHAND_STYLE.eyes.glints[0][0] * frames.forwardZ
        );
        expect(cellOf(row, "glint0")[2]).toBeCloseTo(
            STAGEHAND_STYLE.eyes.glints[0][2]
        );
    });

    it("keeps a bodysuit fitted to the figure's own limbs, and nothing of one where the style has none", async () => {
        const { figure } = await basic();
        const { frames } = figure;
        // The figure rests standing with its arms out: its limbs are known.
        expect(frames.limbs.wrist).toBeGreaterThan(frames.limbs.shoulder);
        expect(frames.limbs.neck).toBeGreaterThan(frames.limbs.hip);
        const bare = lookOf(STAGEHAND_STYLE, frames);
        const suited = lookOf({ ...STAGEHAND_STYLE, suit: BODYSUIT }, frames);
        const cells = LOOK_CELLS.map((cell, at) => ({ cell, at })).filter(
            ({ cell }) => cell[0].startsWith("suit")
        );
        // Seven cells, side by side after the body's other five.
        expect(cells.map(({ at }) => at)).toEqual([5, 6, 7, 8, 9, 10, 11]);
        for (const { at } of cells)
            expect(Array.from(bare.subarray(at * 4, at * 4 + 4))).toEqual([
                0, 0, 0, 0,
            ]);
        // Everything else is as it is without a suit.
        const others = (row: Float32Array) =>
            Array.from(row).filter((_, i) => i < 20 || i >= 48);
        expect(others(suited)).toEqual(others(bare));
        const fitted = fitSuit(BODYSUIT, frames.limbs);
        const cloth = new THREE.Color(BODYSUIT.colour);
        expect(cellOf(suited, "suit")).toEqual(
            [cloth.r, cloth.g, cloth.b].map(Math.fround)
        );
        const accent = new THREE.Color(BODYSUIT.accent);
        expect(cellOf(suited, "suitAccent")).toEqual(
            [accent.r, accent.g, accent.b].map(Math.fround)
        );
        expect(numberOf(suited, "suitSleeve")).toBeCloseTo(fitted.sleeve, 6);
        expect(numberOf(suited, "suitLeg")).toBeCloseTo(fitted.leg, 6);
        expect(numberOf(suited, "suitShoe")).toBeCloseTo(fitted.shoe, 6);
        expect(cellOf(suited, "suitTop")).toEqual(
            [fitted.hem, fitted.band, fitted.collar].map(Math.fround)
        );
        expect(numberOf(suited, "suitNeck")).toBeCloseTo(fitted.neck, 6);
        expect(cellOf(suited, "suitMarks")).toEqual(
            [fitted.stripe, fitted.stripeEnd, fitted.panel].map(Math.fround)
        );
        expect(numberOf(suited, "suitGusset")).toBeCloseTo(fitted.gusset, 6);
        // How far out the shoulder is says a suit is worn at all.
        expect(cellOf(suited, "suitArm")).toEqual(
            [fitted.shoulder, fitted.arm, fitted.shoulderZ].map(Math.fround)
        );
        expect(cellOf(suited, "suitArm")[0]).toBeGreaterThan(0);
        expect(numberOf(suited, "suitWristZ")).toBeCloseTo(fitted.wristZ, 6);
        expect(cellOf(suited, "suitTrim")).toEqual(
            [fitted.dip, fitted.sole, fitted.seams].map(Math.fround)
        );
        expect(numberOf(suited, "suitWrist")).toBeCloseTo(fitted.wrist, 6);
        // Measurements without limbs come to no suit.
        const limbless = lookOf(
            { ...STAGEHAND_STYLE, suit: BODYSUIT },
            { ...frames, limbs: null }
        );
        expect(Array.from(limbless)).toEqual(Array.from(bare));
    });

    it("has a place of its own for everything it holds", () => {
        const names = LOOK_CELLS.flatMap((cell) => [...cell]).filter(Boolean);
        expect(new Set(names).size).toBe(names.length);
        // The catchlights follow one another: the shader counts on it.
        const first = LOOK_CELLS.findIndex((cell) => cell[0] === "glint0");
        expect(LOOK_CELLS[first + 1][0]).toBe("glint1");
    });

    it("is kept in a table, a row a look", async () => {
        const { figure } = await basic();
        const looks = createFigureLooks(figure.frames, 3);
        expect(looks.texture.image.width).toBe(LOOK_CELLS.length);
        expect(looks.texture.image.height).toBe(3);
        expect(looks.texture.type).toBe(THREE.FloatType);
        const data = looks.texture.image.data as Float32Array;
        const version = looks.texture.version;
        looks.set(2, PLAIN_STYLE);
        expect(looks.texture.version).toBeGreaterThan(version);
        expect(Array.from(data.subarray(0, LOOK_SIZE * 2))).toEqual(
            new Array(LOOK_SIZE * 2).fill(0)
        );
        expect(data.subarray(LOOK_SIZE * 2)).toEqual(
            lookOf(PLAIN_STYLE, figure.frames)
        );
        expect(() => looks.set(3, PLAIN_STYLE)).toThrow(RangeError);
        expect(() => looks.set(0.5, PLAIN_STYLE)).toThrow(RangeError);
        expect(() => createFigureLooks(figure.frames, 0)).toThrow(RangeError);
        // A figure by itself draws from a table of one: its own look.
        const own = figure.materials.looks;
        expect(own.capacity).toBe(1);
        expect(own.texture.image.data).toEqual(
            lookOf(STAGEHAND_STYLE, figure.frames)
        );
    });

    it("can be varied a little, the same way each time, leaving the shape alone", () => {
        const varied = variedLook(STAGEHAND_STYLE, 7);
        expect(variedLook(STAGEHAND_STYLE, 7)).toEqual(varied);
        expect(variedLook(STAGEHAND_STYLE, 8)).not.toEqual(varied);
        expect(varied.shape).toBe(STAGEHAND_STYLE.shape);
        expect(varied.eyes.outline).toBe(STAGEHAND_STYLE.eyes.outline);
        expect(varied.eyes.at).toBe(STAGEHAND_STYLE.eyes.at);
        expect(varied.brows.path).toBe(STAGEHAND_STYLE.brows.path);
        expect(varied.brows.width).toBe(STAGEHAND_STYLE.brows.width);
        expect(varied.skin.tone).not.toBe(STAGEHAND_STYLE.skin.tone);
        // Still skin: none of forty is fairer than the fairest there
        // is, or deeper than the deepest (vary.test.ts says the rest).
        const light = (hex: string) => {
            const { r, g, b } = new THREE.Color(hex);
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        for (let seed = 0; seed < 40; seed++) {
            const look = variedLook(STAGEHAND_STYLE, seed);
            for (const colour of [
                look.skin.tone,
                look.skin.blush,
                look.eyes.iris,
                look.brows.colour,
                look.underwear.colour,
            ])
                expect(colour).toMatch(/^#[0-9a-f]{6}$/);
            expect(light(look.skin.tone)).toBeLessThan(
                light(FAIREST_SKIN) + 0.03
            );
            expect(light(look.skin.tone)).toBeGreaterThan(
                light(DEEPEST_SKIN) - 0.03
            );
            expect(look.skin.flush).toBeLessThanOrEqual(1);
        }
    });
});

describe("a blink", () => {
    it("shuts the eyes and opens them again, then waits", () => {
        expect(blinkAt(0)).toBe(0);
        let most = 0;
        for (let t = 0; t < 0.3; t += 0.005) most = Math.max(most, blinkAt(t));
        expect(most).toBeGreaterThan(0.95);
        for (let t = 0.3; t < 2.5; t += 0.05) expect(blinkAt(t)).toBe(0);
        for (let t = -5; t < 5; t += 0.01) {
            expect(blinkAt(t)).toBeGreaterThanOrEqual(0);
            expect(blinkAt(t)).toBeLessThanOrEqual(1);
        }
    });

    it("comes at a moment of its own for each figure", () => {
        const shutAt = (seed: number) => {
            for (let t = 0; t < 12; t += 0.01)
                if (blinkAt(t, seed) > 0.9) return t;
            return -1;
        };
        const moments = [0, 0.2, 0.4, 0.6, 0.8].map(shutAt);
        expect(moments.every((t) => t >= 0)).toBe(true);
        expect(new Set(moments.map((t) => t.toFixed(1))).size).toBe(5);
    });
});

describe("stances", () => {
    it("lower the arms from where the model holds them, the same on both sides", async () => {
        const { vrm, figure } = await basic(PLAIN_STYLE);
        const hand = (side: string) =>
            vrm.humanoid
                .getRawBoneNode(`${side}Hand`)
                .getWorldPosition(new THREE.Vector3());
        vrm.scene.updateMatrixWorld(true);
        const rest = { left: hand("left"), right: hand("right") };
        standFigure(vrm, STANCES.stand, figure.frames.forwardZ);
        vrm.scene.updateMatrixWorld(true);
        const now = { left: hand("left"), right: hand("right") };
        for (const side of ["left", "right"] as const) {
            expect(now[side].y).toBeLessThan(rest[side].y - 0.3);
            expect(Math.abs(now[side].x)).toBeLessThan(
                Math.abs(rest[side].x) - 0.25
            );
            // The elbows bend the hands forward, not back.
            expect(
                (now[side].z - rest[side].z) * figure.frames.forwardZ
            ).toBeGreaterThan(0);
        }
        // (As near as the model's own two sides are alike.)
        expect(now.left.x).toBeCloseTo(-now.right.x, 2);
        expect(now.left.y).toBeCloseTo(now.right.y, 2);
        // A step: one foot forward of the other.
        standFigure(vrm, STANCES.stride, figure.frames.forwardZ);
        vrm.scene.updateMatrixWorld(true);
        const foot = (side: string) =>
            vrm.humanoid
                .getRawBoneNode(`${side}Foot`)
                .getWorldPosition(new THREE.Vector3());
        expect(
            (foot("left").z - foot("right").z) * figure.frames.forwardZ
        ).toBeGreaterThan(0.2);
    });
});

describe("a crowd", () => {
    /** Vertex buffers a mesh's draw binds, and the slots they fill. */
    const counted = (mesh: THREE.InstancedMesh) => {
        const buffers = new Set<unknown>([mesh.instanceMatrix]);
        // A matrix fills four slots.
        let slots = 4;
        for (const attribute of Object.values(mesh.geometry.attributes)) {
            buffers.add(
                (attribute as THREE.InterleavedBufferAttribute).data ||
                    attribute
            );
            slots++;
        }
        return { buffers: buffers.size, slots };
    };

    it("is made of the basic form only", async () => {
        const vrm = await load();
        const whole = styleFigure(vrm, BALD);
        expect(() => createFigurePoses(whole, 0)).toThrow(RangeError);
        const poses = createFigurePoses(whole, 1);
        expect(() => createFigureCrowd(whole, { capacity: 4, poses })).toThrow(
            /basic form/
        );
    });

    it("can draw every figure with three meshes that share the figure's vertices", async () => {
        const { figure } = await basic();
        const poses = createFigurePoses(figure, 2);
        const crowd = createFigureCrowd(figure, {
            capacity: 40,
            poses,
            packed: false,
        });
        expect(crowd.packed).toBe(false);
        expect(crowd.object.children).toHaveLength(3);
        expect(crowd.trianglesEach).toBe(11348);
        for (const key of ["body", "face", "ink"] as const) {
            const mesh = crowd.meshes[key];
            expect(mesh.isInstancedMesh).toBe(true);
            expect(mesh.count).toBe(0);
            const own = figure.meshes[key].geometry;
            // Nothing of the figure is copied.
            for (const [name, attribute] of Object.entries(own.attributes))
                expect(mesh.geometry.getAttribute(name)).toBe(attribute);
            expect(mesh.geometry.index).toBe(own.index);
            expect(mesh.material).not.toBe(figure.meshes[key].material);
            // One set of matrices and one buffer of what each has.
            expect(mesh.instanceMatrix).toBe(crowd.meshes.body.instanceMatrix);
            expect(
                (
                    mesh.geometry.getAttribute(
                        "figureInstance"
                    ) as THREE.InterleavedBufferAttribute
                ).data
            ).toBe(
                (
                    crowd.meshes.body.geometry.getAttribute(
                        "figureFace"
                    ) as THREE.InterleavedBufferAttribute
                ).data
            );
            // Within what any device that runs the app can bind.
            const { buffers, slots } = counted(mesh);
            expect(buffers).toBeLessThanOrEqual(8);
            expect(slots).toBeLessThanOrEqual(16);
            expect(
                supportsNativeAvatarMaterial(mesh.material as THREE.Material)
            ).toBe(true);
        }
        // The figure itself is left as it was.
        expect(figure.meshes.face.geometry.hasAttribute("figureFace")).toBe(
            false
        );
        crowd.count = 40;
        crowd.update(0);
        expect(crowd.meshes.ink.count).toBe(40);
        expect(() => (crowd.count = 41)).toThrow(RangeError);
        crowd.dispose();
    });

    it("draws from the figure's vertices in the order of the size they go at", async () => {
        const { figure } = await basic();
        const poses = createFigurePoses(figure, 1);
        poses.capture(0);
        const crowd = createFigureCrowd(figure, { capacity: 6, poses });
        expect(crowd.packed).toBe(true);
        // Figures from arm's length to down the street, for a tier each.
        const far = [1, 6, 12, 25, 60, 300];
        far.forEach((z, i) =>
            crowd.set(i, {
                matrix: new THREE.Matrix4().makeTranslation(0, 0, -z),
            })
        );
        crowd.count = far.length;
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
        camera.position.set(0, 0.9, 0);
        camera.updateMatrixWorld(true);
        crowd.update(0, { camera, height: 1080 });
        const levels = crowd.levels.map(({ level }) => level);
        expect(levels.length).toBeGreaterThan(4);
        for (const key of ["body", "face", "ink"] as const) {
            const own = figure.meshes[key].geometry;
            const mine = crowd.meshes[key].geometry;
            // Where each vertex now is: those in every size first, and
            // each lot in the order it was in.
            const gone = figure.levels.gone(key);
            const order = Array.from(gone.keys()).sort(
                (a, b) => gone[b] - gone[a] || a - b
            );
            const to = new Uint32Array(gone.length);
            order.forEach((v, at) => (to[v] = at));
            expect(order.some((v, at) => v !== at)).toBe(true);
            // Every vertex is there once, with all it had.
            for (const [name, had] of Object.entries(own.attributes)) {
                const has = mine.getAttribute(name);
                expect(has).not.toBe(had);
                expect(has.count).toBe(had.count);
                expect(has.itemSize).toBe(had.itemSize);
                expect(has.normalized).toBe(had.normalized);
                expect(has.array.constructor).toBe(had.array.constructor);
                for (let v = 0; v < had.count; v += 3)
                    for (let k = 0; k < had.itemSize; k++)
                        expect(has.getComponent(to[v], k)).toBe(
                            had.getComponent(v, k)
                        );
            }
            // What shared a buffer on the figure shares one here, and
            // nothing else does.
            const bufferOf = (
                one: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
            ) => (one as THREE.InterleavedBufferAttribute).data || one;
            const names = Object.keys(own.attributes);
            for (const first of names)
                for (const second of names)
                    expect(
                        bufferOf(mine.getAttribute(first)) ===
                            bufferOf(mine.getAttribute(second))
                    ).toBe(
                        bufferOf(own.getAttribute(first)) ===
                            bufferOf(own.getAttribute(second))
                    );
            // The same triangles, in the same order.
            expect(Array.from(mine.index.array)).toEqual(
                Array.from(own.index.array, (v) => to[v])
            );
            // Each size's meshes draw from the one copy, and use a run
            // of it from the start: every vertex the size keeps and
            // none beyond.
            for (const level of levels) {
                const tier = crowd.object.getObjectByName(
                    `figure-crowd-${key}${level ? `-${level}` : ""}`
                ) as THREE.InstancedMesh;
                for (const name of Object.keys(own.attributes))
                    expect(tier.geometry.getAttribute(name)).toBe(
                        mine.getAttribute(name)
                    );
                const used = new Set<number>(
                    tier.geometry.index.array as unknown as number[]
                );
                const kept = gone.filter((at) => at > level).length;
                expect(Math.max(...used) + 1).toBeLessThanOrEqual(kept);
                expect(used.size).toBeGreaterThanOrEqual(kept * 0.97);
                // On the figure's own they lie all through the buffer.
                const scattered = figure.levels.index(key, level).array;
                if (kept && kept < gone.length * 0.7)
                    expect(
                        Math.max(...(scattered as unknown as number[])) + 1
                    ).toBeGreaterThan(kept * 1.2);
            }
        }
        crowd.dispose();
    });

    it("draws a figure's hair as a fourth mesh, coarser far off", async () => {
        const { vrm, figure } = await basic(STAGEHAND_STYLE);
        const hair = figure.hairLevels;
        expect(figure.hair).toBe(hair.mesh);
        expect(figure.triangles).toBe(11348 + hair.triangles(0));
        // Alone, it is a mesh of the figure's like the others: the
        // lobby's crowd would take it.
        const meshes: THREE.Mesh[] = [];
        vrm.scene.traverse((object: THREE.Object3D) => {
            if ((object as THREE.Mesh).isMesh)
                meshes.push(object as THREE.Mesh);
        });
        expect(meshes).toHaveLength(4);
        expect(
            supportsNativeAvatarMaterial(figure.hair.material as THREE.Material)
        ).toBe(true);
        const poses = createFigurePoses(figure, 1);
        poses.capture(0);
        const crowd = createFigureCrowd(figure, { capacity: 3, poses });
        expect(crowd.object.children).toHaveLength(4);
        expect(crowd.trianglesEach).toBe(figure.triangles);
        const mesh = crowd.meshes.hair;
        expect(mesh.isInstancedMesh).toBe(true);
        // Nothing of the hair is copied either, and it is posed and
        // placed from the same buffers as the rest.
        for (const [name, attribute] of Object.entries(hair.at(0).attributes))
            expect(mesh.geometry.getAttribute(name)).toBe(attribute);
        expect(mesh.geometry.index).toBe(hair.at(0).index);
        expect(mesh.instanceMatrix).toBe(crowd.meshes.body.instanceMatrix);
        expect(mesh.material).not.toBe(figure.hair.material);
        expect(bonesUsed(mesh.geometry)).toBe(1);
        const { buffers, slots } = counted(mesh);
        expect(buffers).toBeLessThanOrEqual(8);
        expect(slots).toBeLessThanOrEqual(16);
        // One near, one far and one very far.
        const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
        camera.position.set(0, 1, 3);
        const place = new THREE.Matrix4();
        [0, -9, -300].forEach((z, i) =>
            crowd.set(i, { matrix: place.makeTranslation(0, 0, z), pose: 0 })
        );
        crowd.count = 3;
        crowd.update(0, { camera, height: 1080 });
        const levels = crowd.levels;
        expect(levels).toHaveLength(3);
        // The near one has all of its hair, and each as many triangles
        // as its figure and its hair have at its level.
        expect(hair.triangles(levels[0].level)).toBe(hair.triangles(0));
        for (const { level, triangles } of levels)
            expect(triangles).toBe(
                figure.levels.triangles(level) + hair.triangles(level)
            );
        // Four draws for each size in use, but for the furthest, a face
        // of a few pixels, which has no ink left to draw; and the
        // further off, the less hair as well as the less figure.
        expect(crowd.drawn.draws).toBe(11);
        expect(figure.levels.index("ink", levels[2].level).count).toBe(0);
        const far = levels.map(({ level }) => hair.triangles(level));
        expect(far[1]).toBeLessThan(far[0] * 0.7);
        expect(far[2]).toBeLessThan(far[1] * 0.6);
        expect(far[2]).toBeLessThan(far[0] * 0.2);
        crowd.dispose();
    });

    it("gives each figure's hair the colour of its own look", async () => {
        const { figure } = await basic(STAGEHAND_STYLE);
        const row = lookOf(STAGEHAND_STYLE, figure.frames);
        const colour = new THREE.Color(STAGEHAND_STYLE.hair.colour);
        expect(cellOf(row, "hair")[0]).toBeCloseTo(colour.r, 6);
        expect(cellOf(row, "hair")[2]).toBeCloseTo(colour.b, 6);
        const tip = new THREE.Color(STAGEHAND_STYLE.hair.tip);
        expect(cellOf(row, "hairTip")[1]).toBeCloseTo(tip.g, 6);
        expect(numberOf(row, "hairSheen")).toBeCloseTo(
            STAGEHAND_STYLE.hair.sheen
        );
        expect(numberOf(row, "hairDepth")).toBeCloseTo(
            STAGEHAND_STYLE.hair.depth
        );
        // A look that says nothing of hair has black, and the tips are
        // the hair's own colour unless given.
        const none = lookOf(PLAIN_STYLE, figure.frames);
        expect(cellOf(none, "hair")).toEqual([0, 0, 0]);
        const plain = lookOf(
            { ...STAGEHAND_STYLE, hair: { colour: "#804020" } },
            figure.frames
        );
        expect(cellOf(plain, "hairTip")).toEqual(cellOf(plain, "hair"));
        // Varied, it goes with the brows: the same cut, another brown.
        const varied = [1, 2, 3, 4, 5, 6].map((seed) =>
            variedLook(STAGEHAND_STYLE, seed)
        );
        for (const look of varied) {
            expect(look.shape.hair).toBe(STAGEHAND_STYLE.shape.hair);
            expect(look.hair.sheen).toBe(STAGEHAND_STYLE.hair.sheen);
        }
        expect(
            new Set(varied.map((look) => look.hair.colour)).size
        ).toBeGreaterThan(3);
        expect(variedLook(PLAIN_STYLE, 3).hair).toBeUndefined();
    });

    it("fetches only the bones a mesh uses", async () => {
        const { figure } = await basic();
        // The face and what is drawn on it hang on the head alone.
        expect(bonesUsed(figure.meshes.face.geometry)).toBe(1);
        expect(bonesUsed(figure.meshes.ink.geometry)).toBe(1);
        expect(bonesUsed(figure.meshes.body.geometry)).toBe(4);
        const weights = new THREE.BufferAttribute(
            new Float32Array([1, 0, 0, 0, 0.5, 0, 0.5, 0, 1, 0, 0, 0]),
            4
        );
        const some = new THREE.BufferGeometry();
        some.setAttribute("skinWeight", weights);
        expect(bonesUsed(some)).toBe(3);
        // With one bone used, a weight is all of the vertex.
        const face = figure.meshes.face.geometry.getAttribute("skinWeight");
        for (let v = 0; v < face.count; v++) expect(face.getX(v)).toBe(1);
    });

    it("gives each figure its place, pose, look and face", async () => {
        const { figure } = await basic();
        const poses = createFigurePoses(figure, 4);
        const crowd = createFigureCrowd(figure, {
            capacity: 3,
            poses,
            looks: 2,
        });
        // Each vertex makes one pose of its figure's two for itself.
        expect(crowd.blend).toBe("vertex");
        expect(crowd.posed).toBeNull();
        // Until told otherwise, every look is the figure's own.
        expect(
            (crowd.looks.texture.image.data as Float32Array).subarray(LOOK_SIZE)
        ).toEqual(lookOf(STAGEHAND_STYLE, figure.frames));
        const matrix = new THREE.Matrix4().makeTranslation(1, 2, 3);
        crowd.set(1, {
            matrix,
            look: 1,
            pose: [2, 3, 0.25],
            seed: 0.5,
            talk: 2,
        });
        // What is kept for it: where it stands, pose and look, face.
        // (Its mouth cannot be more than open.)
        expect(Array.from(crowd.get(1))).toEqual([
            ...matrix.toArray(),
            2,
            3,
            0.25,
            1,
            0.5,
            1,
        ]);
        // Nothing shows until the crowd is told to show it.
        const own = crowd.meshes.body.geometry.getAttribute("figureInstance");
        const face = crowd.meshes.body.geometry.getAttribute("figureFace");
        expect(own.getX(1)).toBe(0);
        crowd.count = 3;
        crowd.update(0);
        expect(crowd.meshes.ink.count).toBe(3);
        expect([own.getX(1), own.getY(1), own.getZ(1), own.getW(1)]).toEqual([
            2, 3, 0.25, 1,
        ]);
        expect([face.getX(1), face.getY(1)]).toEqual([0.5, 1]);
        expect(
            Array.from(crowd.meshes.body.instanceMatrix.array.slice(16, 32))
        ).toEqual(matrix.toArray());
        // The others stand where the figure does, in its first pose.
        expect(
            Array.from(crowd.meshes.body.instanceMatrix.array.slice(0, 16))
        ).toEqual(new THREE.Matrix4().toArray());
        expect(own.getX(0)).toBe(0);
        // One thing at a time leaves the rest.
        crowd.set(1, { pose: 1 });
        crowd.update(0);
        expect([own.getX(1), own.getY(1), own.getZ(1), own.getW(1)]).toEqual([
            1, 1, 0, 1,
        ]);
        expect(crowd.drawn).toEqual({
            figures: 3,
            triangles: 3 * 11348,
            draws: 3,
        });
        expect(() => crowd.set(3, {})).toThrow(RangeError);
        expect(() => crowd.set(0, { look: 2 })).toThrow(RangeError);
        expect(() => crowd.set(0, { pose: 4 })).toThrow(RangeError);
        expect(() => crowd.set(0, { pose: [0, 9, 0.5] })).toThrow(RangeError);
    });

    it("draws each figure with as much of its mesh as the view can show", async () => {
        const { figure } = await basic();
        const poses = createFigurePoses(figure, 1);
        poses.capture(0);
        const crowd = createFigureCrowd(figure, { capacity: 4, poses });
        // One at arm's length, one across a room, one down the street.
        const far = [1, 12, 60];
        far.forEach((z, i) =>
            crowd.set(i, {
                matrix: new THREE.Matrix4().makeTranslation(0, 0, -z),
                look: i,
            })
        );
        crowd.count = 3;
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
        camera.position.set(0, 0.9, 0);
        camera.updateMatrixWorld(true);
        const view = { camera, height: 1080 };
        crowd.update(0, view);
        const levels = crowd.levels;
        expect(levels).toHaveLength(3);
        // The near one whole; the further, the less.
        expect(levels[0]).toEqual({ level: 0, figures: 1, triangles: 11348 });
        expect(levels[1].triangles).toBeLessThan(11348 * 0.85);
        expect(levels[2].triangles).toBeLessThan(levels[1].triangles * 0.6);
        // Three draws a size, but for the furthest: so small a face has
        // no ink left, and what has nothing left is not drawn.
        expect(crowd.drawn).toEqual({
            figures: 3,
            triangles: levels.reduce((sum, level) => sum + level.triangles, 0),
            draws: 8,
        });
        // Each size on screen has its own three meshes, over the same
        // vertices, and holds the figures that are that size.
        expect(crowd.object.children).toHaveLength(9);
        expect(
            crowd.object.children.filter((mesh) => mesh.visible)
        ).toHaveLength(8);
        const coarsest = crowd.object.children.find((mesh) =>
            mesh.name.endsWith(`body-${levels[2].level}`)
        ) as THREE.InstancedMesh;
        expect(coarsest.count).toBe(1);
        expect(coarsest.geometry.getAttribute("position")).toBe(
            crowd.meshes.body.geometry.getAttribute("position")
        );
        expect(coarsest.geometry.index.count).toBeLessThan(
            figure.meshes.body.geometry.index.count / 2
        );
        expect(coarsest.material).toBe(crowd.meshes.body.material);
        expect(coarsest.instanceMatrix.array[14]).toBe(-60);
        expect(coarsest.geometry.getAttribute("figureInstance").getW(0)).toBe(
            2
        );
        // A view that allows nothing, or no view, draws them all whole.
        for (const none of [{ ...view, pixels: 0 }, undefined]) {
            crowd.update(0, none);
            expect(crowd.drawn.draws).toBe(3);
            expect(crowd.drawn.triangles).toBe(3 * 11348);
            expect(coarsest.visible).toBe(false);
        }
        // One that allows more draws less.
        crowd.update(0, { ...view, pixels: 2 });
        expect(crowd.drawn.triangles).toBeLessThan(
            levels.reduce((sum, level) => sum + level.triangles, 0)
        );
        // A figure twice the size is as fine as one half as far.
        crowd.set(1, {
            matrix: new THREE.Matrix4()
                .makeTranslation(0, 0, -12)
                .scale(new THREE.Vector3(2, 2, 2)),
        });
        crowd.update(0, view);
        expect(crowd.levels[1].level).toBeLessThan(levels[1].level);
        crowd.dispose();
    });

    it("can make one pose of each figure's two, in a row of its own", async () => {
        const { vrm, figure } = await basic();
        const stances = Object.values(STANCES);
        const poses = createFigurePoses(figure, stances.length);
        stances.forEach((stance, row) => {
            standFigure(vrm, stance, figure.frames.forwardZ);
            poses.capture(row);
        });
        const crowd = createFigureCrowd(figure, {
            capacity: 4,
            poses,
            blend: "figure",
        });
        expect(crowd.blend).toBe("figure");
        // A row a figure, three cells a bone.
        const posed = crowd.posed;
        expect(posed.image.width).toBe(poses.bones * 3);
        expect(posed.image.height).toBe(4);
        crowd.set(0, { pose: 2 });
        crowd.set(1, { pose: [1, 3, 0.25] });
        crowd.set(2, { pose: [0, 2, 1] });
        crowd.count = 3;
        crowd.update(0);
        // Each is drawn from its own row.
        const own = crowd.meshes.body.geometry.getAttribute("figureInstance");
        expect([own.getX(0), own.getX(1), own.getX(2)]).toEqual([0, 1, 2]);
        const all = poses.texture.image.data as Float32Array;
        const rows = posed.image.data as Float32Array;
        const blended = (from: number, to: number, mix: number) => {
            const out: number[] = [];
            for (let bone = 0; bone < poses.bones; bone++)
                for (let row = 0; row < 3; row++)
                    for (let column = 0; column < 4; column++) {
                        const k = bone * 16 + column * 4 + row;
                        const [a, b] = [
                            all[from * poses.bones * 16 + k],
                            all[to * poses.bones * 16 + k],
                        ];
                        out.push(Math.fround(a * (1 - mix) + b * mix));
                    }
            return out;
        };
        const rowOf = (figureAt: number) =>
            Array.from(
                rows.subarray(
                    figureAt * poses.bones * 12,
                    (figureAt + 1) * poses.bones * 12
                )
            );
        // In one pose: that pose's own numbers, to the last digit.
        expect(rowOf(0)).toEqual(blended(2, 2, 0));
        expect(rowOf(1)).toEqual(blended(1, 3, 0.25));
        expect(rowOf(2)).toEqual(blended(0, 2, 1));
        // A row puts a vertex where its bones' matrices would: a hand,
        // by the bone it hangs on.
        const { skeleton } = figure.meshes.body;
        const hand = skeleton.bones.indexOf(
            vrm.humanoid.getRawBoneNode("leftHand")
        );
        const place = new THREE.Vector4(0.3, 1.1, 0.05, 1);
        const three = [0, 1, 2].map((row) =>
            new THREE.Vector4()
                .fromArray(rows, (1 * poses.bones + hand) * 12 + row * 4)
                .dot(place)
        );
        const matrixOf = (row: number) =>
            new THREE.Matrix4().fromArray(all, (row * poses.bones + hand) * 16);
        const whole = new THREE.Vector3(place.x, place.y, place.z)
            .applyMatrix4(matrixOf(1))
            .lerp(
                new THREE.Vector3(place.x, place.y, place.z).applyMatrix4(
                    matrixOf(3)
                ),
                0.25
            );
        whole
            .toArray()
            .forEach((value, k) => expect(three[k]).toBeCloseTo(value, 6));
        // Nothing changed, nothing is sent again; a pose set or taken
        // anew, and its rows are.
        const sent = posed.version;
        crowd.update(1);
        expect(posed.version).toBe(sent);
        crowd.set(1, { pose: [1, 3, 0.5] });
        crowd.update(2);
        expect(posed.version).toBe(sent + 1);
        expect(rowOf(1)).toEqual(blended(1, 3, 0.5));
        expect(rowOf(0)).toEqual(blended(2, 2, 0));
        standFigure(vrm, stances[0], figure.frames.forwardZ);
        poses.capture(2);
        crowd.update(3);
        expect(posed.version).toBe(sent + 2);
        expect(rowOf(0)).toEqual(blended(2, 2, 0));
        // A figure that is not drawn keeps the row it had.
        const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
        camera.position.set(0, 1, 4);
        camera.updateMatrixWorld(true);
        crowd.set(1, {
            matrix: new THREE.Matrix4().makeTranslation(0, 0, 30),
            pose: [1, 3, 0.75],
        });
        crowd.update(4, { camera, height: 720 });
        expect(crowd.drawn.figures).toBe(2);
        expect(rowOf(1)).toEqual(blended(1, 3, 0.5));
        crowd.dispose();
    });

    it("leaves out the figures none of which the view can show, and no others", async () => {
        // Turned to face forwards, as the app loads it.
        const vrm = await load();
        VRMUtils.rotateVRM0(vrm);
        vrm.scene.updateMatrixWorld(true);
        const figure = styleFigure(vrm, STAGEHAND_STYLE, { form: "basic" });
        const stances = Object.values(STANCES);
        const poses = createFigurePoses(figure, stances.length + 1);
        stances.forEach((stance, row) => {
            standFigure(vrm, stance, figure.frames.forwardZ);
            poses.capture(row);
        });
        const count = 96;
        const crowd = createFigureCrowd(figure, { capacity: count, poses });
        // A lobby's camera: behind and above a visitor, looking down.
        const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 100);
        camera.position.set(0, 2.58, 4.8);
        camera.lookAt(0, 1.2, 0);
        camera.updateMatrixWorld(true);
        // Figures all round, most of them near an edge of the picture:
        // some upright, some on their sides, some twice the size, each
        // in a stance or between two.
        let seed = 11;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        const place = new THREE.Object3D();
        const stands = Array.from({ length: count }, (_, i) => {
            const far = 1 + random() * 22;
            // Round the edges of what the camera takes in, and beyond.
            const round = (random() - 0.5) * 2 * (i % 3 ? 1.1 : Math.PI);
            place.position.set(
                Math.sin(round) * far,
                (random() - 0.5) * (i % 5 ? 0 : 6),
                4.8 - Math.cos(round) * far
            );
            place.rotation.set(
                i % 7 ? 0 : random() * 3,
                random() * 6,
                i % 11 ? 0 : random() * 3
            );
            place.scale.setScalar(i % 13 ? 1 : 2);
            place.updateMatrix();
            const pose: [number, number, number] = [
                i % stances.length,
                (i * 3 + 1) % stances.length,
                i % 4 ? random() : 0,
            ];
            crowd.set(i, {
                matrix: place.matrix,
                pose,
                talk: 1,
            });
            return { matrix: place.matrix.clone(), pose };
        });
        crowd.count = count;
        // Whole, so that every figure is the one mesh.
        const view = { camera, height: 1080, pixels: 0 };
        crowd.update(0, view);

        // Where every vertex of a figure goes, as the shader has it:
        // its face moved as far as it goes, then its bones' matrices by
        // its weights, in each of its two poses and between them.
        const table = poses.texture.image.data as Float32Array;
        const boneOf = (row: number, bone: number) =>
            new THREE.Matrix4().fromArray(
                table,
                (row * poses.bones + bone) * 16
            );
        const geometries = [
            figure.meshes.body.geometry,
            figure.meshes.face.geometry,
            figure.meshes.ink.geometry,
            figure.hairLevels.at(0),
        ];
        const shows = new THREE.Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        );
        const inside = (stand: (typeof stands)[number]) => {
            const [from, to, mix] = stand.pose;
            const vertex = new THREE.Vector3();
            const moved = new THREE.Vector3();
            const posed = [new THREE.Vector3(), new THREE.Vector3()];
            const at = new THREE.Vector4();
            let nearest = Infinity;
            for (const geometry of geometries) {
                const position = geometry.getAttribute("position");
                const bones = geometry.getAttribute("skinIndex");
                const weights = geometry.getAttribute("skinWeight");
                const motions = [FACE_MOTION.blink, FACE_MOTION.talk]
                    .map((name) => geometry.getAttribute(name))
                    .filter(Boolean);
                for (let v = 0; v < position.count; v++) {
                    vertex.fromBufferAttribute(position, v);
                    for (const motion of motions)
                        vertex.add(moved.fromBufferAttribute(motion, v));
                    [from, to].forEach((row, pose) => {
                        posed[pose].set(0, 0, 0);
                        for (let k = 0; k < 4; k++) {
                            const weight = weights.getComponent(v, k);
                            if (!(weight > 0)) continue;
                            posed[pose].addScaledVector(
                                moved
                                    .copy(vertex)
                                    .applyMatrix4(
                                        boneOf(row, bones.getComponent(v, k))
                                    ),
                                weight
                            );
                        }
                    });
                    posed[0].lerp(posed[1], mix).applyMatrix4(stand.matrix);
                    at.set(posed[0].x, posed[0].y, posed[0].z, 1).applyMatrix4(
                        shows
                    );
                    // How far outside the picture, in the picture's own
                    // measure: nothing or less is inside.
                    nearest = Math.min(
                        nearest,
                        Math.max(
                            Math.abs(at.x) - at.w,
                            Math.abs(at.y) - at.w,
                            -at.w - at.z,
                            at.z - at.w
                        )
                    );
                }
            }
            return nearest;
        };
        const drawn = new Set<string>();
        const tier = crowd.meshes.body;
        const key = (matrix: ArrayLike<number>, at = 0) =>
            [12, 13, 14].map((k) => matrix[at + k].toFixed(4)).join(" ");
        for (let n = 0; n < tier.count; n++)
            drawn.add(key(tier.instanceMatrix.array, n * 16));
        expect(drawn.size).toBe(crowd.drawn.figures);
        let showing = 0;
        let farOut = 0;
        for (const stand of stands) {
            const outside = inside(stand);
            const isDrawn = drawn.has(key(stand.matrix.elements));
            // Any of it in the picture: it is drawn.
            if (outside <= 0) {
                showing++;
                expect(isDrawn).toBe(true);
            }
            // All of it well outside: it is not.
            if (outside > 2.5) {
                farOut++;
                expect(isDrawn).toBe(false);
            }
        }
        // The crowd was laid out to have plenty of each.
        expect(showing).toBeGreaterThan(20);
        expect(farOut).toBeGreaterThan(15);
        expect(crowd.drawn.figures).toBeLessThan(count - farOut + 1);
        // No more is drawn than a ball round each figure makes
        // unavoidable: few that show nothing.
        expect(crowd.drawn.figures - showing).toBeLessThan(count * 0.1);

        // A pose that was never taken puts every vertex in one place,
        // which is nothing to draw.
        crowd.set(0, { matrix: new THREE.Matrix4(), pose: stances.length });
        crowd.update(0, view);
        expect(crowd.drawn.figures).toBeLessThanOrEqual(drawn.size);

        // Told to, it draws them all, seen or not.
        crowd.update(0, { ...view, cull: false });
        expect(crowd.drawn.figures).toBe(count);
        expect(tier.count).toBe(count);
        // And with nobody looking, all of them, as they were set.
        crowd.update(0);
        expect(crowd.drawn.figures).toBe(count);
        expect(key(tier.instanceMatrix.array, 5 * 16)).toBe(
            key(stands[5].matrix.elements)
        );
        crowd.dispose();
    });

    it("draws the nearest figures first, and the finer sizes before the coarser", async () => {
        const { figure } = await basic(STAGEHAND_STYLE);
        const poses = createFigurePoses(figure, 1);
        poses.capture(0);
        const crowd = createFigureCrowd(figure, { capacity: 12, poses });
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
        camera.position.set(0, 0.9, 0);
        camera.updateMatrixWorld(true);
        // Set far to near and back again, two of them in one place.
        const far = [40, 3, 18, 3, 9, 60, 5, 25];
        far.forEach((z, i) =>
            crowd.set(i, {
                matrix: new THREE.Matrix4().makeTranslation(0, 0, -z),
                look: i,
            })
        );
        crowd.count = far.length;
        const view = { camera, height: 1080, pixels: 0 };
        crowd.update(0, view);
        const tier = crowd.meshes.body;
        const own = tier.geometry.getAttribute("figureInstance");
        const listed = () =>
            Array.from({ length: tier.count }, (_, n) => ({
                far: -tier.instanceMatrix.array[n * 16 + 14],
                look: own.getW(n),
            }));
        // Nearest first; of two as near as each other, the one set
        // first.
        expect(listed().map((one) => one.far)).toEqual(
            [...far].sort((a, b) => a - b)
        );
        expect(listed().slice(0, 2)).toEqual([
            { far: 3, look: 1 },
            { far: 3, look: 3 },
        ]);
        // Asked not to, or with nobody looking: as they were set.
        crowd.update(0, { ...view, sort: false });
        expect(listed().map((one) => one.far)).toEqual(far);
        crowd.update(0);
        expect(listed().map((one) => one.far)).toEqual(far);

        // By size: each size's meshes come after the finer sizes', and
        // every size's lines after them all. Among one size's meshes
        // the renderer chooses, as it did.
        crowd.update(0, { camera, height: 1080 });
        const levels = crowd.levels.map(({ level }) => level);
        expect(levels.length).toBeGreaterThan(3);
        const turn = (name: string) =>
            (crowd.object.getObjectByName(name) as THREE.Mesh).renderOrder;
        const named = (part: string, level: number) =>
            `figure-crowd-${part}${level ? `-${level}` : ""}`;
        levels.forEach((level, at) => {
            for (const part of ["face", "hair"])
                expect(turn(named(part, level))).toBe(
                    turn(named("body", level))
                );
            expect(turn(named("body", level))).toBeLessThan(
                turn(named("ink", level))
            );
            if (at)
                expect(turn(named("body", levels[at - 1]))).toBeLessThan(
                    turn(named("body", level))
                );
        });
        expect(turn(named("ink", levels[0]))).toBe(1);
        crowd.dispose();
    });

    it("knows how much longer a matrix can make anything", () => {
        const turned = new THREE.Matrix4()
            .makeRotationFromEuler(new THREE.Euler(0.4, 1.3, -2))
            .setPosition(3, 4, 5);
        expect(stretchOf(new THREE.Matrix4())).toBe(1);
        expect(stretchOf(turned)).toBeCloseTo(1, 9);
        expect(stretchOf(new THREE.Matrix4().makeScale(2, 0.5, 1))).toBe(2);
        expect(stretchOf(new THREE.Matrix4().multiplyScalar(0))).toBe(0);
        // One that leans as well: never less than it really stretches.
        const leaning = new THREE.Matrix4()
            .makeShear(0.3, 0, 0.7, 0, 0, 0.2)
            .premultiply(turned);
        const most = stretchOf(leaning);
        const way = new THREE.Vector3();
        for (let i = 0; i < 500; i++) {
            way.set(Math.sin(i), Math.cos(i * 1.7), Math.sin(i * 0.3 + 1))
                .normalize()
                .transformDirection(new THREE.Matrix4());
            const out = way
                .clone()
                .applyMatrix4(leaning)
                .sub(new THREE.Vector3().applyMatrix4(leaning));
            expect(out.length()).toBeLessThanOrEqual(most + 1e-9);
        }
        expect(most).toBeLessThan(2);
    });

    it("takes its poses from the figure as it stands", async () => {
        const { vrm, figure } = await basic();
        const poses = createFigurePoses(figure, 3);
        expect(poses.bones).toBe(figure.meshes.body.skeleton.bones.length);
        expect(poses.texture.image.width).toBe(poses.bones * 4);
        expect(poses.texture.image.height).toBe(3);
        const data = poses.texture.image.data as Float32Array;
        const matrixOf = (row: number, bone: number) =>
            new THREE.Matrix4().fromArray(
                data,
                (row * poses.bones + bone) * 16
            );
        // At rest nothing moves: every bone's matrix leaves things be.
        poses.capture(0);
        const still = new THREE.Matrix4().toArray();
        for (let bone = 0; bone < poses.bones; bone++)
            matrixOf(0, bone)
                .toArray()
                .forEach((value, i) => expect(value).toBeCloseTo(still[i], 5));
        // Standing, a hand ends up where its bone now is.
        const { skeleton } = figure.meshes.body;
        const hand = vrm.humanoid.getRawBoneNode("leftHand");
        const rest = hand.getWorldPosition(new THREE.Vector3());
        standFigure(vrm, STANCES.stand, figure.frames.forwardZ);
        poses.capture(1);
        const stood = rest
            .clone()
            .applyMatrix4(matrixOf(1, skeleton.bones.indexOf(hand)));
        const now = hand.getWorldPosition(new THREE.Vector3());
        expect(stood.distanceTo(now)).toBeLessThan(1e-5);
        expect(now.y).toBeLessThan(rest.y - 0.3);
        // Where the figure's scene is turned is part of the pose.
        vrm.scene.rotation.y = Math.PI;
        poses.capture(2);
        const turned = rest
            .clone()
            .applyMatrix4(matrixOf(2, skeleton.bones.indexOf(hand)));
        expect(turned.x).toBeCloseTo(-stood.x, 5);
        expect(turned.z).toBeCloseTo(-stood.z, 5);
        expect(turned.y).toBeCloseTo(stood.y, 5);
        expect(() => poses.capture(3)).toThrow(RangeError);
    });
});
