import { parkWorker } from "./parkCast";
import { TOUR_GUIDE, TOUR_STOPS, tourLines } from "./parkTour";

test("Pip is on the staff, and only he gives the tour", () => {
    expect(parkWorker(TOUR_GUIDE)?.name).toBe("Pip");
    expect(tourLines(TOUR_GUIDE, "tour-boats")).toHaveLength(3);
    expect(tourLines("luna-gate", "tour-boats")).toBeNull();
    expect(tourLines(TOUR_GUIDE, "boats")).toBeNull();
    expect(tourLines(TOUR_GUIDE, "constructor")).toBeNull();
    expect(tourLines(TOUR_GUIDE, undefined)).toBeNull();
});

test("the walk has seven stops, and every bubble fits the shared bubble", () => {
    expect(TOUR_STOPS).toEqual([
        "tour-arch",
        "tour-stage",
        "tour-dreams",
        "tour-boats",
        "tour-tree",
        "tour-haring",
        "tour-wheel",
    ]);
    for (const stop of TOUR_STOPS) {
        const lines = tourLines(TOUR_GUIDE, stop);
        expect(lines.length).toBeGreaterThan(0);
        // The lobby's bubble holds 140 characters; replies split at 130.
        for (const line of lines) expect(line.length).toBeLessThanOrEqual(130);
    }
});

test("the opening names the park's maker and the first artist, spelled right", () => {
    const opening = tourLines(TOUR_GUIDE, "tour-arch").join(" ");
    expect(opening).toContain("André Heller");
    expect(opening).toContain("1987");
    expect(opening).toContain("Sonia Delaunay");
    // Pip introduces himself first, then the story: one summer, 44
    // containers, 35 years, Drake's company, and nobody rode them until now.
    const arch = tourLines(TOUR_GUIDE, "tour-arch");
    expect(arch[0]).toBe("Hey, I'm Pip, and I'll be your tour guide today.");
    expect(opening).toMatch(
        /one summer.*44 shipping containers.*35 years.*Drake.*Until today/
    );
    // Nothing about the origin is said twice.
    expect(opening.match(/1987/g)).toHaveLength(1);
    // What is not original is said as such.
    expect(tourLines(TOUR_GUIDE, "tour-dreams").join(" ")).toMatch(
        /inspired by Arik Brauer.*our own/
    );
    expect(tourLines(TOUR_GUIDE, "tour-boats").join(" ")).toMatch(
        /Attersee.*We turned it into a game/
    );
});
