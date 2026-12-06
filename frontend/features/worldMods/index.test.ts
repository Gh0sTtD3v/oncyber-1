/** @jest-environment node */
import { applyWorldMod, applyWorldRoom, hasWorldMod } from "./index";
import { worldModsEnabled, worldRoomFile } from "./roomFiles";
import { STARRY_NIGHT_STROKES } from "./worlds/thestarrynight_skydome/strokeFile";

beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("hasWorldMod", () => {
    test("knows the Starry Night dome, whatever the case", () => {
        expect(hasWorldMod("thestarrynight_skydome")).toBe(true);
        expect(hasWorldMod("TheStarryNight_Skydome")).toBe(true);
        expect(hasWorldMod("KongTopia_Final")).toBe(true);
        expect(hasWorldMod("another-space")).toBe(false);
        expect(hasWorldMod(undefined)).toBe(false);
    });
});

describe("applyWorldMod", () => {
    const context = { background: null, mobile: true };

    test("runs the world's own hook with its slug in lower case", async () => {
        const onBackground = jest.fn();
        await applyWorldMod("My_World", context, {
            my_world: async () => ({ default: { onBackground } }),
        });
        expect(onBackground).toHaveBeenCalledWith({
            ...context,
            slug: "my_world",
        });
    });

    test("does nothing for worlds without a mod", async () => {
        const load = jest.fn();
        await applyWorldMod("elsewhere", context, { my_world: load });
        await applyWorldMod(undefined, context, { my_world: load });
        expect(load).not.toHaveBeenCalled();
    });

    test("never rejects when a mod fails to load or run", async () => {
        await expect(
            applyWorldMod("a", context, {
                a: () => Promise.reject(new Error("chunk failed")),
            })
        ).resolves.toBeUndefined();
        await expect(
            applyWorldMod("b", context, {
                b: async () => ({
                    default: {
                        onBackground: () => {
                            throw new Error("boom");
                        },
                    },
                }),
            })
        ).resolves.toBeUndefined();
        expect(console.warn).toHaveBeenCalledTimes(2);
    });

    test("the Starry Night stroke file is served from its world's folder", () => {
        expect(STARRY_NIGHT_STROKES.url).toMatch(
            /^\/world-mods\/thestarrynight_skydome\/starry-night-sky\.[0-9a-f]{12}\.bin$/
        );
    });
});

describe("applyWorldRoom", () => {
    const context = {
        background: null,
        mobile: false,
        space: {} as any,
        model: {} as any,
        colliders: [],
        animations: [],
        mixer: null,
        roomParameters: {},
        modelSource: { source: "mod" },
    };

    test("runs the world's room hook and hands back its undo", async () => {
        const undo = jest.fn();
        const onRoom = jest.fn(async () => undo);
        const applied = await applyWorldRoom("My_World", context, {
            my_world: async () => ({ default: { onRoom } }),
        });
        expect(onRoom).toHaveBeenCalledWith({ ...context, slug: "my_world" });
        expect(undo).not.toHaveBeenCalled();
        applied?.();
        expect(undo).toHaveBeenCalledTimes(1);
    });

    test("resolves to null when there is nothing to undo", async () => {
        const load = jest.fn();
        expect(
            await applyWorldRoom("elsewhere", context, { my_world: load })
        ).toBeNull();
        expect(load).not.toHaveBeenCalled();
        expect(
            await applyWorldRoom("sky_only", context, {
                sky_only: async () => ({ default: { onBackground() {} } }),
            })
        ).toBeNull();
        expect(
            await applyWorldRoom("no_undo", context, {
                no_undo: async () => ({ default: { onRoom() {} } }),
            })
        ).toBeNull();
    });

    test("never rejects, and a failing undo only logs", async () => {
        expect(
            await applyWorldRoom("a", context, {
                a: async () => ({
                    default: {
                        onRoom: () => {
                            throw new Error("boom");
                        },
                    },
                }),
            })
        ).toBeNull();
        const applied = await applyWorldRoom("b", context, {
            b: async () => ({
                default: {
                    onRoom: () => () => {
                        throw new Error("undo failed");
                    },
                },
            }),
        });
        expect(() => applied?.()).not.toThrow();
        expect(console.warn).toHaveBeenCalledTimes(2);
    });
});

describe("room files", () => {
    test("?worldmod=0 switches world mods off", () => {
        expect(worldModsEnabled("")).toBe(true);
        expect(worldModsEnabled("?worldmod=1&renderer=webgl")).toBe(true);
        expect(worldModsEnabled("?renderer=webgl&worldmod=0")).toBe(false);
    });

    test("finds a world's rebuilt room by slug, whatever the case", () => {
        const file = worldRoomFile("KongTopia_Final");
        expect(file?.url).toMatch(
            /^\/world-mods\/kongtopia_final\/room\.[0-9a-f]{12}\.glb$/
        );
        expect(file?.replaces).toMatch(/^ipfs:\w{40,}$/);
        expect(worldRoomFile("elsewhere")).toBeNull();
        expect(worldRoomFile(undefined)).toBeNull();
    });

    test("the rebuilt file named in code is the one in public/", () => {
        const { statSync } = require("fs");
        const { join } = require("path");
        const file = worldRoomFile("kongtopia_final");
        const onDisk = statSync(join(__dirname, "../../public", file!.url));
        expect(onDisk.size).toBe(file!.bytes);
    });
});
