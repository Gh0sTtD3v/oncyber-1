import {
    captionTurn,
    isFlat,
    placeCaption,
    placeLabel,
    reachAlong,
    screenRect,
} from "./placeLabel";

const view = { width: 1440, height: 900 };
const label = { width: 260, height: 90 };

test("sits beside the bottom-right corner, bottoms aligned", () => {
    const art = { left: 500, top: 200, right: 800, bottom: 600 };
    expect(placeLabel(art, label, view)).toEqual({ x: 814, y: 510 });
});

test("moves inside the corner when the right side has no room", () => {
    const art = { left: 900, top: 200, right: 1300, bottom: 500 };
    expect(placeLabel(art, label, view)).toEqual({ x: 1026, y: 396 });
});

test("never sits lower than the artwork's bottom edge", () => {
    const art = { left: 500, top: 100, right: 700, bottom: 150 };
    expect(placeLabel(art, label, view).y).toBeLessThanOrEqual(150 - 90);
});

test("stays on screen, clear of the dock", () => {
    const art = { left: -200, top: -100, right: 1500, bottom: 1200 };
    const at = placeLabel(art, label, view);
    expect(at.x).toBe(1440 - 24 - 260);
    expect(at.y).toBe(900 - 96 - 90);
});

test("projects corners to a screen box; behind the eye is null", () => {
    expect(
        screenRect(
            [
                { x: -0.5, y: 0.5, z: 0.9 },
                { x: 0.5, y: -0.5, z: 0.9 },
            ],
            { width: 1000, height: 800 }
        )
    ).toEqual({ left: 250, top: 200, right: 750, bottom: 600 });
    expect(screenRect([{ x: 0, y: 0, z: 1.2 }], view)).toBeNull();
});

test("a box's reach along a camera axis", () => {
    const half = { x: 1, y: 2, z: 0.5 };
    expect(reachAlong(half, { x: 1, y: 0, z: 0 })).toBe(1);
    expect(reachAlong(half, { x: 0, y: 0, z: -1 })).toBe(0.5);
    const d = Math.SQRT1_2;
    expect(reachAlong(half, { x: d, y: 0, z: d })).toBeCloseTo(1.5 * d);
});

test("a picture is flat, a statue is not", () => {
    expect(isFlat({ x: 1.2, y: 0.9, z: 0.02 })).toBe(true);
    expect(isFlat({ x: 0.8, y: 2.4, z: 0.6 })).toBe(false);
});

test("on a picture: just under its bottom-left, 1% out", () => {
    const art = { left: 400, top: 200, right: 800, bottom: 600 };
    expect(placeLabel(art, label, view, { onPicture: true })).toEqual({
        x: 400,
        y: 604,
    });
});

test("a caption moves off the visitor's avatar", () => {
    const art = { left: 400, top: 200, right: 800, bottom: 600 };
    expect(placeCaption(art, label, view, null)).toEqual({ x: 400, y: 604 });
    // The avatar stands under the picture's left half.
    const avatar = { left: 380, top: 560, right: 520, bottom: 900 };
    expect(placeCaption(art, label, view, avatar)).toEqual({
        x: 540,
        y: 604,
    });
    // ...and under all of it: over the picture's top-left.
    const wide = { left: 300, top: 560, right: 900, bottom: 900 };
    expect(placeCaption(art, label, view, wide)).toEqual({ x: 400, y: 106 });
});

test("a caption stays on its wall, leaning toward you at most 10 degrees", () => {
    expect(captionTurn(0)).toBe(0);
    expect(captionTurn(20)).toBeCloseTo(14);
    expect(captionTurn(50)).toBe(40);
    expect(captionTurn(-50)).toBe(-40);
});
