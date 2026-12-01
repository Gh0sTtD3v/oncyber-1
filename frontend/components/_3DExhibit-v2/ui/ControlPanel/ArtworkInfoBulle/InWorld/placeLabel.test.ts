import { placeLabel, screenRect, shortDescription } from "./placeLabel";

const view = { width: 1440, height: 900 };
const label = { width: 260, height: 90 };

test("sits beside the bottom-right corner, bottoms aligned", () => {
    const art = { left: 500, top: 200, right: 800, bottom: 600 };
    expect(placeLabel(art, label, view)).toEqual({ x: 814, y: 510 });
});

test("tucks under the corner when the right side has no room", () => {
    const art = { left: 900, top: 200, right: 1300, bottom: 500 };
    expect(placeLabel(art, label, view)).toEqual({ x: 1040, y: 514 });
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

test("short description drops markdown and cuts at a word", () => {
    expect(shortDescription("A **bold** [link](http://x) piece")).toBe(
        "A bold link piece"
    );
    const long = "word ".repeat(60);
    const cut = shortDescription(long, 40);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(41);
    expect(shortDescription(undefined)).toBe("");
});
