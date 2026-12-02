/** @jest-environment jsdom */
import * as THREE from "three/webgpu";
import {
    LobbyAvatarCrowd,
    crowdClipFrames,
    crowdRevealFront,
} from "./avatarCrowd";
import {
    createAvatar,
    type LobbyAvatar,
    type LobbyBakedClip,
} from "./avatarAdapter";
import { createFigureFamily } from "./figureFamily";

jest.mock("./avatarAdapter", () => ({
    createAvatar: jest.fn(),
    avatarBytes: jest.fn(async () => new ArrayBuffer(8)),
    FIGURE_FAMILY_URL: "/avatars/procedural/@figures",
    LOBBY_EMOTES: [{ name: "WAVING" }],
}));
jest.mock("./figureFamily", () => ({
    FIGURE_PAGE_CAPACITY: 2,
    createFigureFamily: jest.fn(),
}));

const FAMILY = "/avatars/procedural/@figures";
const FIGURE = "/avatars/procedural/figure";
const renderer = {
    coordinateSystem: THREE.WebGPUCoordinateSystem,
    backend: {
        isWebGPUBackend: true,
        device: { limits: { maxTextureDimension2D: 4096 } },
    },
};

function makeClip(name: string): LobbyBakedClip {
    return {
        name,
        duration: 1,
        frameCount: 31,
        fps: 30,
        timeScale: 1,
        loop: true,
        parts: [new Float32Array(31 * 2 * 16)],
    };
}
function makeSource(url: string) {
    const root = new THREE.Group();
    root.scale.setScalar(0.5);
    return {
        root,
        height: 1.8,
        sourceUrl: url,
        motionClips: { IDLE: { duration: 1 } },
        update: jest.fn(),
        playEmote: jest.fn(),
        dispose: jest.fn(),
        figure: url === FAMILY ? {} : undefined,
        bakeParts: [
            {
                geometry: new THREE.BoxGeometry(1, 2, 1),
                material: new THREE.MeshLambertNodeMaterial(),
                boneCount: 2,
                isPfp: false,
            },
        ],
        bakeClip: jest.fn(async (name: string) => makeClip(name)),
    } as unknown as LobbyAvatar & { dispose: jest.Mock };
}

/** What the crowd told a page's cast of one figure, as it was then. */
interface Told {
    index: number;
    shown?: boolean;
    matrix?: number[];
    rows?: number[];
    weights?: number[];
    reveal?: [number, number] | null;
}
function makeFamily() {
    const told: Told[] = [];
    const pages: any[] = [];
    let frames = 0;
    const family = {
        told,
        pages,
        bytes: 0,
        addClip: jest.fn((clip: LobbyBakedClip) => {
            const first = frames;
            frames += clip.frameCount;
            return first;
        }),
        wear: jest.fn(async (spec: { style: string; look: number }) => ({
            spec,
            scale: 1.1,
            lift: 0.25,
            // The fourth variation stands a little taller than the rest.
            tall: spec.look === 4 ? 1.02 : 1,
        })),
        newPage: jest.fn(() => {
            const held = new Set<number>();
            const page: any = {
                cast: {
                    object: new THREE.Group(),
                    drawn: { figures: 0, draws: 7, triangles: 0 },
                    levels: [
                        { level: 0, figures: 1 },
                        { level: 6, figures: 3 },
                    ],
                    set: jest.fn((index: number, own: any) =>
                        told.push({
                            index,
                            shown: own.shown,
                            matrix: own.matrix && [...own.matrix.elements],
                            rows: own.pose && [...own.pose.rows],
                            weights: own.pose && [...own.pose.weights],
                            reveal: own.reveal,
                        })
                    ),
                    update: jest.fn(function (this: any) {
                        this.drawn.figures = held.size;
                    }),
                },
                add: jest.fn(() => {
                    let index = 0;
                    while (held.has(index)) index++;
                    held.add(index);
                    return index;
                }),
                remove: jest.fn((index: number) => held.delete(index)),
                get size() {
                    return held.size;
                },
                dispose: jest.fn(),
                /** Gives back what `ready` held. */
                release: jest.fn(),
                ready: jest.fn(async (compile: any, wearer?: unknown) => {
                    // As a cast sets the stage: its object, to compile.
                    await compile((run: any) => run(page.cast.object));
                    return wearer ? page.release : () => undefined;
                }),
            };
            pages.push(page);
            return page;
        }),
        dispose: jest.fn(),
    };
    return family;
}

let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let crowd: LobbyAvatarCrowd;
let family: ReturnType<typeof makeFamily>;
let sources: ReturnType<typeof makeSource>[];
const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};

beforeEach(() => {
    sources = [];
    family = makeFamily();
    (createAvatar as jest.Mock)
        .mockReset()
        .mockImplementation(async (url: string) => {
            const source = makeSource(url);
            sources.push(source);
            return source;
        });
    (createFigureFamily as jest.Mock)
        .mockReset()
        .mockImplementation(async () => family);
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        () => ({ fillRect: jest.fn(), drawImage: jest.fn() } as any)
    );
    window.history.replaceState(null, "", "/");
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    camera.updateProjectionMatrix();
    camera.position.set(0, 2, 10);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld(true);
    crowd = new LobbyAvatarCrowd(scene, renderer as any);
});
afterEach(async () => {
    crowd.dispose();
    await settle();
    jest.restoreAllMocks();
});

test("every figure avatar, whatever it describes, is drawn from the one family", async () => {
    const first = await crowd.create(FIGURE);
    const second = await crowd.create(`${FIGURE}?look=4`, {
        scale: 2,
    });
    // One bare figure read and baked, for both.
    expect(createAvatar).toHaveBeenCalledTimes(1);
    expect(createAvatar).toHaveBeenCalledWith(FAMILY);
    expect(createFigureFamily).toHaveBeenCalledTimes(1);
    // As it draws them unless a visit asks otherwise.
    expect((createFigureFamily as jest.Mock).mock.calls[0][3]).toEqual({
        looksOnce: false,
    });
    expect(sources[0].bakeClip).toHaveBeenCalledTimes(1);
    expect(family.addClip).toHaveBeenCalledTimes(1);
    expect(family.wear.mock.calls.map(([spec]) => spec)).toEqual([
        { id: "figure", style: "stagehand", look: 0 },
        { id: "figure", style: "stagehand", look: 4 },
    ]);
    // Each is itself to whoever holds it: its own address and size.
    expect(first.sourceUrl).toBe(FIGURE);
    expect(second.sourceUrl).toBe(`${FIGURE}?look=4`);
    expect(first.root.scale.x).toBeCloseTo(1.1);
    expect(second.root.scale.x).toBeCloseTo(2.2);
    // As tall as it stands: twice the size, and its own height with it.
    expect(first.height).toBeCloseTo(1.8);
    expect(second.height).toBeCloseTo(3.6 * 1.02);
    // Nothing of the crowd's own is drawn for them.
    expect(
        scene.children.filter((child) => (child as THREE.Mesh).isMesh)
    ).toHaveLength(0);
    crowd.flush(camera, 720);
    expect(crowd.stats).toMatchObject({
        instances: 2,
        visible: 2,
        models: 1,
        batches: 7,
        far: 3,
    });
    const [page] = family.pages;
    expect(page.cast.update).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ camera, height: 720 })
    );
});

test("a figure is told where it stands, which frames it is between and how far it has arrived", async () => {
    const visitor = await crowd.create(FIGURE);
    visitor.root.position.set(3, 0, -2);
    visitor.update(0.1);
    crowd.flush(camera, 720);
    const told = family.told.at(-1);
    expect(told.index).toBe(0);
    expect(told.shown).toBe(true);
    // Its root's place, with the figure lifted onto its soles: a quarter
    // of its own measure, at the size it is drawn.
    const stands = new THREE.Matrix4().fromArray(told.matrix);
    const at = new THREE.Vector3().setFromMatrixPosition(stands);
    expect(at.x).toBeCloseTo(3);
    expect(at.y).toBeCloseTo(0.25 * 1.1);
    expect(at.z).toBeCloseTo(-2);
    // The two frames of the clip it is in, by how far it is between
    // them; nothing of a clip it has left.
    const clip = { ...makeClip("IDLE"), offset: 0 };
    const [from, to, mix] = crowdClipFrames(clip, 0.5 + 0.1);
    expect(told.rows.slice(2)).toEqual([from, to]);
    expect(told.weights[0]).toBe(0);
    expect(told.weights[1]).toBe(0);
    expect(told.weights[2]).toBeCloseTo(1 - mix);
    expect(told.weights[3]).toBeCloseTo(mix);
    expect(told.reveal).toBeNull();
    // Arriving: the front that rises from its feet, as the crowd's own.
    visitor.setReveal(0.5);
    crowd.flush(camera, 720);
    expect(family.told.at(-1).reveal).toEqual(crowdRevealFront(0.5, 0, 1.8));
    // Not yet arrived at all: not drawn, and told nothing else.
    visitor.setReveal(0);
    crowd.flush(camera, 720);
    expect(family.told.at(-1)).toEqual({ index: 0, shown: false });
});

test("a figure between two clips is between four frames", async () => {
    const visitor = await crowd.create(FIGURE);
    await visitor.playEmote("WAVING");
    visitor.update(0.06);
    crowd.flush(camera, 720);
    const told = family.told.at(-1);
    // A third of the way from the clip it was in to the one it is in.
    const wave = { ...makeClip("WAVING"), offset: 31 };
    const idle = { ...makeClip("IDLE"), offset: 0 };
    const [w0, w1, wave01] = crowdClipFrames(wave, 0.06);
    const [i0, i1, idle01] = crowdClipFrames(idle, 0.5 + 0.06);
    expect(told.rows).toEqual([i0, i1, w0, w1]);
    const fade = 0.06 / 0.18;
    expect(told.weights[0]).toBeCloseTo((1 - fade) * (1 - idle01));
    expect(told.weights[1]).toBeCloseTo((1 - fade) * idle01);
    expect(told.weights[2]).toBeCloseTo(fade * (1 - wave01));
    expect(told.weights[3]).toBeCloseTo(fade * wave01);
    expect(told.weights.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
});

test("a page of the family is a cast; a full one is followed by another, and an empty one goes", async () => {
    const visitors = await Promise.all([
        crowd.create(FIGURE),
        crowd.create(`${FIGURE}?look=2`),
        crowd.create(`${FIGURE}?look=3`),
    ]);
    // Two to a page here.
    expect(family.newPage).toHaveBeenCalledTimes(2);
    expect(family.pages.map((page) => page.size)).toEqual([2, 1]);
    visitors[2].dispose();
    expect(family.pages[1].remove).toHaveBeenCalledWith(0);
    expect(family.pages[1].dispose).toHaveBeenCalled();
    expect(family.dispose).not.toHaveBeenCalled();
    visitors[0].dispose();
    visitors[1].dispose();
    await settle();
    // No one left: the family goes with its bare figure.
    expect(family.dispose).toHaveBeenCalled();
    expect(sources[0].dispose).toHaveBeenCalled();
});

test("a visit can ask for another leave than a pixel", async () => {
    window.history.replaceState(null, "", "/?detail=0.25");
    const fine = new LobbyAvatarCrowd(scene, renderer as any);
    await fine.create(FIGURE);
    fine.flush(camera, 720);
    expect(family.pages[0].cast.update).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ pixels: 0.25 })
    );
    fine.dispose();
});

test("figure avatars are as fine as the picture shows them, not as it is drawn", async () => {
    await crowd.create(FIGURE);
    // A picture drawn at twice the size it is shown at.
    crowd.flush(camera, 1440, 720);
    expect(family.pages[0].cast.update).toHaveBeenLastCalledWith(
        expect.any(Number),
        expect.objectContaining({ camera, height: 720 })
    );
    // Told one height, that is both.
    crowd.flush(camera, 900);
    expect(family.pages[0].cast.update).toHaveBeenLastCalledWith(
        expect.any(Number),
        expect.objectContaining({ height: 900 })
    );
});

test("asked to, figure avatars are each a crowd of their own, as avatars from files are", async () => {
    window.history.replaceState(null, "", "/?figures=apart");
    const apart = new LobbyAvatarCrowd(scene, renderer as any);
    await apart.create(FIGURE);
    await apart.create(`${FIGURE}?look=4`);
    expect(createFigureFamily).not.toHaveBeenCalled();
    expect((createAvatar as jest.Mock).mock.calls.map(([url]) => url)).toEqual([
        FIGURE,
        `${FIGURE}?look=4`,
    ]);
    apart.dispose();
});

test("where the family cannot be made, figure avatars are drawn as avatars from files are", async () => {
    (createFigureFamily as jest.Mock).mockRejectedValue(new Error("no"));
    const visitor = await crowd.create(FIGURE);
    expect(visitor.sourceUrl).toBe(FIGURE);
    expect((createAvatar as jest.Mock).mock.calls.map(([url]) => url)).toEqual([
        FAMILY,
        FIGURE,
    ]);
    // The bare figure made for it is not kept.
    expect(sources[0].dispose).toHaveBeenCalled();
    // And it is not tried again for the next.
    await crowd.create(`${FIGURE}?look=2`);
    expect(createFigureFamily).toHaveBeenCalledTimes(1);
    expect(createAvatar).toHaveBeenCalledTimes(3);
});

test("one figure avatar that cannot be made does not undo the family", async () => {
    const first = await crowd.create(FIGURE);
    family.wear.mockRejectedValueOnce(new Error("no such figure"));
    // Drawn as an avatar from a file would be, then.
    const odd = await crowd.create(`${FIGURE}?look=9`);
    expect(odd.sourceUrl).toBe(`${FIGURE}?look=9`);
    expect((createAvatar as jest.Mock).mock.calls.map(([url]) => url)).toEqual([
        FAMILY,
        `${FIGURE}?look=9`,
    ]);
    const next = await crowd.create(`${FIGURE}?look=2`);
    expect(next.sourceUrl).toBe(`${FIGURE}?look=2`);
    expect(createFigureFamily).toHaveBeenCalledTimes(1);
    expect(family.pages).toHaveLength(1);
    expect(family.pages[0].size).toBe(2);
    first.dispose();
});

describe("what a figure avatar is drawn with", () => {
    const compiling = () => {
        const compileAsync = jest.fn(async () => undefined);
        return {
            compileAsync,
            crowd: new LobbyAvatarCrowd(scene, {
                ...renderer,
                compileAsync,
            } as any),
        };
    };

    test("is compiled in the background before the avatar is added", async () => {
        const ahead = compiling();
        // The view it will be drawn for is known from the first frame.
        ahead.crowd.flush(camera, 720);
        const visitor = await ahead.crowd.create(`${FIGURE}?look=4`);
        const [page] = family.pages;
        // What every figure is drawn with, as soon as there is a family;
        // then what this one wears, before it joins its page.
        expect(page.ready).toHaveBeenCalledTimes(2);
        expect(page.ready.mock.calls[0][1]).toBeUndefined();
        expect(page.ready.mock.calls[1][1]).toMatchObject({
            spec: expect.objectContaining({ look: 4 }),
        });
        // As the scene draws it: its lights, its view.
        expect(ahead.compileAsync).toHaveBeenCalledTimes(2);
        expect(ahead.compileAsync).toHaveBeenCalledWith(
            page.cast.object,
            camera,
            scene
        );
        expect(page.ready.mock.invocationCallOrder[1]).toBeLessThan(
            page.add.mock.invocationCallOrder[0]
        );
        // What was held meanwhile is given back once it is in.
        expect(page.release).toHaveBeenCalledTimes(1);
        expect(page.add.mock.invocationCallOrder[0]).toBeLessThan(
            page.release.mock.invocationCallOrder[0]
        );
        expect(family.newPage).toHaveBeenCalledTimes(1);
        visitor.dispose();
        ahead.crowd.dispose();
    });

    test("holds no one up where it cannot be: no view yet, or a card that fails", async () => {
        const ahead = compiling();
        // No frame has been drawn: there is no view to compile for.
        const early = await ahead.crowd.create(FIGURE);
        expect(ahead.compileAsync).not.toHaveBeenCalled();
        expect(family.pages[0].size).toBe(1);
        ahead.crowd.flush(camera, 720);
        family.pages[0].ready.mockRejectedValueOnce(new Error("lost"));
        const next = await ahead.crowd.create(`${FIGURE}?look=2`);
        expect(family.pages[0].size).toBe(2);
        early.dispose();
        next.dispose();
        ahead.crowd.dispose();
    });

    test("gives back what it held for an avatar that is no longer wanted", async () => {
        const ahead = compiling();
        ahead.crowd.flush(camera, 720);
        const first = await ahead.crowd.create(FIGURE);
        const [page] = family.pages;
        page.release.mockClear();
        const gone = new AbortController();
        let finish: () => void = () => undefined;
        ahead.compileAsync.mockImplementationOnce(
            () =>
                new Promise<undefined>(
                    (done) => (finish = () => done(undefined))
                )
        );
        const wanted = ahead.crowd.create(`${FIGURE}?look=3`, {
            signal: gone.signal,
        });
        await settle();
        gone.abort();
        finish();
        await expect(wanted).rejects.toThrow();
        expect(page.release).toHaveBeenCalledTimes(1);
        expect(page.size).toBe(1);
        first.dispose();
        ahead.crowd.dispose();
    });

    test("is left to its first picture when a visit asks for that", async () => {
        window.history.replaceState(null, "", "/?shaders=late");
        const late = compiling();
        late.crowd.flush(camera, 720);
        const visitor = await late.crowd.create(FIGURE);
        expect(late.compileAsync).not.toHaveBeenCalled();
        expect(family.pages[0].ready).not.toHaveBeenCalled();
        expect(family.pages[0].size).toBe(1);
        visitor.dispose();
        late.crowd.dispose();
    });
});
