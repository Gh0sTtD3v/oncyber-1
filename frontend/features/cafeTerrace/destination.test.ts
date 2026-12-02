import { CAFE_TERRACE_CARD, withFeaturedWorlds } from "./destination";

const card = { ...CAFE_TERRACE_CARD, id: "space-1", title: "A gallery" };

it("leads the first page of the curated feeds with the world", () => {
    expect(withFeaturedWorlds([card], "staff", "").map((c) => c.id)).toEqual([
        CAFE_TERRACE_CARD.id,
        "space-1",
    ]);
    expect(withFeaturedWorlds([card], "most-visited", "")[0]).toBe(
        CAFE_TERRACE_CARD
    );
});

it("leaves later pages and other feeds alone", () => {
    expect(withFeaturedWorlds([card], "staff", "cursor")).toEqual([card]);
    expect(withFeaturedWorlds([card], "latest", "")).toEqual([card]);
});
