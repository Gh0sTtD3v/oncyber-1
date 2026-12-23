import { CAFE_TERRACE_CARD, withFeaturedWorlds } from "./destination";

const card = { ...CAFE_TERRACE_CARD, id: "space-1", title: "A gallery" };

it("leads the first page of the staff picks with the world", () => {
    expect(
        withFeaturedWorlds([card], "staff", "", true).map((c) => c.id)
    ).toEqual([CAFE_TERRACE_CARD.id, "space-1"]);
});

it("leaves later pages, other feeds and production alone", () => {
    expect(withFeaturedWorlds([card], "staff", "cursor", true)).toEqual([card]);
    expect(withFeaturedWorlds([card], "most-visited", "", true)).toEqual([
        card,
    ]);
    expect(withFeaturedWorlds([card], "staff", "", false)).toEqual([card]);
});
