import type { GetServerSideProps } from "next";
import GameRoute from "@features/games/GameRoute";
import { loadGameRoute } from "@features/games/gameRouteServer";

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
 * component and the same props.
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
            draft: "draft" in query,
            dev: query.dev,
            // Told to a dev frame, which is served from elsewhere (devFrame).
            origin: "dev" in query ? pageOriginOf(req) : undefined,
        }),
        visitorProps(context),
    ]);
    if (!route) return { notFound: true };
    return { props: { ...visitor, ...route, lobbyWorld: true } };
};
