import { generateTrack } from "./src/track.js";
import { createRace, stepRace, standings } from "./src/race.js";
const track = generateTrack({ seed: 1 });
const racers = Array.from({length:6},(_,i)=>({id:"c"+i,name:"c"+i,kind:"cpu", skill: 0.92+i*0.015}));
const race = createRace(track, racers, { laps: 2 });
let launches=0, walls=0, resp=0, lands=0, maxAir=0;
const t0=performance.now();
for (let t=0;t<200 && race.phase!=="finished";t+=1/60){ stepRace(race,1/60,()=>null); for(const c of race.cars) for(const e of c.state.events){ if(e.type==="launch")launches++; if(e.type==="wall")walls++; if(e.type==="respawn")resp++; if(e.type==="land"){lands++; maxAir=Math.max(maxAir,e.airTime);} }
  if (race.cars.every(c=>c.finished)) break;}
console.log("ms", (performance.now()-t0).toFixed(0), "clock", race.clock.toFixed(1), "len", track.length.toFixed(0));
console.log(race.cars.map(c=>[c.name, c.finished, c.finishTime?.toFixed(1), c.lapTimes.map(x=>x.toFixed(1)).join("/"), c.state.speed.toFixed(1)]));
console.log({launches,walls,resp,lands,maxAir});
