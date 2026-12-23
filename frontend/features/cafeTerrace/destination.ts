import type { LandingCard } from "@features/landing-carousel/types";

export const CAFE_TERRACE_HREF = "/cafe-terrace";

/**
 * How the world is published: a card in the discovery feed (the landing page
 * and the lobby's Explore panel), opening its own route like any space.
 */
export const CAFE_TERRACE_CARD: LandingCard = {
    id: "world-cafe-terrace",
    title: "Café Terrace at Night",
    href: CAFE_TERRACE_HREF,
    actionLabel: "Step into the painting",
    description:
        "Van Gogh's Place du Forum in Arles, rebuilt from real map data and painted in his hand. Arrive at his easel, then walk into the picture with everyone else.",
    creator: "Oncyber",
    owner: "",
    room: "world",
    visits: 0,
    chains: [],
    collections: [],
    tags: ["world", "van gogh", "arles", "painting", "multiplayer"],
    imageUrls: ["/worlds/cafe-terrace/cover.jpg"],
    portrait: true,
    buildStatus: "Open world · multiplayer",
};

/**
 * Whether the world shows in the feed. On for every preview; production
 * shows it only once NEXT_PUBLIC_FEATURED_WORLDS=1 is set there.
 */
export const FEATURED_WORLDS_ON =
    process.env.NEXT_PUBLIC_FEATURED_WORLDS === "1";

/** The world leads the first page of the staff picks. */
export function withFeaturedWorlds(
    cards: LandingCard[],
    category: string,
    cursor: string,
    on = FEATURED_WORLDS_ON
) {
    if (!on || cursor || category !== "staff") return cards;
    return [
        CAFE_TERRACE_CARD,
        ...cards.filter((card) => card.id !== CAFE_TERRACE_CARD.id),
    ];
}
