// Development: run a CPU race and print how it went.
import * as tumble from "tumble.js";
import { createRace, standings, stepRace } from "../src/race.js";
import { generateTrack } from "../src/track.js";
await tumble.init();
const seed = Number(process.argv[2] || 7), laps = Number(process.argv[3] || 2);
const track = generateTrack({ seed });
const racers = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, name: `c${i}`, kind: "cpu", skill: 0.9 + i * 0.02 }));
const race = createRace(track, racers, { laps, tumble });
const counts = {};
let t = 0;
for (; t < 300 && race.phase !== "finished"; t += 1 / 60) {
    stepRace(race, 1 / 60, () => null);
    for (const c of race.cars) for (const e of c.state.events) counts[e.type] = (counts[e.type] || 0) + 1;
    if (Math.abs(t % 10) < 1/60) { const c = race.cars[0].state; console.log(t.toFixed(0), c.s.toFixed(0), c.x.toFixed(1), c.speed.toFixed(1), c.air, c.grounded, c.height?.toFixed(2)); }
}
console.log("phase", race.phase, "t", t.toFixed(1), "len", track.length.toFixed(0), counts);
for (const c of standings(race)) console.log(c.id, c.finished, c.finishTime?.toFixed(1), c.lapTimes.map((x) => x.toFixed(1)).join(" "));
