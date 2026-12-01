/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import * as THREE from "three/webgpu";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    FIGURE_STYLES,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    styleFigure,
    styleWearing,
    type FigureStyle,
} from "@features/procedural-avatar/figure";
import type { LobbyAvatar, LobbyBakedClip } from "./avatarAdapter";
import { FIGURE_PAGE_CAPACITY, createFigureFamily } from "./figureFamily";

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
        });
        const index = page.add(wearer);
        page.cast.set(index, { pose: 4 });
        page.cast.update(0);
        const posed = page.cast.posed.image.data as Float32Array;
        // The second clip's second frame: moved along by 21.
        expect(posed[index * bones * 12 + 3]).toBe(21);
        family.dispose();
    });

    it("measures each character as an avatar from a file is measured", async () => {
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

    it("makes one character for every variation of a style, each with its own look", async () => {
        const { family } = await familyOf();
        const spec = {
            id: "figure",
            style: "stagehand",
            hair: "sakurada",
            outfit: null,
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

    it("draws a page of them as one cast, and gives figures back", async () => {
        const { family, scene, bones } = await familyOf();
        family.addClip(clipOf(bones, 2, 0));
        const page = family.newPage();
        expect(page.cast.capacity).toBe(FIGURE_PAGE_CAPACITY);
        expect(scene.children).toContain(page.cast.object);
        const spec = { id: "figure", hair: "sakurada", outfit: null };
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
});
