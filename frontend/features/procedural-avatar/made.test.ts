import {
    HAIR_COLOURS,
    MADE_SLIDERS,
    madeCode,
    madeDefault,
    readMadeCode,
} from "./made";
import {
    figureAvatarOf,
    madeAvatarOf,
    madeAvatarUrl,
    proceduralAvatarId,
} from "./catalogue";

test("a made avatar's address holds every slider and reads back the same", () => {
    const made = {
        ...madeDefault("usher"),
        skin: -7,
        hair: 7,
        eyes: 6,
        suit: 8,
        build: 2,
        weight: -1,
        height: 3,
    };
    const url = madeAvatarUrl(made);
    expect(url).toBe("/avatars/procedural/usher?made=1.-7.7.6.8.2.-1.3");
    expect(proceduralAvatarId(url)).toBe("usher");
    expect(madeAvatarOf(url)).toEqual(made);
    expect(figureAvatarOf(url)).toEqual({
        id: "usher",
        style: "usher",
        look: 0,
        made,
    });
});

test("an address is held to the sliders' ranges, and a bad one is no made avatar", () => {
    const wild = readMadeCode("1.99.-5.40.3.9.9.-99", "figure");
    for (const { key, min, max } of MADE_SLIDERS) {
        expect(wild[key]).toBeGreaterThanOrEqual(min);
        expect(wild[key]).toBeLessThanOrEqual(max);
    }
    expect(wild.hair).toBe(0);
    expect(wild.skin).toBe(10);
    expect(readMadeCode("2.0.0.0.0.0.0.0", "figure")).toBeNull();
    expect(readMadeCode("1.0.0", "figure")).toBeNull();
    expect(readMadeCode("1.0.0.x.0.0.0.0", "figure")).toBeNull();
    expect(madeAvatarOf("/avatars/procedural/figure?look=4")).toBeNull();
    expect(madeAvatarOf("/models/summer.vrm?made=1.0.0.0.0.0.0.0")).toBeNull();
    // Only figure characters can be made.
    expect(
        madeAvatarOf("/avatars/procedural/runner?made=1.0.0.0.0.0.0.0")
    ).toBeNull();
});

test("each character starts on its own colours", () => {
    expect(HAIR_COLOURS[madeDefault("figure").hair].colour).toBe("#33211f");
    expect(HAIR_COLOURS[madeDefault("usher").hair].colour).toBe("#7a4a2a");
    expect(madeCode(madeDefault())).toBe("1.0.1.0.0.0.0.0");
});
