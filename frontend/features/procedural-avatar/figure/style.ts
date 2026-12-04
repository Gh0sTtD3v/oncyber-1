// tokens-ok-file: a character's paint (skin, hair, eyes, clothes) for its 3D
// materials, not interface colour.
import type { HairCut } from "./hair";

/**
 * What turns a figure into a character: colours, how its features are
 * drawn, and what of its face is reshaped. A figure file holds a bare
 * humanoid and nothing painted; a style is everything else, and it is a
 * few numbers. A new character is a new style.
 *
 * Colours are what the surface looks like in full light.
 */
export interface FigureStyle {
    id: string;
    name: string;
    skin: {
        tone: string;
        /**
         * The colour light takes on inside the skin: it warms the edge of
         * every shadow, the creases, and flesh thin enough to glow.
         */
        scatter: string;
        /** Flushed skin: cheeks, the tip of the nose, ears, knuckles. */
        blush: string;
        /** How much of the blush shows, 0–1. */
        flush: number;
        /**
         * How much of that the tip of the nose takes, 0–1: most of it if
         * left out.
         */
        noseFlush?: number;
        /** 0 is matte, 1 has a clear sheen on the nose and cheekbones. */
        sheen: number;
    };
    /**
     * The eyes. Lengths here and for the lids and brows are in eye
     * widths: 1 is the distance between an eye's two corners, seen from
     * the front, so the same numbers suit any figure.
     */
    eyes: {
        white: string;
        /** The iris at its rim and towards its middle, then the pupil. */
        iris: string;
        irisLight: string;
        pupil: string;
        /** Radius of the iris, and of the pupil as a part of it. */
        radius: number;
        pupilSize: number;
        /** The iris's middle: [out from the inner corner, up from it]. */
        at: [number, number];
        /**
         * Catchlights: [to the viewer's right, up, radius], each as a
         * part of the iris's radius. They sit the same way in both eyes.
         */
        glints: [number, number, number][];
        /** How bright the catchlights are: 1 is white, less is softer. */
        glow: number;
        /** How deep the lid's shadow falls over the eye, 0–1. */
        shade: number;
        /**
         * The eye's own outline, where it is not the figure's: its upper
         * edge and its lower, each from the inner corner at [0, 0] to the
         * outer, as [out, up]. The figure's lids are moved onto it, and
         * still open and shut.
         */
        outline?: { upper: [number, number][]; lower: [number, number][] };
        /**
         * With an outline: the eye's width as a multiple of the figure's
         * own, and where its inner corner goes from where the figure has
         * it, [outwards, up] in the figure's eye widths.
         */
        size?: number;
        inset?: [number, number];
    };
    lids: {
        colour: string;
        /**
         * Thickness of the line along the upper lid at the inner corner,
         * the middle and the outer corner; and the same below.
         */
        upper: [number, number, number];
        lower: [number, number, number];
        /**
         * A flick past the outer corner: how far the line runs on, and
         * how far its point lifts off the lid's own edge.
         */
        wing: [number, number];
        /** The fold above the lid: how far above, and how wide a line. */
        crease: [number, number];
    };
    brows: {
        colour: string;
        /**
         * The brow's centre line from the nose to the temple, each point
         * [out from the eye's inner corner, up from it]. Left out, the
         * brow stays where the figure has it and only takes `width`.
         */
        path?: [number, number][];
        /** Thickness at each point of the path, or at even steps along. */
        width: number[];
        /**
         * How dark the shadow is that the brow casts on the lid and the
         * eye below it, 0–1. It moves with the brow.
         */
        shadow?: number;
    };
    mouth: {
        /** The line between the lips. */
        line: string;
        /** Its thickness, as a part of the mouth's width. */
        lineWidth: number;
        /**
         * How soft it is: 0 a line drawn with a pen, 1 the shade between
         * two lips, a few times as broad and fading out at its edges. A
         * line if left out.
         */
        soft?: number;
        /** The lips' own colour, and how much of it shows, 0–1. */
        lip: string;
        lipTint: number;
    };
    underwear: {
        colour: string;
        band: string;
        /**
         * Heights of the waistband and the hem, as parts of the height of
         * the hip joint off the floor.
         */
        waist: number;
        hem: number;
    };
    /**
     * Its hair's colours, if it has hair (`shape.hair` says which cut):
     * the hair's own, and its tips' if they differ; how much of a sheen
     * it has, 0 to 1; and how dark it goes where one lock lies under
     * another, 0 to 1.
     */
    hair?: { colour: string; tip?: string; sheen?: number; depth?: number };
    /**
     * The bodysuit it wears, if it wears one: drawn on its body's own
     * surface, over its skin and its underwear, with no mesh of its own.
     */
    suit?: FigureSuit;
    shape: FigureShape;
}

/**
 * A bodysuit (figure/suit.ts): a top with a collar and sleeves, trousers
 * and shoes, all of one cloth; a stripe down the back, a panel down each
 * side that runs on under the arm, and soles, all of another. How it is
 * cut is in shares of its wearer's own limbs, so the same numbers suit
 * any figure; a part with no length is not worn (a sleeve of 0 is no
 * sleeve, a shoe of 0 a bare foot).
 */
export interface FigureSuit {
    /** Its cloth. */
    colour: string;
    /** Its stripe, its side panels and its soles. */
    accent: string;
    shoes: string;
    /** Where a sleeve ends: 0 at the shoulder's joint, 1 at the wrist's. */
    sleeve: number;
    /** Where a leg ends: 0 at the hip's joint, 1 at the ankle's. */
    leg: number;
    /**
     * How high the collar stands, 0 at the neck's joint and 1 at the
     * head's, and how much lower it is at the middle of the front,
     * counted the same way.
     */
    collar: number;
    dip: number;
    /**
     * Where the top ends over the trousers, 0 at the hip's joint and 1
     * at the neck's, and how deep the band at its foot is, counted the
     * same way.
     */
    hem: number;
    band: number;
    /**
     * The stripe down the back, from the collar's foot: how wide it is
     * (at 1, as wide as from shoulder joint to shoulder joint) and how
     * far down it goes (at 1, to the hem). No width, no stripe.
     */
    stripe: [width: number, length: number];
    /**
     * The panel down each side, from the arm to the band at the top's
     * foot: how wide, counted as the stripe's width is. And how far
     * along the sleeve it runs on under the arm, 0 to 1.
     */
    panel: number;
    gusset: number;
    /** How high a shoe comes and how thick its sole is, in ankle heights. */
    shoe: number;
    sole: number;
    /** How strongly its seams and hems are marked, 0 to 1. */
    seams: number;
    /**
     * How loosely it lies over the seat, 0 to 1: at 0 as close as skin,
     * down into the cleft between the cheeks; at 1 drawn taut from one
     * cheek to the other, as cloth lies. The one number of a suit that
     * moves the body's surface (`easeSeat` in suit.ts), so wearers of
     * suits eased differently are different shapes. As close as skin if
     * left out.
     */
    ease?: number;
}

/**
 * The bodysuit figure avatars wear: white and close-fitting, a stand-up
 * collar, a black stripe from the collar down the upper back, black
 * panels down the sides and along the inside of the sleeves, and white
 * shoes on dark soles.
 */
export const BODYSUIT: FigureSuit = {
    colour: "#eceef2",
    accent: "#17181c",
    shoes: "#e6e8ec",
    sleeve: 0.97,
    leg: 1,
    collar: 0.4,
    dip: 0.45,
    hem: 0,
    band: 0.14,
    stripe: [0.15, 0.3],
    panel: 0.37,
    gusset: 1,
    shoe: 1,
    sole: 0.22,
    seams: 0.6,
    ease: 0.75,
};

/** A place every figure's face has. */
export type FaceLandmark = "eye" | "nose" | "mouth" | "chin" | "jaw" | "ear";

/**
 * A local change to the face: a soft-edged region round a landmark found
 * on the figure itself, so a style does not depend on which figure it is
 * applied to. Everything in reach moves together (skin, lids, the eye
 * behind them), and every expression is carried along, so a reshaped eye
 * still closes.
 */
export interface FaceFeature {
    /** What it is for; not used by the code. */
    name: string;
    at: FaceLandmark;
    /** Moved from the landmark: [outwards, up, forwards]. */
    offset?: [number, number, number];
    /** How far the change reaches; it fades to nothing at this distance. */
    radius: number;
    /** Scale about that point: [across, up, front to back]. */
    scale?: [number, number, number];
    /** Shift: [outwards, up, forwards]. */
    move?: [number, number, number];
    /** Turn about the forward axis, degrees; outer side up is positive. */
    turn?: number;
}

/**
 * A character's own build, where it is not the figure's. The figure keeps
 * its height and where its shoulders, hips and feet are; what is given
 * here is fitted round that.
 *
 * What shows on a picture of the character clothed is given as it is read
 * off one, in parts of its height from crown to sole. What clothes hide
 * is given as a multiple of the figure's own.
 */
export interface FigureBuild {
    /**
     * How much of all this the figure takes, 0 to 1: all if left out.
     * Half is half way from the figure's own build to this one, in
     * every part. A build read off a drawing can be more than suits a
     * figure seen small, in a world.
     */
    amount?: number;
    /**
     * How many of its own heads tall it stands. Its head is made the size
     * that takes, with everything on it, and its neck as long as leaves
     * its crown where it was.
     */
    heads?: number;
    /** From one middle fingertip to the other, arms out, over its height. */
    span?: number;
    /** From one arm's joint to the other's, over its height. */
    shoulders?: number;
    /**
     * How much higher than the figure's its arms' joints are carried,
     * over its height: square shoulders against sloping ones.
     */
    square?: number;
    /** Its chest, waist and hips: each [how wide, how deep], of its own. */
    chest?: [number, number];
    waist?: [number, number];
    hips?: [number, number];
    /** How thick its neck, its arms and its legs are, of its own. */
    neck?: number;
    arms?: number;
    legs?: number;
    /** How large its hands and its feet are, of its own. */
    hands?: number;
    feet?: number;
    /**
     * How muscled it is, as a slider: 0 as the figure comes, 1 a great
     * deal (less than 0 is taken as 0, more than 1 as 1). Flesh goes on
     * where muscle lies: the caps of the shoulders, the chest, the back
     * under the arms, the arms, the thighs, the calves, the neck. Taken
     * whole, whatever `amount` says.
     */
    muscle?: number;
    /**
     * How fat it is, as a slider from 0 to 1, as `muscle` is. Flesh goes
     * on all round, most at the belly, the waist and the seat. Taken
     * whole, whatever `amount` says.
     */
    fat?: number;
    /**
     * One figure's own frame, where many are made of one character: see
     * `FigureFrame`. Taken whole, whatever `amount` says.
     */
    frame?: FigureFrame;
}

/**
 * How one figure of a character differs in frame from the character as
 * its build has it: each a multiple of what the build comes to there, 1
 * if left out. People of one build are not of one size across the
 * shoulders or round the middle.
 */
export interface FigureFrame {
    /**
     * From one arm's joint to the other's. Its arms stay as long as the
     * character's, so it reaches further or less far by as much.
     */
    shoulders?: number;
    /** Its chest, waist and hips: as wide and as deep, both alike. */
    chest?: number;
    waist?: number;
    hips?: number;
    /** How thick its neck, its arms and its legs are. */
    neck?: number;
    arms?: number;
    legs?: number;
}

/**
 * A character's own nose, where it is not the figure's: lengths in eye
 * widths, as for the eyes, read off pictures of it from the side and from
 * the front. Seen from the side it runs straight down its ridge from
 * between the eyes, round its tip, and back along its underside to the
 * lip; across, it swells softly off the face. The face round it stays
 * where it is.
 */
export interface FaceNose {
    /**
     * Where its tip is, the place furthest forward, counted from the
     * place where the nose meets the lip: how far above that, and how
     * far in front of it.
     */
    tip: [number, number];
    /** How round its tip is, seen from the side: the radius of its ball. */
    ball?: number;
    /**
     * Where it is widest, at its wings: how far out from the middle of
     * the face, and how far above the place where it meets the lip.
     */
    wings: [number, number];
    /**
     * How far out from the middle of the face its sides come down to the
     * face: where its ridge starts between the eyes, and where the ridge
     * reaches the ball of the tip. Left out, a slim one.
     */
    bridge?: [number, number];
    /**
     * How full it is across: 0 is a narrow crest with flat sides, 1 is
     * rounded right across. Half way if left out.
     */
    full?: number;
    /**
     * How softly its sides are lit: 0 as the surface is turned, which
     * shades one side of it, 1 as if the face were smooth there, as a
     * drawn character's nose often is. Its underside stays in its own
     * shade either way. Half way if left out.
     */
    soft?: number;
    /**
     * How deep the shade under it is: 1 as the light leaves it, less for
     * a lighter one that lets the colour of the skin show, and that
     * hardly reaches the lip. 1 if left out.
     */
    shade?: number;
}

/**
 * A character's own lips, where they are not the figure's: lengths in
 * eye widths. The mouth's width and the bend of its line are read off a
 * picture from the front. How far a lip stands is read off one from the
 * side: how far in front of the place where the nose meets the lip
 * (behind it is negative).
 */
export interface FaceLips {
    /**
     * How wide the mouth is, from corner to corner, in eye widths. The
     * figure's own if left out.
     */
    width?: number;
    /**
     * The lips meet at rest along one line. A figure's can rest a hair
     * apart, or the lower tucked behind the upper; with this the lower
     * lip's edge is brought to the upper's, and the mouth still opens
     * as it did.
     */
    shut?: boolean;
    /**
     * How the line where the lips meet is bent, read off a picture from
     * the front: how far its middle stands above its corners, in eye
     * widths. More than the figure's turns the corners down, less (or
     * below nothing) turns them up. The figure's own if left out.
     */
    curve?: number;
    /** How far the upper lip stands, just above the mouth. */
    upper?: number;
    /**
     * How far the line where the lips meet stands: as far back as the
     * lower lip where that lip is flat under it, further back where the
     * lip is full. Left out, it goes with the lips above and below it.
     */
    line?: number;
    /** How far the lower lip stands, just under the mouth. */
    lower?: number;
}

/** A character's own chin, where it is not the figure's. */
export interface FaceChin {
    /** How broad its tip is, as a multiple of the figure's. */
    width?: number;
    /** How much lower its tip is than the figure's, in eye widths. */
    longer?: number;
    /**
     * How far its front stands, read off a picture from the side: eye
     * widths in front of the place where the nose meets the lip (behind
     * it is negative).
     */
    forward?: number;
}

export interface FigureShape {
    /**
     * Expressions of the figure (by the end of their morph's name, such
     * as `EYE_Angry`) that this character wears all the time.
     */
    morphs: Record<string, number>;
    features: FaceFeature[];
    /**
     * The ears: how far their outline is rounded off towards an oval (0
     * leaves them as the figure has them, 1 is the oval), their size as
     * a multiple of the figure's, and how deeply they are hollowed, as a
     * part of their half-width.
     */
    ears?: { round: number; size?: number; cup?: number };
    /** The nose, where it is not the figure's own. */
    nose?: FaceNose;
    /** The body's build, where it is not the figure's own. */
    build?: FigureBuild;
    /** The lips, where they are not the figure's own. */
    lips?: FaceLips;
    /** The chin, where it is not the figure's own. */
    chin?: FaceChin;
    /**
     * Its hair: a cut, or the id of one of `HAIR_CUTS` (hairCuts.ts).
     * Bald if left out.
     */
    hair?: string | HairCut;
    /**
     * The head, where it is not the figure's own: how long the face is
     * and what its outline is, seen from the front. Lengths are in eye
     * widths, as for the eyes, and can be read off a picture.
     */
    head?: {
        /**
         * How far to take the head from the figure's own towards what
         * follows, 0 to 1: all the way if left out. A little of a
         * character's own head goes a long way.
         */
        amount?: number;
        /**
         * How far below the inner corners of the eyes the bottom of the
         * nose, the line of the mouth and the bottom of the chin are;
         * and how far above them the top of the skull is. The face
         * between is stretched or squeezed to put them there.
         */
        levels?: { nose: number; mouth: number; chin: number; crown?: number };
        /**
         * The face's outline from the eyes down to the chin: points
         * [out from the middle of the face, down from the eyes' inner
         * corners]. Above the eyes the head is made narrower or wider by
         * as much as at the eyes.
         */
        outline?: [number, number][];
    };
}

/** The figure as it comes: fair, brown-eyed, in plain shorts. */
export const PLAIN_STYLE: FigureStyle = {
    id: "plain",
    name: "Plain",
    skin: {
        tone: "#f3cdb6",
        scatter: "#e8502f",
        blush: "#f0a08e",
        flush: 0.5,
        sheen: 0.4,
    },
    eyes: {
        white: "#fbf7f4",
        iris: "#4a2c1c",
        irisLight: "#a56a3c",
        pupil: "#140c09",
        radius: 0.26,
        pupilSize: 0.42,
        at: [0.48, 0.07],
        glints: [
            [-0.36, 0.4, 0.26],
            [0.36, -0.4, 0.1],
        ],
        glow: 0.95,
        shade: 0.45,
    },
    lids: {
        colour: "#2a1a16",
        upper: [0.018, 0.042, 0.05],
        lower: [0, 0.008, 0.02],
        wing: [0.09, 0.03],
        crease: [0.11, 0.01],
    },
    brows: {
        colour: "#3a2620",
        width: [0.11, 0.12, 0.105, 0.075, 0.02],
    },
    mouth: {
        line: "#7d3f33",
        lineWidth: 0.015,
        lip: "#d98374",
        lipTint: 0.3,
    },
    underwear: {
        colour: "#e9e7ec",
        band: "#c9c6cf",
        waist: 0.985,
        hem: 0.8,
    },
    shape: {
        // The figure rests with its lips a hair apart.
        morphs: { MTH_Close: 1 },
        features: [],
        // Its ears come to a point, made to sit under hair: rounder here.
        ears: { round: 0.7, cup: 0.25 },
    },
};

/**
 * The Stagehand, from his character sheet: tan skin, small dark irises
 * under flat, slanted lids, and heavy brows that start low by the nose
 * and climb to a corner over the outside of each eye.
 */
export const STAGEHAND_STYLE: FigureStyle = {
    id: "stagehand",
    name: "Stagehand",
    skin: {
        tone: "#c98162",
        scatter: "#d2402a",
        blush: "#c45f4a",
        flush: 0.55,
        // The tip of his nose is a little red, as his cheeks are.
        noseFlush: 0.7,
        sheen: 0.2,
    },
    eyes: {
        // The white takes on the skin round it; the catchlights are
        // dim, as under a brow.
        white: "#f5dbd3",
        iris: "#2e1915",
        irisLight: "#5e382c",
        pupil: "#1a110e",
        radius: 0.23,
        pupilSize: 0.5,
        at: [0.34, 0.17],
        glints: [
            [0.28, 0.26, 0.2],
            [-0.3, 0.2, 0.11],
        ],
        glow: 0.3,
        shade: 0.9,
        // Nearly flat on top, shallow below, its outer corner well up.
        outline: {
            upper: [
                [0, 0],
                [0.1, 0.16],
                [0.33, 0.3],
                [0.56, 0.325],
                [1, 0.335],
            ],
            lower: [
                [0, 0],
                [0.26, -0.08],
                [0.49, -0.116],
                [0.72, -0.046],
                [0.9, 0.09],
                [1, 0.335],
            ],
        },
        size: 1.2,
        inset: [-0.12, 0],
    },
    lids: {
        colour: "#4a2117",
        upper: [0.03, 0.07, 0.07],
        lower: [0.012, 0.016, 0.02],
        wing: [0.15, 0.04],
        crease: [0, 0],
    },
    brows: {
        colour: "#33211f",
        shadow: 0.45,
        // Low over the eye: its lower edge meets the lid above the iris.
        path: [
            [-0.31, 0.27],
            [0.04, 0.34],
            [0.33, 0.455],
            [0.6, 0.62],
            [0.85, 0.79],
            [1.26, 0.84],
        ],
        width: [0.16, 0.16, 0.2, 0.23, 0.25, 0.02],
    },
    // Where his lips meet is a soft shade, not a drawn line.
    mouth: {
        line: "#7c3f30",
        lineWidth: 0.02,
        soft: 1,
        lip: "#b9604f",
        lipTint: 0.22,
    },
    underwear: {
        colour: "#2d3550",
        band: "#1d2238",
        waist: 0.985,
        hem: 0.8,
    },
    // Near black, with a warm brown where the light catches it.
    hair: { colour: "#231c1b", tip: "#5a3e34", sheen: 0.85, depth: 0.7 },
    shape: {
        // His own hair: thick, wavy and swept back (hairCuts.ts).
        hair: "swept",
        // The figure rests with its lips a hair apart.
        morphs: { MTH_Close: 1 },
        // Round ears, hollowed, as on his sheet.
        ears: { round: 0.9, cup: 0.3 },
        // His head, as measured off his sheet: under the eyes his face
        // is long, with the nose, mouth and chin well down it, and its
        // jaw runs straight down to a corner and across to a broad chin.
        // The figure takes a fifth of that: a little less round than it
        // comes, and still the figure's own head.
        head: {
            amount: 0.2,
            levels: { nose: 1.45, mouth: 1.79, chin: 2.75, crown: 3.1 },
            outline: [
                [1.8, 0],
                [1.79, 0.5],
                [1.68, 1],
                [1.53, 1.5],
                [1.36, 1.8],
                [1.28, 1.96],
                [1.07, 2.17],
                [0.77, 2.42],
                [0.51, 2.61],
                [0.27, 2.72],
                [0, 2.75],
            ],
        },
        // His build, off his sheet: over eight heads tall where the
        // figure is under seven, long in the arm, with broad shoulders
        // carried square. His shirt and trousers are loose, so how
        // thick his chest and limbs are is a reading of how they hang:
        // lean, not thin. His waist is the figure's (his belt is no
        // wider than it). The figure takes half of that: all of it is
        // too big a body under his head to look good in a game.
        build: {
            amount: 0.5,
            heads: 8.3,
            span: 1.046,
            shoulders: 0.2,
            square: 0.012,
            chest: [1.12, 1.15],
            waist: [1, 1.08],
            arms: 1.2,
            legs: 1.12,
            hands: 1.08,
            // A little muscle on him.
            muscle: 0.25,
        },
        // His nose, as measured off his sheet from the side and the
        // front: a straight ridge to a big round tip, soft across, its
        // underside running back up to the lip. Set against his mouth
        // as on the sheet; his eyes sit higher on his head than the
        // figure's, so his ridge is longer there.
        nose: {
            tip: [0.37, 0.49],
            ball: 0.2,
            wings: [0.33, 0.19],
            bridge: [0.2, 0.3],
            full: 0.15,
            soft: 0.6,
            shade: 0.35,
        },
        // A set mouth, as wide as the gap between his eyes: its line
        // level with its ends turned down, as on his sheet from the
        // front, and from the side the upper lip straight down from the
        // nose, the lower just behind it.
        lips: {
            width: 1.04,
            shut: true,
            curve: 0.085,
            upper: 0,
            line: -0.12,
            lower: -0.11,
        },
        // A little more chin: broader at its tip, and a touch longer.
        chin: { width: 1.32, longer: 0.0491 },
        features: [],
    },
};

/**
 * The Stagehand's colleague from the same sheet: the same face and build,
 * a touch fairer, with brown hair and brows a little heavier. Made from
 * the Stagehand by changing a few numbers, as later characters can be.
 */
export const USHER_STYLE: FigureStyle = {
    ...STAGEHAND_STYLE,
    id: "usher",
    name: "Usher",
    skin: { ...STAGEHAND_STYLE.skin, tone: "#d08c6b" },
    eyes: {
        ...STAGEHAND_STYLE.eyes,
        iris: "#331c14",
        irisLight: "#6b4130",
    },
    lids: { ...STAGEHAND_STYLE.lids, colour: "#552a1b" },
    brows: {
        ...STAGEHAND_STYLE.brows,
        colour: "#7a4a2a",
        width: [0.18, 0.18, 0.22, 0.25, 0.26, 0.02],
    },
    // Brown as his brows, lighter at the tips; cut short.
    hair: { ...STAGEHAND_STYLE.hair, colour: "#7a4a2a", tip: "#a8754c" },
    shape: {
        ...STAGEHAND_STYLE.shape,
        hair: "crop",
        ears: { round: 1, cup: 0.35 },
    },
};

/** The styles there are, by id. */
export const FIGURE_STYLES: Record<string, FigureStyle> = {
    [PLAIN_STYLE.id]: PLAIN_STYLE,
    [STAGEHAND_STYLE.id]: STAGEHAND_STYLE,
    [USHER_STYLE.id]: USHER_STYLE,
};
