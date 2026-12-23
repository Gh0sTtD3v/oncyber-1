/**
 * Which lobby clip an avatar plays, as plain numbers. No renderer here, so a
 * game's simulation and its tests can use it.
 */

/** The lobby's locomotion clips (motion/locomotion.json). */
export const LOCOMOTION = [
    "IDLE",
    "IDLE_CC0",
    "IDLE_ONCYBER",
    "WALK",
    "RUN",
    "SPRINT",
    "JUMP",
    "JUMP_WALKING",
    "JUMP_RUNNING",
    "JUMP_SPRINTING",
    "DOUBLE_JUMP",
    "FALL",
    "DROP_IDLE",
    "DROP_WALKING",
    "DROP_RUNNING",
    "DROP_SPRINTING",
    "DROP_WALKING_ROLL",
    "DROP_RUNNING_ROLL",
    "DROP_SPRINTING_ROLL",
    "WAVING",
] as const;
/**
 * Every lobby emote, in a fixed order: an emote's place in this list is its
 * number on the wire, so two games that ship different subsets still agree.
 */
export const EMOTE_ORDER = [
    "CHAABI",
    "CHAABI2",
    "CRIP",
    "DEATH",
    "FLOORSITTING",
    "FLY",
    "HIPHOP",
    "MOONWALK",
    "PRAYING",
    "SEXY",
    "SHUFFLING",
    "SITTALKING",
    "SITTING",
    "TECHNO",
    "WANNAROCK",
] as const;

export interface Motion {
    /** Ground speed in metres a second. */
    speed?: number;
    /** Off the ground. */
    air?: boolean;
    /** Jumps since leaving the ground: 2 plays the lobby's double jump. */
    jumps?: number;
    /** Metres a second upward while in the air (negative falling). */
    vy?: number;
    wave?: boolean;
    /** A lobby emote name; plays until it is cleared. */
    emote?: string;
}

const EMOTE_BASE = 8;
/** Coming down faster than this (m/s) plays the fall, as in the lobby. */
const FALLING = -4;

/** The `a` field of a room pose (0..31) for this motion. */
export function poseCode(motion: Motion): number {
    const emote = EMOTE_ORDER.indexOf(
        motion.emote as (typeof EMOTE_ORDER)[number]
    );
    if (emote >= 0) return EMOTE_BASE + emote;
    if (motion.air)
        return (motion.jumps ?? 0) >= 2
            ? 5
            : (motion.vy ?? 0) < FALLING
            ? 6
            : 3;
    if (motion.wave) return 4;
    const speed = motion.speed ?? 0;
    return speed < 0.3 ? 0 : speed < 2.8 ? 1 : 2;
}

/** A room pose's `a` back into a motion. Unknown codes stand idle. */
export function readPoseCode(a: unknown, speed = 0): Motion {
    const code = typeof a === "number" && Number.isInteger(a) ? a : 0;
    if (code >= EMOTE_BASE && code < EMOTE_BASE + EMOTE_ORDER.length)
        return { emote: EMOTE_ORDER[code - EMOTE_BASE], speed: 0 };
    if (code === 3) return { air: true, speed };
    if (code === 5) return { air: true, jumps: 2, speed };
    if (code === 6) return { air: true, vy: FALLING - 1, speed };
    if (code === 4) return { wave: true, speed: 0 };
    // Walk and run carry no speed on the wire: use the measured one, or a
    // typical one when the pose hasn't moved yet.
    if (code === 1) return { speed: Math.min(2.7, Math.max(1.5, speed)) };
    if (code === 2) return { speed: Math.max(3.4, speed) };
    return { speed: 0 };
}

/** Clip weights to blend toward. They sum to one. */
export function clipWeights(
    motion: Motion,
    hasEmote = true,
    hasSprint = false
): Record<string, number> {
    if (motion.emote && hasEmote) return { [motion.emote]: 1 };
    if (motion.air) {
        // The lobby's air: a second jump flips, a long drop falls.
        if ((motion.jumps ?? 0) >= 2) return { DOUBLE_JUMP: 1 };
        if ((motion.vy ?? 0) < FALLING) return { FALL: 1 };
        return { JUMP: 1 };
    }
    if (motion.wave) return { WAVING: 1 };
    const speed = motion.speed ?? 0;
    // The full lobby set uses 1.6, 3.2 and 5.4 m/s as gait anchors.
    if (hasSprint && speed > 0.04) {
        if (speed > 3.2) {
            const k = Math.min(1, (speed - 3.2) / 2.2);
            return { RUN: 1 - k, SPRINT: k };
        }
        const k = Math.max(0, (speed - 1.6) / 1.6);
        return { WALK: 1 - k, RUN: k };
    }
    if (speed < 0.3) return { IDLE: 1 };
    if (speed < 2.8) {
        const k = Math.min(1, (speed - 0.3) / 1.2);
        return { WALK: k, IDLE: 1 - k };
    }
    const k = Math.min(1, (speed - 2.8) / 1.5);
    return { RUN: k, WALK: 1 - k };
}

/** Ground speeds (m/s) the walk and run clips are authored for: the
 * lobby's own calibration (frontend/features/lobby/locomotion.ts). */
export const GAIT_SPEEDS = { WALK: 1.6, RUN: 4.5 };

export function clipRate(name: string, speed: number): number {
    if (name === "WALK") return Math.max(0.6, speed / GAIT_SPEEDS.WALK);
    if (name === "RUN") return Math.max(0.7, speed / GAIT_SPEEDS.RUN);
    return 1;
}

const smooth = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
};

const band = (speed: number) =>
    speed < 0.1
        ? "IDLE"
        : speed < 2.4
        ? "WALKING"
        : speed < 4.3
        ? "RUNNING"
        : "SPRINTING";

/**
 * Per-body clocks for the lobby's authored variants. The page hands over
 * clips, not controller state. Select once at launch/landing, so a midair
 * direction change cannot start a second clip. Older sets keep their gait.
 */
export function createMotionPlayer(seed = 0) {
    const phase = ((seed % 1) + 1) % 1;
    let draw = phase,
        rest = 0,
        relaxed = "",
        armed = false;
    let airborne = false,
        twice = false,
        previousVy = 0;
    let launch = "",
        age = 0,
        landing = "",
        remaining = 0;
    let from = "",
        fade = 0,
        length = 0;
    let gaitPhase = phase;
    return (
        motion: Motion,
        seconds: number,
        duration: (name: string) => number,
        playing: string,
        crouch = 0
    ) => {
        const dt = Math.max(0, seconds);
        const speed = Math.max(0, motion.speed ?? 0);
        const sprint = duration("SPRINT") > 0;
        const emote = Boolean(motion.emote && duration(motion.emote));
        const air = !!motion.air && !emote;
        const double = air && (motion.jumps ?? 0) >= 2;
        const ready = duration("IDLE_CC0") ? "IDLE_CC0" : "IDLE";
        let weights = clipWeights(motion, emote, sprint);
        let restart = "";
        let direct = false;
        if (sprint && speed > 0.04) {
            // Match the normalized phase of every contributing gait. Feeding
            // three independent action rates makes a foot change sides mid-blend.
            const stride =
                (weights.WALK ?? 0) * 1.6 * duration("WALK") +
                (weights.RUN ?? 0) * 3.2 * duration("RUN") +
                (weights.SPRINT ?? 0) * 5.4 * duration("SPRINT");
            if (stride > 0)
                gaitPhase =
                    (gaitPhase + dt * Math.min(2.8, speed / stride)) % 1;
        }
        if (air) {
            landing = "";
            if (!airborne || (double && !twice)) {
                const variant = "JUMP_" + band(speed);
                launch =
                    double && duration("DOUBLE_JUMP")
                        ? "DOUBLE_JUMP"
                        : !double && duration(variant)
                        ? variant
                        : "JUMP";
                age = 0;
                restart = launch;
            }
            age += dt;
            const falling =
                age >= duration(launch) || (!double && !!weights.FALL);
            weights = { [falling && duration("FALL") ? "FALL" : launch]: 1 };
        } else if (airborne && !emote && !motion.wave) {
            const gait = band(speed);
            const roll = twice && previousVy < -7 && gait !== "IDLE";
            const drop = "DROP_" + gait;
            landing =
                roll && duration(drop + "_ROLL")
                    ? drop + "_ROLL"
                    : duration(drop)
                    ? drop
                    : duration("DROP_IDLE")
                    ? "DROP_IDLE"
                    : "";
            remaining = duration(landing);
            restart = landing;
        }
        airborne = air;
        twice = double;
        previousVy = motion.vy ?? 0;
        if (emote || motion.wave || crouch) landing = "";
        if (landing) {
            remaining -= dt;
            if (remaining <= 0) landing = "";
        }

        // The lobby arms the ready idle after movement. Only confirmed rest
        // counts toward the seeded 4–6 second wait for a relaxed stance.
        const idle =
            !landing && !air && !emote && !motion.wave && speed <= 0.04;
        if (!idle || crouch) {
            armed = true;
            rest = fade = length = 0;
            relaxed = "";
        } else {
            if (armed) {
                from = playing;
                length = from && !from.startsWith("DROP_") ? 0.22 : 0;
                fade = 0;
                if (from !== ready) restart = ready;
                armed = false;
                draw = (draw + 0.61803398875) % 1;
            }
            rest += dt;
            if (!relaxed && rest >= 4 + phase * 2) {
                relaxed =
                    draw >= 0.5 && duration("IDLE_ONCYBER")
                        ? "IDLE_ONCYBER"
                        : duration("IDLE_RELAXED")
                        ? "IDLE_RELAXED"
                        : "IDLE";
                if (relaxed !== ready) {
                    from = ready;
                    fade = 0;
                    length = 0.85;
                    restart = relaxed;
                }
                draw = (draw + 0.61803398875) % 1;
            }
        }
        if (weights.IDLE) {
            const target = relaxed || ready;
            if (idle && fade < length && from !== target) {
                fade += dt;
                const k = smooth(fade / length);
                weights = { [from]: 1 - k, [target]: k };
                direct = true;
            } else if (target !== "IDLE") {
                weights[target] = weights.IDLE;
                delete weights.IDLE;
            }
        }
        if (landing) {
            const k = smooth(remaining / 0.12);
            if (k < 1) {
                for (const name in weights) weights[name] *= 1 - k;
                direct = true;
            } else weights = {};
            weights[landing] = k;
        }
        return {
            weights,
            restart,
            direct,
            gaitPhase: sprint ? gaitPhase : null,
        };
    };
}
