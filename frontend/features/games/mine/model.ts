/**
 * "My games": the games the signed-in account has published
 * (docs/games/publishing.md), as cards for the grid the account's spaces
 * and destinations use. A published game is on no list of the site's until
 * a person at Oncyber lists it, so this is where its owner finds it: a
 * draft, open by its link.
 */
import type { LandingCard } from "@features/landing-carousel/types";

/** One row of `gamePublish.mine` (publishedGames.ts, `publishedGameSummary`). */
export interface MyGame {
    id: string;
    title: string;
    tagline?: string;
    thumbnail?: string;
    status: "unlisted" | "listed" | "unpublished";
    release: string;
    publishedAt: string;
    url: string;
    slug: string | null;
}

export const MY_GAMES_HREF = "/games/mine";

/**
 * What a game's state is called for its owner. Unlisted is a draft: it
 * runs at its link and nobody else is shown it.
 */
export function gameStatusLabel(status: MyGame["status"]) {
    return status === "listed"
        ? "Listed"
        : status === "unpublished"
        ? "Taken down"
        : "Draft";
}

const day = Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

/** "Published Dec 8, 2026", or nothing for a date that is not one. */
export function publishedLabel(publishedAt: string) {
    const at = new Date(publishedAt);
    return Number.isNaN(at.getTime()) ? "" : `Published ${day.format(at)}`;
}

/** Drafts and listed games first, newest first; taken down ones last. */
export function sortMyGames(games: MyGame[]) {
    const time = (game: MyGame) => Date.parse(game.publishedAt) || 0;
    const down = (game: MyGame) => (game.status === "unpublished" ? 1 : 0);
    return [...games].sort(
        (a, b) =>
            down(a) - down(b) || time(b) - time(a) || (a.id < b.id ? -1 : 1)
    );
}

/** A search over what the owner knows a game by. */
export function filterMyGames(games: MyGame[], query: string) {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return games;
    return games.filter((game) => {
        const text = [
            game.title,
            game.tagline,
            game.id,
            game.slug,
            gameStatusLabel(game.status),
        ]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase();
        return terms.every((term) => text.includes(term));
    });
}

export function myGameCard(game: MyGame): LandingCard {
    const title = game.title || game.id;
    const down = game.status === "unpublished";
    return {
        id: game.id,
        title,
        // A game taken down has no page; its card says how to bring it back.
        href: down ? MY_GAMES_HREF : game.url,
        actionLabel: down ? `${title} is taken down` : `Play ${title}`,
        description: game.tagline || "",
        creator: "",
        owner: "",
        room: game.id,
        visits: 0,
        chains: [],
        collections: [],
        tags: [],
        imageUrls: game.thumbnail ? [game.thumbnail] : [],
        portrait: false,
        buildStatus: down
            ? "Publish it again to bring it back"
            : publishedLabel(game.publishedAt) || "Published",
        destinationStatus: gameStatusLabel(game.status),
    };
}
