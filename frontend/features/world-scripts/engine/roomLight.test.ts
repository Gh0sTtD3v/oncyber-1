jest.mock("./facade", () => ({
    worldScene: () => null,
    roomEnvironment: () => null,
    describeRoomEnvironment: () => "",
    roomPanorama: () => null,
    panoramaLight: async () => null,
    worldRenderer: async () => null,
}));
import { Group } from "three";
import { createRoomLight, ROOM_LIGHT_MOVE, shouldRetake } from "./roomLight";

const settle = () => new Promise((r) => setTimeout(r, 0));

test("the room is drawn once, and again only far away", () => {
    expect(shouldRetake(null, [0, 0, 0])).toBe(true);
    expect(shouldRetake([0, 0, 0], [ROOM_LIGHT_MOVE - 1, 0, 0])).toBe(false);
    expect(shouldRetake([0, 0, 0], [ROOM_LIGHT_MOVE + 1, 0, 0])).toBe(true);
});

test("a space's own 360 is the light, loaded once, nothing drawn", async () => {
    const renderer = jest.fn(async () => ({}));
    const fromPanorama = jest.fn(async (url: string) => ({ url }));
    const light = createRoomLight({
        hide: new Group(),
        sources: {
            panorama: () => "https://example.com/room-360.jpg",
            fromPanorama,
            renderer,
        },
    });
    const ready = jest.fn();
    light.onReady(ready);
    light.around([0, 1.5, 0]);
    await settle();
    light.around([50, 1.5, 0]);
    await settle();
    expect(fromPanorama).toHaveBeenCalledTimes(1);
    expect(renderer).not.toHaveBeenCalled();
    expect(light.environment).toBeTruthy();
    expect(light.source).toBe("360");
    expect(ready).toHaveBeenCalledTimes(1);
});

test("without a 360 the room is drawn instead; with no scene yet nothing breaks", async () => {
    const renderer = jest.fn(async () => ({}));
    const light = createRoomLight({
        hide: new Group(),
        sources: { panorama: () => null, renderer, scene: () => null },
    });
    light.around([0, 1.5, 0]);
    await settle();
    expect(renderer).toHaveBeenCalled();
    expect(light.environment).toBe(null);
    expect(light.source).toBe(null);
    light.dispose();
});

test("a 360 that fails to load falls back to drawing the room", async () => {
    const renderer = jest.fn(async () => null);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const light = createRoomLight({
        hide: new Group(),
        sources: {
            panorama: () => "https://example.com/gone.jpg",
            fromPanorama: async () => {
                throw new Error("404");
            },
            renderer,
        },
    });
    light.around([0, 1.5, 0]);
    await settle();
    await settle();
    expect(renderer).toHaveBeenCalled();
    warn.mockRestore();
});

test("the room's own environment comes first, and nothing is loaded or drawn", async () => {
    const renderer = jest.fn(async () => ({}));
    const fromPanorama = jest.fn(async () => ({}));
    const map = { isTexture: true };
    const light = createRoomLight({
        hide: new Group(),
        sources: {
            room: () => map,
            panorama: () => "https://example.com/room-360.jpg",
            fromPanorama,
            renderer,
        },
    });
    light.around([0, 1.5, 0]);
    await settle();
    expect(light.source).toBe("room");
    expect(light.environment).toBeTruthy();
    expect(fromPanorama).not.toHaveBeenCalled();
    expect(renderer).not.toHaveBeenCalled();
});
