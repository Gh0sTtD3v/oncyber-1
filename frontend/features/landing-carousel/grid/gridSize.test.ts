import {
    gridScreen,
    gridSizeAt,
    gridSizeLabel,
    gridSizeName,
    gridSizes,
} from "./gridSize";

test("the fuller grid follows the screen: a column on a phone, a row on its side, two by two beyond", () => {
    expect(gridSizes("phone").map(gridSizeLabel)).toEqual(["1×2", "1×1"]);
    expect(gridSizes("short").map(gridSizeLabel)).toEqual(["2×1", "1×1"]);
    expect(gridSizes("wide").map(gridSizeLabel)).toEqual(["2×2", "1×1"]);
    // No size on a phone puts two cards side by side, and none on a short
    // screen stacks two.
    for (const size of gridSizes("phone")) expect(size.columns).toBe(1);
    for (const size of gridSizes("short")) expect(size.rows).toBe(1);
});

test("a narrow screen is a phone, however short", () => {
    expect(gridScreen(true, false)).toBe("phone");
    expect(gridScreen(true, true)).toBe("phone");
    expect(gridScreen(false, true)).toBe("short");
    expect(gridScreen(false, false)).toBe("wide");
});

test("the choice is kept when the screen changes, and never leaves the list", () => {
    expect(gridSizeAt("wide", 0)).toEqual({ columns: 2, rows: 2 });
    expect(gridSizeAt("phone", 0)).toEqual({ columns: 1, rows: 2 });
    expect(gridSizeAt("short", 0)).toEqual({ columns: 2, rows: 1 });
    expect(gridSizeAt("wide", 1)).toEqual(gridSizeAt("phone", 1));
    expect(gridSizeAt("phone", 7)).toEqual({ columns: 1, rows: 1 });
    expect(gridSizeAt("phone", -1)).toEqual({ columns: 1, rows: 2 });
});

test("each choice has a name to read out", () => {
    expect(gridSizes("phone").map(gridSizeName)).toEqual([
        "1 by 2 grid",
        "One at a time",
    ]);
    expect(gridSizeName({ columns: 2, rows: 2 })).toBe("2 by 2 grid");
});
