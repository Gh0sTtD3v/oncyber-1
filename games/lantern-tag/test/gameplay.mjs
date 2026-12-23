// Start one small step outside the first lit lantern's reach.
import {
    POSTS,
    REACH,
    catchLantern,
    createRound,
    stepRound,
    touching,
} from "../src/round.js";

export const action = "up";

export default function step(
    state = {
        round: createRound({ id: "round-1", seed: 7, players: ["self"] }),
        z: POSTS[0][1] + REACH + 0.01,
    },
    input,
    seconds
) {
    const { round } = state;
    state.z -= input.up * seconds;
    stepRound(round, seconds);
    for (const post of touching(round, [POSTS[0][0], state.z]))
        catchLantern(round, "self", post, round.lit[post]);
    return state;
}
