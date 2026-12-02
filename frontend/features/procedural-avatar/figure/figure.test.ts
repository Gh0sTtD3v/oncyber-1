/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { TriangleTree, boundaryLoops, weld } from "./bake";
import { drawnAt, styleFigure } from "./createFigure";
import {
    FIGURE_COMPOSITES,
    FIGURE_FORMAT,
    FIGURE_MATERIALS,
    morphName,
    partId,
    type FigureInfo,
} from "./format";
import { HAIR_CUTS } from "./hairCuts";
import { RIM_POINTS } from "./shape";
import {
    BODYSUIT,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    type FigureStyle,
} from "./style";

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
 * The Stagehand with the figure's own build: his face is then where its
 * parts are measured, which is what the tests of his face compare.
 */
const UNBUILT: FigureStyle = {
    ...STAGEHAND_STYLE,
    shape: { ...STAGEHAND_STYLE.shape, build: undefined },
};

const meshesOf = (vrm: { scene: THREE.Object3D }) => {
    const found: Record<string, THREE.SkinnedMesh> = {};
    vrm.scene.traverse((object) => {
        const mesh = object as THREE.SkinnedMesh;
        if (mesh.isSkinnedMesh)
            found[(mesh.material as THREE.Material).name] = mesh;
    });
    return found;
};

describe("the figure file", () => {
    const file = readFileSync(FILE);
    const jsonLength = file.readUInt32LE(12);
    const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString());

    it("is small and carries no images", () => {
        expect(file.length).toBeLessThan(600_000);
        expect(json.images).toBeUndefined();
        expect(json.textures).toBeUndefined();
        expect(json.materials.map((m: { name: string }) => m.name)).toEqual([
            FIGURE_MATERIALS.body,
            FIGURE_MATERIALS.face,
            FIGURE_MATERIALS.ink,
        ]);
    });

    it("leaves out expressions that are sums of others, and still has them", async () => {
        const info: FigureInfo = json.scenes[0].extras.figure;
        const names: string[] =
            json.meshes[0].primitives[0].extras.targetNames.map(morphName);
        expect(Object.keys(info.composites)).toHaveLength(12);
        for (const [whole, parts] of Object.entries(info.composites)) {
            // Left out itself; every part of it is there.
            expect(names).not.toContain(whole);
            for (const part of parts) expect(names).toContain(part);
            expect(FIGURE_COMPOSITES[whole]).toEqual(parts);
        }
        // A smile with shut eyes is not quite its two halves: kept.
        expect(names).toContain("EYE_Joy");
        // What drives a blink drives both eyes' own.
        const blink =
            json.extensions.VRM.blendShapeMaster.blendShapeGroups.find(
                (group: { presetName: string }) => group.presetName === "blink"
            );
        expect(
            blink.binds
                .map((bind: { index: number }) => names[bind.index])
                .sort()
        ).toEqual(["EYE_Close_L", "EYE_Close_R"]);
        // And through three-vrm it shuts both eyes.
        const vrm = await load();
        vrm.expressionManager.setValue("blink", 1);
        vrm.expressionManager.update();
        const face = meshesOf(vrm)[FIGURE_MATERIALS.face];
        const on = face.morphTargetInfluences
            .map((value, i) => (value > 0.99 ? names[i] : null))
            .filter(Boolean);
        expect(on.sort()).toEqual(["EYE_Close_L", "EYE_Close_R"]);
    });

    it("says what it is and where it came from", () => {
        const info: FigureInfo = json.scenes[0].extras.figure;
        expect(info.format).toBe(FIGURE_FORMAT);
        expect(info.source.license).toBe("CC0");
        expect(info.triangles.body + info.triangles.face).toBeLessThan(10_700);
        expect(json.extensions.VRM.meta.licenseName).toBe("CC0");
    });

    it("loads as a VRM with its bones, its expressions and three meshes", async () => {
        const vrm = await load();
        for (const bone of ["hips", "head", "leftHand", "rightFoot", "leftEye"])
            expect(vrm.humanoid.getRawBoneNode(bone)).toBeTruthy();
        for (const expression of ["blink", "aa", "happy", "angry", "sad"])
            expect(
                vrm.expressionManager.getExpression(expression)
            ).toBeTruthy();
        const meshes = meshesOf(vrm);
        expect(Object.keys(meshes).sort()).toEqual(
            Object.values(FIGURE_MATERIALS).sort()
        );
        const face = meshes[FIGURE_MATERIALS.face];
        expect(face.geometry.morphAttributes.position).toHaveLength(42);
        expect(face.geometry.hasAttribute("_bake")).toBe(true);
        expect(face.geometry.hasAttribute("uv")).toBe(false);
    });

    it("stands on the floor, and its skin is one closed surface", async () => {
        const meshes = meshesOf(await load());
        const body = meshes[FIGURE_MATERIALS.body].geometry;
        const face = meshes[FIGURE_MATERIALS.face].geometry;
        body.computeBoundingBox();
        expect(body.boundingBox.min.y).toBeCloseTo(0, 5);
        expect(body.boundingBox.max.y).toBeGreaterThan(1.7);
        // Body and face skin together: the only open edges are the two
        // eyes and the mouth.
        const positions: number[] = [];
        const indices: number[] = [];
        for (const geometry of [body, face]) {
            const base = positions.length / 3;
            // The body is all skin, and says nothing of its parts.
            const part = geometry.getAttribute("_part");
            positions.push(...geometry.attributes.position.array);
            const index = geometry.index.array;
            for (let t = 0; t < index.length; t += 3)
                if (
                    !part ||
                    Math.round(part.getX(index[t]) * 255) === partId("skin")
                )
                    indices.push(
                        index[t] + base,
                        index[t + 1] + base,
                        index[t + 2] + base
                    );
        }
        const loops = boundaryLoops(
            Uint32Array.from(indices),
            weld(Float32Array.from(positions))
        );
        expect(loops.map((loop) => loop.length).sort((a, b) => a - b)).toEqual([
            24, 24, 32,
        ]);
    });

    it("binds every vertex to bones by weights that add up to one", async () => {
        const meshes = meshesOf(await load());
        for (const mesh of Object.values(meshes)) {
            const weights = mesh.geometry.attributes.skinWeight;
            expect(weights.normalized).toBe(true);
            for (let v = 0; v < weights.count; v += 37) {
                const raw = weights.array;
                expect(
                    raw[v * 4] +
                        raw[v * 4 + 1] +
                        raw[v * 4 + 2] +
                        raw[v * 4 + 3]
                ).toBe(65535);
            }
        }
    });
});

/**
 * How far from a circle the outline round some points is: the length of
 * the band stretched round them, squared, over 4 pi times its area.
 */
function cornered(points: [number, number][]) {
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const turn = (o: number[], a: number[], b: number[]) =>
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (from: [number, number][]) => {
        const chain: [number, number][] = [];
        for (const p of from) {
            while (
                chain.length >= 2 &&
                turn(chain[chain.length - 2], chain[chain.length - 1], p) <= 0
            )
                chain.pop();
            chain.push(p);
        }
        return chain.slice(0, -1);
    };
    const band = [...half(sorted), ...half(sorted.slice().reverse())];
    let length = 0;
    let area = 0;
    band.forEach((a, i) => {
        const b = band[(i + 1) % band.length];
        length += Math.hypot(b[0] - a[0], b[1] - a[1]);
        area += (a[0] * b[1] - b[0] * a[1]) / 2;
    });
    return (length * length) / (4 * Math.PI * Math.abs(area));
}

describe("the figure's ears", () => {
    it("are found again in the file: each ear, and where it joins the head", async () => {
        const vrm = await load();
        const { ears, eyes } = (vrm.scene.userData.figure as FigureInfo)
            .landmarks;
        const position =
            meshesOf(vrm)[FIGURE_MATERIALS.face].geometry.attributes.position;
        for (const side of ["left", "right"] as const) {
            const ear = ears[side];
            expect(ear.all.length).toBeGreaterThan(200);
            expect(ear.root.length).toBeGreaterThan(10);
            expect(ear.root.every((v) => ear.all.includes(v))).toBe(true);
            // On the same side as that eye, and further out.
            const eyeX = position.getX(eyes[side].loop[0]);
            for (const v of ear.all) {
                expect(Math.sign(position.getX(v))).toBe(Math.sign(eyeX));
                expect(Math.abs(position.getX(v))).toBeGreaterThan(0.05);
            }
        }
    });

    it("are rounded by a style without leaving the head", async () => {
        const untouched = await load();
        const vrm = await load();
        // His ears alone: the head they are on left as the figure's.
        const figure = styleFigure(vrm, {
            ...UNBUILT,
            shape: { ...UNBUILT.shape, head: undefined },
        });
        const before =
            meshesOf(untouched)[FIGURE_MATERIALS.face].geometry.attributes
                .position;
        const after = figure.meshes.face.geometry.attributes.position;
        const ear = (vrm.scene.userData.figure as FigureInfo).landmarks.ears
            .left;
        for (const v of ear.root)
            for (const axis of [0, 1, 2])
                expect(after.getComponent(v, axis)).toBe(
                    before.getComponent(v, axis)
                );
        // Its outline is rounder: flat in the ear's own plane, with its
        // length and width evened out, the outline's length squared over
        // the area it holds is 1 for a circle and more for anything with
        // corners.
        const { long, short } = figure.frames.ears.left;
        const flat = (p: typeof after) =>
            ear.all.map((v): [number, number] => [
                p.getX(v) * long[0] + p.getY(v) * long[1] + p.getZ(v) * long[2],
                p.getX(v) * short[0] +
                    p.getY(v) * short[1] +
                    p.getZ(v) * short[2],
            ]);
        expect(cornered(flat(before))).toBeGreaterThan(1.08);
        expect(cornered(flat(after))).toBeLessThan(
            cornered(flat(before)) - 0.03
        );
        // Its normals are whole.
        const normal = figure.meshes.face.geometry.attributes.normal;
        for (const v of ear.all)
            expect(
                Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))
            ).toBeCloseTo(1, 4);
        expect(
            figure.frames.ears.left.out[0] * after.getX(ear.all[0])
        ).toBeGreaterThan(0);
    });
});

describe("the figure's nose", () => {
    const parts = async () => {
        const vrm = await load();
        const info = vrm.scene.userData.figure as FigureInfo;
        const face = meshesOf(vrm)[FIGURE_MATERIALS.face];
        return { vrm, info, face };
    };

    it("is found again in the file, with enough of it to shape", async () => {
        const { info, face } = await parts();
        const { nose, eyes, mouth } = info.landmarks;
        const position = face.geometry.attributes.position;
        expect(nose.length).toBeGreaterThan(150);
        expect(new Set(nose).size).toBe(nose.length);
        // Between the eyes and above the mouth, and all of it skin.
        const part = face.geometry.getAttribute("_part");
        const inner = Math.min(
            ...eyes.left.loop.map((v) => Math.abs(position.getX(v)))
        );
        const mouthY = Math.max(...mouth.loop.map((v) => position.getY(v)));
        for (const v of nose) {
            expect(Math.abs(position.getX(v))).toBeLessThan(inner);
            expect(position.getY(v)).toBeGreaterThan(mouthY);
            expect(Math.round(part.getX(v) * 255)).toBe(partId("skin"));
        }
        // Finer than the face round it: none of its triangles has an
        // edge over six millimetres.
        const within = new Set(nose);
        const index = face.geometry.index;
        let longest = 0;
        for (let t = 0; t < index.count; t += 3) {
            const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
            if (!tri.every((v) => within.has(v))) continue;
            for (let k = 0; k < 3; k++) {
                const [a, b] = [tri[k], tri[(k + 1) % 3]];
                longest = Math.max(
                    longest,
                    Math.hypot(
                        position.getX(a) - position.getX(b),
                        position.getY(a) - position.getY(b),
                        position.getZ(a) - position.getZ(b)
                    )
                );
            }
        }
        expect(longest).toBeLessThan(0.0061);
    });

    /**
     * The Stagehand with nothing said of how far his lips and chin stand:
     * those are set against where the nose meets the lip, so they would
     * follow a change of nose.
     */
    const NOSE_ONLY: FigureStyle = {
        ...STAGEHAND_STYLE,
        shape: {
            ...STAGEHAND_STYLE.shape,
            lips: { width: STAGEHAND_STYLE.shape.lips.width },
            chin: { ...STAGEHAND_STYLE.shape.chin, forward: undefined },
        },
    };
    const noseless = (style: FigureStyle): FigureStyle => ({
        ...style,
        shape: { ...style.shape, nose: undefined },
    });

    it("is made a character's own, and the rest of the face left alone", async () => {
        const without = styleFigure(await load(), noseless(NOSE_ONLY));
        const { vrm, info } = await parts();
        const figure = styleFigure(vrm, NOSE_ONLY);
        const before = without.meshes.face.geometry.attributes.position;
        const after = figure.meshes.face.geometry.attributes.position;
        const nose = new Set(info.landmarks.nose);
        let moved = 0;
        for (let v = 0; v < after.count; v++) {
            const apart = Math.hypot(
                after.getX(v) - before.getX(v),
                after.getY(v) - before.getY(v),
                after.getZ(v) - before.getZ(v)
            );
            if (nose.has(v)) moved = Math.max(moved, apart);
            else expect(apart).toBe(0);
        }
        // It is a nose of another size: something of it moved a good
        // few millimetres.
        expect(moved).toBeGreaterThan(0.004);
        // The body was not touched at all. The ink lies on the skin, so
        // the brows follow it where they come nearest the ridge: a few
        // of their vertices, by a fraction of a millimetre.
        expect([
            ...figure.meshes.body.geometry.attributes.position.array,
        ]).toEqual([...without.meshes.body.geometry.attributes.position.array]);
        const [inkBefore, inkAfter] = [
            without.meshes.ink.geometry.attributes.position,
            figure.meshes.ink.geometry.attributes.position,
        ];
        let followed = 0;
        for (let v = 0; v < inkAfter.count; v++) {
            const apart = Math.hypot(
                inkAfter.getX(v) - inkBefore.getX(v),
                inkAfter.getY(v) - inkBefore.getY(v),
                inkAfter.getZ(v) - inkBefore.getZ(v)
            );
            expect(apart).toBeLessThan(0.0005);
            if (apart > 0) followed++;
        }
        expect(followed).toBeLessThan(12);
        // Its normals are whole, and under it the skin is in its shade.
        const normal = figure.meshes.face.geometry.attributes.normal;
        const bake = figure.meshes.face.geometry.getAttribute("bake");
        const was = without.meshes.face.geometry.getAttribute("bake");
        let shaded = 0;
        for (const v of nose) {
            expect(
                Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))
            ).toBeCloseTo(1, 4);
            if (normal.getY(v) < -0.5 && bake.getY(v) < was.getY(v) - 0.1)
                shaded++;
        }
        expect(shaded).toBeGreaterThan(5);
    });

    it("measures as its style says, against where it meets the lip", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const { tip } = STAGEHAND_STYLE.shape.nose;
        const { side } = figure.head;
        // How far above where it meets the lip its tip is, and how far
        // in front: to within a few hundredths of an eye's width, which
        // is what the vertices it is made of allow.
        expect(Math.abs(side.tip[0] - tip[0])).toBeLessThan(0.04);
        expect(Math.abs(side.tip[1] - tip[1])).toBeLessThan(0.04);
        // It stands well forward of the figure's own.
        const own = styleFigure(await load(), noseless(STAGEHAND_STYLE));
        expect(side.tip[1]).toBeGreaterThan(own.head.side.tip[1] + 0.1);
        // A figure with the nose it came with says where that is too.
        const plain = styleFigure(await load(), PLAIN_STYLE).head.side;
        expect(plain.tip[0]).toBeGreaterThan(0.2);
        expect(plain.tip[1]).toBeGreaterThan(0.2);
        expect(plain.root).toBeGreaterThan(plain.tip[0]);
    });

    it("is lit softly up its sides, as far as the style says", async () => {
        // (Its shade left as deep as the light makes it.)
        const lit = (soft: number, shade = 1) =>
            styleFigure(await_(), {
                ...NOSE_ONLY,
                shape: {
                    ...NOSE_ONLY.shape,
                    nose: { ...NOSE_ONLY.shape.nose, soft, shade },
                },
            });
        // (Three figures from three loads of the file.)
        const loads = [await load(), await load(), await load()];
        const await_ = () => loads.pop();
        const hard = lit(0);
        const soft = lit(1);
        const { info } = await parts();
        // The same surface either way.
        expect([
            ...soft.meshes.face.geometry.attributes.position.array,
        ]).toEqual([...hard.meshes.face.geometry.attributes.position.array]);
        // How far to the side its normals lean, summed over the nose:
        // less when lit softly. What faces the floor is left as it is.
        const sideways = (f: typeof hard) => {
            const normal = f.meshes.face.geometry.attributes.normal;
            let total = 0;
            for (const v of info.landmarks.nose)
                total += Math.abs(normal.getX(v));
            return total;
        };
        expect(sideways(soft)).toBeLessThan(sideways(hard) * 0.8);
        const [a, b] = [hard, soft].map(
            (f) => f.meshes.face.geometry.attributes.normal
        );
        let under = 0;
        for (const v of info.landmarks.nose)
            if (a.getY(v) < -0.8) {
                under++;
                expect(b.getY(v)).toBeLessThan(-0.6);
            }
        expect(under).toBeGreaterThan(3);
        // A lighter shade leaves what is under it more open to the
        // light, and casts less on the lip.
        const light = lit(1, 0.3);
        const sky = (f: typeof hard) => {
            const bake = f.meshes.face.geometry.getAttribute("bake");
            let total = 0;
            for (const v of info.landmarks.nose) total += bake.getY(v);
            return total;
        };
        expect(sky(light)).toBeGreaterThan(sky(soft) + 0.5);
        expect(light.frames.noseShade.depth).toBeCloseTo(
            soft.frames.noseShade.depth * 0.3,
            6
        );
    });

    it("still moves with the face's expressions", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const without = styleFigure(await load(), noseless(STAGEHAND_STYLE));
        // What each expression does to the face is what it did before:
        // as many vertices moved by each.
        const morphs = (f: typeof figure) =>
            f.meshes.face.geometry.morphAttributes.position.map((m) => {
                let count = 0;
                for (let v = 0; v < m.count; v++)
                    if (m.getX(v) || m.getY(v) || m.getZ(v)) count++;
                return count;
            });
        expect(morphs(figure)).toEqual(morphs(without));
    });
});

describe("the figure's mouth", () => {
    it("is as wide and as bent as a style says, its lips meeting", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const { lips } = STAGEHAND_STYLE.shape;
        expect(Math.abs(figure.head.mouth.width - lips.width)).toBeLessThan(
            0.01
        );
        expect(Math.abs(figure.head.mouth.curve - lips.curve)).toBeLessThan(
            0.01
        );
        // One line: each place along the lower edge lies on the upper.
        const { rim } = figure.frames.mouth;
        const half = RIM_POINTS / 2;
        for (let i = 1; i < half; i++)
            expect(Math.abs(rim[i][1] - rim[RIM_POINTS - i][1])).toBeLessThan(
                0.0002
            );
        // The figure's own, with nothing asked, is wider across than a
        // hair's gap is high, and its line nearly level.
        const plain = styleFigure(await load(), PLAIN_STYLE).head.mouth;
        expect(plain.width).toBeGreaterThan(0.8);
        expect(Math.abs(plain.curve)).toBeLessThan(0.03);
    });

    it("still opens as far as the figure's does", async () => {
        const opened = async (style: FigureStyle) => {
            const vrm = await load();
            const figure = styleFigure(vrm, style);
            const info = vrm.scene.userData.figure as FigureInfo;
            const { loop, turn } = info.landmarks.mouth;
            const face = figure.meshes.face;
            const names = face.userData.targetNames as string[];
            const aa =
                face.geometry.morphAttributes.position[
                    names.map(morphName).indexOf("MTH_A")
                ];
            const y = (v: number) =>
                face.geometry.attributes.position.getY(v) + aa.getY(v);
            // Top of the upper lip's edge to the bottom of the lower's.
            const quarter = Math.round(turn / 2);
            return Math.abs(
                y(loop[quarter]) - y(loop[(turn + quarter) % loop.length])
            );
        };
        const own = await opened(PLAIN_STYLE);
        const shut = await opened({
            ...PLAIN_STYLE,
            shape: { ...PLAIN_STYLE.shape, lips: { shut: true } },
        });
        expect(own).toBeGreaterThan(0.005);
        expect(shut).toBeCloseTo(own, 4);
    });
});

describe("the figure's lips and chin, seen from the side", () => {
    it("stand where a style says, against where the nose meets the lip", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const { lips } = STAGEHAND_STYLE.shape;
        const { side } = figure.head;
        expect(Math.abs(side.upperLip - lips.upper)).toBeLessThan(0.01);
        expect(Math.abs(side.mouthLine - lips.line)).toBeLessThan(0.01);
        expect(Math.abs(side.lowerLip - lips.lower)).toBeLessThan(0.01);
        // Left unsaid, they are where the figure's own are for him: his
        // lower lip stands further back from where his nose ends.
        const own = styleFigure(await load(), {
            ...STAGEHAND_STYLE,
            shape: {
                ...STAGEHAND_STYLE.shape,
                lips: { width: lips.width },
            },
        }).head.side;
        expect(own.lowerLip).toBeLessThan(lips.lower - 0.03);
    });

    it("bring a chin forward without moving the mouth or the eyes", async () => {
        const without = styleFigure(await load(), STAGEHAND_STYLE);
        const forward = without.head.side.chin + 0.08;
        const with_ = styleFigure(await load(), {
            ...STAGEHAND_STYLE,
            shape: {
                ...STAGEHAND_STYLE.shape,
                chin: { ...STAGEHAND_STYLE.shape.chin, forward },
            },
        });
        expect(Math.abs(with_.head.side.chin - forward)).toBeLessThan(0.02);
        // The lips are held where the style has them, the eyes where
        // they were, and the body is not touched.
        expect(with_.head.side.upperLip).toBeCloseTo(
            without.head.side.upperLip,
            2
        );
        expect(with_.head.side.lowerLip).toBeCloseTo(
            without.head.side.lowerLip,
            2
        );
        expect(with_.frames.corners).toEqual(without.frames.corners);
        expect(with_.frames.mouth.centre[1]).toBeCloseTo(
            without.frames.mouth.centre[1],
            4
        );
        const [a, b] = [without, with_].map(
            (f) => f.meshes.body.geometry.attributes.position
        );
        for (let v = 0; v < a.count; v += 3)
            if (a.getY(v) < 1.36)
                for (const axis of [0, 1, 2])
                    expect(b.getComponent(v, axis)).toBe(
                        a.getComponent(v, axis)
                    );
    });
});

describe("the figure's build", () => {
    it("is the figure's own unless a style gives another", async () => {
        const plain = styleFigure(await load(), PLAIN_STYLE);
        // Under seven heads tall, its arms shorter than it is tall.
        expect(plain.build.height).toBeGreaterThan(1.7);
        expect(plain.build.heads).toBeGreaterThan(6);
        expect(plain.build.heads).toBeLessThan(7.2);
        expect(plain.build.span).toBeLessThan(0.95);
        expect(plain.frames.head ?? null).toBeNull();
        // The Stagehand with the figure's build is built the same, but
        // for the head his style reshapes, which is a hair shorter.
        const unbuilt = styleFigure(await load(), UNBUILT);
        expect(unbuilt.build.span).toBeCloseTo(plain.build.span, 2);
        expect(unbuilt.build.shoulders).toBeCloseTo(plain.build.shoulders, 2);
        expect(unbuilt.build.height).toBeLessThan(plain.build.height);
    });

    it("is the Stagehand's as his style gives it, at the figure's height", async () => {
        const unbuilt = styleFigure(await load(), UNBUILT);
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const { build } = STAGEHAND_STYLE.shape;
        // He takes a part of his sheet's build, not all of it: that far
        // from the figure's own in each length.
        expect(build.amount).toBeGreaterThan(0.2);
        expect(build.amount).toBeLessThan(0.8);
        for (const length of ["heads", "span", "shoulders"] as const) {
            const own = unbuilt.build[length];
            expect(figure.build[length]).toBeCloseTo(
                own + (build[length] - own) * build.amount,
                3
            );
        }
        expect(figure.build.heads).toBeGreaterThan(unbuilt.build.heads + 0.3);
        expect(figure.build.height).toBeCloseTo(unbuilt.build.height, 4);
        // All of it, when asked for.
        const whole = styleFigure(await load(), {
            ...STAGEHAND_STYLE,
            shape: {
                ...STAGEHAND_STYLE.shape,
                build: { ...build, amount: 1 },
            },
        });
        expect(whole.build.heads).toBeCloseTo(build.heads, 2);
        expect(whole.build.span).toBeCloseTo(build.span, 3);
        expect(whole.build.shoulders).toBeCloseTo(build.shoulders, 3);
        // Its feet are on the floor, and its hips where they were.
        const body = figure.meshes.body.geometry;
        body.computeBoundingBox();
        expect(body.boundingBox.min.y).toBeCloseTo(0, 4);
        expect(figure.frames.hips).toBeCloseTo(unbuilt.frames.hips, 6);
    });

    it("draws the face where the head went, as it was measured", async () => {
        const unbuilt = styleFigure(await load(), UNBUILT);
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const { head } = figure.frames;
        // A smaller head, carried higher on a longer neck.
        expect(head.scale).toBeCloseTo(
            unbuilt.build.heads / figure.build.heads,
            3
        );
        expect(head.scale).toBeLessThan(0.95);
        expect(head.to[1]).toBeGreaterThan(head.from[1] + 0.01);
        // Everything measured on the face is where it was measured.
        expect(figure.frames.eyes).toEqual(unbuilt.frames.eyes);
        expect(figure.frames.mouth).toEqual(unbuilt.frames.mouth);
        expect(figure.marks).toEqual(unbuilt.marks);
        // And each vertex of the face is drawn where that place went.
        const [was, now] = [unbuilt, figure].map(
            (f) => f.meshes.face.geometry.attributes.position
        );
        for (let v = 0; v < now.count; v += 11) {
            const at = drawnAt(figure.frames, [
                was.getX(v),
                was.getY(v),
                was.getZ(v),
            ]);
            expect(now.getX(v)).toBeCloseTo(at[0], 5);
            expect(now.getY(v)).toBeCloseTo(at[1], 5);
            expect(now.getZ(v)).toBeCloseTo(at[2], 5);
        }
        // Its expressions are the size of its head.
        const blink = (f: typeof figure) => {
            const morph = f.meshes.face.geometry.morphAttributes.position[0];
            let most = 0;
            for (let v = 0; v < morph.count; v++)
                most = Math.max(
                    most,
                    Math.hypot(morph.getX(v), morph.getY(v), morph.getZ(v))
                );
            return most;
        };
        expect(blink(figure)).toBeCloseTo(blink(unbuilt) * head.scale, 6);
        // With nothing moved, a place is drawn where it is.
        expect(drawnAt(unbuilt.frames, [1, 2, 3])).toEqual([1, 2, 3]);
    });

    type Places = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

    /** The Stagehand with something more, or else, in his build. */
    const fleshed = async (more: FigureStyle["shape"]["build"]) => {
        const vrm = await load();
        const figure = styleFigure(vrm, {
            ...STAGEHAND_STYLE,
            shape: {
                ...STAGEHAND_STYLE.shape,
                build: { ...STAGEHAND_STYLE.shape.build, ...more },
            },
        });
        vrm.scene.updateMatrixWorld(true);
        const joint = (name: string) =>
            vrm.humanoid
                .getRawBoneNode(name)
                .getWorldPosition(new THREE.Vector3());
        const body: THREE.SkinnedMesh = figure.meshes.body;
        const { position, skinIndex, skinWeight } = body.geometry.attributes;
        return {
            figure,
            joint,
            bone: (name: string): THREE.Object3D =>
                vrm.humanoid.getRawBoneNode(name),
            /**
             * How thick a limb is about its middle: how far from its
             * bone the skin that is mostly its own stands, on average.
             */
            thick(name: string, next: string) {
                const [from, to] = [joint(name), joint(next)];
                const axis = to.clone().sub(from);
                const bone = vrm.humanoid.getRawBoneNode(name);
                const at = new THREE.Vector3();
                let [sum, count] = [0, 0];
                for (let v = 0; v < position.count; v++) {
                    let own = 0;
                    for (let k = 0; k < 4; k++)
                        if (
                            body.skeleton.bones[
                                skinIndex.getComponent(v, k)
                            ] === bone
                        )
                            own += skinWeight.getComponent(v, k);
                    if (own < 0.5) continue;
                    at.fromBufferAttribute(position, v).sub(from);
                    const along = at.dot(axis) / axis.lengthSq();
                    if (along < 0.35 || along > 0.65) continue;
                    sum += at.addScaledVector(axis, -along).length();
                    count++;
                }
                expect(count).toBeGreaterThan(20);
                return sum / count;
            },
            /** How deep the trunk is, front to back, between heights. */
            deep(low: number, high: number) {
                let [front, back] = [Infinity, -Infinity];
                for (let v = 0; v < position.count; v++) {
                    const y = position.getY(v);
                    if (y < low || y > high) continue;
                    if (Math.abs(position.getX(v)) > 0.2) continue;
                    front = Math.min(front, position.getZ(v));
                    back = Math.max(back, position.getZ(v));
                }
                return back - front;
            },
        };
    };
    const belly = (made: Awaited<ReturnType<typeof fleshed>>) =>
        made.deep(made.joint("hips").y + 0.05, made.joint("hips").y + 0.2);
    const chest = (made: Awaited<ReturnType<typeof fleshed>>) =>
        made.deep(
            made.joint("upperChest").y - 0.02,
            made.joint("upperChest").y + 0.08
        );
    const LIMBS = [
        ["leftUpperArm", "leftLowerArm"],
        ["leftLowerArm", "leftHand"],
        ["rightUpperLeg", "rightLowerLeg"],
        ["rightLowerLeg", "rightFoot"],
    ];

    it("gives the Stagehand a little muscle, and no more than a little", async () => {
        const { muscle, fat } = STAGEHAND_STYLE.shape.build;
        expect(muscle).toBeGreaterThan(0.1);
        expect(muscle).toBeLessThan(0.4);
        expect(fat ?? 0).toBe(0);
        const [none, his] = [await fleshed({ muscle: 0 }), await fleshed({})];
        // His arms and legs are a few parts in a hundred thicker, his
        // chest a centimetre or so deeper; his belly hardly at all.
        for (const [name, next] of LIMBS) {
            const more = his.thick(name, next) / none.thick(name, next);
            expect(more).toBeGreaterThan(1.02);
            expect(more).toBeLessThan(1.1);
        }
        expect(chest(his) - chest(none)).toBeGreaterThan(0.008);
        expect(chest(his) - chest(none)).toBeLessThan(0.02);
        expect(belly(his) - belly(none)).toBeLessThan(0.005);
        // He is as tall, his head as large, his reach and his shoulders
        // as wide: flesh moves no bone.
        for (const length of ["height", "heads", "span", "shoulders"] as const)
            expect(his.figure.build[length]).toBeCloseTo(
                none.figure.build[length],
                9
            );
        for (const name of ["leftHand", "head", "rightFoot"])
            expect(his.joint(name).distanceTo(none.joint(name))).toBe(0);
    });

    it("takes muscle and fat as sliders, each on its own places", async () => {
        const [none, half, strong, heavy] = [
            await fleshed({ muscle: 0 }),
            await fleshed({ muscle: 0.5 }),
            await fleshed({ muscle: 1 }),
            await fleshed({ muscle: 0, fat: 1 }),
        ];
        // Half the slider is half the flesh, on every limb (to half a
        // millimetre: a little less of it where the legs come to meet).
        for (const [name, next] of LIMBS) {
            const [a, b, c] = [none, half, strong].map((made) =>
                made.thick(name, next)
            );
            expect(c).toBeGreaterThan(a * 1.1);
            expect(b - a).toBeCloseTo((c - a) / 2, 3);
        }
        // Muscle is the chest's far more than the belly's; fat the
        // belly's far more than the chest's.
        const [chestOwn, bellyOwn] = [chest(none), belly(none)];
        expect(chest(strong) - chestOwn).toBeGreaterThan(0.04);
        expect(belly(strong) - bellyOwn).toBeLessThan(0.02);
        expect(belly(heavy) - bellyOwn).toBeGreaterThan(0.1);
        expect(belly(heavy) - bellyOwn).toBeGreaterThan(
            (chest(heavy) - chestOwn) * 1.5
        );
        // Fat thickens the limbs too, the thigh most.
        const thigh = (made: typeof none) =>
            made.thick("rightUpperLeg", "rightLowerLeg");
        expect(thigh(heavy)).toBeGreaterThan(thigh(none) * 1.3);
        expect(thigh(heavy)).toBeGreaterThan(thigh(strong));
    });

    it("keeps its head, its feet on the floor and its skin whole under any flesh", async () => {
        const none = await fleshed({ muscle: 0 });
        const most = await fleshed({ muscle: 1, fat: 1 });
        // The face and what is drawn on it are untouched.
        for (const mesh of ["face", "ink"] as const)
            for (const name of ["position", "normal"]) {
                const [was, now] = [none, most].map(
                    (made) => made.figure.meshes[mesh].geometry.attributes[name]
                );
                if (was) expect([...now.array]).toEqual([...was.array]);
            }
        // So is the body's skin where it meets the face.
        const [was, now] = [none, most].map(
            (made) => made.figure.meshes.body.geometry
        );
        const place = (attribute: Places, v: number) =>
            [attribute.getX(v), attribute.getY(v), attribute.getZ(v)]
                .map((c) => Math.round(c * 1e5))
                .join();
        const edge = new Set<string>();
        const face = none.figure.meshes.face.geometry.attributes.position;
        for (let v = 0; v < face.count; v++) edge.add(place(face, v));
        let shared = 0;
        for (let v = 0; v < was.attributes.position.count; v++) {
            if (!edge.has(place(was.attributes.position, v))) continue;
            shared++;
            for (const name of ["position", "normal"])
                for (let c = 0; c < 3; c++)
                    expect(now.attributes[name].getComponent(v, c)).toBe(
                        was.attributes[name].getComponent(v, c)
                    );
        }
        expect(shared).toBeGreaterThan(30);
        // It stands on the floor, as tall as it was.
        now.computeBoundingBox();
        expect(now.boundingBox.min.y).toBeCloseTo(0, 5);
        expect(most.figure.build).toEqual(none.figure.build);
        // Its legs have met in the middle, and neither is in the other
        // by more than half a millimetre.
        const middle = most.joint("hips").x;
        const body: THREE.SkinnedMesh = most.figure.meshes.body;
        let [met, least] = [0, Infinity];
        for (const side of ["left", "right"])
            for (const part of ["UpperLeg", "LowerLeg", "Foot"]) {
                const bone = most.bone(`${side}${part}`);
                const sign = Math.sign(most.joint(`${side}${part}`).x - middle);
                for (let v = 0; v < now.attributes.position.count; v++) {
                    let own = 0;
                    for (let k = 0; k < 4; k++)
                        if (
                            body.skeleton.bones[
                                now.attributes.skinIndex.getComponent(v, k)
                            ] === bone
                        )
                            own += now.attributes.skinWeight.getComponent(v, k);
                    if (own < 0.5) continue;
                    const off =
                        (now.attributes.position.getX(v) - middle) * sign;
                    least = Math.min(least, off);
                    if (off < 0.001) met++;
                }
            }
        expect(least).toBeGreaterThan(-0.00051);
        expect(met).toBeGreaterThan(8);
        // No triangle of it is turned over, and every normal is whole.
        const index = was.index.array;
        const corner = (geometry: THREE.BufferGeometry, v: number) =>
            new THREE.Vector3().fromBufferAttribute(
                geometry.attributes.position,
                v
            );
        const facing = (geometry: THREE.BufferGeometry, t: number) => {
            const [a, b, c] = [0, 1, 2].map((k) =>
                corner(geometry, index[t + k])
            );
            return b.sub(a).cross(c.sub(a));
        };
        for (let t = 0; t < index.length; t += 3)
            expect(facing(was, t).dot(facing(now, t))).toBeGreaterThan(0);
        const normal = now.attributes.normal;
        for (let v = 0; v < normal.count; v += 7)
            expect(
                Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))
            ).toBeCloseTo(1, 5);
        // And its skin is as closed as it was.
        const open = (made: typeof none) => {
            const positions: number[] = [];
            const indices: number[] = [];
            for (const mesh of [
                made.figure.meshes.body,
                made.figure.meshes.face,
            ]) {
                const base = positions.length / 3;
                const part = mesh.geometry.getAttribute("part");
                positions.push(...mesh.geometry.attributes.position.array);
                const own = mesh.geometry.index.array;
                for (let t = 0; t < own.length; t += 3)
                    if (
                        !part ||
                        Math.round(part.getX(own[t]) * 255) === partId("skin")
                    )
                        indices.push(
                            own[t] + base,
                            own[t + 1] + base,
                            own[t + 2] + base
                        );
            }
            return boundaryLoops(
                Uint32Array.from(indices),
                weld(Float32Array.from(positions))
            )
                .map((loop) => loop.length)
                .sort((a, b) => b - a);
        };
        expect(open(most)).toEqual(open(none));
    });

    it("keeps a crease that was drawn into it, under flesh", async () => {
        // Where the figure's skin is drawn creased, two normals stand in
        // one place, facing apart. Flesh turns both as the surface
        // turns, and they still face as far apart.
        const [none, his] = [await fleshed({ muscle: 0 }), await fleshed({})];
        const [was, now] = [none, his].map(
            (made) => made.figure.meshes.body.geometry.attributes
        );
        const at = (attribute: Places, v: number) =>
            new THREE.Vector3().fromBufferAttribute(attribute, v);
        const places = new Map<string, number[]>();
        for (let v = 0; v < was.position.count; v++) {
            const key = [0, 1, 2]
                .map((c) => Math.round(was.position.getComponent(v, c) * 2e4))
                .join();
            places.set(key, [...(places.get(key) ?? []), v]);
        }
        let creased = 0;
        for (const [first, second] of places.values()) {
            if (second === undefined) continue;
            const apart = at(was.normal, first).angleTo(at(was.normal, second));
            if (apart < 0.5) continue;
            if (
                at(was.position, first).distanceTo(at(now.position, first)) <
                0.002
            )
                continue;
            creased++;
            expect(
                at(now.normal, first).angleTo(at(now.normal, second))
            ).toBeCloseTo(apart, 3);
        }
        expect(creased).toBeGreaterThan(4);
    });

    it("still stands in its bones, however it is driven", async () => {
        const vrm = await load();
        const figure = styleFigure(vrm, STAGEHAND_STYLE);
        vrm.scene.updateMatrixWorld(true);
        const drawn = (mesh: THREE.SkinnedMesh, v: number) => {
            const { position, skinIndex, skinWeight } =
                mesh.geometry.attributes;
            const p = new THREE.Vector3().fromBufferAttribute(position, v);
            const out = new THREE.Vector3();
            for (let k = 0; k < 4; k++) {
                const weight = skinWeight.getComponent(v, k);
                if (!weight) continue;
                const i = skinIndex.getComponent(v, k);
                out.addScaledVector(
                    p
                        .clone()
                        .applyMatrix4(mesh.skeleton.boneInverses[i])
                        .applyMatrix4(mesh.skeleton.bones[i].matrixWorld),
                    weight
                );
            }
            return [p, out];
        };
        const check = () => {
            vrm.scene.updateMatrixWorld(true);
            for (const mesh of [figure.meshes.body, figure.meshes.face]) {
                const count = mesh.geometry.attributes.position.count;
                for (let v = 0; v < count; v += 97) {
                    const [p, out] = drawn(mesh, v);
                    expect(out.distanceTo(p)).toBeLessThan(1e-5);
                }
            }
        };
        // At rest, every vertex is drawn where it is.
        check();
        // Put back to rest through what drives a VRM, it is still there.
        vrm.humanoid.resetNormalizedPose();
        vrm.humanoid.update();
        check();
        vrm.humanoid.resetRawPose();
        check();
    });
});

describe("the figure's hair", () => {
    const head = (vrm: {
        humanoid: { getRawBoneNode(name: string): THREE.Object3D };
    }) => vrm.humanoid.getRawBoneNode("head");

    it("is none unless a style gives it a cut", async () => {
        const plain = styleFigure(await load(), PLAIN_STYLE);
        expect(plain.hair).toBeNull();
        expect(plain.triangles).toBe(11348);
        expect(STAGEHAND_STYLE.shape.hair).toBe("swept");
        expect(HAIR_CUTS.swept).toBeDefined();
    });

    it("covers the scalp without the skin showing through", async () => {
        // Cut to the scalp, hair is its cover and nothing else: flat
        // pieces on a round head, and nowhere is the head's skin
        // within 5 mm outside one (an ear stands further off than
        // that, over the hair behind it).
        for (const base of [STAGEHAND_STYLE, PLAIN_STYLE]) {
            const figure = styleFigure(await load(), {
                ...base,
                shape: { ...base.shape, hair: "buzz" },
            });
            const face = figure.meshes.face.geometry;
            const body = figure.meshes.body.geometry;
            const [facePlaces, bodyPlaces] = [face, body].map(
                (geometry) => geometry.attributes.position.array as Float32Array
            );
            const places = new Float32Array(
                facePlaces.length + bodyPlaces.length
            );
            places.set(facePlaces);
            places.set(bodyPlaces, facePlaces.length);
            const skin = new TriangleTree(
                places,
                Uint32Array.from([
                    ...face.index.array,
                    ...[...body.index.array].map(
                        (v) => v + facePlaces.length / 3
                    ),
                ])
            );
            const hair = figure.hair.geometry;
            const at = hair.attributes.position.array as Float32Array;
            const faces = hair.attributes.normal.array as Float32Array;
            const corners = hair.index.array;
            expect(corners.length / 3).toBeGreaterThan(900);
            let under = 0;
            for (let t = 0; t < corners.length; t += 3) {
                const [a, b, c] = [corners[t], corners[t + 1], corners[t + 2]];
                // Places all over the piece: its corners, its edges and
                // within it.
                const steps = 4;
                let shows = false;
                for (let i = 0; i <= steps && !shows; i++)
                    for (let j = 0; j <= steps - i && !shows; j++) {
                        const [u, v] = [i / steps, j / steps];
                        const blend = (from: Float32Array, k: number) =>
                            from[a * 3 + k] * (1 - u - v) +
                            from[b * 3 + k] * u +
                            from[c * 3 + k] * v;
                        const p = [0, 1, 2].map((k) => blend(at, k));
                        const out = [0, 1, 2].map((k) => blend(faces, k));
                        const length = Math.hypot(out[0], out[1], out[2]);
                        shows =
                            skin.cast(
                                p[0],
                                p[1],
                                p[2],
                                out[0] / length,
                                out[1] / length,
                                out[2] / length,
                                0.005
                            ) < 0.005;
                    }
                if (shows) under++;
            }
            expect(under).toBe(0);
        }
    });

    it("is the style's cut, grown on its head and carried by its head's bone", async () => {
        const vrm = await load();
        const figure = styleFigure(vrm, STAGEHAND_STYLE);
        const { hair } = figure;
        expect(hair.name).toBe("Hair_swept");
        expect(hair.material).toBe(figure.materials.hair);
        expect(hair.skeleton).toBe(figure.meshes.body.skeleton);
        const { position, normal, strand, skinIndex, skinWeight } =
            hair.geometry.attributes;
        const carried = hair.skeleton.bones.indexOf(head(vrm) as THREE.Bone);
        expect(carried).toBeGreaterThanOrEqual(0);
        for (let v = 0; v < position.count; v += 13) {
            expect(skinIndex.getX(v)).toBe(carried);
            expect(skinWeight.getX(v)).toBe(1);
            expect(skinWeight.getY(v)).toBe(0);
            expect(
                Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))
            ).toBeCloseTo(1, 4);
            expect(strand.getX(v)).toBeGreaterThanOrEqual(0);
            expect(strand.getX(v)).toBeLessThanOrEqual(1);
            expect(strand.getW(v)).toBeGreaterThan(0);
            expect(strand.getW(v)).toBeLessThanOrEqual(1);
        }
        // It costs less than half of what the figure does.
        const triangles = hair.geometry.index.count / 3;
        expect(triangles).toBeLessThan(11348 / 2);
        expect(figure.triangles).toBe(11348 + triangles);
        // It is on his head: round his skull and some centimetres over
        // it, not down his neck, and out past his ears by no more than
        // its flicked ends.
        const box = hair.geometry.boundingBox;
        const skin = figure.meshes.face.geometry.attributes.position;
        let [crown, chin] = [-Infinity, Infinity];
        for (let v = 0; v < skin.count; v++) {
            crown = Math.max(crown, skin.getY(v));
            chin = Math.min(chin, skin.getY(v));
        }
        expect(box.max.y).toBeGreaterThan(crown + 0.01);
        expect(box.max.y).toBeLessThan(crown + 0.07);
        expect(box.min.y).toBeGreaterThan(chin);
        expect(box.max.x - box.min.x).toBeGreaterThan(0.19);
        expect(box.max.x - box.min.x).toBeLessThan(0.34);
        // The same hair each time.
        const again = styleFigure(await load(), STAGEHAND_STYLE);
        expect([...again.hair.geometry.attributes.position.array]).toEqual([
            ...position.array,
        ]);
    });

    it("fits the head it is grown on, whatever was done to the head", async () => {
        // His head is four fifths the figure's size, and higher: his
        // hair is grown on it as it then is.
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const unbuilt = styleFigure(await load(), UNBUILT);
        const { scale, from, to } = figure.frames.head;
        const [built, own] = [figure, unbuilt].map(
            (f) => f.hair.geometry.boundingBox
        );
        const size = (box: THREE.Box3) => box.max.x - box.min.x;
        expect(size(built) / size(own)).toBeCloseTo(scale, 2);
        expect(built.max.y).toBeCloseTo(
            to[1] + (own.max.y - from[1]) * scale,
            2
        );
        // A plain figure can wear any cut, by its id or given outright.
        const worn = styleFigure(await load(), {
            ...PLAIN_STYLE,
            hair: { colour: "#703a1c" },
            shape: { ...PLAIN_STYLE.shape, hair: "layered" },
        });
        expect(worn.hair.name).toBe("Hair_layered");
        const given = styleFigure(await load(), {
            ...PLAIN_STYLE,
            shape: {
                ...PLAIN_STYLE.shape,
                hair: { id: "mine", name: "Mine", groups: [] },
            },
        });
        // No locks: the cover on the scalp alone.
        expect(given.hair.name).toBe("Hair_mine");
        expect(given.hair.geometry.index.count / 3).toBe(1050);
        // A cut there is none of is said to be so.
        const another = await load();
        expect(() =>
            styleFigure(another, {
                ...PLAIN_STYLE,
                shape: { ...PLAIN_STYLE.shape, hair: "no-such-cut" },
            })
        ).toThrow(RangeError);
    });

    it("leaves the rest of the figure as it was", async () => {
        const bald: FigureStyle = {
            ...STAGEHAND_STYLE,
            shape: { ...STAGEHAND_STYLE.shape, hair: undefined },
        };
        const [with_, without] = [
            styleFigure(await load(), STAGEHAND_STYLE),
            styleFigure(await load(), bald),
        ];
        for (const mesh of ["body", "face", "ink"] as const)
            for (const name of ["position", "normal"]) {
                const [a, b] = [with_, without].map(
                    (f) => f.meshes[mesh].geometry.attributes[name]
                );
                if (a) expect([...a.array]).toEqual([...b.array]);
            }
        expect(with_.frames).toEqual(without.frames);
        expect(with_.build).toEqual(without.build);
    });
});

describe("styling a figure", () => {
    it("draws it with three materials and leaves its triangles alone", async () => {
        const vrm = await load();
        const figure = styleFigure(vrm, PLAIN_STYLE);
        expect(figure.triangles).toBe(11348);
        const { body, face, ink } = figure.meshes;
        expect(body.material).toBe(figure.materials.body);
        expect(face.material).toBe(figure.materials.face);
        expect(ink.material).toBe(figure.materials.ink);
        expect(figure.materials.ink.transparent).toBe(true);
        expect(figure.materials.body.transparent).toBe(false);
        // Nothing it draws with is an image.
        for (const material of Object.values(figure.materials).slice(0, 3))
            expect((material as THREE.MeshBasicNodeMaterial).map).toBeNull();
        figure.dispose();
    });

    it("measures the face it is given", async () => {
        const figure = styleFigure(await load(), PLAIN_STYLE);
        const { frames } = figure;
        // The figure faces -z in its own space, its left at +x... or not:
        // whichever it is, the two eyes mirror each other.
        expect(Math.abs(frames.forwardZ)).toBe(1);
        expect(frames.eyes.left.centre[0]).toBeCloseTo(
            -frames.eyes.right.centre[0],
            2
        );
        expect(Math.sign(frames.eyes.left.centre[0])).toBe(frames.leftSign);
        expect(frames.eyes.left.rim).toHaveLength(RIM_POINTS);
        expect(frames.eyeWidth).toBeGreaterThan(0.03);
        expect(frames.eyeWidth).toBeLessThan(0.045);
        expect(frames.mouthWidth).toBeGreaterThan(0.03);
        expect(frames.mouth.centre[1]).toBeLessThan(frames.eyes.left.centre[1]);
        expect(figure.marks.nose[1]).toBeLessThan(frames.eyes.left.centre[1]);
        expect(figure.marks.nose[1]).toBeGreaterThan(frames.mouth.centre[1]);
        expect(frames.hips).toBeGreaterThan(0.9);
    });

    it("leaves the body's proportions as they are", async () => {
        const plain = await load();
        const styled = await load();
        styleFigure(plain, PLAIN_STYLE);
        styleFigure(styled, UNBUILT);
        const a = meshesOf(plain)["figure-body"].geometry.attributes.position;
        const b = meshesOf(styled)["figure-body"].geometry.attributes.position;
        let moved = 0;
        for (let i = 0; i < a.array.length; i++)
            moved = Math.max(moved, Math.abs(a.array[i] - b.array[i]));
        // Only the head is the style's to change. From the collar down
        // nothing is touched; the neck follows the head by as much as
        // the head's bone carries it, at its base by a hair.
        for (let v = 0; v < a.count; v++)
            for (const axis of [0, 1, 2]) {
                const apart = Math.abs(
                    a.getComponent(v, axis) - b.getComponent(v, axis)
                );
                if (a.getY(v) < 1.36) expect(apart).toBe(0);
                else if (a.getY(v) < 1.43) expect(apart).toBeLessThan(0.0005);
            }
        // The skull, which the body's mesh holds, did change, a little.
        expect(moved).toBeGreaterThan(0.001);
        expect(moved).toBeLessThan(0.01);
    });

    it("fits a head to the levels and outline a style gives", async () => {
        const plain = styleFigure(await load(), PLAIN_STYLE);
        // His sheet's head, taken all the way; his nose left the
        // figure's, since a nose of his own ends in its own way.
        const whole = {
            ...STAGEHAND_STYLE,
            shape: {
                ...STAGEHAND_STYLE.shape,
                nose: undefined,
                head: { ...STAGEHAND_STYLE.shape.head, amount: 1 },
            },
        };
        const figure = styleFigure(await load(), whole);
        const { levels, outline } = whole.shape.head;
        const head = figure.head;
        expect(head.levels.nose).toBeCloseTo(levels.nose, 2);
        expect(head.levels.mouth).toBeCloseTo(levels.mouth, 2);
        expect(head.levels.chin).toBeCloseTo(levels.chin, 2);
        expect(head.levels.crown).toBeCloseTo(levels.crown, 2);
        // Its outline at the eyes and down the jaw, to within a
        // twentieth of an eye's width.
        for (const [out, down] of outline.slice(0, 7))
            expect(Math.abs(head.halfWidth(down) - out)).toBeLessThan(0.05);
        // In its own eye widths, the figure's head is rounder: wider at
        // the eyes, and shorter under them for its width.
        const round = (h: typeof head) => h.halfWidth(0) / h.levels.chin;
        expect(plain.head.halfWidth(0)).toBeGreaterThan(head.halfWidth(0));
        expect(round(head)).toBeLessThan(round(plain.head) - 0.1);
        // The skin's normals are still whole.
        for (const mesh of [figure.meshes.face, figure.meshes.body]) {
            const normal = mesh.geometry.attributes.normal;
            for (let v = 0; v < normal.count; v += 7)
                expect(
                    Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))
                ).toBeCloseTo(1, 3);
        }
    });

    it("takes only as much of a head as the style asks for", async () => {
        const none = styleFigure(await load(), {
            ...STAGEHAND_STYLE,
            shape: { ...STAGEHAND_STYLE.shape, head: undefined },
        });
        const some = styleFigure(await load(), STAGEHAND_STYLE);
        const { amount, levels } = STAGEHAND_STYLE.shape.head;
        // The Stagehand takes a little of his sheet's head, not all.
        expect(amount).toBeGreaterThan(0);
        expect(amount).toBeLessThan(0.35);
        for (const level of ["nose", "mouth", "chin", "crown"] as const) {
            const own = none.head.levels[level];
            expect(some.head.levels[level]).toBeCloseTo(
                own + (levels[level] - own) * amount,
                2
            );
        }
        // His eyes are where they were, and as large.
        expect(some.frames.eyeWidth).toBeCloseTo(none.frames.eyeWidth, 5);
        expect(some.frames.corners.left.x).toBeCloseTo(
            none.frames.corners.left.x,
            5
        );
    });

    it("keeps the skin closed when the head is reshaped", async () => {
        const figure = styleFigure(await load(), STAGEHAND_STYLE);
        const positions: number[] = [];
        const indices: number[] = [];
        for (const mesh of [figure.meshes.body, figure.meshes.face]) {
            const base = positions.length / 3;
            const part = mesh.geometry.getAttribute("part");
            positions.push(...mesh.geometry.attributes.position.array);
            const index = mesh.geometry.index.array;
            for (let t = 0; t < index.length; t += 3)
                if (
                    !part ||
                    Math.round(part.getX(index[t]) * 255) === partId("skin")
                )
                    indices.push(
                        index[t] + base,
                        index[t + 1] + base,
                        index[t + 2] + base
                    );
        }
        const loops = boundaryLoops(
            Uint32Array.from(indices),
            weld(Float32Array.from(positions))
        );
        // Its eyes are open: a loop of 24 each. His lips meet, so what
        // is left open of his mouth is slivers between places where the
        // two edges touch, none longer than the mouth's own edge.
        const lengths = loops.map((loop) => loop.length).sort((a, b) => b - a);
        expect(lengths.filter((length) => length === 24)).toHaveLength(2);
        const others = lengths.filter((length) => length !== 24);
        expect(others.reduce((sum, length) => sum + length, 0)).toBeLessThan(
            33
        );
    });

    it("gives the Stagehand his own eyes and brows, which still blink", async () => {
        const plain = styleFigure(await load(), PLAIN_STYLE);
        const vrm = await load();
        const figure = styleFigure(vrm, UNBUILT);
        const { eyes } = UNBUILT;
        // Larger eyes, set closer, and not as tall for their width.
        expect(figure.frames.eyeWidth).toBeCloseTo(
            plain.frames.eyeWidth * eyes.size,
            4
        );
        expect(Math.abs(figure.frames.corners.left.x)).toBeLessThan(
            Math.abs(plain.frames.corners.left.x)
        );
        const tall = (frame: typeof figure.frames.eyes.left) =>
            Math.max(...frame.rim.map((p) => p[1])) -
            Math.min(...frame.rim.map((p) => p[1]));
        expect(
            tall(figure.frames.eyes.left) / figure.frames.eyeWidth
        ).toBeLessThan(tall(plain.frames.eyes.left) / plain.frames.eyeWidth);
        // Seen from the front, the rim is the style's outline: its outer
        // corner as far above the inner one as drawn, on both sides, and
        // nothing of it higher than the outline goes.
        const position = figure.meshes.face.geometry.attributes.position;
        const landmarks = (vrm.scene.userData.figure as FigureInfo).landmarks;
        for (const side of ["left", "right"] as const) {
            const { loop, turn } = landmarks.eyes[side];
            const width = figure.frames.corners[side].width;
            const rise =
                (position.getY(loop[turn]) - position.getY(loop[0])) / width;
            expect(rise).toBeCloseTo(eyes.outline.upper.slice(-1)[0][1], 2);
            const highest = Math.max(
                ...loop.map((v) => position.getY(v) - position.getY(loop[0]))
            );
            expect(highest / width).toBeLessThan(0.36);
        }
        // His brows are his own line: thick to the corner, then a tail.
        const brow = figure.frames.brows.left;
        expect(brow.knots).toHaveLength(6);
        expect(brow.knots[4].width).toBeGreaterThan(0.009);
        expect(brow.knots[5].width).toBeLessThan(0.002);
        // A blink still brings the lids together: with it full on, the
        // upper and lower edges of the opening are the same line.
        const face = figure.meshes.face;
        const names = face.userData.targetNames as string[];
        // The file keeps a blink as each eye's own.
        const blinks = ["EYE_Close_L", "EYE_Close_R"].map(
            (name) =>
                face.geometry.morphAttributes.position[
                    names.findIndex((n) => n.endsWith(name))
                ]
        );
        const rim = landmarks.eyes.left;
        const shut = rim.loop.map(
            (v) => position.getY(v) + blinks[0].getY(v) + blinks[1].getY(v)
        );
        const open = rim.loop.map((v) => position.getY(v));
        const spread = (ys: number[]) => Math.max(...ys) - Math.min(...ys);
        expect(spread(open)).toBeGreaterThan(0.012);
        // Shut, what height is left is the slope of the closed line.
        const upper = shut.slice(1, rim.turn);
        const lower = shut.slice(rim.turn + 1).reverse();
        const gap = upper.map((y, i) =>
            Math.abs(y - lower[Math.round((i / upper.length) * lower.length)])
        );
        expect(Math.max(...gap)).toBeLessThan(0.003);
    });
});

describe("a figure in a bodysuit", () => {
    const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const suitedIn = async (suit: FigureStyle["suit"]) =>
        styleFigure(await load(), { ...copy(STAGEHAND_STYLE), suit });

    it("has its seat eased as cloth lies over it, and nothing else of it moved", async () => {
        const bare = styleFigure(await load(), copy(STAGEHAND_STYLE));
        const suited = await suitedIn(BODYSUIT);
        expect(bare.eased).toBeNull();
        const [was, is] = [bare, suited].map(
            (figure) => figure.meshes.body.geometry.attributes
        );
        expect(suited.eased).toHaveLength(was.position.count);
        const { limbs, forwardZ } = suited.frames;
        const leg = limbs.hip - limbs.ankle;
        let moved = 0;
        let most = 0;
        for (let v = 0; v < was.position.count; v++) {
            expect(is.position.getX(v)).toBe(was.position.getX(v));
            expect(is.position.getY(v)).toBe(was.position.getY(v));
            // Backwards only.
            const by = -(is.position.getZ(v) - was.position.getZ(v)) * forwardZ;
            expect(by).toBeGreaterThanOrEqual(0);
            if (!by) {
                expect(suited.eased[v]).toBe(0);
                expect(is.bake.getX(v)).toBe(was.bake.getX(v));
                continue;
            }
            moved++;
            most = Math.max(most, by);
            // Only behind it, from under the cheeks to the small of the
            // back, no further out than the cheeks.
            const y = was.position.getY(v);
            expect(y).toBeGreaterThan(limbs.hip - 0.2 * leg);
            expect(y).toBeLessThan(limbs.hip + 0.1 * leg);
            expect(Math.abs(was.position.getX(v))).toBeLessThan(
                1.3 * limbs.thigh
            );
            // What was in a crease is shaded less like one.
            expect(is.bake.getX(v)).toBeGreaterThanOrEqual(was.bake.getX(v));
            expect(is.bake.getX(v)).toBeLessThanOrEqual(1);
        }
        // Some dozens of its few thousand vertices, by centimetres at
        // most.
        expect(moved).toBeGreaterThan(6);
        expect(moved).toBeLessThan(150);
        expect(most).toBeGreaterThan(0.004);
        // The furthest is what lies between the legs at their top.
        expect(most).toBeLessThan(0.1);
        // The cleft between the cheeks is shallower than it was: the
        // middle of the seat lies nearer its cheeks' crests.
        const cleft = (attributes: typeof was) => {
            let [middle, crest] = [-Infinity, -Infinity];
            for (let v = 0; v < attributes.position.count; v++) {
                const y = attributes.position.getY(v);
                if (Math.abs(y - (limbs.hip - 0.01)) > 0.025) continue;
                const out = Math.abs(attributes.position.getX(v));
                const back = -attributes.position.getZ(v) * forwardZ;
                if (out < 0.005) middle = Math.max(middle, back);
                else if (out < 1.3 * limbs.thigh) crest = Math.max(crest, back);
            }
            return crest - middle;
        };
        expect(cleft(was)).toBeGreaterThan(0.008);
        expect(cleft(is)).toBeLessThan(cleft(was) * 0.5);
        expect(cleft(is)).toBeGreaterThan(0);
        // Its face is no one's seat.
        for (const key of ["face", "ink"] as const)
            expect(
                suited.meshes[key].geometry.attributes.position.array
            ).toEqual(bare.meshes[key].geometry.attributes.position.array);
    });

    it("is as it comes in a suit worn as close as skin", async () => {
        const bare = styleFigure(await load(), copy(STAGEHAND_STYLE));
        for (const ease of [0, undefined]) {
            const tight = await suitedIn({ ...BODYSUIT, ease });
            expect(tight.eased).toBeNull();
            for (const name of ["position", "normal", "bake"] as const) {
                const [was, is] = [bare, tight].map(
                    (figure) => figure.meshes.body.geometry.attributes[name]
                );
                for (let v = 0; v < was.count; v++)
                    for (let k = 0; k < was.itemSize; k++)
                        expect(is.getComponent(v, k)).toBe(
                            was.getComponent(v, k)
                        );
            }
        }
    });
});
