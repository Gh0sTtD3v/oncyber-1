import { LABEL_DEPTH } from "./galleryFrame";
import {
    fitPlacardRect,
    LABEL_UNITS,
    layoutGalleryLabel,
} from "./galleryLabelLayout";

// Every character 0.5 em wide: enough to check wrapping and order.
const measure = (font: string, text: string) =>
    Array.from(text).length * Number(font.match(/(\d+)px/)[1]) * 0.5;

const texts = (out: ReturnType<typeof layoutGalleryLabel>) =>
    out.lines.map((line) => line.text);

test("reads like a museum label: artist, italic title and year, then details", () => {
    const out = layoutGalleryLabel(
        {
            artist: "Ana Ruiz",
            artistNote: "Mexico City",
            title: "Jericho, The Last Light",
            year: "2022",
            medium: "Digital image on Ethereum",
            collection: "Jericho, No. 12",
        },
        measure
    );
    expect(texts(out)).toEqual([
        "Ana Ruiz",
        "Mexico City",
        "Jericho, The Last Light",
        ", 2022",
        "Digital image on Ethereum",
        "Jericho, No. 12",
    ]);
    const [artist, note, title, year, medium] = out.lines;
    expect(artist.font).toMatch(/^500 42px 'Oncyber Label'/);
    expect(title.font).toMatch(/^italic 400 34px/);
    // The year is upright and follows the title on its line.
    expect(year.font).toMatch(/^400 34px/);
    expect(year.y).toBe(title.y);
    expect(year.x).toBeGreaterThan(title.x + measure(title.font, title.text));
    // Quieter, smaller details below; each line lower than the last.
    expect(medium.size).toBeLessThan(title.size);
    expect(note.color).not.toBe(artist.color);
    for (let i = 1; i < out.lines.length; i++)
        if (i !== 3) expect(out.lines[i].y).toBeGreaterThan(out.lines[i - 1].y);
    expect(out.width).toBe(LABEL_UNITS);
    expect(out.height).toBeGreaterThan(out.lines.at(-1).y);
});

test("leads with the title when the artist is unknown", () => {
    const out = layoutGalleryLabel(
        { artist: "", title: "Jericho, The Last Light", medium: "Video" },
        measure
    );
    expect(texts(out)).toEqual(["Jericho, The Last Light", "Video"]);
    expect(out.lines[0].font).toMatch(/^italic 400 40px/);
});

test("wraps a long title and moves a year that no longer fits", () => {
    const out = layoutGalleryLabel(
        {
            artist: "Ana Ruiz",
            title: "A title with several words that need to wrap over the card",
            year: "2019–2021",
        },
        measure
    );
    const title = out.lines.filter((l) => l.font.startsWith("italic"));
    expect(title.length).toBeGreaterThan(1);
    const year = out.lines.at(-1);
    expect(year.text).toMatch(/2019/);
    for (const line of out.lines)
        expect(line.x + measure(line.font, line.text)).toBeLessThanOrEqual(
            out.width - 48 + 1
        );
});

test("prints the description and links small, links on one row when they fit", () => {
    const out = layoutGalleryLabel(
        {
            artist: "Lucía Muñoz",
            title: "Ceramic Study",
            description:
                "A glazed ceramic piece from a long study of public spaces. ".repeat(
                    6
                ),
            links: { x: "lucia", website: "lucia.example" },
        },
        measure
    );
    const description = out.lines.filter((l) => l.size === 23);
    expect(description.length).toBe(4);
    expect(description.at(-1).text).toMatch(/…$/);
    expect(out.icons.map((i) => i.icon)).toEqual(["x", "website"]);
    expect(out.icons[0].y).toBe(out.icons[1].y);
});

test("keeps the card's centre height but never drops below the frame", () => {
    const rect = { x: 1, y: -0.2, z: 0.02, w: 0.4, h: 0.2, floor: -0.5 };
    const tall = fitPlacardRect(rect, { width: 640, height: 640 });
    expect(tall.h).toBeCloseTo(0.4);
    expect(tall.y).toBeCloseTo(-0.2);
    expect(tall.z).toBeCloseTo(0.02 + 0.2 * LABEL_DEPTH);
    const taller = fitPlacardRect(rect, { width: 640, height: 1280 });
    expect(taller.y - taller.h / 2).toBeCloseTo(-0.5);
});
