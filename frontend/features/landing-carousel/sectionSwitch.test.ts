import {
    placeFilter,
    placeSwitch,
    stepSeparation,
    SWITCH_EASE_MS,
    SWITCH_GAP,
    SWITCH_SETTLE_MS,
} from "./sectionSwitch";

const items = (templatesAt: number) => [
    { width: 80, natural: 100, y: 0 },
    { width: 70, natural: templatesAt, y: 4 },
];
const frame = (separated: number) => ({
    left: 100,
    top: 10,
    right: 1000,
    separated,
});

describe("section switch", () => {
    it("sits side by side at rest", () => {
        const placed = placeSwitch(items(600), frame(0));
        expect(placed.map((item) => item.x)).toEqual([
            100,
            100 + 80 + SWITCH_GAP,
        ]);
        expect(placed.every((item) => item.y === 10)).toBe(true);
    });

    it("comes apart while scrolling: rides, or waits at the right", () => {
        expect(placeSwitch(items(600), frame(1))[1]).toEqual({ x: 600, y: 4 });
        expect(placeSwitch(items(2000), frame(1))[1].x).toBe(1000 - 70);
        expect(placeSwitch(items(2000), frame(1))[0].x).toBe(100);
    });

    it("docks beside the first label once its section reaches the left", () => {
        expect(placeSwitch(items(-400), frame(1))[1]).toEqual({
            x: 100 + 80 + SWITCH_GAP,
            y: 10,
        });
    });

    it("separates while moving and rejoins after scrolling stops", () => {
        const state = { value: 0, lastMove: -Infinity, lastTime: 0 };
        stepSeparation(state, SWITCH_EASE_MS, true);
        expect(state.value).toBe(1);
        expect(
            stepSeparation(state, SWITCH_EASE_MS + SWITCH_SETTLE_MS / 2, false)
                .value
        ).toBeLessThan(1 + 1e-9);
        let now = SWITCH_EASE_MS + SWITCH_SETTLE_MS + 1;
        stepSeparation(state, now, false);
        now += SWITCH_EASE_MS;
        const rest = stepSeparation(state, now, false);
        expect(rest).toEqual({ value: 0, animating: false });
        expect(stepSeparation(state, now, true, true).value).toBe(1);
    });

    it("keeps room after a label for its section's filters", () => {
        const [first, second] = items(-400);
        const placed = placeSwitch(
            [{ ...first, after: 200 }, second],
            frame(0)
        );
        expect(placed[1].x).toBe(100 + 80 + SWITCH_GAP + 200);
    });

    it("rests a section's filters at the page edge", () => {
        const at = (scrolled: number) =>
            placeFilter({ scrolled, span: 5, edge: 100 });
        // At the page edge from the start, and while the section scrolls.
        expect(at(0)).toEqual({ x: 100, opacity: 1 });
        expect(at(3)).toEqual({ x: 100, opacity: 1 });
        // Gone once the next section reaches the left edge.
        expect(at(4.5).opacity).toBe(0.5);
        expect(at(5).opacity).toBe(0);
        // A later section's filters come in as it reaches the edge.
        expect(at(-1).opacity).toBe(0);
        expect(at(-0.5).opacity).toBe(0.5);
    });
});
