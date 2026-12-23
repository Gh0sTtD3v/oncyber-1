/** @jest-environment node */
// The owner's rule (2026-12-19): a game is at /games/<id> and a space at
// /spaces/<id>; with a short address each is at /<slug>, and /games/<slug>
// and /spaces/<slug> lead there too, whichever of the two holds the name.
// Kept here, not under pages/, where every file is built as a route.

jest.mock("next/dynamic", () => () => () => null);
jest.mock("./GameRoute", () => () => null);
jest.mock("@components/context/UserContext", () => ({ UserContext: {} }));
jest.mock("@components/seo/SpaceSeo", () => () => null);
jest.mock("@features/worlds/worldFrame", () => ({
    spaceFrameRole: () => "page",
    WORLD_FRAME: null,
}));
jest.mock("@features/worlds/useWorldVisitor", () => ({}));
jest.mock("@features/worlds/worldDocument", () => ({}));
jest.mock("@features/worlds/FramedWorld", () => () => null);
jest.mock("@features/worlds/NativeSpace", () => () => null);
jest.mock("@utils/serverside/BasicServerSideProps", () => ({
    BasicServerSideProps: () => async () => ({ props: {} }),
}));
jest.mock("../../utils/authServerSideProps", () => ({
    AuthServerSidePropsLite: (handler: unknown) => handler,
}));
jest.mock("../../utils/rooms", () => ({ rooms: {} }));
jest.mock("@utils/checkGatingRules", () => ({
    checkGating: async () => ({ type: "success" }),
}));
jest.mock("@utils/serverside/notFoundLanding", () => ({
    notFoundLanding: async (res: { statusCode: number }) => {
        res.statusCode = 404;
        return { notFound: true };
    },
}));
jest.mock("@utils/siteUrl", () => ({ searchUrl: (path: string) => path }));
const mockById: Record<string, any> = {};
const mockByLink: Record<string, any> = {};
const mockFetchExhibit = jest.fn(async (name: string, type: string) => ({
    experience: (type === "id" ? mockById : mockByLink)[name] ?? null,
    dest: { id: "room" },
}));
jest.mock("../../utils/ssr", () => ({
    fetchExhibitData: (name: string, type: string) =>
        mockFetchExhibit(name, type),
}));
jest.mock("./catalog.generated", () => ({
    GAMES: {
        sky: { id: "sky", title: "Sky Run", slug: "sky-run", devices: [] },
    },
}));
jest.mock("./publish/gameReleaseServer", () => ({
    loadGameFrame: async (id: string) => ({
        src: `/game-builds/${id}/index.html`,
        release: null,
        source: "committed",
    }),
}));
jest.mock("./publish/publishedGamesServer", () => ({
    loadRegisteredGame: async (id: string) =>
        id === "luna-luna-1987"
            ? {
                  game: { id, title: "Luna Luna", slug: "luna-luna" },
                  frame: { src: "/x/index.html", release: "abc" },
              }
            : null,
    loadRegisteredGameBySlug: async (slug: string) =>
        slug === "luna-luna"
            ? {
                  game: { id: "luna-luna-1987", title: "Luna Luna", slug },
                  frame: { src: "/x/index.html", release: "abc" },
              }
            : null,
}));
jest.mock("./lunaParkServer", () => ({ previewPark: () => null }));

import { getServerSideProps as gamePage } from "../../pages/games/[game]";
import { getServerSideProps as spacePage } from "../../pages/spaces/[id]";
import { gameHoldingSlug, slugAddress } from "./gameRouteServer";

const env = process.env as Record<string, string | undefined>;
const before = env.GAMES_PREVIEW;
beforeEach(() => {
    for (const key of Object.keys(mockById)) delete mockById[key];
    for (const key of Object.keys(mockByLink)) delete mockByLink[key];
    mockFetchExhibit.mockClear();
    env.GAMES_PREVIEW = "1";
});
afterAll(() => {
    if (before === undefined) delete env.GAMES_PREVIEW;
    else env.GAMES_PREVIEW = before;
});

const game = (name: string, search = "") =>
    (gamePage as any)({
        params: { game: name },
        query: Object.fromEntries(new URLSearchParams(search)),
        req: { headers: {} },
        resolvedUrl: `/games/${name}${search ? `?${search}` : ""}`,
    });
const space = async (name: string, search = "") => {
    const res = { statusCode: 200 };
    const props = await (spacePage as any)(
        {
            query: {
                id: name,
                ...Object.fromEntries(new URLSearchParams(search)),
            },
            req: { headers: {} },
            res,
            resolvedUrl: `/spaces/${name}${search ? `?${search}` : ""}`,
        },
        null,
        null
    );
    return { props, status: res.statusCode };
};

describe("a short address typed after /games/ or /spaces/", () => {
    test("a game's id still opens the game at /games/<id>", async () => {
        const answer = await game("luna-luna-1987");
        expect(answer.props.game.id).toBe("luna-luna-1987");
        expect(answer.redirect).toBeUndefined();
    });

    test("/games/<slug> leads to /<slug>, for a game's slug and a space's link", async () => {
        expect(await game("luna-luna", "from=x")).toEqual({
            redirect: { destination: "/luna-luna?from=x", permanent: false },
        });
        expect(await game("sky-run")).toEqual({
            redirect: { destination: "/sky-run", permanent: false },
        });
        mockByLink["frahm-gallery"] = { id: "space-1", editors: ["0xowner"] };
        expect(await game("Frahm-Gallery")).toEqual({
            redirect: { destination: "/frahm-gallery", permanent: false },
        });
        expect(await game("no-such-thing")).toEqual({ notFound: true });
    });

    test("a space's id still opens the space at /spaces/<id>", async () => {
        mockById["space-1"] = { id: "space-1", info: {}, runtime: "native" };
        const { props, status } = await space("space-1");
        expect(props.experience.id).toBe("space-1");
        expect(props.redirect).toBeUndefined();
        expect(status).toBe(200);
        // No second lookup for an id that is a space.
        expect(mockFetchExhibit).toHaveBeenCalledTimes(1);
    });

    test("/spaces/<slug> leads to /<slug>, for a space's link and a game's slug", async () => {
        mockByLink["frahm-gallery"] = { id: "space-1", editors: ["0xowner"] };
        expect((await space("frahm-gallery", "from=x")).props).toEqual({
            redirect: {
                destination: "/frahm-gallery?from=x",
                permanent: false,
            },
        });
        expect((await space("luna-luna")).props).toEqual({
            redirect: { destination: "/luna-luna", permanent: false },
        });
        const missing = await space("no-such-thing");
        expect(missing.props.redirect).toBeUndefined();
        expect(missing.status).toBe(404);
    });

    test("no game's name answers while games are hidden", async () => {
        delete env.GAMES_PREVIEW;
        expect(await gameHoldingSlug("luna-luna")).toBeNull();
        const { props, status } = await space("luna-luna");
        expect(props.redirect).toBeUndefined();
        expect(status).toBe(404);
        // A space's link under /spaces/ does not depend on games.
        mockByLink["frahm-gallery"] = { id: "space-1", editors: ["0xowner"] };
        expect((await space("frahm-gallery")).props.redirect.destination).toBe(
            "/frahm-gallery"
        );
    });

    test("the redirect keeps the visit's query and escapes the name", () => {
        expect(slugAddress("luna-luna", "/games/luna-luna?draft&x=1")).toBe(
            "/luna-luna?draft&x=1"
        );
        expect(slugAddress("a b")).toBe("/a%20b");
    });
});
