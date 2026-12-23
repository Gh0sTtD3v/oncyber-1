import { rangeText, readGameSettings } from "./gameSettings";

const graphics = {
    id: "graphics",
    label: " Graphics ",
    kind: "choice",
    value: "auto",
    options: [
        { id: "auto", label: "Balanced · Auto" },
        { id: "high", label: "High" },
    ],
};
const exposure = {
    id: "exposure",
    label: "Exposure",
    kind: "range",
    value: 0.3,
    min: -1.5,
    max: 1.5,
    step: 0.1,
    unit: "EV",
};
const edges = {
    id: "edges",
    label: "Smooth edges",
    kind: "toggle",
    value: true,
};

test("a well-formed list is kept, trimmed, with nothing the page did not ask for", () => {
    expect(
        readGameSettings([graphics, exposure, { ...edges, onclick: "x" }])
    ).toEqual([{ ...graphics, label: "Graphics" }, exposure, edges]);
    expect(readGameSettings([])).toEqual([]);
});

test.each([
    ["not a list", { settings: [] }],
    [
        "too many",
        Array.from({ length: 13 }, (_, i) => ({ ...edges, id: "s" + i })),
    ],
    ["a repeated id", [edges, edges]],
    ["an id that is not a slug", [{ ...edges, id: "Edges" }]],
    ["markup in a label", [{ ...edges, label: "<b>Edges</b>" }]],
    ["a hidden direction mark", [{ ...edges, label: "Edges\u202e" }]],
    ["an empty label", [{ ...edges, label: "  " }]],
    ["a label too long", [{ ...edges, label: "x".repeat(33) }]],
    ["an unknown kind", [{ ...edges, kind: "text" }]],
    ["a toggle that is not on or off", [{ ...edges, value: 1 }]],
    [
        "a choice of one",
        [{ ...graphics, options: graphics.options.slice(0, 1) }],
    ],
    [
        "a choice of seven",
        [
            {
                ...graphics,
                options: Array.from({ length: 7 }, (_, i) => ({
                    id: "o" + i,
                    label: "O",
                })),
                value: "o0",
            },
        ],
    ],
    ["a value that is not an option", [{ ...graphics, value: "ultra" }]],
    [
        "a repeated option",
        [{ ...graphics, options: [graphics.options[0], graphics.options[0]] }],
    ],
    ["a range outside its ends", [{ ...exposure, value: 2 }]],
    ["a range with no room", [{ ...exposure, min: 1.5 }]],
    ["a range of too many steps", [{ ...exposure, step: 0.001 }]],
    ["a range that is not a number", [{ ...exposure, value: "0" }]],
    ["a unit with markup", [{ ...exposure, unit: "<EV>" }]],
])("one bad entry refuses the whole list: %s", (_, list) => {
    expect(readGameSettings(list)).toBeNull();
});

test("a range reads with its step's decimals and its unit", () => {
    expect(rangeText(exposure as any)).toBe("0.3 EV");
    expect(
        rangeText({ ...exposure, step: 1, value: 2, unit: undefined } as any)
    ).toBe("2");
});
