// Approach the sculpture at an angle so each step slides along its plinth.
import { PLINTH, keepOnRoof } from "../src/rules.js";

export const action = "up";

export default function step(
    state = { x: PLINTH * 0.6, z: PLINTH * 0.8 },
    input,
    seconds
) {
    state.z -= input.up * seconds;
    return keepOnRoof(state);
}
