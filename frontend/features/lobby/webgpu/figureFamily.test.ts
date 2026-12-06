/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    BODYSUIT,
    FIGURE_BODIES,
    FIGURE_STYLES,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    bodyOf,
    styleFigure,
    styleWearing,
    variedFigure,
    type FigureStyle,
} from "@features/procedural-avatar/figure";
import type { CastStage } from "@features/procedural-avatar/figure/cast";
import type { LobbyAvatar, LobbyBakedClip } from "./avatarAdapter";
import { LOOK_CELLS } from "@features/procedural-avatar/figure/looks";
import { hairFile } from "@features/procedural-avatar/figure/wearHair";
import { FIGURE_PAGE_CAPACITY, createFigureFamily } from "./figureFamily";

// The hair's file is fetched; here it is a strip of four vertices a
// head's height above the ground, reaching `mockHairTop`.
let mockHairTop = 1.9;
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

async function familyOf() {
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
        Promise.resolve(bytes())
    );
    return { bare, source, scene, family, bones: body.skeleton.bones.length };
}

/** The first variations whose body is the character's as drawn, and is not. */
const DRAWN = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    (look) => bodyOf(look).body === FIGURE_BODIES[0]
);
const OTHER = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(
    (look) => bodyOf(look).body !== FIGURE_BODIES[0]
);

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

/** The meshes of a family's page that are of something worn. */
const wornIn = (scene: THREE.Scene) =>
    scene
        .getObjectByName("lobby-figure-family")
        .children.filter((child) =>
            child.name.includes("worn-")
        ) as THREE.InstancedMesh[];

describe("figure avatars drawn as a family", () => {
    beforeEach(() => {
        mockHairTop = 1.9;
        (hairFile as jest.Mock).mockClear();
    });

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
        });
        const index = page.add(wearer);
        page.cast.set(index, { pose: 4 });
        page.cast.update(0);
        const posed = page.cast.posed.image.data as Float32Array;
        // The second clip's second frame: moved along by 21.
        expect(posed[index * bones * 12 + 3]).toBe(21);
        family.dispose();
    });

    it("measures each wearer hair and all, as an avatar from a file is measured", async () => {
        const { bare, family } = await familyOf();
        for (const style of ["stagehand", "usher"] as const) {
            // The same character, set down by itself with no hair.
            const alone = await avatarOf(
                styleWearing(FIGURE_STYLES[style], null)
            );
            // Hair that reaches no higher than the head it is on.
            mockHairTop = 1.5;
            const flat = await family.wear({ id: "figure", style, look: 0 });
            expect(flat.scale).toBeCloseTo(1.8 / alone.tall, 6);
            // Its soles are as far above the bare figure's as it stands
            // lower than it.
            expect(flat.lift).toBeCloseTo(bare.low - alone.low, 6);
            // Under hair that stands up it is taller: made smaller, to
            // be the height avatars are (and then its own height).
            mockHairTop = 1.9;
            const high = await family.wear({
                id: "figure",
                style,
                look: DRAWN,
            });
            expect(high.scale / bodyOf(DRAWN).tall).toBeLessThan(flat.scale);
            expect(high.lift).toBeCloseTo(flat.lift, 6);
        }
        family.dispose();
    });

    it("makes each variation a person: a body its character comes in, and a height", async () => {
        const { family, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        mockHairTop = 1.5;
        const spec = { id: "figure", style: "stagehand" };
        const [drawn, same, other] = await Promise.all(
            [0, DRAWN, OTHER].map((look) => family.wear({ ...spec, look }))
        );
        // The same body is the same character, whatever its look.
        expect(same.character).toBe(drawn.character);
        expect(other.character).not.toBe(drawn.character);
        expect(other.look.shape.build).toEqual(
            variedFigure(STAGEHAND_STYLE, OTHER).shape.build
        );
        // Each stands as much taller or shorter as its number says.
        expect(drawn.scale).toBeGreaterThan(0);
        expect(same.scale / drawn.scale).toBeCloseTo(bodyOf(DRAWN).tall, 6);
        expect([drawn.tall, same.tall]).toEqual([1, bodyOf(DRAWN).tall]);
        expect(bodyOf(DRAWN).tall).not.toBe(1);
        // Whatever its body, it stands on its soles.
        expect(other.lift).toBeCloseTo(drawn.lift, 4);
        // In a cast, two bodies are two shapes, drawn by the same meshes.
        const page = family.newPage();
        [drawn, same, other].forEach((wearer) => page.add(wearer));
        expect(page.cast.characters).toBe(2);
        expect(page.cast.shapes).toBe(2);
        page.cast.update(0);
        // Face and ink, one body, and the hair.
        expect(page.cast.drawn.draws).toBe(4);
        family.dispose();
    });

    it("wears the one head of hair from its file: a bald character a style, one mesh for all", async () => {
        const { family, scene, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        const spec = { id: "figure", style: "stagehand" };
        const [first, again, varied, usher] = await Promise.all([
            family.wear({ ...spec, look: 0 }),
            family.wear({ ...spec, look: 0 }),
            family.wear({ ...spec, look: DRAWN }),
            family.wear({ id: "usher", style: "usher", look: 0 }),
        ]);
        expect(again).toBe(first);
        // No hair is grown: every variation of a style with one body is
        // the one bald character, each with its own look.
        expect(varied.character).toBe(first.character);
        expect(usher.character).not.toBe(first.character);
        for (const wearer of [first, varied, usher]) {
            expect(wearer.character.hair).toBeNull();
            expect(wearer.look.shape.hair).toBeUndefined();
            expect(wearer.hair).toBeTruthy();
        }
        expect(first.look.skin.tone).toBe(STAGEHAND_STYLE.skin.tone);
        expect(varied.look.skin.tone).not.toBe(first.look.skin.tone);
        expect(varied.seed).not.toBe(first.seed);
        // The one file there is, whatever the style.
        const asked = (hairFile as jest.Mock).mock.calls.map(([id]) => id);
        expect(new Set(asked)).toEqual(new Set(["sakurada"]));
        // In a cast: the hair is worn, one mesh for all of them, in each
        // wearer's own colour.
        const page = family.newPage();
        [first, varied, usher].forEach((wearer) => page.add(wearer));
        expect(page.cast.characters).toBe(2);
        page.cast.update(0);
        const worn = wornIn(scene);
        expect(worn.map((mesh) => mesh.name)).toEqual([
            "figure-cast-worn-hair:sakurada",
        ]);
        expect(worn[0].count).toBe(3);
        const material = worn[0].material as THREE.MeshLambertNodeMaterial;
        expect(material.vertexColors).toBe(true);
        expect(material.lightsNode).toBeTruthy();
        // Face and ink, one body, and the hair.
        expect(page.cast.drawn.draws).toBe(4);
        family.dispose();
    });

    it("dresses everyone in the bodysuit, drawn on the body: nothing is fetched or drawn for it", async () => {
        const { family, scene, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        const wearer = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 0,
        });
        expect(wearer.look.suit).toEqual(BODYSUIT);
        // The one file asked for is its hair's.
        expect((hairFile as jest.Mock).mock.calls).toEqual([["sakurada"]]);
        const page = family.newPage();
        const index = page.add(wearer);
        page.cast.update(0);
        // Its body is drawn whole, and all it wears is its hair.
        const names = scene
            .getObjectByName("lobby-figure-family")
            .children.map((child) => child.name);
        expect(names.filter((name) => /worn|body-/.test(name))).toEqual([
            "figure-cast-worn-hair:sakurada",
        ]);
        expect(names).toContain("figure-cast-body");
        // And its look's row has the suit, fitted to it.
        const rows = page.cast.tables.looks.image.data as Float32Array;
        const arm = LOOK_CELLS.findIndex((cell) => cell[0] === "suitArm");
        expect(rows[index * LOOK_CELLS.length * 4 + arm * 4]).toBeGreaterThan(
            0.1
        );
        family.dispose();
    });

    it("draws a page of them as one cast, and gives figures back", async () => {
        const { family, scene, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        const page = family.newPage();
        expect(page.cast.capacity).toBe(FIGURE_PAGE_CAPACITY);
        expect(scene.children).toContain(page.cast.object);
        const hand = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 0,
        });
        const other = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 4,
        });
        const usher = await family.wear({
            id: "usher",
            style: "usher",
            look: 0,
        });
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
        const { family, bones } = await familyOf();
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
        // Each also as it is drawn while someone arrives.
        expect(asked).toEqual([
            [
                "figure-cast-body",
                "figure-cast-body-arriving",
                "figure-cast-face",
                "figure-cast-face-arriving",
                "figure-cast-ink",
                "figure-cast-ink-arriving",
            ],
        ]);
        expect(page.cast.characters).toBe(0);
        const wearer = await family.wear({
            id: "figure",
            style: "stagehand",
            look: 0,
        });
        // Then what this one wears; held as a character meanwhile.
        const held = await page.ready(compile, wearer);
        expect(asked[1]).toEqual([
            "figure-cast-worn-hair:sakurada",
            "figure-cast-worn-hair:sakurada-arriving",
        ]);
        expect(page.cast.characters).toBe(1);
        expect(page.size).toBe(0);
        const index = page.add(wearer);
        held();
        // Given back once, however often it is called.
        held();
        expect(page.cast.characters).toBe(1);
        // The next who wears the same waits on nothing new: another
        // style's character has the same hair on.
        const other = await family.wear({
            id: "usher",
            style: "usher",
            look: 0,
        });
        (await page.ready(compile, wearer))();
        (await page.ready(compile, other))();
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
