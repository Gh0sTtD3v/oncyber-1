import {
    STEP,
    STICK,
    easeStep,
    readSticks,
    stickPush,
    turnStep,
    walkFactor,
} from "./vrComfort";

describe("stickPush", () => {
    test("a drifting stick is at rest", () => {
        expect(stickPush(0, 0)).toEqual({ x: 0, z: 0 });
        expect(stickPush(0.05, -0.1)).toEqual({ x: 0, z: 0 });
        expect(stickPush(STICK.DEAD_ZONE, 0)).toEqual({ x: 0, z: 0 });
    });

    test("then grows from nothing to a full push, in the stick's direction", () => {
        expect(stickPush(0, 1)).toEqual({ x: 0, z: 1 });
        expect(stickPush(0, -0.6).z).toBeCloseTo(-0.5);
        const diagonal = stickPush(Math.SQRT1_2, Math.SQRT1_2);
        expect(diagonal.x).toBeCloseTo(Math.SQRT1_2);
        expect(diagonal.z).toBeCloseTo(Math.SQRT1_2);
        // past the rim (some sticks read a little over 1): a full push
        expect(Math.hypot(...Object.values(stickPush(1, 1)))).toBeCloseTo(1);
    });
});

describe("turnStep", () => {
    test("one step per push aside, to the side pushed", () => {
        let state = turnStep(true, 0.9);
        expect(state).toEqual({ armed: false, turn: -STICK.TURN });
        // held: no more turns
        state = turnStep(state.armed, 1);
        expect(state.turn).toBe(0);
        state = turnStep(state.armed, 0.5);
        expect(state).toEqual({ armed: false, turn: 0 });
        // back near the middle: the next push turns again, to the left
        state = turnStep(state.armed, 0.1);
        expect(state).toEqual({ armed: true, turn: 0 });
        expect(turnStep(state.armed, -0.7)).toEqual({
            armed: false,
            turn: STICK.TURN,
        });
    });

    test("a small push does not turn", () => {
        expect(turnStep(true, 0.4)).toEqual({ armed: true, turn: 0 });
        expect(turnStep(true, NaN)).toEqual({ armed: true, turn: 0 });
    });
});

describe("readSticks", () => {
    const left = (x, z) => ({ hand: "left", x, z });
    const right = (x, z) => ({ hand: "right", x, z });

    test("the left stick walks any way, the right one only turns", () => {
        const read = readSticks([left(1, 0), right(0, 1)], true);
        expect(read.walk).toEqual({ x: 1, z: 0 });
        expect(read.turn).toBe(0);

        const turning = readSticks([right(-1, 0), left(0, 0)], true);
        expect(turning.walk).toEqual({ x: 0, z: 0 });
        expect(turning.turn).toBe(STICK.TURN);
        expect(turning.armed).toBe(false);
    });

    test("sticks at rest neither walk nor turn", () => {
        const read = readSticks([left(0.1, 0.12), right(0.15, -0.1)], true);
        expect(read).toEqual({ walk: { x: 0, z: 0 }, turn: 0, armed: true });
    });

    test("one controller walks ahead and back, and turns", () => {
        expect(readSticks([right(0, -1)], true).walk).toEqual({ x: 0, z: -1 });
        const read = readSticks([left(0.9, 0.1)], true);
        expect(read.walk).toEqual({ x: 0, z: 0 });
        expect(read.turn).toBe(-STICK.TURN);
    });

    test("without hands named, the second stick turns", () => {
        const read = readSticks(
            [
                { x: 0, z: 1 },
                { x: 1, z: 1 },
            ],
            true,
        );
        expect(read.walk).toEqual({ x: 0, z: 1 });
        expect(read.turn).toBe(-STICK.TURN);
    });

    test("no sticks, nothing", () => {
        expect(readSticks([], false)).toEqual({
            walk: { x: 0, z: 0 },
            turn: 0,
            armed: true,
        });
    });
});

describe("walkFactor", () => {
    // physics settles at speed * factor * pace units a second
    const PACE = 0.0919;
    const metresPerSecond = (speed, scale) =>
        (speed * walkFactor(speed, scale, PACE) * PACE) / scale;

    test("a full push walks the same in every space", () => {
        // a space in metres at the default speed, and an older one
        // (17 units to a person's eyes, speed 450: about 4 m/s on foot)
        expect(metresPerSecond(100, 1)).toBeCloseTo(STICK.WALK);
        expect(metresPerSecond(450, 17 / 1.65)).toBeCloseTo(STICK.WALK);
    });

    test("odd inputs leave the space's speed alone", () => {
        expect(walkFactor(0, 1, PACE)).toBe(1);
        expect(walkFactor(100, NaN, PACE)).toBe(1);
    });
});

describe("easeStep", () => {
    test("a step up shows as an ease, not a jolt", () => {
        // the body rises 0.3 at once; the eyes trail and catch up
        let offset = easeStep(0, 0.3, 1 / 72, 1);
        expect(offset).toBeLessThan(-0.25);
        let frames = 1;
        while (offset < -0.03) {
            offset = easeStep(offset, 0, 1 / 72, 1);
            frames++;
        }
        // settled to within a tenth in about two time constants
        expect(frames / 72).toBeGreaterThan(STEP.EASE * 1.5);
        expect(frames / 72).toBeLessThan(STEP.EASE * 3.5);
    });

    test("standing still, there is nothing to ease", () => {
        expect(easeStep(0, 0, 1 / 72, 1)).toBe(0);
        // and an ease settles to exactly nothing
        let offset = easeStep(0, 0.3, 1 / 72, 1);
        for (let i = 0; i < 300; i++) offset = easeStep(offset, 0, 1 / 72, 1);
        expect(offset).toBe(0);
    });

    test("a long fall trails by no more than STEP.MAX metres", () => {
        let offset = 0;
        for (let i = 0; i < 100; i++) offset = easeStep(offset, -0.4, 1 / 72, 10);
        expect(offset).toBeGreaterThan(0);
        expect(offset).toBeLessThanOrEqual(STEP.MAX * 10);
    });

    test("bad numbers keep the eyes where the body is, or near", () => {
        expect(easeStep(NaN, 0.1, 0.01, 1)).toBe(0);
        const offset = easeStep(0, Infinity, 0.01, 1);
        expect(offset).toBeLessThan(0);
        expect(offset).toBeGreaterThanOrEqual(-STEP.MAX);
    });
});
