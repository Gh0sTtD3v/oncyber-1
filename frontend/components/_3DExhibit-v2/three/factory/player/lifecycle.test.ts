/** @jest-environment jsdom */
jest.mock("@3events", () => ({ __esModule: true, default: {} }), { virtual: true });
const mockAvatars = { enabled: true, setAtlas: jest.fn() };
jest.mock("./instanceavatarvrm", () => ({
    __esModule: true,
    default: mockAvatars,
}));
jest.mock("./instance", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("./instanceusername", () => ({
    __esModule: true,
    default: jest.fn(() => ({ dispose: jest.fn() })),
}));
jest.mock("./instanceusername/generator", () => ({
    __esModule: true,
    default: { CANVAS_SIZE: 64 },
}));
jest.mock(
    "@3factory/atlas",
    () => ({
        __esModule: true,
        default: { get: () => ({ reset: jest.fn() }) },
    }),
    { virtual: true }
);
jest.mock(
    "@3scene",
    () => ({
        __esModule: true,
        default: { add: jest.fn(), remove: jest.fn() },
    }),
    { virtual: true }
);
jest.mock("@3camera", () => ({ __esModule: true, default: {} }), {
    virtual: true,
});
jest.mock("@3gltf", () => ({ __esModule: true, default: {} }), {
    virtual: true,
});
jest.mock("@3textures", () => ({ __esModule: true, default: {} }), {
    virtual: true,
});
jest.mock("@3emitter", () => ({ __esModule: true, default: {} }), {
    virtual: true,
});
jest.mock("./constants", () => ({ DEFAULT_PLAYER_AVATAR_PICTURE: "" }));

test("reusing the player factory resumes avatar rendering after every space exit", () => {
    const { Players } = require("./index");
    const players = new Players();
    for (let trip = 0; trip < 3; trip++) {
        players.initUsername();
        expect(mockAvatars.enabled).toBe(true);
        players.disposeAll();
        expect(mockAvatars.enabled).toBe(false);
    }
    players.initUsername();
    expect(mockAvatars.enabled).toBe(true);
});

test("scaling the visitor's avatar settles, so an upload never waits on it", async () => {
    const { Players } = require("./index");
    const players = new Players();
    const main = { scaleVRM: jest.fn(), updateSitPosition: jest.fn() };
    players.main = main;
    const settled = await Promise.race([
        players.scaleVRM(0.55).then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 50)),
    ]);
    expect(settled).toBe(true);
    expect(main.scaleVRM).toHaveBeenCalledWith(0.55);
    expect(main.updateSitPosition).toHaveBeenCalled();
    players.main = null;
    jest.spyOn(console, "error").mockImplementation(() => {});
    await expect(players.scaleVRM(0.55)).resolves.toBeUndefined();
});
