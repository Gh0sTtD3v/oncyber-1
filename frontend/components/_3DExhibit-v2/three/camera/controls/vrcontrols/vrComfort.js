// @ts-check

/**
 * Moving in VR without feeling sick.
 *
 * What the eyes see moving while the body stands still is what sickens:
 * speed, and above all changes of speed and turning. So in VR:
 *
 * - a stick at rest is at rest: sticks drift, and before, the least drift
 *   walked or turned at full speed;
 * - the left stick walks any way it is pushed (ahead, back, sideways), as
 *   fast as it is pushed, up to a brisk walk, the same in every space
 *   (`STICK.WALK` metres a second: spaces' own speeds ran at 10 to 14);
 * - the right stick turns in steps, about the head, instead of smoothly
 *   about a point the head may be a metre from;
 * - one controller alone walks ahead and back, and turns;
 * - the eyes ease up and down steps instead of jolting (`easeStep`).
 *
 * Pure, so it can be tested without a headset: vrcontrols/index.js reads
 * the sticks and moves.
 *
 * @typedef {{ x: number, z: number }} Push - x to the right, z ahead, -1 to 1
 * @typedef {{ hand?: string | null, x: number, z: number }} Stick
 */

const DEGREE = Math.PI / 180;

export const STICK = {
    /** A push shorter than this (0 to 1) is a stick at rest. */
    DEAD_ZONE: 0.2,
    /** Metres a second at a full push: a brisk walk. */
    WALK: 2,
    /** Seconds to reach the walk from rest (on foot, a space eases in over 0.85). */
    RAMP: 0.15,
    /** A turn's step, radians. */
    TURN: 45 * DEGREE,
    /** Push the turning stick this far aside to turn ... */
    TURN_PRESS: 0.6,
    /** ... and let it back under this before the next turn. */
    TURN_RELEASE: 0.3,
};

/**
 * A stick's push past the dead zone, from 0 at its edge to 1 at a full
 * push, in the direction it is pushed.
 *
 * @param { number } x
 * @param { number } z
 * @returns { Push }
 */
export function stickPush(x, z) {
    const length = Math.hypot(x, z);
    if (!(length > STICK.DEAD_ZONE)) return { x: 0, z: 0 };
    const share = Math.min(1, (length - STICK.DEAD_ZONE) / (1 - STICK.DEAD_ZONE));
    return { x: (x / length) * share, z: (z / length) * share };
}

/**
 * One step of turn each time the stick is pushed aside, none until it has
 * come back.
 *
 * @param { boolean } armed - the stick has come back since the last turn
 * @param { number } x - its push aside, -1 (left) to 1 (right)
 * @returns {{ armed: boolean, turn: number }} turn: radians, positive to
 *   the left (as three's rotation.y)
 */
export function turnStep(armed, x) {
    const aside = Math.abs(x) || 0;
    if (armed && aside >= STICK.TURN_PRESS) {
        return { armed: false, turn: -Math.sign(x) * STICK.TURN };
    }
    return { armed: armed || aside < STICK.TURN_RELEASE, turn: 0 };
}

/**
 * What the sticks ask for this frame: the right hand's turns, the others
 * walk; one stick alone walks ahead and back, and turns.
 *
 * @param { Stick[] } sticks - each controller's, not a tracked hand's
 * @param { boolean } armed - see `turnStep`
 * @returns {{ walk: Push, turn: number, armed: boolean }}
 */
export function readSticks(sticks, armed) {
    const alone = sticks.length === 1;
    const turner = alone
        ? sticks[0]
        : (sticks.find((stick) => stick.hand === "right") ?? sticks[1] ?? null);

    const walk = { x: 0, z: 0 };
    for (const stick of sticks) {
        if (stick === turner && !alone) continue;
        const push = stickPush(alone ? 0 : stick.x, stick.z);
        walk.x += push.x;
        walk.z += push.z;
    }
    const length = Math.hypot(walk.x, walk.z);
    if (length > 1) {
        walk.x /= length;
        walk.z /= length;
    }

    const turning = turner ? turnStep(armed, turner.x) : { armed: true, turn: 0 };
    return { walk, turn: turning.turn, armed: turning.armed };
}

/**
 * The factor on a space's own speed that walks `STICK.WALK` metres a second
 * at a full push. Physics settles at `speed * factor * pace` units a second.
 *
 * @param { number } speed - the space's speed (physics `speed`)
 * @param { number } scale - units of the space to a metre, in the headset
 * @param { number } pace - physics' units a second per unit of speed
 */
export function walkFactor(speed, scale, pace) {
    if (!(speed > 0) || !(scale > 0) || !(pace > 0)) return 1;
    return (STICK.WALK * scale) / (speed * pace);
}

export const STEP = {
    /** Seconds for the eyes to settle after a step (time constant). */
    EASE: 0.12,
    /** The eyes trail the body by no more than this many metres (falls). */
    MAX: 0.5,
};

/**
 * Eases the eyes over steps. The body (physics) climbs a step at once; the
 * eyes trail it by an offset that fades, so stairs go by as a slope. A
 * move by pointing or looking is not a step: index.js starts the offset
 * again at 0.
 *
 * @param { number } offset - how far the eyes were above the body's eye
 *   height last frame, units
 * @param { number } rise - how far the body rose this frame, units
 * @param { number } dt - seconds
 * @param { number } scale - units to a metre
 * @returns { number } this frame's offset
 */
export function easeStep(offset, rise, dt, scale) {
    const unit = scale > 0 ? scale : 1;
    const trailing = Math.min(STEP.MAX * unit, Math.max(-STEP.MAX * unit, offset - rise));
    if (!Number.isFinite(trailing)) return 0;
    const eased = trailing * Math.exp(-Math.max(0, dt || 0) / STEP.EASE);
    // settled: under a tenth of a millimetre is no offset at all
    return Math.abs(eased) < 1e-4 * unit ? 0 : eased;
}
