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
    shape: FigureShape;
}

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
}

/**
 * A character's own lips, where they are not the figure's. How far a lip
 * stands is read off a picture from the side, in eye widths in front of
 * the place where the nose meets the lip (behind it is negative).
 */
export interface FaceLips {
    /** How wide the mouth is, as a multiple of the figure's. */
    width?: number;
    /** How far the upper lip stands, just above the mouth. */
    upper?: number;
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
    /** The lips, where they are not the figure's own. */
    lips?: FaceLips;
    /** The chin, where it is not the figure's own. */
    chin?: FaceChin;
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
        // His nose is the colour of his face, not of his cheeks.
        noseFlush: 0.25,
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
    mouth: {
        line: "#6e3328",
        lineWidth: 0.02,
        lip: "#b9604f",
        lipTint: 0.22,
    },
    underwear: {
        colour: "#2d3550",
        band: "#1d2238",
        waist: 0.985,
        hem: 0.8,
    },
    shape: {
        // A set mouth.
        morphs: { MTH_Close: 1, MTH_Sorrow: 0.7 },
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
        },
        // A small mouth, set as on his sheet from the side: the upper lip
        // straight down from the nose, the lower just behind it.
        lips: { width: 0.75, upper: 0, lower: -0.11 },
        // A little more chin: broader at its tip, and a touch longer.
        chin: { width: 1.32, longer: 0.0491 },
        features: [],
    },
};

/** The styles there are, by id. */
export const FIGURE_STYLES: Record<string, FigureStyle> = {
    [PLAIN_STYLE.id]: PLAIN_STYLE,
    [STAGEHAND_STYLE.id]: STAGEHAND_STYLE,
};
