/** @jest-environment node */
let mockDevAllowed = true;

jest.mock("./gamesPreview", () => ({ gamesPreviewEnabled: () => true }));
jest.mock("./catalog", () => ({ findGame: () => null }));
jest.mock("./publish/gameRelease", () => ({
    ...jest.requireActual("./publish/gameRelease"),
    devFramesAllowed: () => mockDevAllowed,
}));
jest.mock("./publish/publishedGamesServer", () => ({
    loadRegisteredGame: async (id: string) =>
        id === "face-lab"
            ? {
                  game: { id, name: "Face Lab" },
                  frame: {
                      src: "/api/games/releases/face-lab/r/",
                      release: "r",
                  },
              }
            : null,
}));
jest.mock("@utils/siteUrl", () => ({ searchUrl: (path: string) => path }));

import { loadGameRoute } from "./gameRouteServer";

describe("a game published from outside the repository", () => {
    beforeEach(() => {
        mockDevAllowed = true;
    });

    it("loads its release", async () => {
        const page = await loadGameRoute("face-lab");
        expect(page?.frame.src).toBe("/api/games/releases/face-lab/r/");
    });

    it("frames its development server when the visit asks and the site allows", async () => {
        const page = await loadGameRoute("face-lab", { dev: "14760" });
        expect(page?.frame.src).toBe("http://127.0.0.1:14760/");
        expect(page?.frame.source).toBe("dev");
    });

    it("keeps its release where dev frames are off", async () => {
        mockDevAllowed = false;
        const page = await loadGameRoute("face-lab", { dev: "14760" });
        expect(page?.frame.src).toBe("/api/games/releases/face-lab/r/");
    });

    it("has no page when nothing is registered", async () => {
        expect(
            await loadGameRoute("nothing-here", { dev: "14760" })
        ).toBeNull();
    });
});
