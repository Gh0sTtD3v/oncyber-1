// Races between CPU cars, every car a tumble body (src/physics.js), run to
// the end: through the loops, with laps counted and standings in order.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as tumble from "tumble.js";
import { createCarState } from "../src/drive.js";
import {
    addCarBody,
    afterStep,
    createRacePhysics,
    driveCar,
} from "../src/physics.js";
import { createRace, disposeRace, standings, stepRace } from "../src/race.js";
import { generateTrack } from "../src/track.js";

await tumble.init();

function run(seed, laps = 2) {
    const track = generateTrack({ seed });
    const racers = Array.from({ length: 6 }, (_, i) => ({
        id: `c${i}`,
        name: `c${i}`,
        kind: "cpu",
        skill: 0.9 + i * 0.02,
    }));
    const race = createRace(track, racers, { laps, tumble });
    const events = [];
    for (let t = 0; t < 240 && race.phase !== "finished"; t += 1 / 60) {
        stepRace(race, 1 / 60, () => null);
        for (const c of race.cars) events.push(...c.state.events);
    }
    disposeRace(race);
    return { track, race, events };
}

for (const seed of [7, 42, 1234]) {
    test(`track ${seed}: six CPU cars finish two laps`, () => {
        const { race, events } = run(seed);
        assert.equal(race.phase, "finished");
        assert.ok(race.cars.every((c) => c.finished));
        // Physics crashes happen; a car sent back is rare.
        const sentBack = events.filter((e) => e.type === "respawn").length;
        assert.ok(sentBack <= 8, `${sentBack} respawns`);
        const order = standings(race);
        for (let i = 1; i < order.length; i++)
            assert.ok(order[i].finishTime >= order[i - 1].finishTime);
        for (const c of race.cars) assert.equal(c.lapTimes.length, 2);
    });
}

/** One car alone on a track, driven by a fixed input. */
function alone(seed, s, speed, input, seconds, each) {
    const track = generateTrack({ seed });
    const physics = createRacePhysics(tumble, track);
    const car = { id: "p", state: createCarState({ s, speed }) };
    addCarBody(physics, car, 0);
    const seen = new Set();
    for (let i = 0; i < 60 * seconds; i++) {
        car.state.events.length = 0;
        driveCar(physics, car.state, input);
        physics.world.step();
        afterStep(physics, [car], []);
        for (const e of car.state.events) seen.add(e.type);
        each?.(car.state);
    }
    physics.dispose();
    return { track, car: car.state, seen };
}

test("a fast car goes round a loop on its wheels", () => {
    const track = generateTrack({ seed: 7 });
    const loop = track.loops[0];
    let minUp = 1;
    let airborne = 0;
    const { car } = alone(
        7,
        loop.enter - 20,
        50,
        { throttle: 1 },
        2.5,
        (st) => {
            if (st.air) airborne++;
            minUp = Math.min(minUp, st.up.y);
        },
    );
    assert.ok(minUp < -0.9, "upside down at the top");
    assert.ok(airborne < 10, `airborne ${airborne} steps`);
    assert.ok(car.distance > loop.exit - loop.enter, "through the loop");
});

test("a car too slow for a loop rolls back out of it on its wheels", () => {
    const track = generateTrack({ seed: 7 });
    const loop = track.loops[0];
    let highest = 0;
    const { car } = alone(7, loop.enter + 2, 22, { throttle: 0 }, 8, (st) => {
        highest = Math.max(highest, track.delta(loop.enter, st.s));
    });
    assert.ok(highest < (loop.exit - loop.enter) / 2, "never over the top");
    assert.ok(track.delta(car.s, loop.enter) > 0, "back before the loop");
    assert.equal(car.grounded, 4);
    assert.ok(car.up.y > 0.5);
});

test("a car settles on its springs on the grid", () => {
    const { car } = alone(7, 100, 0, { hold: true }, 2);
    assert.ok(car.grounded === 4);
    assert.ok(Math.abs(car.height - 0.8) < 0.15, `height ${car.height}`);
    assert.ok(Math.abs(car.speed) < 0.5);
});
