/** Half the roof's side, in metres. The parapet stands on this line. */
export const ROOF = 11;
/** The sculpture's plinth: nobody walks through it. */
export const PLINTH = 1.4;

/** Keep the walker on the roof and out of the plinth. */
export function keepOnRoof(state) {
    const edge = ROOF - 0.6;
    state.x = Math.max(-edge, Math.min(edge, state.x));
    state.z = Math.max(-edge, Math.min(edge, state.z));
    const d = Math.hypot(state.x, state.z);
    const r = PLINTH;
    if (d < r) {
        const k = d > 1e-4 ? r / d : 1;
        state.x = d > 1e-4 ? state.x * k : r;
        state.z = d > 1e-4 ? state.z * k : 0;
    }
    return state;
}
