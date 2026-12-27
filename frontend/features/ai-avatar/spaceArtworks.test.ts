import {
    MAX_ARTWORKS_CHARS,
    MAX_ARTWORK_TITLES,
    artworkTitlesOf,
    artworksForPrompt,
    artworksPromptOf,
    isAvatarData,
    spaceArtworks,
} from "./spaceArtworks";

const bloom = {
    name: "Silver Bloom",
    credit: {
        artist: "Ada Vale",
        year: "2021",
        medium: "Oil on canvas",
        description: "A silver sculpture at dusk.",
    },
    curatorNotes: "Shown first in Lisbon.",
};

it("lists titled artworks with their details, leaving avatars out", () => {
    const list = spaceArtworks([
        bloom,
        { name: "Orange", url: "/models/regulars/orange.vrm" },
        { name: "Guide", ai: { enabled: true } },
        { token_id: "oncyber-avatar-7", name: "Sunny" },
        { name: "" },
        null,
    ]);
    expect(list).toEqual([
        {
            title: "Silver Bloom",
            artist: "Ada Vale",
            year: "2021",
            medium: "Oil on canvas",
            description: "A silver sculpture at dusk.",
            notes: "Shown first in Lisbon.",
        },
    ]);
});

it("keeps one artwork per title, up to the limit", () => {
    const many = Array.from({ length: MAX_ARTWORK_TITLES + 5 }, (_, i) => ({
        name: `Work ${i}`,
    }));
    expect(spaceArtworks([{ name: "Twin" }, { name: "twin" }])).toHaveLength(1);
    expect(spaceArtworks(many)).toHaveLength(MAX_ARTWORK_TITLES);
});

it("knows a placed avatar from an artwork", () => {
    expect(isAvatarData({ ai: {} })).toBe(true);
    expect(isAvatarData({ url: "https://x.io/a.vrm?x=1" })).toBe(true);
    expect(isAvatarData({ url: "https://x.io/a.png" })).toBe(false);
});

it("writes the artworks section, cut at whole artworks", () => {
    const text = artworksForPrompt(spaceArtworks([bloom]));
    expect(text).toContain(
        '- "Silver Bloom" (by Ada Vale, 2021, Oil on canvas): A silver ' +
            "sculpture at dusk. Curator's notes: Shown first in Lisbon."
    );
    expect(artworksForPrompt([])).toBe("");
    const long = Array.from({ length: 40 }, (_, i) => ({
        title: `Work ${i}`,
        description: "x".repeat(400),
    }));
    const cut = artworksForPrompt(long);
    expect(cut.length).toBeLessThanOrEqual(MAX_ARTWORKS_CHARS);
    expect(cut.split("\n").pop()).toMatch(/x$/);
});

it("reads a saved space's artworks record", () => {
    const record = { a: { data: bloom }, b: { data: { name: "Orange.vrm" } } };
    expect(artworkTitlesOf(record)).toEqual(["Silver Bloom"]);
    expect(artworksPromptOf(record)).toContain("Silver Bloom");
    expect(artworksPromptOf(undefined)).toBe("");
});
