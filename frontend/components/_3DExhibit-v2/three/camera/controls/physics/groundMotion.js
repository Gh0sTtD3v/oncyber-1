// Ground and air movement feel for space controls, modelled on the lobby.
//
// The controls still add their per-frame impulse to the velocity (keyboard,
// strafing, Shift, joystick). That impulse only says where the player wants to
// go and how fast. Here we keep the space's authored top speed (the legacy
// controller's 60 Hz pace), but reach it with the lobby's acceleration, so a
// start walks before it runs, and brake quickly and cleanly on release.

/** Settled speed per unit of impulse rate (legacy controller at 60 Hz). */
export const LEGACY_PACE = (1 / 60) * Math.exp(-10 / 60) / (1 - Math.exp(-10 / 60));
/** Release braking rate, per second (the lobby uses the same response). */
export const GROUND_BRAKE = 28;
/** Space units per lobby metre: avatars are normalized to about 2.85 units,
 * lobby avatars to 1.8 m. */
export const SPACE_UNITS_PER_METRE = 2.85 / 1.8;
/** The lobby's acceleration cap (multiplayer/protocol/movement.js), so a
 * start passes through the walk before it runs. */
const LOBBY_ACCELERATION = 6.4;
/** Slowest ramp to a space's ordinary pace, for spaces authored much faster
 * than the lobby (the lobby reaches its run in about 0.84 s). */
const MAX_RAMP_TIME = 0.85;
/** How fast the velocity follows the input direction, per second (lobby: 12). */
const STEER = 12;
/** The lobby turns the body toward its travel at this rate, per second. */
export const HEADING_RATE = 12;
/** Below this speed (units/s) the body keeps its heading (lobby: 0.1 m/s). */
export const HEADING_MIN_SPEED = 0.1 * SPACE_UNITS_PER_METRE;
/** Below this speed (units/s) a released player is at rest. */
const REST_SPEED = 0.05;
/** The ordinary third-person pace as a fraction of the space's authored
 * speed. Authored speeds run (the default 100 is about 5.8 m/s for a lobby
 * sized avatar), so visitors walk briskly (about 2.9 m/s, chosen by eye)
 * and Shift brings back the authored pace as a jog. First person keeps the
 * authored pace. */
export const WALK_PACE = 0.5;
/** Spaces walk faster than the lobby before the gait blends toward the run
 * (m/s, lobby-sized avatar). The walk pace sits a little above it, a walk
 * with a touch of the jog's lift. */
export const SPACE_WALK_CEILING = 2.4;
/** Diagonal key input adds a forward and a sideways push (the sideways one at
 * 1/1.2); scale both so a diagonal travels at the straight pace. */
export const DIAGONAL_SCALE = 1 / Math.hypot(1, 1 / 1.2);

/** On a phone's stick the walk is one gait, never a walk with some jog in
 * it: the ceiling sits just above the walk's pace (Rayan, 2026-12-11: it
 * read as neither walking nor running). */
export const PHONE_WALK_CEILING = 3.1;

/** `?walkmax=` overrides the walk ceiling (1.6 to 4 m/s) for tuning. */
export function walkCeilingFrom(search, phone = false) {
    const fallback = phone ? PHONE_WALK_CEILING : SPACE_WALK_CEILING;
    try {
        const raw = new URLSearchParams(search || "").get("walkmax");
        const value = raw == null || raw === "" ? NaN : Number(raw);
        return Number.isFinite(value)
            ? Math.min(4, Math.max(1.6, value))
            : fallback;
    } catch {
        return fallback;
    }
}

/** `?walk=` overrides the walk pace (0.1 to 1) for tuning; 1 turns it off. */
export function walkPaceFrom(search) {
    try {
        const raw = new URLSearchParams(search || "").get("walk");
        const value = raw == null || raw === "" ? NaN : Number(raw);
        return Number.isFinite(value)
            ? Math.min(1, Math.max(0.1, value))
            : WALK_PACE;
    } catch {
        return WALK_PACE;
    }
}

/** The walk's gait in lobby metres per second: the default space speed (100)
 * at WALK_PACE, for an avatar of the usual size (2.85 units). */
export const WALK_GAIT = 2.9;
/** A short avatar walks at no less than this fraction of the walk pace. */
const MIN_WALK_FIT = 0.6;
const LOBBY_AVATAR_METRES = 1.8;

/**
 * The walk pace for this avatar. Travel speed is the space's, but a short
 * avatar has to stride faster to cover it, so at the same speed it jogged
 * (a visitor's own small avatar in a space that sets no avatar size). Slow
 * the walk just enough that every avatar's gait stays a walk; never faster
 * than the plain walk pace.
 * @param {number} pace fraction of the authored speed (WALK_PACE)
 * @param {number} speed the space's impulse rate (playerState.speed)
 * @param {number | undefined} height the avatar's height, world units
 */
export function walkPaceFor(pace, speed, height) {
    const travel = pace * speed * LEGACY_PACE;
    if (pace >= 1 || !(height > 0.5) || !(travel > 0)) return pace;
    const gait = (travel * LOBBY_AVATAR_METRES) / height;
    return pace * Math.min(1, Math.max(MIN_WALK_FIT, WALK_GAIT / gait));
}

/** Air control as a fraction of the ground impulse rate (100 -> 20, as before). */
export const AIR_CONTROL = 0.2;

/**
 * @param {{x:number,z:number}} velocity horizontal velocity before this frame's impulse (mutated)
 * @param {{x:number,z:number}} impulse horizontal impulse the controls added this frame
 * @param {number} dt seconds
 * @param {number} baseSpeed the space's unboosted impulse rate (playerState.speed)
 * @param {number} [rampTime] slowest ramp to that pace, seconds (VR eases in
 *     faster: a long change of speed sickens there)
 */
export function applyGroundMotion(velocity, impulse, dt, baseSpeed, rampTime = MAX_RAMP_TIME) {
    if (!(dt > 0)) return velocity;
    // The legacy controller settled near rate / 10.9 at 60 Hz (and drifted
    // with frame rate); keep that 60 Hz pace at every frame rate.
    const desiredX = (impulse.x / dt) * LEGACY_PACE;
    const desiredZ = (impulse.z / dt) * LEGACY_PACE;
    const top = Math.hypot(desiredX, desiredZ);
    const current = Math.hypot(velocity.x, velocity.z);
    if (top < 1e-4) {
        const k = Math.exp(-GROUND_BRAKE * dt);
        velocity.x *= k;
        velocity.z *= k;
        if (current * k < REST_SPEED) velocity.x = velocity.z = 0;
        return velocity;
    }
    const follow = 1 - Math.exp(-STEER * dt);
    let x = velocity.x + (desiredX - velocity.x) * follow;
    let z = velocity.z + (desiredZ - velocity.z) * follow;
    const accel = Math.max(
        LOBBY_ACCELERATION * SPACE_UNITS_PER_METRE,
        Math.max(1e-3, baseSpeed * LEGACY_PACE) / (rampTime > 0 ? rampTime : MAX_RAMP_TIME)
    );
    const limit = current + accel * dt;
    const next = Math.hypot(x, z);
    if (next > limit) {
        x *= limit / next;
        z *= limit / next;
    }
    velocity.x = x;
    velocity.z = z;
    return velocity;
}

/**
 * Air control may steer, but can never push past the faster of the take-off
 * speed and the ground top speed.
 * @param {{x:number,z:number}} velocity horizontal velocity after this frame's air impulse (mutated)
 * @param {number} before horizontal speed before the impulse
 * @param {number} top ground top speed for the current input (units/s)
 */
export function limitAirSpeed(velocity, before, top) {
    const limit = Math.max(before, top);
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > limit && speed > 0) {
        velocity.x *= limit / speed;
        velocity.z *= limit / speed;
    }
    return velocity;
}

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * The lobby's facing: the body turns toward where it is actually travelling,
 * easing at HEADING_RATE, so a turn arcs with the velocity instead of
 * snapping to the keys. Standing still (or pressed against a wall), it turns
 * toward the input instead, and otherwise keeps its heading.
 * @param {number} rotation current body heading (radians, as playerState.rotation.y)
 * @param {{x:number,z:number}} velocity world velocity, units/s
 * @param {number | undefined} wanted heading of the input, when there is input
 * @param {number} dt seconds
 * @returns {{ rotation: number, headingError: number, turnIntent: number }}
 */
export function advanceHeading(rotation, velocity, wanted, dt) {
    const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
    const speed = Math.hypot(velocity.x, velocity.z);
    const travel =
        speed > HEADING_MIN_SPEED ? Math.atan2(-velocity.x, -velocity.z) : undefined;
    const target = travel ?? wanted;
    const headingError = target === undefined ? 0 : wrap(target - rotation);
    const next = wrap(rotation + headingError * (1 - Math.exp(-HEADING_RATE * step)));
    return {
        rotation: next,
        headingError: travel === undefined ? 0 : wrap(travel - next),
        turnIntent: wanted === undefined ? 0 : wrap(wanted - next),
    };
}
