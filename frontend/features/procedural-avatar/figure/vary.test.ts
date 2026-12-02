/** @jest-environment node */
import * as THREE from "three/webgpu";
import { shapeKeyOf } from "./make";
import { STAGEHAND_STYLE, USHER_STYLE } from "./style";
import {
    DEEPEST_SKIN,
    FAIREST_SKIN,
    FIGURE_BODIES,
    HEIGHT_SPREAD,
    SKIN_SPREAD,
    bodyOf,
    builtAs,
    complexionOf,
    variedFigure,
    variedLook,
} from "./vary";

/** How light a colour looks, 0 to 1. */
const light = (hex: string) => {
    const { r, g, b } = new THREE.Color(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const SEEDS = Array.from({ length: 600 }, (_, i) => i + 1);

describe("a character as another person", () => {
    it("is the character as drawn for no variation", () => {
        expect(variedFigure(STAGEHAND_STYLE, 0)).toBe(STAGEHAND_STYLE);
        expect(bodyOf(0)).toEqual({ body: FIGURE_BODIES[0], tall: 1 });
        expect(complexionOf(0)).toBe(0);
    });

    it("is the same person each time, and another for another number", () => {
        const one = variedFigure(STAGEHAND_STYLE, 7);
        expect(variedFigure(STAGEHAND_STYLE, 7)).toEqual(one);
        expect(variedFigure(STAGEHAND_STYLE, 8)).not.toEqual(one);
        expect(bodyOf(7)).toEqual(bodyOf(7));
    });

    it("has the look its number gives, whatever its body", () => {
        for (const seed of [3, 41, 500]) {
            const person = variedFigure(STAGEHAND_STYLE, seed);
            const look = variedLook(STAGEHAND_STYLE, seed);
            expect(person.skin).toEqual(look.skin);
            expect(person.hair).toEqual(look.hair);
            expect(person.eyes).toEqual(look.eyes);
            // And its character's face and hair, whatever its build.
            expect({ ...person.shape, build: null }).toEqual({
                ...STAGEHAND_STYLE.shape,
                build: null,
            });
        }
    });
});

describe("the bodies a character comes in", () => {
    it("are few shapes, however many people there are", () => {
        for (const style of [STAGEHAND_STYLE, USHER_STYLE]) {
            const shapes = new Set(
                SEEDS.map((seed) => shapeKeyOf(variedFigure(style, seed)))
            );
            expect(shapes.size).toBe(FIGURE_BODIES.length);
            // One of them is the character as drawn.
            expect(shapes.has(shapeKeyOf(style))).toBe(true);
        }
    });

    it("each turn up about as often as they are said to", () => {
        const all = FIGURE_BODIES.reduce((sum, body) => sum + body.share, 0);
        const found = new Map<string, number>();
        for (const seed of SEEDS) {
            const { name } = bodyOf(seed).body;
            found.set(name, (found.get(name) ?? 0) + 1);
        }
        for (const body of FIGURE_BODIES) {
            const share = (found.get(body.name) ?? 0) / SEEDS.length;
            expect(Math.abs(share - body.share / all)).toBeLessThan(0.06);
        }
    });

    it("are a slight way off the character: a few parts in a hundred", () => {
        for (const body of FIGURE_BODIES) {
            for (const by of Object.values(body.frame ?? {})) {
                expect(by).toBeGreaterThan(0.9);
                expect(by).toBeLessThan(1.1);
            }
            expect(Math.abs(body.muscle ?? 0)).toBeLessThanOrEqual(0.25);
            expect(body.fat ?? 0).toBeGreaterThanOrEqual(0);
            expect(body.fat ?? 0).toBeLessThanOrEqual(0.4);
        }
    });

    it("are put on a character's build: flesh added, frame multiplied", () => {
        const build = { amount: 0.5, arms: 1.2, muscle: 0.25 };
        expect(builtAs(build, FIGURE_BODIES[0])).toBe(build);
        expect(builtAs(undefined, FIGURE_BODIES[0])).toBeUndefined();
        const made = builtAs(
            { ...build, frame: { arms: 1.1, hips: 0.9 } },
            {
                name: "a body",
                share: 1,
                muscle: -0.4,
                fat: 0.3,
                frame: { arms: 0.9, chest: 1.05 },
            }
        );
        // What the character's build says of proportions stands.
        expect(made.amount).toBe(0.5);
        expect(made.arms).toBe(1.2);
        // Its sliders stay sliders.
        expect(made.muscle).toBe(0);
        expect(made.fat).toBeCloseTo(0.3, 9);
        expect(made.frame.arms).toBeCloseTo(0.99, 9);
        expect(made.frame.hips).toBe(0.9);
        expect(made.frame.chest).toBe(1.05);
        // A body on a character with no build of its own.
        expect(builtAs(undefined, { name: "b", share: 1, fat: 0.2 })).toEqual({
            muscle: 0,
            fat: 0.2,
            frame: {},
        });
    });
});

describe("how tall a person stands", () => {
    it("is within a little of its character, most near the middle", () => {
        const talls = SEEDS.map((seed) => bodyOf(seed).tall);
        for (const tall of talls) {
            expect(tall).toBeGreaterThanOrEqual(1 - HEIGHT_SPREAD);
            expect(tall).toBeLessThanOrEqual(1 + HEIGHT_SPREAD);
        }
        const near = talls.filter(
            (tall) => Math.abs(tall - 1) < HEIGHT_SPREAD / 2
        );
        expect(near.length).toBeGreaterThan(talls.length * 0.6);
        expect(Math.min(...talls)).toBeLessThan(1 - HEIGHT_SPREAD * 0.7);
        expect(Math.max(...talls)).toBeGreaterThan(1 + HEIGHT_SPREAD * 0.7);
    });
});

describe("a person's complexion", () => {
    it("lies between the fairest skin and the deepest, by its number", () => {
        const own = light(STAGEHAND_STYLE.skin.tone);
        expect(light(FAIREST_SKIN)).toBeGreaterThan(own);
        expect(light(DEEPEST_SKIN)).toBeLessThan(own);
        let [fairest, deepest] = [own, own];
        for (const seed of SEEDS) {
            const towards = complexionOf(seed);
            expect(Math.abs(towards)).toBeLessThanOrEqual(SKIN_SPREAD);
            const { tone, blush } = variedLook(STAGEHAND_STYLE, seed).skin;
            for (const colour of [tone, blush])
                expect(colour).toMatch(/^#[0-9a-f]{6}$/);
            const is = light(tone);
            // Fairer than its character's own one way, deeper the other.
            if (towards < -0.1) expect(is).toBeGreaterThan(own);
            if (towards > 0.1) expect(is).toBeLessThan(own);
            expect(is).toBeLessThan(light(FAIREST_SKIN) + 0.03);
            expect(is).toBeGreaterThan(light(DEEPEST_SKIN) - 0.03);
            fairest = Math.max(fairest, is);
            deepest = Math.min(deepest, is);
        }
        // And people are spread over most of the way between.
        expect(fairest - own).toBeGreaterThan(
            (light(FAIREST_SKIN) - own) * SKIN_SPREAD * 0.8
        );
        expect(own - deepest).toBeGreaterThan(
            (own - light(DEEPEST_SKIN)) * SKIN_SPREAD * 0.8
        );
    });

    it("stays skin: no greyer and no more vivid than the ends it runs between", () => {
        const vivid = (hex: string) => {
            const hsl = { h: 0, s: 0, l: 0 };
            new THREE.Color(hex).getHSL(hsl, THREE.SRGBColorSpace);
            return hsl;
        };
        const ends = [
            FAIREST_SKIN,
            DEEPEST_SKIN,
            STAGEHAND_STYLE.skin.tone,
        ].map(vivid);
        const least = Math.min(...ends.map((end) => end.s));
        const most = Math.max(...ends.map((end) => end.s));
        for (const seed of SEEDS.slice(0, 200)) {
            const { h, s } = vivid(variedLook(STAGEHAND_STYLE, seed).skin.tone);
            // Between red and yellow, as skin is.
            expect(h).toBeGreaterThan(0.02);
            expect(h).toBeLessThan(0.1);
            expect(s).toBeGreaterThan(least * 0.8);
            expect(s).toBeLessThan(most * 1.25);
        }
    });

    it("deepens a blush with the skin it shows on", () => {
        const fair = SEEDS.find((seed) => complexionOf(seed) < -0.5);
        const deep = SEEDS.find((seed) => complexionOf(seed) > 0.5);
        const blush = (seed: number) =>
            light(variedLook(STAGEHAND_STYLE, seed).skin.blush);
        expect(blush(fair)).toBeGreaterThan(light(STAGEHAND_STYLE.skin.blush));
        expect(blush(deep)).toBeLessThan(light(STAGEHAND_STYLE.skin.blush));
    });
});
