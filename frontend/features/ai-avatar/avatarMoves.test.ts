import {
    applyMove,
    approach,
    disposeWalkers,
    planMove,
    readMovePlan,
    walkableArtworks,
} from "./avatarMoves";

jest.mock("@components/_3DExhibit-v2/three/factory/artwork/guideGhost", () => ({
    defaultGuideFor: () => ({
        offset: { x: 1, y: 0, z: 1.5 },
        rotationY: 0,
    }),
}));
jest.mock(
    "@components/_3DExhibit-v2/three/factory/border/galleryFrame",
    () => ({ artworkTitle: (data: any) => data?.title ?? "" })
);
const mockRandom = jest.fn();
jest.mock("./navmesh/worldNavmesh", () => ({
    worldNavmesh: () =>
        Promise.resolve({ randomAround: (...a: any[]) => mockRandom(...a) }),
}));

const mockWalkers: any[] = [];
jest.mock("./AvatarWalker", () => ({
    AvatarWalker: jest.fn().mockImplementation((artwork: any) => {
        const walker = {
            artwork,
            position: { x: 10, y: 0, z: 0 },
            home: { position: { x: 10, y: 0, z: 0 }, yaw: 0 },
            walkTo: jest.fn(() => Promise.resolve(true)),
            goHome: jest.fn(() => Promise.resolve(true)),
            stop: jest.fn(),
            dispose: jest.fn(),
        };
        mockWalkers.push(walker);
        return walker;
    }),
}));

const avatar = () => ({ isAvatarModel: true, userData: { id: "pup" } } as any);

afterEach(() => {
    disposeWalkers();
    mockWalkers.length = 0;
});

it("stops short of a visitor, facing them", () => {
    const { spot, face } = approach(
        { x: 10, y: 0, z: 0 },
        { x: 0, y: 0, z: 0 },
        2
    );
    expect(spot).toEqual({ x: 2, y: 0, z: 0 });
    // Facing -X (toward the visitor).
    expect(face).toBeCloseTo(-Math.PI / 2);
    // Already close: stays where it is.
    expect(
        approach({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 2).spot
    ).toEqual({ x: 0, y: 0, z: 0 });
});

it("walks to the visitor near it, or says nobody is", async () => {
    const res: any = await planMove(
        avatar(),
        { to: "visitor" },
        { visitor: { x: 0, y: 0, z: 0 }, artworks: [] }
    );
    expect(res.plan.type).toBe("walk");
    expect(res.plan.x).toBeGreaterThan(0);
    expect(res.plan.x).toBeLessThan(10);
    expect(
        await planMove(
            avatar(),
            { to: "visitor" },
            { visitor: null, artworks: [] }
        )
    ).toEqual({ error: "Nobody is near you" });
});

it("lists artworks by title, without avatars or repeats", () => {
    const list = walkableArtworks([
        { userData: { title: "Sunflowers" } },
        { userData: { title: "sunflowers" } },
        { userData: { title: "" } },
        { isAvatarModel: true, userData: { title: "Pip" } },
        null,
    ]);
    expect(list.map((a) => a.title)).toEqual(["Sunflowers"]);
});

it("walks to an artwork's guide spot by title", async () => {
    const painting = {
        userData: { title: "Sunflowers" },
        updateWorldMatrix: jest.fn(),
        getWorldDirection: (v: any) => v.set(0, 0, 1),
        getWorldPosition: (v: any) => v.set(5, 2, 5),
    };
    const res: any = await planMove(
        avatar(),
        { to: "artwork", artwork: "sunflowers" },
        { visitor: null, artworks: [painting] }
    );
    expect(res.plan).toMatchObject({ type: "walk", x: 6, z: 6.5 });
    expect(
        await planMove(
            avatar(),
            { to: "artwork", artwork: "Mona" },
            { visitor: null, artworks: [painting] }
        )
    ).toEqual({ error: "No artwork with that title" });
});

it("wanders to a walkable spot near its own", async () => {
    mockRandom.mockReturnValueOnce({ x: 12, y: 0, z: 3 });
    const res: any = await planMove(
        avatar(),
        { to: "wander" },
        { visitor: null, artworks: [] }
    );
    expect(res.plan).toEqual({ type: "walk", x: 12, y: 0, z: 3, face: null });
    expect(mockRandom.mock.calls[0][0]).toEqual({ x: 10, y: 0, z: 0 });
});

it("goes home, stops, and refuses the unknown", async () => {
    const ctx = { visitor: null, artworks: [] };
    expect(await planMove(avatar(), { to: "home" }, ctx)).toEqual({
        plan: { type: "home" },
    });
    expect(await planMove(avatar(), { to: "fly" }, ctx)).toEqual({
        error: "Not a place to walk to",
    });
});

it("walks this visitor's copy with one walker per character", async () => {
    const pup = avatar();
    await applyMove(pup, { type: "walk", x: 1, y: 0, z: 2, face: 0.5 });
    await applyMove(pup, { type: "home" });
    applyMove(pup, { type: "stop" });
    expect(mockWalkers).toHaveLength(1);
    const walker = mockWalkers[0];
    expect(walker.walkTo).toHaveBeenCalledWith({ x: 1, y: 0, z: 2 }, 0.5);
    expect(walker.goHome).toHaveBeenCalled();
    expect(walker.stop).toHaveBeenCalled();
    disposeWalkers();
    expect(walker.dispose).toHaveBeenCalled();
});

it("reads plans from the room only when they make sense", () => {
    expect(readMovePlan({ type: "walk", x: 1, y: 2, z: 3, face: "x" })).toEqual(
        { type: "walk", x: 1, y: 2, z: 3, face: null }
    );
    expect(readMovePlan({ type: "walk", x: 1, y: NaN, z: 3 })).toBeNull();
    expect(readMovePlan({ type: "walk", x: 1e9, y: 0, z: 0 })).toBeNull();
    expect(readMovePlan({ type: "home", x: 1 })).toEqual({ type: "home" });
    expect(readMovePlan("walk")).toBeNull();
});
