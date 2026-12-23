import { gamesPreviewEnabled } from "../gamesPreview";
import { pickedGameId, type StaffPickGame } from "../interface/staffPickCards";
import type { loadRegisteredGame } from "./publishedGamesServer";

/**
 * The landing's server render waits on this: a slow registry read costs at
 * most this long, and the feed then shows the picked spaces alone.
 */
export const STAFF_GAMES_WAIT_MS = 1500;

/**
 * The published games among the staff picks, in pick order: what the
 * landing's staff feed shows before the picked spaces. None while games
 * are hidden, and none that is taken down.
 */
export async function staffPickedGames(
    picks: string[],
    load?: typeof loadRegisteredGame,
    waitMs = STAFF_GAMES_WAIT_MS
): Promise<StaffPickGame[]> {
    if (!gamesPreviewEnabled()) return [];
    const ids = picks.map(pickedGameId).filter(Boolean) as string[];
    if (!ids.length) return [];
    // The registry (fs, Firestore) loads only when a game is picked, so the
    // pages that share this API route don't carry it.
    load ??= (await import("./publishedGamesServer")).loadRegisteredGame;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const found = await Promise.race([
        Promise.all(ids.map((id) => load!(id).catch(() => null))),
        new Promise<null[]>((resolve) => {
            timer = setTimeout(() => resolve([]), waitMs);
        }),
    ]).finally(() => clearTimeout(timer));
    return found
        .filter((loaded) => !!loaded)
        .map(({ game }) => ({
            id: game.id,
            title: game.title,
            tagline: game.tagline,
            description: game.description,
            thumbnail: game.thumbnail,
            players: game.players,
            tags: game.tags,
        }));
}
