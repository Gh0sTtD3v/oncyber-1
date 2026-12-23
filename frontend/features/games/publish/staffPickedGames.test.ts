import { staffPickedGames } from "./staffPickedGames";

jest.mock("./publishedGamesServer", () => ({ loadRegisteredGame: jest.fn() }));

const entry = (id: string) => ({
    game: {
        id,
        title: id.toUpperCase(),
        tagline: "",
        description: "",
        thumbnail: "",
        players: { min: 1, max: 1 },
        tags: [],
    },
    frame: {},
});

const env = process.env;
afterEach(() => {
    process.env = env;
});

test("the published games among the picks, in pick order, while games are on", async () => {
    process.env = { ...env, GAMES_PREVIEW: "1" };
    const load = jest.fn(async (id: string) =>
        id === "gone" ? null : (entry(id) as any)
    );
    const games = await staffPickedGames(
        ["game:b", "space1", "game:gone", "game:a"],
        load
    );
    expect(games.map((game) => game.id)).toEqual(["b", "a"]);
    expect(load).toHaveBeenCalledTimes(3);
});

test("none while games are hidden", async () => {
    process.env = { ...env, GAMES_PREVIEW: "", NODE_ENV: "production" } as any;
    const load = jest.fn();
    expect(await staffPickedGames(["game:a"], load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
});
