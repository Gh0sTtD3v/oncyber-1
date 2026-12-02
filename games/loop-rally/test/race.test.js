// Races between CPU cars run to the end: through the loops without falling,
// with laps counted and standings in order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCarState, stepCar } from "../src/drive.js";
import { createRace, standings, stepRace } from "../src/race.js";
import { generateTrack } from "../src/track.js";

function run(seed, laps = 2) {
    const track = generateTrack({ seed });
    const racers = Array.from({ length: 6 }, (_, i) => ({
        id: `c${i}`,
        name: `c${i}`,
        kind: "cpu",
        skill: 0.9 + i * 0.02,
    }));
    const race = createRace(track, racers, { laps });
    const events = [];
    for (let t = 0; t < 240 && race.phase !== "finished"; t += 1 / 60) {
        stepRace(race, 1 / 60, () => null);
        for (const c of race.cars) events.push(...c.state.events);
    }
    return { track, race, events };
}

for (const seed of [7, 42, 1234]) {
    test(`track ${seed}: six CPU cars finish two laps, none falls off`, () => {
        const { race, events } = run(seed);
        assert.equal(race.phase, "finished");
        assert.ok(race.cars.every((c) => c.finished));
        assert.equal(events.filter((e) => e.type === "respawn").length, 0);
        const order = standings(race);
        for (let i = 1; i < order.length; i++)
            assert.ok(order[i].finishTime >= order[i - 1].finishTime);
        for (const c of race.cars) assert.equal(c.lapTimes.length, 2);
    });
}

test("a car too slow for a loop falls off it and ends up back on the road", () => {
    const track = generateTrack({ seed: 7 });
    const loop = track.loops[0];
    const car = createCarState({ s: loop.enter + 2, speed: 30 });
    const seen = new Set();
    for (let i = 0; i < 60 * 8; i++) {
        car.events.length = 0;
        stepCar(track, car, { throttle: 0 }, 1 / 60);
        for (const e of car.events) seen.add(e.type);
        // Never crawling upside down.
        if (!car.air)
            assert.ok(
                car.up.y > -0.5 || Math.abs(car.speed) > 10,
                `stuck at ${car.s}`,
            );
    }
    assert.ok(seen.has("launch"));
    assert.ok(seen.has("land") || seen.has("respawn"));
    assert.ok(!car.air);
});

test("a fast car goes round a loop on the road", () => {
    const track = generateTrack({ seed: 7 });
    const loop = track.loops[0];
    const car = createCarState({ s: loop.enter - 20, speed: 55 });
    let minUp = 1;
    for (let i = 0; i < 60 * 3; i++) {
        stepCar(track, car, { throttle: 1 }, 1 / 60);
        assert.ok(!car.air, `airborne at ${car.s}`);
        minUp = Math.min(minUp, car.up.y);
    }
    assert.ok(minUp < -0.9, "upside down at the top");
});
