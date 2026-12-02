/**
 * How the compare tool frames what it draws, shared by the page that draws
 * and the command that lays pictures out. No imports: both load it as is.
 */

/** What a close-up of an eye takes in round it, in eye widths. */
export const EYE_VIEW = { inwards: 0.42, outwards: 1.53, down: 0.49, up: 1.09 };

/**
 * What a close-up of the nose takes in, in eye widths: to each side of the
 * middle of the face, and above and below the line of the eyes.
 */
export const NOSE_VIEW = { across: 1, up: 0.4, down: 2.2 };

/**
 * What the view of the face from the side takes in, in eye widths from
 * the place where the nose meets the lip: in front of it and behind, and
 * above and below. It is what a style's nose, lips and chin are counted
 * from.
 */
export const PROFILE_VIEW = { front: 1, back: 1.2, above: 1.8, below: 2 };

/** How much of the figure a view of the face shows, top to bottom, metres. */
export const FACE_SPAN = 0.36;
/** The same with hair tried on: more room above the head. */
export const FACE_SPAN_WITH_HAIR = 0.46;

/**
 * How much a view of the whole body takes in, top to bottom: the figure's
 * height and this much more. From the front and the back it is wide
 * enough for arms held out.
 */
export const BODY_SPAN = 1.08;

/**
 * What a close-up of an ear takes in, top to bottom in metres, and where
 * an ear is from the place between the eyes: so far to the side of it and
 * so far behind. The close-up of the nape looks so far below the eyes.
 */
export const EAR_VIEW = {
    span: 0.2,
    aside: 0.075,
    behind: 0.105,
    below: 0.012,
    nape: 0.07,
};

/** The views there are, and the size of the picture of each, pixels. */
export const VIEWS: Record<string, [number, number]> = {
    face: [900, 900],
    "three-quarter": [900, 900],
    side: [900, 900],
    back: [900, 900],
    ear: [800, 800],
    "ear-front": [800, 800],
    "ear-back": [800, 800],
    nape: [800, 800],
    "eye-left": [860, 697],
    "eye-right": [860, 697],
    nose: [692, 900],
    "nose-three-quarter": [692, 900],
    "nose-side": [692, 900],
    profile: [528, 912],
    body: [1200, 1040],
    "body-back": [1200, 1040],
    // What it wears, closer: the whole figure turned, from the side, and
    // the trunk and the legs from the front and back.
    "body-turned": [640, 1040],
    "body-side": [640, 1040],
    trunk: [900, 900],
    "trunk-back": [900, 900],
    legs: [700, 900],
};

/** The views drawn only when asked for by name. */
export const ASKED_VIEWS = ["ear", "ear-front", "ear-back", "nape"];

/** Views drawn only when asked for by name, or of a figure as an avatar. */
export const BODY_VIEWS = [
    "body-turned",
    "body-side",
    "trunk",
    "trunk-back",
    "legs",
];
