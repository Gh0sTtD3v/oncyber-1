/** @jest-environment node */
const mockPublished = new Map<string, { owner: string }>();

jest.mock("../catalog", () => ({
    findGame: (id: string) => (id === "ace" ? { id } : null),
}));
jest.mock("../publish/publishedGamesServer", () => ({
    publishedGame: async (id: string) => mockPublished.get(id) ?? null,
}));

import { mayLiveEdit } from "./liveGames";

describe("which games an account may live-edit", () => {
    beforeEach(() => {
        mockPublished.clear();
        mockPublished.set("face-lab", { owner: "rayan" });
    });

    it("any catalogued game", async () => {
        expect(await mayLiveEdit("ace", "anyone")).toBe(true);
    });

    it("a mockPublished game, only for its owner", async () => {
        expect(await mayLiveEdit("face-lab", "rayan")).toBe(true);
        expect(await mayLiveEdit("face-lab", "someone-else")).toBe(false);
        expect(await mayLiveEdit("face-lab", "")).toBe(false);
    });

    it("no other game", async () => {
        expect(await mayLiveEdit("nothing-here", "rayan")).toBe(false);
    });
});
