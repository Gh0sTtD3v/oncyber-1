// @ts-check

/**
 * Moving, and being someone, in VR on a headset used without controllers.
 *
 * Moving by looking: a headset with no controller in hand and no button that
 * reaches the page (a Quest 2 with its controllers put down sends no input
 * at all) can only move by looking. Look steadily at a spot on the floor for
 * `FLOOR_DWELL.HOLD` seconds and you move there; the cursor fills as you
 * look. After a move, the head has to turn before the next one counts, so a
 * look held ahead does not carry you on and on.
 *
 * Scale: spaces are drawn in units of their own (older spaces about 1.6
 * units to a metre), and a headset draws one unit as one metre, so in those
 * spaces a visitor felt small. `vrWorldScale` sizes the visitor's view so
 * that their eyes feel at a person's height above the floor.
 *
 * Body: the visitor's avatar stands a little behind their eyes, turns with
 * the head, lazily, and is drawn without its head (the eyes are there), so
 * looking down shows shoulders, chest, legs and feet, and nothing clips.
 *
 * Pure, so it can be tested without a headset: vrcontrols/index.js measures
 * and acts.
 *
 * @typedef {{ x: number, y: number, z: number }} Direction
 * @typedef {{ anchor: Direction | null, held: number, armed: boolean, rearmFrom: Direction | null }} FloorDwellState
 */

const DEGREE = Math.PI / 180;

export const FLOOR_DWELL = {
    /** Seconds of looking at one spot of floor that move you there. */
    HOLD: 1.5,
    /** A head move bigger than this (radians) starts the count again. */
    STEADY: 4 * DEGREE,
    /** After a move, how far the head turns before the next one counts. */
    REARM: 10 * DEGREE,
};

/** @type { FloorDwellState } */
export const FLOOR_DWELL_START = Object.freeze({
    anchor: null,
    held: 0,
    armed: true,
    rearmFrom: null,
});

/** @param { Direction } a @param { Direction } b */
function angleBetween(a, b) {
    return Math.acos(
        Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))
    );
}

/** @param { Direction } d */
const copy = ({ x, y, z }) => ({ x, y, z });

/**
 * One frame of looking at the floor.
 *
 * @param { FloorDwellState } state
 * @param {{ look: Direction, onFloor: boolean, dt: number }} event - `look`:
 *   the head's forward direction (unit); `onFloor`: it points at floor one
 *   can move to
 * @returns {{ state: FloorDwellState, progress: number, move: boolean }}
 *   `progress`: 0 to 1, for the cursor; `move`: move to the spot now
 */
export function stepFloorDwell(state, { look, onFloor, dt }) {
    if (!state.armed) {
        const turned =
            state.rearmFrom === null ||
            angleBetween(state.rearmFrom, look) > FLOOR_DWELL.REARM;
        if (!turned) return { state, progress: 0, move: false };
        state = FLOOR_DWELL_START;
    }
    if (!onFloor) {
        const rest = state.anchor === null ? state : FLOOR_DWELL_START;
        return { state: rest, progress: 0, move: false };
    }
    if (
        state.anchor === null ||
        angleBetween(state.anchor, look) > FLOOR_DWELL.STEADY
    ) {
        return {
            state: { ...state, anchor: copy(look), held: 0 },
            progress: 0,
            move: false,
        };
    }
    const held = state.held + dt;
    if (held >= FLOOR_DWELL.HOLD) {
        return {
            state: {
                anchor: null,
                held: 0,
                armed: false,
                rearmFrom: copy(look),
            },
            progress: 1,
            move: true,
        };
    }
    return {
        state: { ...state, held },
        progress: held / FLOOR_DWELL.HOLD,
        move: false,
    };
}

/**
 * How many indices of a RingGeometry with one ring of `segments` segments
 * draw the share `progress` of it: each segment is two triangles, six
 * indices, listed in order round the circle.
 * @param { number } progress 0 to 1
 * @param { number } segments
 */
export function ringArcIndices(progress, segments) {
    const share = Math.min(1, Math.max(0, progress || 0));
    return Math.round(share * segments) * 6;
}

/** Metres: where a standing person's eyes are. */
export const EYE_METRES = 1.65;

/** The most units of a space to a metre (an eye 26 units up). */
export const VR_SCALE_MAX = 16;

/**
 * How many units of the space make a metre in the headset: the space's eye
 * height (units above the floor) over a person's. Kept within reason for
 * spaces with odd heights. Older spaces put the eyes 11 to 22 units up, so
 * up to about 13 units make a metre; held to 4, as it was, a visitor there
 * felt 3 to 5 metres tall.
 *
 * @param { number } eyeHeight - world units
 */
export function vrWorldScale(eyeHeight) {
    if (!(eyeHeight > 0)) return 1;
    return Math.min(VR_SCALE_MAX, Math.max(0.5, eyeHeight / EYE_METRES));
}

export const BODY = {
    /** The body stands this share of its height behind the eyes. */
    BACK: 0.12,
    /** Share of a body's height at its eyes, below the top of the head. */
    EYES: 0.93,
    /** Share of its height above which the body is not drawn (just under the chin): no head in view. */
    NECK: 0.86,
    /** The head turns this far (radians) before the body follows. */
    TWIST: 40 * DEGREE,
};

/**
 * The body's heading (radians, about the vertical) as the head turns: it
 * stays put until the head is `BODY.TWIST` away, then keeps up at that.
 *
 * @param { number } body
 * @param { number } head
 */
export function followHead(body, head) {
    let twist = head - body;
    twist = Math.atan2(Math.sin(twist), Math.cos(twist));
    if (Math.abs(twist) <= BODY.TWIST) return body;
    return head - Math.sign(twist) * BODY.TWIST;
}

/**
 * How much bigger or smaller to draw the visitor's avatar in VR so that its
 * eyes, `BODY.EYES` of its height, come to the visitor's: the camera sits at
 * the space's eye height, which is the top of the avatar's head in spaces
 * made in metres and a height of their own in older ones. 1 when within 5%.
 *
 * @param {{ eye: number, head: number }} heights - world units above the
 *   feet: the camera's, and the top of the avatar's head
 */
export function bodyFit({ eye, head }) {
    if (!(eye > 0) || !(head > 0)) return 1;
    const factor = eye / BODY.EYES / head;
    if (Math.abs(factor - 1) < 0.05) return 1;
    return Math.min(3, Math.max(0.3, factor));
}

/**
 * An instanced avatar is drawn at `mix(minimum, 1, scale)` of its size: the
 * `scale` that draws it `factor` times as big.
 *
 * @param { number } scale
 * @param { number } factor
 * @param { number } minimum - MINIMUM_MIX_RATIO
 */
export function scaleFor(scale, factor, minimum) {
    const drawn = minimum + (1 - minimum) * scale;
    return (drawn * factor - minimum) / (1 - minimum);
}
