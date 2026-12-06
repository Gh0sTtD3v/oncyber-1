import * as THREE from "three/webgpu";
import type {
    FigureBuild,
    FigureFrame,
    FigureStyle,
    FigureSuit,
} from "./style";
import {
    DEEPEST_SKIN,
    EYE_COLOURS,
    FAIREST_SKIN,
    HAIR_COLOURS,
    SUIT_COLOURS,
    madeCode,
    type MadeFigure,
} from "../made";

/** A number from 0 to 1 that looks unrelated to the two it is made from. */
function chance(seed: number, salt: number) {
    let x = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b);
    x ^= Math.imul(salt + 1, 0xc2b2ae35);
    x ^= x >>> 15;
    x = Math.imul(x, 0x2c1b3c6d);
    x ^= x >>> 12;
    x = Math.imul(x, 0x297a2d39);
    x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
}

/** A colour moved in hue, and made more or less vivid and light. */
function shifted(hex: string, hue: number, vivid: number, light: number) {
    const colour = new THREE.Color(hex);
    const hsl = { h: 0, s: 0, l: 0 };
    colour.getHSL(hsl, THREE.SRGBColorSpace);
    colour.setHSL(
        (((hsl.h + hue) % 1) + 1) % 1,
        Math.min(1, Math.max(0, hsl.s * vivid)),
        Math.min(1, Math.max(0, hsl.l * light)),
        THREE.SRGBColorSpace
    );
    return `#${colour.getHexString()}`;
}

type Lab = [number, number, number];

/**
 * A colour as lightness and two of hue (Oklab), where equal steps look
 * equal: skin made lighter or darker by its numbers of red, green and
 * blue turns grey or orange on the way, and by these it does not.
 */
function toLab(hex: string): Lab {
    const { r, g, b } = new THREE.Color(hex);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

function fromLab([L, a, b]: Lab) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const within = (c: number) => Math.min(1, Math.max(0, c));
    const colour = new THREE.Color(
        within(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        within(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        within(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
    );
    return `#${colour.getHexString()}`;
}

/**
 * The fairest and the deepest skin a character's own is varied towards.
 * A complexion is a place on the line from one, through the character's
 * own, to the other.
 */
export { FAIREST_SKIN, DEEPEST_SKIN };

/**
 * How far along that line figures are spread: 0 leaves every figure its
 * character's own skin, 1 spreads them from the fairest to the deepest.
 */
export const SKIN_SPREAD = 0.7;

/**
 * A variation's complexion: from -1, the fairest skin, through 0, its
 * character's own, to 1, the deepest; within `SKIN_SPREAD` of 0.
 */
export const complexionOf = (seed: number) =>
    seed ? (chance(seed, 2) * 2 - 1) * SKIN_SPREAD : 0;

/**
 * A colour of a character's skin (its tone, its blush) in another
 * complexion: `towards` is from -1, the fairest, through 0, its own, to 1,
 * the deepest; `share` is how much of the change this colour takes.
 */
function complexioned(hex: string, tone: string, towards: number, share = 1) {
    const [from, own, to] = [
        toLab(tone),
        toLab(hex),
        toLab(towards < 0 ? FAIREST_SKIN : DEEPEST_SKIN),
    ];
    const by = Math.min(1, Math.abs(towards)) * share;
    return fromLab(own.map((c, k) => c + (to[k] - from[k]) * by) as Lab);
}

/**
 * The same character a little different: its skin fairer or deeper,
 * irises, brows and hair another brown, more or less colour in the
 * cheeks, underwear of another colour. Only its look changes, never its
 * shape, so figures varied this way can stand in one crowd. A
 * whole-number `seed` always gives the same variation.
 */
export function variedLook(style: FigureStyle, seed: number): FigureStyle {
    /** From -1 to 1. */
    const swing = (salt: number) => chance(seed, salt) * 2 - 1;
    const complexion = complexionOf(seed);
    const skin = [swing(0) * 0.008, 1 + swing(1) * 0.05];
    const eyes = [swing(3) * 0.05, 1, 1 + swing(4) * 0.5];
    const hair = 1 + swing(5) * 0.35;
    const cloth = chance(seed, 6);
    const { tone } = style.skin;
    return {
        ...style,
        skin: {
            ...style.skin,
            tone: shifted(
                complexioned(tone, tone, complexion),
                skin[0],
                skin[1],
                1
            ),
            // Flushed skin is as much deeper as the skin it shows on,
            // less a little: a blush shows on any skin.
            blush: shifted(
                complexioned(style.skin.blush, tone, complexion, 0.8),
                skin[0],
                skin[1],
                1
            ),
            flush: Math.min(
                1,
                style.skin.flush * (0.8 + chance(seed, 7) * 0.5)
            ),
            sheen: Math.min(
                1,
                style.skin.sheen * (0.7 + chance(seed, 8) * 0.6)
            ),
        },
        eyes: {
            ...style.eyes,
            iris: shifted(style.eyes.iris, eyes[0], eyes[1], eyes[2]),
            irisLight: shifted(
                style.eyes.irisLight,
                eyes[0],
                eyes[1],
                (1 + eyes[2]) / 2
            ),
        },
        lids: {
            ...style.lids,
            colour: shifted(style.lids.colour, 0, 1, (1 + hair) / 2),
        },
        brows: {
            ...style.brows,
            colour: shifted(style.brows.colour, 0, 1, hair),
        },
        hair: style.hair && {
            ...style.hair,
            colour: shifted(style.hair.colour, 0, 1, hair),
            tip: style.hair.tip && shifted(style.hair.tip, 0, 1, hair),
        },
        mouth: {
            ...style.mouth,
            lipTint: Math.min(
                1,
                style.mouth.lipTint * (0.8 + chance(seed, 9) * 0.4)
            ),
        },
        underwear: {
            ...style.underwear,
            colour: shifted(style.underwear.colour, cloth, 1, 1),
            band: shifted(style.underwear.band, cloth, 1, 1),
        },
    };
}

/**
 * A body a character comes in: how much more or less muscle and fat than
 * the character as drawn (parts of the sliders in its build), and its own
 * frame (see `FigureFrame`).
 */
export interface FigureBody {
    name: string;
    /** How many figures in a hundred have it, more or less. */
    share: number;
    muscle?: number;
    fat?: number;
    frame?: FigureFrame;
}

/**
 * The bodies figures of one character come in. They are few, and not a
 * body for each figure, because a body is a shape: a set of tables a
 * crowd keeps on the card for everyone who has it (cast.ts), a third of
 * a megabyte each, and a tenth of a second to make. A figure's body costs
 * nothing to draw: every body is drawn from the same triangles.
 *
 * Each is a slight way off the character as drawn: the same person's
 * proportions, a size broader or narrower, heavier or lighter.
 */
export const FIGURE_BODIES: FigureBody[] = [
    { name: "as drawn", share: 26 },
    {
        name: "lean",
        share: 18,
        muscle: -0.1,
        frame: {
            shoulders: 0.975,
            chest: 0.96,
            waist: 0.94,
            hips: 0.96,
            neck: 0.95,
            arms: 0.92,
            legs: 0.93,
        },
    },
    {
        name: "slight",
        share: 14,
        muscle: -0.15,
        frame: { shoulders: 0.95, chest: 0.97, neck: 0.96, arms: 0.95 },
    },
    {
        name: "broad",
        share: 16,
        muscle: 0.25,
        frame: { shoulders: 1.045, chest: 1.04, neck: 1.05, arms: 1.04 },
    },
    {
        name: "full",
        share: 16,
        fat: 0.15,
        frame: { neck: 1.03 },
    },
    {
        name: "heavy",
        share: 10,
        muscle: 0.1,
        fat: 0.3,
        frame: { shoulders: 1.02, neck: 1.06, arms: 1.03, legs: 1.02 },
    },
];

/** How much taller or shorter than its character a figure may stand. */
export const HEIGHT_SPREAD = 0.04;

/**
 * Which of the bodies a figure has, and how tall it stands beside its
 * character (1 is as tall). 0 is the character as drawn.
 */
export function bodyOf(seed: number): { body: FigureBody; tall: number } {
    if (!seed) return { body: FIGURE_BODIES[0], tall: 1 };
    const all = FIGURE_BODIES.reduce((sum, body) => sum + body.share, 0);
    let at = chance(seed, 10) * all;
    let body = FIGURE_BODIES[0];
    for (const one of FIGURE_BODIES) {
        body = one;
        if ((at -= one.share) < 0) break;
    }
    // Most people are near the middle height: two throws, not one.
    const tall = 1 + (chance(seed, 11) + chance(seed, 12) - 1) * HEIGHT_SPREAD;
    return { body, tall };
}

/** A build with a body's flesh and frame put on it. */
export function builtAs(
    build: FigureBuild | undefined,
    body: FigureBody
): FigureBuild | undefined {
    if (!body.muscle && !body.fat && !body.frame) return build;
    const slider = (own: number | undefined, more: number | undefined) =>
        Math.min(1, Math.max(0, (own ?? 0) + (more ?? 0)));
    const frame: FigureFrame = { ...build?.frame };
    for (const [part, by] of Object.entries(body.frame ?? {}) as [
        keyof FigureFrame,
        number
    ][])
        frame[part] = (frame[part] ?? 1) * by;
    return {
        ...build,
        muscle: slider(build?.muscle, body.muscle),
        fat: slider(build?.fat, body.fat),
        frame,
    };
}

/**
 * The same character as another person: its look varied (`variedLook`),
 * and its body one of the bodies the character comes in. Figures of one
 * body are one shape, and share it in a crowd of many characters
 * (cast.ts); how tall each stands is `bodyOf(seed).tall`, which is for
 * whoever places the figure to apply. A whole-number `seed` always gives
 * the same person; 0 is the character as drawn.
 */
export function variedFigure(style: FigureStyle, seed: number): FigureStyle {
    if (!seed) return style;
    const look = variedLook(style, seed);
    const build = builtAs(style.shape.build, bodyOf(seed).body);
    return build === style.shape.build
        ? look
        : { ...look, shape: { ...look.shape, build } };
}

/** How much taller a made avatar stands for each step of its height. */
export const MADE_HEIGHT_STEP = 0.012;

/**
 * A character as a visitor made it with the sliders (../made.ts). Its
 * colours are the slider's own; its skin is its character's moved towards
 * the fairest or the deepest; its build and weight are steps of muscle,
 * fat and frame, few enough that visitors who pick the same share one
 * shape in a crowd. How tall it stands is `madeTall`, for whoever places
 * the figure to apply.
 */
export function madeFigure(style: FigureStyle, made: MadeFigure): FigureStyle {
    const { tone } = style.skin;
    const towards = Math.max(-1, Math.min(1, made.skin / 10));
    const hair = HAIR_COLOURS[made.hair]?.colour ?? style.brows.colour;
    const eyes = EYE_COLOURS[made.eyes];
    const b = made.build;
    const w = made.weight;
    const heavy = Math.max(0, w);
    const lean = Math.min(0, w);
    // Only what moves, so the character as drawn stays its own shape.
    const frame = Object.fromEntries(
        (
            [
                ["shoulders", 1 + b * 0.025],
                ["chest", 1 + b * 0.02],
                ["neck", 1 + b * 0.025 + heavy * 0.015],
                ["arms", 1 + b * 0.02 + lean * 0.03],
                ["waist", 1 + lean * 0.03],
                ["hips", 1 + lean * 0.02],
                ["legs", 1 + lean * 0.02],
            ] as [keyof FigureFrame, number][]
        ).filter(([, by]) => by !== 1)
    ) as FigureFrame;
    const body: FigureBody = {
        name: "made",
        share: 0,
        ...(b ? { muscle: b * 0.125 } : {}),
        ...(heavy ? { fat: heavy * 0.1 } : {}),
        ...(Object.keys(frame).length ? { frame } : {}),
    };
    const build = builtAs(style.shape.build, body);
    return {
        ...style,
        skin: {
            ...style.skin,
            tone: complexioned(tone, tone, towards),
            blush: complexioned(style.skin.blush, tone, towards, 0.8),
        },
        eyes: eyes
            ? { ...style.eyes, iris: eyes.iris, irisLight: eyes.light }
            : style.eyes,
        // Lid lines are the hair's colour, darker.
        lids: { ...style.lids, colour: shifted(hair, 0, 1, 0.6) },
        // A worn head of hair takes its wearer's brows' colour.
        brows: { ...style.brows, colour: hair },
        hair: style.hair && { ...style.hair, colour: hair, tip: hair },
        shape: { ...style.shape, build },
    };
}

/** A bodysuit in the colours a made avatar chose for it, if it chose. */
export function madeSuit(suit: FigureSuit, made?: MadeFigure | null) {
    const colours = made && SUIT_COLOURS[made.suit];
    return colours
        ? {
              ...suit,
              colour: colours.colour,
              accent: colours.accent,
              shoes: colours.shoes,
          }
        : suit;
}

/** How tall a made avatar stands beside its character (1 is as tall). */
export const madeTall = (made: MadeFigure) =>
    1 + made.height * MADE_HEIGHT_STEP;

/**
 * A figure avatar's person, from what its address says (catalogue.ts,
 * `figureAvatarOf`): its style before it wears anything, how tall it
 * stands beside its character, and a number from 0 to 1 for its own
 * clock (when it blinks).
 */
export function figurePerson(
    base: FigureStyle,
    spec: { look: number; made?: MadeFigure | null }
): { style: FigureStyle; tall: number; seed: number } {
    if (spec.made) {
        const code = madeCode(spec.made);
        let hash = 0;
        for (let i = 0; i < code.length; i++)
            hash = (Math.imul(hash, 31) + code.charCodeAt(i)) | 0;
        return {
            style: madeFigure(base, spec.made),
            tall: madeTall(spec.made),
            seed: chance(hash, 13),
        };
    }
    return {
        style: variedFigure(base, spec.look),
        tall: bodyOf(spec.look).tall,
        seed: (spec.look * 0.618) % 1,
    };
}
