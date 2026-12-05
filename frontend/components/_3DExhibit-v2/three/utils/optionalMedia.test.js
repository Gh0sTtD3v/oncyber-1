import { loadOptionalMedia } from "./optionalMedia.js";
import { ABORT_MSG } from "./abort.js";

describe("loadOptionalMedia", () => {
    let warn;

    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => warn.mockRestore());

    it("returns the first link that loads", async () => {
        const load = jest.fn(async (url) => `tex:${url}`);

        await expect(loadOptionalMedia(load, ["a", "b"])).resolves.toBe(
            "tex:a"
        );
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("falls back to the next link when one fails", async () => {
        const load = jest.fn(async (url) => {
            if (url === "dead") throw "not found";
            return `tex:${url}`;
        });

        await expect(loadOptionalMedia(load, ["dead", "preset"])).resolves.toBe(
            "tex:preset"
        );
    });

    it("resolves null instead of throwing when every link fails", async () => {
        const load = jest.fn(async () => {
            throw new TypeError("Failed to fetch");
        });

        await expect(
            loadOptionalMedia(load, ["dead", null, "dead", undefined])
        ).resolves.toBeNull();
        // Empty and repeated links are not asked for.
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("still throws when the world load was cancelled", async () => {
        const load = jest.fn(async () => {
            throw new Error(ABORT_MSG);
        });

        await expect(loadOptionalMedia(load, ["a", "b"])).rejects.toThrow(
            ABORT_MSG
        );
        expect(load).toHaveBeenCalledTimes(1);
    });
});
