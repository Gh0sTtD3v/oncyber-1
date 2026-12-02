import { generateTrack } from "./src/track.js";
import { createRace, stepRace } from "./src/race.js";
const track = generateTrack({ seed: 1 });
console.log(track.loops);
const race = createRace(track, [{id:"a",kind:"cpu",skill:0.95}], { laps: 1 });
let last=null;
for (let t=0;t<60;t+=1/60){ stepRace(race,1/60,()=>null); const st=race.cars[0].state; for(const e of st.events){ if(["launch","respawn","land"].includes(e.type)) { const f=track.frame(st.s); console.log(race.clock.toFixed(2), e.type, "s", st.s.toFixed(1), "v", st.speed.toFixed(1), "kn", f.kn.toFixed(3), "upy", f.up.y.toFixed(2), "pos", st.pos.toArray().map(v=>v.toFixed(1)).join(","));} }
 if (st.air && Math.round(race.clock*60)%10===0) { const f=track.frame(st.s); }
}
