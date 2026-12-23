import {
    ARTWORK_INFO_MAX_RANGE,
    artworkInfoRange,
    hoveredArtwork,
    tapCanFlyTo,
} from "./selection";
const art = { isArtwork: true, position: {}, maxLookatDistance: () => 4 };
const camera = (distance: number) => ({ distanceTo: () => distance });
test("a nearby hovered artwork can show info with the cursor unlocked", () => {
    expect(hoveredArtwork(art, camera(3), true)).toBe(art);
});
test("locked camera mode, distant artworks and disposed meshes cannot steal selection", () => {
    expect(hoveredArtwork(art, camera(3), false)).toBeNull();
    expect(hoveredArtwork(art, camera(8), true)).toBeNull();
    expect(
        hoveredArtwork({ ...art, wasDisposed: true }, camera(3), true)
    ).toBeNull();
    expect(hoveredArtwork(null, camera(3), true)).toBeNull();
});
test("a small artwork keeps its own range", () => {
    expect(artworkInfoRange(art)).toBe(6);
});
test("a big model's info range is capped, so it doesn't show from 20 m away", () => {
    const model = { ...art, maxLookatDistance: () => 14 };
    expect(artworkInfoRange(model)).toBe(ARTWORK_INFO_MAX_RANGE);
    expect(hoveredArtwork(model, camera(5), true, 20)).toBeNull();
    expect(hoveredArtwork(model, camera(30), true, 3)).toBe(model);
    // The pointer crossed only the model's box, not the model.
    expect(hoveredArtwork(model, camera(3), true, Infinity)).toBeNull();
});

describe("tapCanFlyTo", () => {
    const art = (look: number, extra = {}) => ({
        maxLookatDistance: () => look,
        ...extra,
    });

    it("flies to a work within its info range", () => {
        expect(tapCanFlyTo(art(3), 4)).toBe(true);
    });

    it("does not fly across the room", () => {
        expect(tapCanFlyTo(art(3), 12)).toBe(false);
        // The third-person camera's distance behind the avatar counts.
        expect(tapCanFlyTo(art(3), 6, 2)).toBe(true);
    });

    it("never flies to a model bigger than a room", () => {
        expect(tapCanFlyTo(art(20, { isModelSpaceArtwork: true }), 2)).toBe(
            false
        );
    });

    it("needs a real hit", () => {
        expect(tapCanFlyTo(art(3), null)).toBe(false);
        expect(tapCanFlyTo(art(3), Infinity)).toBe(false);
    });
});
