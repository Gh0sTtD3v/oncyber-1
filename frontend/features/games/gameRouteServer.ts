/**
 * A game's page, as the server builds it for either of its addresses
 * (GameRoute.tsx): /games/<id>, and /<slug> for a game with a slug
 * (gameSlug.ts). Nothing here answers while games are hidden.
 */
import { previewPark, type ParkHeaders } from "./lunaParkServer";
import { searchUrl } from "@utils/siteUrl";
import { findGame, type GameEntry } from "./catalog";
import { gameKillSwitch, killSwitchForRelease } from "./health/gameDisabled";
import {
    devFrame,
    devFramesAllowed,
    type GameFrame,
} from "./publish/gameRelease";
import { loadGameFrame } from "./publish/gameReleaseServer";
import type { GameRouteProps } from "./gameRouteProps";
import { GAME_SLUG, catalogGameBySlug, gamePath } from "./gameSlug";
import { gamesPreviewEnabled } from "./gamesPreview";

const route = (game: GameEntry, frame: GameFrame): GameRouteProps => ({
    game,
    // The kill switch stops the release this visit would load: a hosted
    // one is decided here, by the pointer's id.
    killSwitch: killSwitchForRelease(gameKillSwitch(game.id), frame.release),
    frame,
    canonical: searchUrl(gamePath(game)),
});

function registeredRoute(game: GameEntry, frame: GameFrame, ask: FrameAsk) {
    const alternate =
        ask.version === undefined && !ask.draft && ask.dev === undefined
            ? previewPark(game, frame, ask.parkHeaders)
            : null;
    return alternate
        ? route(alternate.game, alternate.frame)
        : route(game, frame);
}

/** How a visit asked for its game's frame. */
export interface FrameAsk {
    parkHeaders?: ParkHeaders;
    version?: unknown;
    /** `?draft`: the working build. */
    draft?: boolean;
    /** `?dev=<port or loopback address>`: the game's development server. */
    dev?: unknown;
    /** This page's origin, which a dev frame is told (`devFrame`). */
    origin?: string;
}

/**
 * The page of a catalogued game, from its release (docs/games/releases.md),
 * or from its development server where this site allows one and the visit
 * asked (docs/games/live-dev.md).
 */
const catalogued = async (
    game: GameEntry,
    { draft = false, dev, origin }: FrameAsk
) => {
    const fromDev = devFramesAllowed() ? devFrame(dev, origin) : null;
    if (fromDev) return route(game, fromDev);
    // A hosted release when a person pointed the game at one, else the
    // committed build.
    return route(game, await loadGameFrame(game.id, { draft }));
};

/**
 * The page at /games/<id>: a catalogued game, or one published from
 * outside the repository (docs/games/publishing.md) while it is published.
 * Null: no such page.
 */
export async function loadGameRoute(
    id: unknown,
    ask: FrameAsk = {}
): Promise<GameRouteProps | null> {
    if (!gamesPreviewEnabled()) return null;
    const game = findGame(id);
    if (game) return catalogued(game, ask);
    // Not in the catalog: a game the registry holds. It runs in the same
    // page, behind the same gates.
    const { loadRegisteredGame } = await import(
        "./publish/publishedGamesServer"
    );
    const registered =
        ask.version === undefined
            ? await loadRegisteredGame(id)
            : await loadRegisteredGame(id, ask.version);
    if (!registered) return null;
    if (ask.version !== undefined)
        return route(registered.game, registered.frame);
    // Its development server, where this site allows one and the visit
    // asked, as for a catalogued game (docs/games/live-dev.md).
    const fromDev = devFramesAllowed() ? devFrame(ask.dev, ask.origin) : null;
    return registeredRoute(registered.game, fromDev ?? registered.frame, ask);
}

/**
 * The page at /<slug>, when a game holds that slug: a catalogued game's
 * `page.slug`, or a published game's claimed one. Null for any other name,
 * and for every name while games are hidden. A slug is lower case; a name
 * typed with capitals is `redirect`ed to it, as a space's link is.
 */
export async function loadGameRouteBySlug(
    name: unknown,
    ask: FrameAsk = {}
): Promise<{ props: GameRouteProps } | { redirect: string } | null> {
    if (!gamesPreviewEnabled() || typeof name !== "string") return null;
    const slug = name.toLowerCase();
    if (!GAME_SLUG.test(slug)) return null;
    let found: GameRouteProps | null = null;
    const game = catalogGameBySlug(slug);
    if (game) found = await catalogued(game, ask);
    else {
        const { loadRegisteredGameBySlug } = await import(
            "./publish/publishedGamesServer"
        );
        const registered = await loadRegisteredGameBySlug(slug);
        if (registered)
            found = registeredRoute(registered.game, registered.frame, ask);
    }
    if (!found) return null;
    return slug === name ? { props: found } : { redirect: `/${slug}` };
}

/**
 * The owner's rule for addresses (2026-12-19): a game is at /games/<id> and
 * a space at /spaces/<id>; once either has a short address it is at
 * /<slug>, and /games/<slug> and /spaces/<slug> lead there too. This is
 * the game half of the question "does anything hold this name": the slug
 * as it is written (lower case) when a game holds it, else null. Null for
 * every name while games are hidden.
 */
export async function gameHoldingSlug(name: unknown): Promise<string | null> {
    if (!gamesPreviewEnabled() || typeof name !== "string") return null;
    const slug = name.toLowerCase();
    if (!GAME_SLUG.test(slug)) return null;
    if (catalogGameBySlug(slug)) return slug;
    const { loadRegisteredGameBySlug } = await import(
        "./publish/publishedGamesServer"
    );
    return (await loadRegisteredGameBySlug(slug)) ? slug : null;
}

/** `/<slug>` with the visit's query kept, for a redirect from a longer address. */
export function slugAddress(slug: string, resolvedUrl = ""): string {
    const at = resolvedUrl.indexOf("?");
    return `/${encodeURIComponent(slug)}${at < 0 ? "" : resolvedUrl.slice(at)}`;
}
