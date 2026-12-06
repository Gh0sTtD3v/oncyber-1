/** @jest-environment node */
import {
    SPEEDBOAT,
    forwardSpeed,
    restingBoat,
    stepBoat,
    type BoatSpec,
    type BoatWorld,
} from "./boatPhysics";
import { HARBOUR_SWELL, maxWaveHeight, waveHeight } from "./waves";

const spec: BoatSpec = {
    ...SPEEDBOAT,
    bow: 18,
    stern: 13,
    halfBeam: 4.9,
    rideHeight: 2.3,
};
const flat: BoatWorld = { waterHeight: () => -2 };

function run(
    state = restingBoat(spec, 0, 0, 0, -2),
    input = { throttle: 0, steer: 0 },
    seconds = 1,
    world: BoatWorld = flat
) {
    let impact = 0;
    for (let t = 0; t < seconds; t += 1 / 60)
        impact = Math.max(impact, stepBoat(state, input, world, spec, 1 / 60));
    return { state, impact };
}

test("full throttle reaches a steady top speed along the bow", () => {
    const { state } = run(undefined, { throttle: 1, steer: 0 }, 30);
    const top = forwardSpeed(state);
    expect(top).toBeGreaterThan(18);
    expect(top).toBeLessThan(32);
    // heading 0: the bow points along +x
    expect(state.x).toBeGreaterThan(300);
    expect(Math.abs(state.z)).toBeLessThan(1e-6);
    const before = top;
    run(state, { throttle: 1, steer: 0 }, 5);
    expect(forwardSpeed(state)).toBeCloseTo(before, 1);
});

test("boost is faster, reverse is slower, and letting go coasts to a stop", () => {
    const cruise = forwardSpeed(
        run(undefined, { throttle: 1, steer: 0 }, 30).state
    );
    const boosted = forwardSpeed(
        run(undefined, { throttle: 1, steer: 0, boost: true } as any, 30).state
    );
    const astern = forwardSpeed(
        run(undefined, { throttle: -1, steer: 0 }, 30).state
    );
    expect(boosted).toBeGreaterThan(cruise * 1.2);
    expect(astern).toBeLessThan(0);
    expect(-astern).toBeLessThan(cruise * 0.8);
    const { state } = run(undefined, { throttle: 1, steer: 0 }, 10);
    run(state, { throttle: 0, steer: 0 }, 40);
    expect(Math.abs(forwardSpeed(state))).toBeLessThan(0.2);
});

test("steering to port turns the bow toward -z, and needs way on", () => {
    const { state } = run(undefined, { throttle: 1, steer: 1 }, 6);
    expect(state.heading).toBeGreaterThan(0.5);
    expect(state.z).toBeLessThan(-5);
    // it leans into the turn: port side down
    expect(state.roll).toBeLessThan(-0.01);
    const starboard = run(undefined, { throttle: 1, steer: -1 }, 6).state;
    expect(starboard.heading).toBeCloseTo(-state.heading, 5);
    // no throttle, no speed: the rudder does nothing
    const still = run(undefined, { throttle: 0, steer: 1 }, 6).state;
    expect(Math.abs(still.heading)).toBeLessThan(1e-6);
});

test("a turn sheds sideways slip instead of sliding for ever", () => {
    const { state } = run(undefined, { throttle: 1, steer: 0 }, 10);
    state.heading += Math.PI / 2; // spun on the spot
    run(state, { throttle: 0, steer: 0 }, 3);
    const across =
        state.vx * Math.sin(state.heading) + state.vz * Math.cos(state.heading);
    expect(Math.abs(across)).toBeLessThan(0.1);
});

test("the hull floats on the swell and tilts with it", () => {
    const sea: BoatWorld & { time: number } = {
        time: 0,
        waterHeight(x, z) {
            return -2 + waveHeight(HARBOUR_SWELL, x, z, this.time);
        },
    };
    const state = restingBoat(spec, 40, -25, 0.4, -2);
    const peak = maxWaveHeight(HARBOUR_SWELL);
    let tilted = 0;
    for (let i = 0; i < 60 * 40; i++) {
        sea.time = i / 60;
        stepBoat(state, { throttle: 0, steer: 0 }, sea, spec, 1 / 60);
        expect(state.y).toBeGreaterThan(-2 + spec.rideHeight - peak - 0.2);
        expect(state.y).toBeLessThan(-2 + spec.rideHeight + peak + 0.2);
        tilted = Math.max(tilted, Math.abs(state.pitch), Math.abs(state.roll));
    }
    expect(tilted).toBeGreaterThan(0.002);
    expect(tilted).toBeLessThan(0.2);
});

test("it stops at a wall instead of sailing through, and feels the hit", () => {
    const wallX = 60;
    const world: BoatWorld = {
        waterHeight: () => -2,
        blocked: (x) => x > wallX,
        wayOut: () => [-1, 0],
    };
    const { state, impact } = run(
        undefined,
        { throttle: 1, steer: 0 },
        20,
        world
    );
    expect(impact).toBeGreaterThan(5);
    expect(state.x + spec.bow).toBeLessThan(wallX + 1);
    expect(Number.isFinite(state.x + state.z + state.heading)).toBe(true);
});

test("past the limit it is steered back", () => {
    const world: BoatWorld = {
        waterHeight: () => -2,
        limit: { x: 0, z: 0, radius: 100 },
    };
    const { state } = run(undefined, { throttle: 1, steer: 0 }, 60, world);
    expect(Math.hypot(state.x, state.z)).toBeLessThan(160);
});

test("a long frame is taken in short steps and stays finite", () => {
    const state = restingBoat(spec, 0, 0, 0, -2);
    stepBoat(state, { throttle: 1, steer: 1 }, flat, spec, 5);
    for (const value of Object.values(state))
        expect(Number.isFinite(value)).toBe(true);
    // capped at a quarter second
    expect(forwardSpeed(state)).toBeLessThan(spec.thrust * 0.26);
    expect(stepBoat(state, { throttle: 1, steer: 0 }, flat, spec, NaN)).toBe(0);
});
