/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    BODYSUIT,
    FIGURE_STYLES,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    styleFigure,
    styleWearing,
    type FigureStyle,
} from "@features/procedural-avatar/figure";
import type { CastStage } from "@features/procedural-avatar/figure/cast";
import type { LobbyAvatar, LobbyBakedClip } from "./avatarAdapter";
import { castOutfitOf } from "@features/procedural-avatar/figure/castOutfit";
import { LOOK_CELLS } from "@features/procedural-avatar/figure/looks";
import { outfitFile } from "@features/procedural-avatar/figure/wearClothes";
import { FIGURE_PAGE_CAPACITY, createFigureFamily } from "./figureFamily";

// A hair file is fetched; here it is a strip of four vertices a head's
// height above the ground, reaching `mockHairTop`.
let mockHairTop = 1.9;
// An outfit's file is fetched too; here it is a pair of soles, two
// centimetres under the bare feet, covering a few of the body's triangles.
jest.mock("@features/procedural-avatar/figure/wearClothes", () => ({
    wearClothes: jest.fn(),
    outfitFile: jest.fn(async () => {
        const THREE = require("three/webgpu");
        const geometry = new THREE.BufferGeometry();
        const at = [
            -0.1, -0.02, 0, 0.1, -0.02, 0, -0.1, -0.02, 0.2, 0.1, -0.02, 0.2,
        ];
        const list = (name: string, width: number, values: number[]) =>
            geometry.setAttribute(
                name,
                new THREE.Float32BufferAttribute(values, width)
            );
        list("position", 3, at);
        list(
            "normal",
            3,
            at.map((_, i) => (i % 3 === 1 ? -1 : 0))
        );
        list("color", 4, new Array(16).fill(1));
        list("uv", 2, new Array(8).fill(0));
        list("skinWeight", 4, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
        geometry.setAttribute(
            "skinIndex",
            new THREE.Uint16BufferAttribute(new Uint16Array(16), 4)
        );
        geometry.setIndex([0, 1, 2, 2, 1, 3]);
        return {
            geometry,
            bones: ["Root"],
            hides: [100, 20],
            shrink: [],
            sheet: false,
        };
    }),
}));
// An outfit is made for a cast as it is: only watched.
jest.mock("@features/procedural-avatar/figure/castOutfit", () => {
    const actual = jest.requireActual(
        "@features/procedural-avatar/figure/castOutfit"
    );
    return { ...actual, castOutfitOf: jest.fn(actual.castOutfitOf) };
});
jest.mock("@features/procedural-avatar/figure/wearHair", () => ({
    hairFile: jest.fn(async () => {
        const THREE = require("three/webgpu");
        const geometry = new THREE.BufferGeometry();
        const at = [
            -0.1,
            1.5,
            0,
            0.1,
            1.5,
            0,
            -0.1,
            mockHairTop,
            0,
            0.1,
            mockHairTop,
            0,
        ];
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(at, 3)
        );
        geometry.setAttribute(
            "normal",
            new THREE.Float32BufferAttribute(
                at.map((_, i) => (i % 3 === 2 ? 1 : 0)),
                3
            )
        );
        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3)
        );
        geometry.setIndex([0, 1, 2, 2, 1, 3]);
        return geometry;
    }),
}));

const FILE = path.join(__dirname, "../../../public/models/figure_male.vrm");
const bytes = () => {
    const file = readFileSync(FILE);
    return file.buffer.slice(
        file.byteOffset,
        file.byteOffset + file.byteLength
    ) as ArrayBuffer;
};

/** The file made into a character, as the lobby's adapter sets one down. */
async function avatarOf(style: FigureStyle) {
    const loader = new GLTFLoader();
    loader.register(
        (parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true })
    );
    const gltf = await loader.parseAsync(bytes(), "");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vrm = gltf.userData.vrm as any;
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.updateMatrixWorld(true);
    const figure = styleFigure(vrm, JSON.parse(JSON.stringify(style)), {
        form: "basic",
    });
    const root = new THREE.Group();
    root.add(vrm.scene);
    vrm.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(vrm.scene);
    const tall = bounds.max.y - bounds.min.y;
    vrm.scene.position.y -= bounds.min.y;
    root.scale.setScalar(1.8 / tall);
    return { root, figure, low: bounds.min.y, tall };
}

const BARE: FigureStyle = {
    ...PLAIN_STYLE,
    shape: { ...PLAIN_STYLE.shape, hair: undefined },
};

async function familyOf(
    grownHair = true,
    shoesForAll = false,
    outfits = false
) {
    const bare = await avatarOf(BARE);
    const { body } = bare.figure.meshes;
    const source = {
        root: bare.root,
        figure: bare.figure,
        bakeParts: [
            { geometry: new THREE.BufferGeometry(), boneCount: 1 },
            { geometry: body.geometry, boneCount: body.skeleton.bones.length },
        ],
    } as unknown as LobbyAvatar;
    const scene = new THREE.Scene();
    const family = await createFigureFamily(
        source,
        scene,
        Promise.resolve(bytes()),
        { grownHair, shoesForAll, outfits }
    );
    return { bare, source, scene, family, bones: body.skeleton.bones.length };
}

/** A clip of a few frames: every bone where it rests, moved along a little. */
function clipOf(bones: number, frames: number, by: number): LobbyBakedClip {
    const body = new Float32Array(frames * bones * 16);
    for (let frame = 0; frame < frames; frame++)
        for (let bone = 0; bone < bones; bone++)
            new THREE.Matrix4()
                .makeTranslation(by + frame, 0, 0)
                .toArray(body, (frame * bones + bone) * 16);
    return {
        name: `clip-${by}`,
        duration: 1,
        frameCount: frames,
        fps: 30,
        loop: true,
        timeScale: 1,
        parts: [new Float32Array(frames * 16), body],
    };
}

describe("figure avatars drawn as a family", () => {
    it("needs the figure they are made from", async () => {
        const { source, scene } = await familyOf();
        await expect(
            createFigureFamily(
                { ...source, figure: undefined },
                scene,
                Promise.resolve(bytes())
            )
        ).rejects.toThrow(/the figure they are made from/);
    });

    it("keeps every clip's frames as rows of poses, one clip after another", async () => {
        const { family, bones } = await familyOf();
        expect(family.addClip(clipOf(bones, 3, 10))).toBe(0);
        expect(family.addClip(clipOf(bones, 5, 20))).toBe(3);
        expect(family.bytes).toBe(8 * bones * 64);
        expect(() =>
            family.addClip({
                ...clipOf(bones, 2, 0),
                parts: [new Float32Array(0), new Float32Array(7)],
            })
        ).toThrow(/another figure/);
        // A cast drawn from them finds each frame where it was put.
        const page = family.newPage();
        const wearer = await family.wear({
            id: "figure",
            style: "plain",
            look: 0,
            hair: null,
            outfit: null,
            shoes: null,
        });
        const index = page.add(wearer);
        page.cast.set(index, { pose: 4 });
        page.cast.update(0);
        const posed = page.cast.posed.image.data as Float32Array;
        // The second clip's second frame: moved along by 21.
        expect(posed[index * bones * 12 + 3]).toBe(21);
        family.dispose();
    });

    it("measures each character with hair grown on it as an avatar from a file is measured", async () => {
        const { bare, family } = await familyOf();
        for (const [style, hair] of [
            ["stagehand", "sakurada"],
            ["usher", "short"],
            ["stagehand", null],
        ] as const) {
            const wearer = await family.wear({
                id: "figure",
                style,
                look: 0,
                hair,
                outfit: null,
                shoes: null,
            });
            // The same character, set down by itself.
            const alone = await avatarOf(
                styleWearing(FIGURE_STYLES[style], hair)
            );
            expect(wearer.scale).toBeCloseTo(1.8 / alone.tall, 6);
            // Its soles are as far above the bare figure's as it stands
            // lower than it.
            expect(wearer.lift).toBeCloseTo(bare.low - alone.low, 6);
            expect(!!wearer.character.hair).toBe(hair !== null);
        }
        family.dispose();
    });

    it("makes one character for every variation of a style with a cut grown on it, each with its own look", async () => {
        const { family } = await familyOf();
        const spec = {
            id: "figure",
            style: "stagehand",
            hair: "sakurada",
            outfit: null,
            shoes: null,
        };
        const [first, again, varied] = await Promise.all([
            family.wear({ ...spec, look: 0 }),
            family.wear({ ...spec, look: 0 }),
            family.wear({ ...spec, look: 31 }),
        ]);
        expect(again).toBe(first);
        expect(varied.character).toBe(first.character);
        expect(first.look.skin.tone).toBe(STAGEHAND_STYLE.skin.tone);
        expect(varied.look.skin.tone).not.toBe(first.look.skin.tone);
        expect(varied.seed).not.toBe(first.seed);
        // The cut the default hair stands for is the style's own.
        expect(first.look.shape.hair).toBe(STAGEHAND_STYLE.shape.hair);
        family.dispose();
    });

    it("wears hair from a file unless told to grow it: one bald character a style, one mesh a file", async () => {
        const { bare, family, scene, bones } = await familyOf(false);
        family.addClip(clipOf(bones, 2, 0));
        const spec = {
            id: "figure",
            style: "stagehand",
            outfit: null,
            shoes: null,
        };
        mockHairTop = 1.9;
        const [first, varied, bobbed, bald] = await Promise.all([
            family.wear({ ...spec, look: 0, hair: "sakurada" }),
            family.wear({ ...spec, look: 9, hair: "sakurada" }),
            family.wear({ ...spec, look: 0, hair: "bob" }),
            family.wear({ ...spec, look: 0, hair: null }),
        ]);
        // No hair is grown: every one of them is the one bald character.
        for (const wearer of [first, varied, bobbed, bald]) {
            expect(wearer.character).toBe(first.character);
            expect(wearer.character.hair).toBeNull();
            expect(wearer.look.shape.hair).toBeUndefined();
        }
        expect(first.hair.id).toBe("sakurada");
        expect(bobbed.hair.id).toBe("bob");
        expect(bald.hair).toBeNull();
        // It is measured hair and all: taller under the file's hair, so
        // made smaller to be the height avatars are.
        const alone = await avatarOf(styleWearing(STAGEHAND_STYLE, null));
        expect(bald.scale).toBeCloseTo(1.8 / alone.tall, 6);
        expect(first.scale).toBeLessThan(bald.scale);
        expect(first.lift).toBeCloseTo(bare.low - alone.low, 6);
        // In a cast: the hair is something worn beside the clothes, one
        // mesh for all who wear that file, in each wearer's own colour.
        const page = family.newPage();
        [first, varied, bobbed, bald].forEach((wearer) => page.add(wearer));
        expect(page.cast.characters).toBe(3);
        expect(page.cast.shapes).toBe(1);
        page.cast.update(0);
        const worn = scene
            .getObjectByName("lobby-figure-family")
            .children.filter((child) => child.name.includes("worn-hair:"));
        expect(worn.map((mesh) => mesh.name).sort()).toEqual([
            "figure-cast-worn-hair:bob",
            "figure-cast-worn-hair:sakurada",
        ]);
        const sakurada = worn.find((mesh) =>
            mesh.name.endsWith("sakurada")
        ) as THREE.InstancedMesh;
        expect(sakurada.count).toBe(2);
        const material = sakurada.material as THREE.MeshLambertNodeMaterial;
        expect(material.vertexColors).toBe(true);
        expect(material.lightsNode).toBeTruthy();
        // Face and ink, one body, and the two heads of hair.
        expect(page.cast.drawn.draws).toBe(5);
        family.dispose();
    });

    it("dresses everyone in the bodysuit and fetches no outfit, unless asked for outfits", async () => {
        const { family, scene, bones } = await familyOf(false);
        family.addClip(clipOf(bones, 2, 0));
        (outfitFile as jest.Mock).mockClear();
        const spec = {
            id: "figure",
            style: "stagehand",
            look: 0,
            hair: null,
        };
        const [bare, dressed] = await Promise.all([
            family.wear({ ...spec, outfit: null, shoes: null }),
            family.wear({ ...spec, outfit: "street", shoes: "shoes" }),
        ]);
        // Whatever an address says of clothes, the same wearer: the
        // suit is its look's, and nothing was fetched for it.
        expect(dressed).toBe(bare);
        expect(dressed.look.suit).toEqual(BODYSUIT);
        expect(dressed.outfit).toBeNull();
        expect(dressed.shoes).toBeNull();
        expect(outfitFile).not.toHaveBeenCalled();
        const page = family.newPage();
        const index = page.add(dressed);
        page.cast.update(0);
        // Its body is drawn whole, with no mesh for what it wears.
        const names = scene
            .getObjectByName("lobby-figure-family")
            .children.map((child) => child.name);
        expect(names.filter((name) => /worn|body-/.test(name))).toEqual([]);
        expect(names).toContain("figure-cast-body");
        // And its look's row has the suit, fitted to it.
        const rows = page.cast.tables.looks.image.data as Float32Array;
        const arm = LOOK_CELLS.findIndex((cell) => cell[0] === "suitArm");
        expect(rows[index * LOOK_CELLS.length * 4 + arm * 4]).toBeGreaterThan(
            0.1
        );
        family.dispose();
        // Asked for outfits, a wearer is dressed as its address says,
        // and wears no suit.
        const cloth = await familyOf(false, false, true);
        const worn = await cloth.family.wear({
            ...spec,
            outfit: "street",
            shoes: null,
        });
        expect(worn.outfit.entry.id).toBe("street");
        expect(worn.look.suit).toBeUndefined();
        expect(outfitFile).toHaveBeenCalledTimes(1);
        // Not the same character: a suit is eased over its wearer's
        // seat, and under an outfit the body is as it comes.
        expect(worn.character.key).not.toBe(bare.character.key);
        expect(worn.character.body.length).toBe(bare.character.body.length);
        cloth.family.dispose();
    });

    it("puts shoes on those who ask for them, or on everyone whose outfit has none, where outfits are worn", async () => {
        const { family, scene, bones } = await familyOf(false, false, true);
        family.addClip(clipOf(bones, 2, 0));
        const spec = {
            id: "figure",
            style: "stagehand",
            look: 0,
            hair: null,
            outfit: null,
        };
        const [bare, shod] = await Promise.all([
            family.wear({ ...spec, shoes: null }),
            family.wear({ ...spec, shoes: "shoes" }),
        ]);
        expect(bare.shoes).toBeNull();
        expect(shod.shoes.entry.id).toBe("shoes");
        // The same character; taller by its soles, so made a little
        // smaller and stood that much higher.
        expect(shod.character).toBe(bare.character);
        expect(shod.scale).toBeLessThan(bare.scale);
        expect(shod.lift - bare.lift).toBeCloseTo(0.02, 5);
        const page = family.newPage();
        page.add(bare);
        page.add(shod);
        page.cast.update(0);
        const names = scene
            .getObjectByName("lobby-figure-family")
            .children.map((child) => child.name);
        // One pair for all who wear it, and their bodies without what it
        // covers, drawn apart from the bare ones.
        expect(names).toContain("figure-cast-worn-shoes");
        expect(names).toContain("figure-cast-body-shoes");
        const whole = (scene.getObjectByName("figure-cast-body") as THREE.Mesh)
            .geometry.index.count;
        const under = (
            scene.getObjectByName("figure-cast-body-shoes") as THREE.Mesh
        ).geometry.index.count;
        expect(whole - under).toBe(20 * 3);
        family.dispose();
        // Asked to, everyone whose outfit has nothing on the feet.
        const all = await familyOf(false, true, true);
        const anyone = await all.family.wear({ ...spec, shoes: null });
        expect(anyone.shoes.entry.id).toBe("shoes");
        const dressed = await all.family.wear({
            ...spec,
            outfit: "stagehand",
            shoes: null,
        });
        // The Stagehand's outfit has shoes of its own.
        expect(dressed.shoes).toBeNull();
        all.family.dispose();
    });

    it("draws a page of them as one cast, and gives figures back", async () => {
        const { family, scene, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        const page = family.newPage();
        expect(page.cast.capacity).toBe(FIGURE_PAGE_CAPACITY);
        expect(scene.children).toContain(page.cast.object);
        const spec = {
            id: "figure",
            hair: "sakurada",
            outfit: null,
            shoes: null,
        };
        const hand = await family.wear({
            ...spec,
            style: "stagehand",
            look: 0,
        });
        const other = await family.wear({
            ...spec,
            style: "stagehand",
            look: 4,
        });
        const usher = await family.wear({ ...spec, style: "usher", look: 0 });
        expect([page.add(hand), page.add(other), page.add(usher)]).toEqual([
            0, 1, 2,
        ]);
        expect(page.size).toBe(3);
        expect(page.cast.count).toBe(3);
        // Two of them are one character: they differ in look alone.
        expect(page.cast.characters).toBe(2);
        page.cast.update(0);
        expect(page.cast.drawn.figures).toBe(3);
        page.remove(1);
        expect(page.cast.count).toBe(3);
        page.remove(2);
        expect(page.cast.count).toBe(1);
        expect(page.cast.characters).toBe(1);
        // A figure given back is the next one taken.
        expect(page.add(usher)).toBe(1);
        page.cast.update(0);
        expect(page.cast.drawn.figures).toBe(2);
        family.dispose();
        expect(scene.children).not.toContain(page.cast.object);
        expect(() => family.newPage()).toThrow(/gone/);
    });

    it("keeps sewn outfits' folds lean on the card only where asked to", async () => {
        const dressed = async (leanFolds?: boolean) => {
            const bare = await avatarOf(BARE);
            const { body } = bare.figure.meshes;
            const family = await createFigureFamily(
                {
                    root: bare.root,
                    figure: bare.figure,
                    bakeParts: [
                        {
                            geometry: body.geometry,
                            boneCount: body.skeleton.bones.length,
                        },
                    ],
                } as unknown as LobbyAvatar,
                new THREE.Scene(),
                Promise.resolve(bytes()),
                { leanFolds, outfits: true }
            );
            family.addClip({
                ...clipOf(body.skeleton.bones.length, 1, 0),
                parts: [clipOf(body.skeleton.bones.length, 1, 0).parts[1]],
            });
            (castOutfitOf as jest.Mock).mockClear();
            family.newPage().add(
                await family.wear({
                    id: "figure",
                    style: "stagehand",
                    look: 0,
                    hair: null,
                    outfit: "street",
                    shoes: null,
                })
            );
            const [call] = (castOutfitOf as jest.Mock).mock.calls;
            family.dispose();
            return call[6];
        };
        expect(await dressed()).toBe(false);
        expect(await dressed(true)).toBe(true);
    });

    it("has its casts read a figure's colours once a vertex only where asked to", async () => {
        const cells = async (looksOnce?: boolean) => {
            const bare = await avatarOf(BARE);
            const { body } = bare.figure.meshes;
            const family = await createFigureFamily(
                {
                    root: bare.root,
                    figure: bare.figure,
                    bakeParts: [
                        {
                            geometry: body.geometry,
                            boneCount: body.skeleton.bones.length,
                        },
                    ],
                } as unknown as LobbyAvatar,
                new THREE.Scene(),
                Promise.resolve(bytes()),
                { looksOnce }
            );
            // What hair worn from a file takes its colour from: a cell of
            // the table as read, or as a vertex hands it on.
            const read = family.newPage().cast.wearer.brows;
            family.dispose();
            return read.node?.isVaryingNode ?? read.isVaryingNode ?? false;
        };
        expect(await cells()).toBe(false);
        expect(await cells(true)).toBe(true);
    });

    it("has the card ready for a wearer before it is added, and holds what was made ready", async () => {
        // Where outfits are worn, there is an outfit to make ready too.
        const { family, bones } = await familyOf(false, false, true);
        family.addClip(clipOf(bones, 2, 0));
        const page = family.newPage();
        /** What was showing each time the card was asked to compile. */
        const asked: string[][] = [];
        const compile = jest.fn(async (stage: CastStage) =>
            stage((object) => {
                expect(object).toBe(page.cast.object);
                asked.push(
                    object.children
                        .filter((child) => child.visible)
                        .map((child) => child.name)
                        .sort()
                );
            })
        );
        // What every figure is drawn with, before anyone has come.
        (await page.ready(compile))();
        expect(asked).toEqual([
            ["figure-cast-body", "figure-cast-face", "figure-cast-ink"],
        ]);
        expect(page.cast.characters).toBe(0);
        const wearer = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 0,
            hair: "bob",
            outfit: "street",
            shoes: null,
        });
        // Then what this one wears; held as a character meanwhile.
        const held = await page.ready(compile, wearer);
        expect(asked[1]).toEqual([
            "figure-cast-worn-hair:bob",
            "figure-cast-worn-street",
        ]);
        expect(page.cast.characters).toBe(1);
        expect(page.size).toBe(0);
        const index = page.add(wearer);
        held();
        // Given back once, however often it is called.
        held();
        expect(page.cast.characters).toBe(1);
        // The next who wears the same waits on nothing new.
        (await page.ready(compile, wearer))();
        expect(compile).toHaveBeenCalledTimes(2);
        page.remove(index);
        expect(page.cast.characters).toBe(0);
        // One who never comes is given back too.
        (await page.ready(compile, wearer))();
        expect(page.cast.characters).toBe(0);
        // A card that cannot compile ahead holds no one up.
        const failing = jest.fn(async () => {
            throw new Error("lost");
        });
        const other = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 0,
            hair: "short",
            outfit: null,
            shoes: null,
        });
        const still = await page.ready(failing, other);
        expect(failing).toHaveBeenCalledTimes(1);
        expect(page.add(other)).toBe(0);
        still();
        expect(page.cast.characters).toBe(1);
        // A page that has gone gives nothing back.
        const late = await page.ready(compile, wearer);
        page.dispose();
        expect(() => late()).not.toThrow();
    });
});
