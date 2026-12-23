import { gamesPreviewEnabled } from "../gamesPreview";
import { pickedGameId, type StaffPickGame } from "../interface/staffPickCards";
import type { GameEntry } from "../catalog";

/**
 * Published games that world search may list: the ones with a short
 * address of their own (oncyber.com/<slug>, already public by name) and
 * the staff-picked ones. A draft that has neither stays out of search, as
 * it stays out of every feed. The registry is never listed by prefix, so
 * search can't be used to find drafts.
 */
export interface SearchableGames {
    /** Game ids holding a short address. */
    linked: () => Promise<string[]>;
    /** The staff pick ids (spaces and `game:<id>`). */
    picks: () => Promise<string[]>;
    /** A published game's entry, or null when it isn't on show. */
    load: (id: string) => Promise<{ game: GameEntry } | null>;
}

/** The whole lookup never holds the search longer than this. */
export const GAME_SEARCH_WAIT_MS = 1500;

function normalize(text: string) {
    return text
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Whether a game answers the search text (title, tagline, tags, address). */
export function gameMatches(game: GameEntry, query: string): boolean {
    const q = normalize(query);
    if (!q) return false;
    const text = normalize(
        [game.title, game.tagline, ...(game.tags ?? []), game.id, game.slug]
            .filter(Boolean)
            .join(" ")
    );
    // "lunaluna" finds "Luna Luna" too.
    return (
        text.includes(q) || text.replace(/ /g, "").includes(q.replace(/ /g, ""))
    );
}

function entry(game: GameEntry): StaffPickGame {
    return {
        id: game.id,
        title: game.title,
        tagline: game.tagline,
        description: game.description,
        thumbnail: game.thumbnail,
        players: game.players,
        tags: game.tags,
    };
}

/** Published games matching `query`, staff picks first, at most `limit`. */
export async function searchPublishedGames(
    query: string,
    source: SearchableGames,
    { limit = 6, waitMs = GAME_SEARCH_WAIT_MS } = {}
): Promise<StaffPickGame[]> {
    if (!gamesPreviewEnabled() || normalize(query).length < 2) return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lookup = (async () => {
        const [picks, linked] = await Promise.all([
            source.picks().catch(() => [] as string[]),
            source.linked().catch(() => [] as string[]),
        ]);
        const ids = Array.from(
            new Set([
                ...(picks.map(pickedGameId).filter(Boolean) as string[]),
                ...linked,
            ])
        ).slice(0, 100);
        const loaded = await Promise.all(
            ids.map((id) => source.load(id).catch(() => null))
        );
        return loaded
            .filter((found) => !!found && gameMatches(found.game, query))
            .slice(0, limit)
            .map((found) => entry(found!.game));
    })();
    return Promise.race([
        lookup,
        new Promise<StaffPickGame[]>((resolve) => {
            timer = setTimeout(() => resolve([]), waitMs);
        }),
    ]).finally(() => clearTimeout(timer));
}
