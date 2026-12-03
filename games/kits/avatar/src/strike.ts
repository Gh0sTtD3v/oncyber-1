// A stroke bent to the ball.
//
// A racket stroke is a real swing (a clip) played as it is, plus a small
// correction that grows over the swing, is whole at contact and fades in
// the follow-through: the hand carried to where this ball is, the knees
// taking a low ball, the trunk turned toward where the shot goes. How hard
// is the clip's pace (`paceMove`); when is the clip's contact moment.

/** A point in the body's frame: x to its left, y up, z ahead, from its feet. */
export interface BodyPoint {
    x: number;
    y: number;
    z: number;
}

export interface StrikeInput {
    /** Where the stroke as played meets the ball (the racket's head at contact). */
    natural: BodyPoint;
    /** Where this ball is to be met. */
    ball: BodyPoint;
    /** The clip's contact moment (seconds into the clip as played). */
    contact: number;
    /** How far to turn the shot to the body's left (radians); right is negative. */
    aim?: number;
    /**
     * Where the trunk turns about, at the stroke's own contact (body frame;
     * only x and z count): the spine, as the clip puts it. The aim turns
     * the trunk (`turnBody`) and the stroke's contact goes round it, not
     * round the feet. Default the feet.
     */
    pivot?: BodyPoint;
    /** Most the hand is carried from the swing's own path (metres). Default 0.4. */
    most?: number;
    /** The avatar's height (metres). Default 1.75. */
    height?: number;
    /**
     * How far to the side or ahead the hand alone takes a ball (metres);
     * past it, `stance` says where to step first. Default 0.15. A player
     * moves their feet to a wide or a jamming ball; the arm only finishes.
     */
    comfort?: number;
    /**
     * A softer shot is a shorter swing: 0 the swing as played .. 0.6 its
     * backswing and follow-through drawn most of the way in toward
     * contact. Needs `swing`. Pair it with a slower `paceMove`.
     */
    compact?: number;
    /**
     * When the game lets go of the clip (seconds into it), if before its
     * end: every part of the correction then eases out over `SETTLE`
     * seconds while the body goes back to standing, never a snap. Keep
     * calling `at` until `done`.
     */
    ends?: number;
    /**
     * The swing's own path (its racket head, body frame) by phase: -1 its
     * start, 0 contact, 1 its end. Recorded from one unbent play.
     */
    swing?: { path: (phase: number) => BodyPoint; duration: number };
}

export interface StrikeFrame {
    /** Carry the hand by this much, in the body's frame (metres). */
    offset: BodyPoint;
    /** 0 the swing as played .. 1 the whole correction. */
    weight: number;
    /** Tuck: 0 standing .. 1 crouched (the avatar's `crouch`). */
    crouch: number;
    /** Turn the trunk toward the left by this much (radians). */
    turn: number;
    /**
     * Everything the hand is carried by this frame, weighted (body frame,
     * metres): the reach to the ball and a softer shot's shorter swing.
     * Pass it to `nudge` with weight 1.
     */
    hand: BodyPoint;
}

export interface StrikePlan {
    /** The correction at a moment of the clip (seconds); past `ends` too. */
    at(t: number): StrikeFrame;
    /** True once nothing is left of the correction (after `ends`). */
    done(t: number): boolean;
    /** Metres the ball is out of reach (0 when the swing gets there). */
    miss: number;
    /**
     * Where to step before the swing, from where the body is now (body
     * frame, metres), so the ball is within `comfort` of the swing's own
     * contact (turned by the aim): {0, 0, 0} when no step is needed. Step
     * there, then plan again from the new place.
     */
    stance: BodyPoint;
}

const smooth = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
};

/** How far the hips drop in a full crouch, for a 1.75 m body (metres). */
const CROUCH_DROP = 0.35;
/** The deepest a stroke crouches for a low ball. */
const CROUCH_MOST = 0.85;
/** The most a shot turns the trunk (radians). */
const TURN_MOST = 0.6;
/** Seconds the correction takes to ease in from the clip's first frame. */
const START = 0.3;
/** Seconds the correction takes to ease out once the clip is let go. */
export const SETTLE = 0.35;

/**
 * How far into a frame (0..1) a moment fell, from the clock before the
 * frame to the clock now; null when it fell in another frame. A racket
 * head moves 30 cm in a frame at full swing: meet the ball where the
 * head was at the contact moment, between last frame's head and this
 * one's (`lerpVectors(before, now, f)`), not where this frame left it.
 */
export function momentWithin(
    before: number,
    now: number,
    moment: number
): number | null {
    if (!(now > before) || moment <= before || moment > now) return null;
    return (moment - before) / (now - before);
}

/**
 * Bend a stroke to one ball. Below where the stroke meets it, the knees
 * take most of the drop; the rest, and any reach to the side or ahead, is
 * the hand's, up to `most`. Beyond that the ball is missed by `miss`
 * metres: walk to `stance` first.
 */
export function planStrike(input: StrikeInput): StrikePlan {
    const k = (input.height ?? 1.75) / 1.75;
    const most = (input.most ?? 0.4) * k;
    const dy = input.ball.y - input.natural.y;
    const aim = Math.max(-TURN_MOST, Math.min(TURN_MOST, input.aim ?? 0));
    // The trunk's turn carries the stroke's contact round with it (about
    // the vertical through the spine): the hand makes up the rest.
    const c = Math.cos(aim),
        sn = Math.sin(aim);
    const px = input.pivot?.x ?? 0,
        pz = input.pivot?.z ?? 0;
    const nx = input.natural.x - px,
        nz = input.natural.z - pz;
    const turnedX = px + nx * c + nz * sn,
        turnedZ = pz - nx * sn + nz * c;
    // A low ball is taken with the legs: the hips go down, and the hand
    // with them.
    const crouch = dy < 0 ? Math.min(CROUCH_MOST, -dy / (CROUCH_DROP * k)) : 0;
    const arm = {
        x: input.ball.x - turnedX,
        y: dy + crouch * CROUCH_DROP * k,
        z: input.ball.z - turnedZ,
    };
    // Footwork: what is left past `comfort` on the ground is a step.
    const comfort = (input.comfort ?? 0.15) * k;
    const flat = Math.hypot(arm.x, arm.z);
    const step = flat > comfort ? 1 - comfort / flat : 0;
    const zero = (x: number) => (x === 0 ? 0 : x);
    const stance = { x: zero(arm.x * step), y: 0, z: zero(arm.z * step) };
    const length = Math.hypot(arm.x, arm.y, arm.z);
    const miss = Math.max(0, length - most);
    if (miss > 0) {
        const s = most / length;
        arm.x *= s;
        arm.y *= s;
        arm.z *= s;
    }
    const contact = Math.max(0, input.contact);
    // In over the forward swing, whole at contact, out over the
    // follow-through: never a jump, and the swing's start is its own.
    const lead = Math.max(0.08, Math.min(0.55, contact));
    const weight = (t: number) =>
        t < contact
            ? smooth((t - (contact - lead)) / (lead - 0.03))
            : 1 - smooth((t - contact - 0.04) / 0.4);
    // The knees come up slower than they went down: rising from a low
    // ball in a quarter second reads as a jump.
    const crouchWeight = (t: number) =>
        t < contact ? weight(t) : 1 - smooth((t - contact - 0.08) / 0.6);
    // The trunk turns earlier and stays turned longer: the shot goes
    // where the body faces through it.
    const turnWeight = (t: number) =>
        t < contact
            ? smooth((t - (contact - lead * 1.4)) / (lead * 1.2))
            : 1 - smooth((t - contact - 0.15) / 0.5);
    // A softer shot: the path drawn in toward its contact, the more so
    // the further from contact; nothing at contact itself.
    const compact = Math.max(0, Math.min(0.6, input.compact ?? 0));
    const swing = compact > 0 ? input.swing : undefined;
    const atContact = swing?.path(0);
    const phase = (t: number) =>
        t < contact
            ? contact > 0
                ? (t - contact) / contact
                : 0
            : swing!.duration > contact
            ? (t - contact) / (swing!.duration - contact)
            : 0;
    const ends =
        input.ends !== undefined && Number.isFinite(input.ends)
            ? Math.max(contact, input.ends)
            : Infinity;
    // From the clip's first frame, all of it eases in: the swing starts
    // from where the body stood, not already bent.
    const begin = (t: number) => smooth(t / START);
    // Once the clip is let go, all of it eases out together.
    const out = (t: number) =>
        t <= ends ? 1 : 1 - smooth((t - ends) / SETTLE);
    return {
        miss,
        stance,
        done: (t) => t >= ends + SETTLE,
        at(t) {
            const e = out(t) * begin(t);
            const w = weight(Math.min(t, ends)) * e;
            const hand = { x: arm.x * w, y: arm.y * w, z: arm.z * w };
            if (swing && atContact) {
                const u = Math.max(-1, Math.min(1, phase(Math.min(t, ends))));
                const p = swing.path(u);
                // Drawn in soon after contact, not only near the end of
                // the follow-through: a finish rises fast.
                const k =
                    compact *
                    e *
                    smooth(
                        Math.max(
                            Math.abs(u) * 2.5,
                            Math.abs(Math.min(t, ends) - contact) / 0.18
                        )
                    );
                hand.x += (atContact.x - p.x) * k;
                hand.y += (atContact.y - p.y) * k;
                hand.z += (atContact.z - p.z) * k;
            }
            return {
                offset: { x: arm.x, y: arm.y, z: arm.z },
                weight: w,
                crouch: crouch * crouchWeight(Math.min(t, ends)) * e,
                turn: aim * turnWeight(Math.min(t, ends)) * e,
                hand,
            };
        },
    };
}
