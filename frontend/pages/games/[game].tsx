import type { GetServerSideProps } from "next";
import GameRoute from "@features/games/GameRoute";
import {
    gameHoldingSlug,
    loadGameRoute,
    slugAddress,
} from "@features/games/gameRouteServer";
import { gamesPreviewEnabled } from "@features/games/gamesPreview";

/** The link of a space that holds this name, where games are shown. */
const spaceHoldingSlug = async (name: string): Promise<string | null> => {
    if (!gamesPreviewEnabled() || !/^[\w-]{1,80}$/.test(name)) return null;
    try {
        const { fetchExhibitData } = await import("@utils/ssr");
        for (const slug of new Set([name, name.toLowerCase()])) {
            const found = await fetchExhibitData(slug, "slug");
            if (found?.experience?.editors) return slug;
        }
    } catch {
        // A failed lookup reads as no such space.
    }
    return null;
};

/** This page's origin, as the browser that asked for it sees it. */
const pageOriginOf = (req?: {
    headers?: Record<string, string | string[] | undefined>;
}) => {
    if (!req?.headers?.host) return undefined;
    const host = String(req.headers["x-forwarded-host"] ?? req.headers.host);
    const proto = String(req.headers["x-forwarded-proto"] ?? "http")
        .split(",")[0]
        .trim();
    return `${proto === "https" ? "https" : "http"}://${host.split(",")[0]}`;
};

/**
 * /games/<id>: a catalogued game, or one published from outside the
 * repository (docs/games/publishing.md). Hidden until games launch. A game
 * with a slug is also at /<slug> (pages/[slug].tsx), from the same
 * component and the same props; /games/<slug> leads there.
 */
export default GameRoute;

/**
 * Who is signed in, read as /<slug> reads it: saved data, live drafts and
 * the header need it, and the page has no other way to learn it. Any
 * failure reads as signed out; the game itself does not depend on it.
 */
const visitorProps = async (context) => {
    try {
        const { BasicServerSideProps } = await import(
            "@utils/serverside/BasicServerSideProps"
        );
        const visitor = await BasicServerSideProps(async () => ({}))(context);
        return "props" in visitor ? visitor.props : {};
    } catch {
        return {};
    }
};

export const getServerSideProps: GetServerSideProps = async (context) => {
    const { params, query, req } = context;
    const [route, visitor] = await Promise.all([
        loadGameRoute(params?.game, {
            parkHeaders: query.park === undefined ? req?.headers : undefined,
            ...(query.version !== undefined ? { version: query.version } : {}),
            draft: "draft" in query,
            dev: query.dev,
            // Told to a dev frame, which is served from elsewhere (devFrame).
            origin: "dev" in query ? pageOriginOf(req) : undefined,
        }),
        visitorProps(context),
    ]);
    if (!route) {
        // Not a game's id: a short address typed after /games/ leads to
        // /<slug>, whether a game or a space holds it (gameRouteServer.ts).
        const name = String(params?.game ?? "");
        const held =
            (await gameHoldingSlug(name)) ?? (await spaceHoldingSlug(name));
        if (held)
            return {
                redirect: {
                    destination: slugAddress(held, context.resolvedUrl),
                    permanent: false,
                },
            };
        return { notFound: true };
    }
    return { props: { ...visitor, ...route, lobbyWorld: true } };
};
