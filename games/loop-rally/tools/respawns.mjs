import * as tumble from "tumble.js";
import { createRace, stepRace } from "../src/race.js";
import { generateTrack } from "../src/track.js";
await tumble.init();
const track = generateTrack({ seed: Number(process.argv[2]) });
console.log("loops", track.loops.map(l=>`${l.enter.toFixed(0)}-${l.exit.toFixed(0)}`).join(" "));
const race = createRace(track, Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, kind: "cpu", skill: 0.9 + i * 0.02 })), { laps: 2, tumble });
for (let t = 0; t < 200 && race.phase !== "finished"; t += 1 / 60) {
    stepRace(race, 1 / 60, () => null);
    for (const c of race.cars) for (const e of c.state.events) if (e.type === "respawn") console.log(t.toFixed(1), c.id, e.why, "at s", c.state.lastGround.toFixed(0));
}
