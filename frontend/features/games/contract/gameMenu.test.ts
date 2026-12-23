import { readGameMenu } from "./gameMenu";

const row = { id: "trail-1", label: "Map" };
test("the page keeps only text, order and unique keys, including for an empty menu", () => {
    expect(readGameMenu([])).toEqual([]);
    expect(
        readGameMenu([
            {
                ...row,
                label: " Map ",
                href: "https://example.org",
                icon: "mock",
            },
        ])
    ).toEqual([row]);
    const items = Array.from({ length: 5 }, (_, i) => ({
        id: "item-" + i,
        label: "🎵".repeat(31) + i,
    }));
    expect(readGameMenu(items)).toEqual(items);
    expect(readGameMenu([...items, row])).toBeNull();
});

test("a malformed row rejects the entire menu", () => {
    for (const value of [
        null,
        row,
        [null],
        [row, row],
        ...["", "5", "game:menu", "A", "a".repeat(33), 3].map((id) => [
            { ...row, id },
        ]),
        ...[" ", "a".repeat(33), "\nMap", "A\u202eB", "<img>", 12].map(
            (label) => [row, { id: "new", label }]
        ),
    ])
        expect(readGameMenu(value)).toBeNull();
});
