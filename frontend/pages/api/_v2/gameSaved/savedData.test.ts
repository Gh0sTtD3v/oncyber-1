/** @jest-environment node */
// The catalog lists no game today; these tests keep the games it once
// held as their examples (features/games/testing/catalog.fixture.ts).
jest.mock("@features/games/catalog.generated", () =>
    jest.requireActual("@features/games/testing/catalog.fixture")
);
jest.mock("@features/games/saved/savedData.declared.json", () =>
    jest.requireActual(
        "@features/games/testing/savedData.declared.fixture.json"
    )
);
// The procedures against an in-memory Firestore: what they keep where games
// are on, and that they touch nothing where games are hidden.
const mockDocs = new Map<string, Record<string, any>>();
const mockRuns = jest.fn();
jest.mock("@utils/firebaseAdmin", () => ({
    db: {
        collection: (name: string) => ({
            doc: (id: string) => ({
                path: `${name}/${id}`,
                // A published game's record is read outside the transaction.
                get: async () => ({
                    exists: mockDocs.has(`${name}/${id}`),
                    data: () => mockDocs.get(`${name}/${id}`),
                }),
            }),
        }),
        runTransaction: async (run: (tx: any) => Promise<unknown>) => {
            mockRuns();
            return run({
                get: async (ref: { path: string }) => ({
                    exists: mockDocs.has(ref.path),
                    data: () => mockDocs.get(ref.path),
                }),
                set: (ref: { path: string }, data: Record<string, any>) =>
                    void mockDocs.set(ref.path, data),
                delete: (ref: { path: string }) =>
                    void mockDocs.delete(ref.path),
            });
        },
    },
}));

import GameSavedService from "./index";
import declared from "@features/games/saved/savedData.declared.json";
import { forgetPublishedGames } from "@features/games/publish/publishedGamesServer";

const env = process.env as Record<string, string | undefined>;
const previous = env.GAMES_PREVIEW;
beforeEach(() => {
    mockDocs.clear();
    mockRuns.mockClear();
    forgetPublishedGames();
    env.GAMES_PREVIEW = "1";
});
afterAll(() => {
    if (previous === undefined) delete env.GAMES_PREVIEW;
    else env.GAMES_PREVIEW = previous;
});

const call = (name: string, userId: string | undefined, input: unknown) =>
    (GameSavedService as any)[name].call({ userId }, input);
// A key a catalogued game really declares for each visitor.
const [game, keys] = Object.entries(declared as Record<string, any>).find(
    ([, keys]) =>
        Object.values(keys).some((key: any) => key.scope === "visitor")
);
const [key, declaration] = Object.entries(keys as Record<string, any>).find(
    ([, key]) => key.scope === "visitor"
);
const write = {
    game,
    key,
    op: "set",
    stateVersion: declaration.stateVersion,
    value: { a: 1 },
};

test("where games are on, a visitor's value is kept and read back", async () => {
    expect(await call("savedWrite", "user-a", write)).toMatchObject({
        ok: true,
    });
    expect(await call("savedRead", "user-a", { game, key })).toMatchObject({
        ok: true,
        entry: { value: { a: 1 } },
    });
    expect(mockDocs.size).toBeGreaterThan(0);
});

test("where games are hidden, nothing is read or written", async () => {
    delete env.GAMES_PREVIEW;
    expect(await call("savedWrite", "user-a", write)).toEqual({
        ok: false,
        reason: "undeclared",
    });
    expect(await call("savedRead", "user-a", { game, key })).toEqual({
        ok: false,
        reason: "undeclared",
    });
    // Not even a transaction: the store is never asked.
    expect(mockRuns).not.toHaveBeenCalled();
    expect(mockDocs.size).toBe(0);
});

test("what was saved while games were on does not answer once they are hidden", async () => {
    await call("savedWrite", "user-a", write);
    delete env.GAMES_PREVIEW;
    expect(await call("savedRead", "user-a", { game, key })).toEqual({
        ok: false,
        reason: "undeclared",
    });
});

// A game published from outside the repository: its record holds the keys
// its release declared (docs/games/saved-data.md, "Published games").
describe("a published game", () => {
    const best = { scope: "visitor", stateVersion: 1, maxBytes: 64 };
    const publish = (more: Record<string, any> = {}) =>
        mockDocs.set("publishedGames/moon-yard", {
            id: "moon-yard",
            owner: "user-a",
            status: "unlisted",
            entry: {},
            current: "1".repeat(16),
            releases: [{ release: "1".repeat(16), backend: "local" }],
            saved: { best },
            ...more,
        });
    const set = (key: string, value: unknown, more = {}) => ({
        game: "moon-yard",
        key,
        op: "set",
        stateVersion: 1,
        value,
        ...more,
    });
    const read = (userId: string | undefined, key = "best") =>
        call("savedRead", userId, { game: "moon-yard", key });

    test("each visitor's own value is kept on their account", async () => {
        publish();
        expect(
            await call("savedWrite", "user-b", set("best", { best: 7 }))
        ).toMatchObject({ ok: true, entry: { revision: 1 } });
        expect(await read("user-b")).toMatchObject({
            ok: true,
            entry: { value: { best: 7 } },
        });
        // Another visitor has their own, and a guest is asked to sign in:
        // the page keeps a guest's value in the browser instead.
        expect(await read("user-c")).toEqual({ ok: true, entry: null });
        expect(await read(undefined)).toEqual({
            ok: false,
            reason: "sign-in-required",
        });
        // Held to the size the release declared.
        expect(
            await call("savedWrite", "user-b", set("best", "x".repeat(80)))
        ).toEqual({ ok: false, reason: "too-large" });
    });

    test("a shared key is not kept, whatever the record says", async () => {
        publish({
            saved: {
                best,
                tally: { scope: "game", stateVersion: 1, maxBytes: 64 },
                save: { scope: "visitor", stateVersion: 1, maxBytes: 65536 },
            },
        });
        for (const key of ["tally", "save", "other"]) {
            expect(await read("user-b", key)).toEqual({
                ok: false,
                reason: "undeclared",
            });
            expect(
                await call(
                    "savedWrite",
                    "user-b",
                    set(key, 1, { ifRevision: 0 })
                )
            ).toEqual({ ok: false, reason: "undeclared" });
        }
        expect(
            [...mockDocs.keys()].filter((path) => path.startsWith("gameSaved"))
        ).toEqual([]);
    });

    test("a game that is not on show, or declared nothing, keeps nothing", async () => {
        for (const more of [
            { status: "unpublished" },
            { saved: undefined },
            { saved: "best" },
            // Its current release is no longer listed.
            { current: "2".repeat(16) },
        ]) {
            forgetPublishedGames();
            publish(more);
            expect(await read("user-b")).toEqual({
                ok: false,
                reason: "undeclared",
            });
        }
        forgetPublishedGames();
        mockDocs.clear();
        expect(await read("user-b")).toEqual({
            ok: false,
            reason: "undeclared",
        });
    });

    test("a record cannot stand in for a catalogued game's keys", async () => {
        // The registry never holds a catalogued id; if a document with one
        // appeared, the catalogue's list would still be the one used.
        mockDocs.set(`publishedGames/${game}`, {
            id: game,
            owner: "user-z",
            status: "unlisted",
            entry: {},
            current: "1".repeat(16),
            releases: [{ release: "1".repeat(16), backend: "local" }],
            saved: { hacked: best },
        });
        expect(
            await call("savedRead", "user-a", { game, key: "hacked" })
        ).toEqual({ ok: false, reason: "undeclared" });
        expect(await call("savedWrite", "user-a", write)).toMatchObject({
            ok: true,
        });
    });
});
