import type { LandingCard } from "@features/landing-carousel/types";

/** What the landing needs of a staff-picked game (pages/api/exhibit.ts). */
export interface StaffPickGame {
    id: string;
    title: string;
    tagline: string;
    description: string;
    thumbnail: string;
    players: { min: number; max: number };
    tags: string[];
}

/** The staff pick id of a game, beside the spaces' own ids. */
export const GAME_PICK_PREFIX = "game:";

export const gamePickId = (id: string) => `${GAME_PICK_PREFIX}${id}`;

/** The game's id when a staff pick id names a game, else null. */
export function pickedGameId(pick: unknown): string | null {
    return typeof pick === "string" && pick.startsWith(GAME_PICK_PREFIX)
        ? pick.slice(GAME_PICK_PREFIX.length) || null
        : null;
}

const players = ({ min = 1, max = min } = {} as StaffPickGame["players"]) =>
    min === max
        ? `${min} player${min === 1 ? "" : "s"}`
        : `${min} to ${max} players`;

/** A staff-picked game as a landing card. */
export function staffPickGameCard(game: StaffPickGame): LandingCard {
    return {
        id: `game-${game.id}`,
        title: game.title,
        href: `/games/${game.id}`,
        actionLabel: `Enter ${game.title}`,
        description: game.description,
        creator: "",
        owner: "",
        room: "game",
        visits: 0,
        chains: [],
        collections: [],
        tags: ["game", ...(game.tags ?? [])],
        imageUrls: game.thumbnail ? [game.thumbnail] : [],
        portrait: false,
        buildStatus: [game.tagline, players(game.players)]
            .filter(Boolean)
            .join(" · "),
        destinationStatus: "Game",
    };
}

/** Staff-picked games from a feed response, as cards; none when absent. */
export function staffPickGameCards(games: unknown): LandingCard[] {
    return Array.isArray(games)
        ? games
              .filter(
                  (game): game is StaffPickGame =>
                      !!game &&
                      typeof game.id === "string" &&
                      typeof game.title === "string"
              )
              .map(staffPickGameCard)
        : [];
}
