import { generateTrack } from "./src/track.js";
import { createCarState, stepCar } from "./src/drive.js";
const track = generateTrack({ seed: 1 });
const car = createCarState({ s: 790, x: 0, speed: 52 });
const near={};
for (let i=0;i<120;i++){ stepCar(track, car, {throttle:1}, 1/60); if (car.air || i%20==0) { track.nearest(car.pos, car.s, 50, near); console.log(i, car.air, car.s.toFixed(1), "h", near.height.toFixed(2), "lat", near.lateral.toFixed(2), "y", car.pos.y.toFixed(2), "vy", car.vel.y.toFixed(1), car.events.map(e=>e.type).join()); } }
