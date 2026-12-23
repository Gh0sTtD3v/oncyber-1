import {
    MY_GAMES_HREF,
    filterMyGames,
    gameStatusLabel,
    myGameCard,
    publishedLabel,
    sortMyGames,
    type MyGame,
} from "./model";

const game = (more: Partial<MyGame> = {}): MyGame => ({
    id: "lantern-tag",
    title: "Lantern Tag",
    tagline: "light the lanterns before the night ends",
    thumbnail: "/api/games/releases/lantern-tag/1111111111111111/thumbnail.jpg",
    status: "unlisted",
    release: "1".repeat(16),
    publishedAt: "2026-12-08T17:00:00.000Z",
    url: "/games/lantern-tag",
    slug: null,
    ...more,
});

describe("my games", () => {
    test("an unlisted game is a draft", () => {
        expect(gameStatusLabel("unlisted")).toBe("Draft");
        expect(gameStatusLabel("listed")).toBe("Listed");
        expect(gameStatusLabel("unpublished")).toBe("Taken down");
    });

    test("a card opens the game at its address and says it is a draft", () => {
        expect(myGameCard(game())).toMatchObject({
            id: "lantern-tag",
            title: "Lantern Tag",
            href: "/games/lantern-tag",
            actionLabel: "Play Lantern Tag",
            description: "light the lanterns before the night ends",
            imageUrls: [
                "/api/games/releases/lantern-tag/1111111111111111/thumbnail.jpg",
            ],
            destinationStatus: "Draft",
            buildStatus: "Published Dec 8, 2026",
        });
        // Its short address, when it holds one.
        expect(
            myGameCard(game({ url: "/lantern-tag", slug: "lantern-tag" })).href
        ).toBe("/lantern-tag");
        // No picture and no tagline is still a card.
        expect(
            myGameCard(game({ thumbnail: "", tagline: undefined }))
        ).toMatchObject({ imageUrls: [], description: "" });
    });

    test("a game taken down has no page to open", () => {
        expect(myGameCard(game({ status: "unpublished" }))).toMatchObject({
            href: MY_GAMES_HREF,
            destinationStatus: "Taken down",
            buildStatus: "Publish it again to bring it back",
        });
    });

    test("a date that is not one says nothing", () => {
        expect(publishedLabel("soon")).toBe("");
        expect(myGameCard(game({ publishedAt: "" })).buildStatus).toBe(
            "Published"
        );
    });

    test("newest first, taken down ones last", () => {
        const sorted = sortMyGames([
            game({ id: "old", publishedAt: "2026-12-01T00:00:00.000Z" }),
            game({
                id: "down",
                status: "unpublished",
                publishedAt: "2026-12-09T00:00:00.000Z",
            }),
            game({ id: "new", publishedAt: "2026-12-08T00:00:00.000Z" }),
        ]);
        expect(sorted.map((one) => one.id)).toEqual(["new", "old", "down"]);
    });

    test("search reads the title, the id, the link and the state", () => {
        const games = [
            game(),
            game({ id: "ace", title: "ACE! Tennis", tagline: "arcade tennis" }),
            game({ id: "padel", title: "Padel", status: "unpublished" }),
        ];
        const ids = (query: string) =>
            filterMyGames(games, query).map((one) => one.id);
        expect(ids("")).toEqual(["lantern-tag", "ace", "padel"]);
        expect(ids("tennis")).toEqual(["ace"]);
        expect(ids("LANTERN tag")).toEqual(["lantern-tag"]);
        expect(ids("taken down")).toEqual(["padel"]);
        expect(ids("draft")).toEqual(["lantern-tag", "ace"]);
        expect(ids("nothing")).toEqual([]);
    });
});
