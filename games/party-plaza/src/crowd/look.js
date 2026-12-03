// What a party-folk character looks like, as a handful of small numbers.
// Pure: no three.js, so `node --test` can check it. The crowd packs a look
// into two vec4s per character (`packLook`) and the shader draws the rest.
//
// Proportions (metres, feet at y = 0, facing +z, before the height scale):
// about 2.5 heads tall, a big round head, a small rounded body, stubby
// limbs, mitten hands and big oval shoes. Every part's size lives here so
// the geometry, the shader and `headHeight` agree.
import { ACCENTS, PAINT } from "../palette.js";
import { createRandom } from "../rng.js";

export const FIGURE = {
    head: { y: 0.785, r: 0.245 }, // centre and radius of the head sphere
    neck: { y: 0.55 }, // the head tilts about this point
    body: { y: 0.355, rx: 0.16, ry: 0.19, rz: 0.142, flare: 0.16 },
    hip: { x: 0.068, y: 0.21 }, // leg pivots
    shoe: { y: 0.066, z: 0.035, rx: 0.08, ry: 0.068, rz: 0.13 },
    shoulder: { x: 0.14, y: 0.455 }, // arm pivots
    arm: { length: 0.2, r: 0.045, hand: 0.064 },
};

/** Hat or hair piece, by id. 0 is none. */
export const PIECES = [
    "none",
    "beanie",
    "cap",
    "cone",
    "bob",
    "buns",
    "bunny",
    "tuft",
];
const PIECE_WEIGHTS = [0.08, 0.15, 0.14, 0.12, 0.17, 0.12, 0.1, 0.12];
/** Pieces made of hair (take a hair colour) rather than cloth. */
const HAIRY = new Set(["bob", "buns", "tuft", "bunny"]);

export const HEADS = ["round", "egg", "wide"];
export const BODIES = ["slim", "round"];
export const EYES = ["dots", "ovals"];

/** Natural skin tones, light to deep, and a few fun pastels. */
export const SKINS = [
    0xffe3cc, 0xf9d3b4, 0xf0c09c, 0xe2a97f, 0xcc8f63, 0xae7049, 0x8e5637,
    0x6e4029, 0x56301f,
];
export const FUN_SKINS = [0xa8ecd0, 0xcdbdff, 0xa6dcff, 0xffbccf, 0xffe9a0];

export const HAIRS = [
    0x2b1d18, 0x4a2c1c, 0x7a4624, 0xc4823a, 0xf2d17a, 0xe9e2d6,
];
const FUN_HAIRS = [PAINT.pink, PAINT.teal, PAINT.grape, PAINT.sky];

export const SHOES = [PAINT.cream, 0x5b3b2c, 0x3d3852, PAINT.white];

/**
 * Accent pairs that read well together: for each outfit colour (in
 * ACCENTS order), the second colours it may wear.
 */
const PAIRS = {
    [PAINT.coral]: [PAINT.sun, PAINT.teal, PAINT.sky, PAINT.cream],
    [PAINT.sun]: [PAINT.blue, PAINT.coral, PAINT.grape, PAINT.sky],
    [PAINT.leaf]: [PAINT.sun, PAINT.blue, PAINT.coral, PAINT.cream],
    [PAINT.sky]: [PAINT.sun, PAINT.coral, PAINT.pink, PAINT.cream],
    [PAINT.grape]: [PAINT.sun, PAINT.teal, PAINT.pink, PAINT.cream],
    [PAINT.pink]: [PAINT.teal, PAINT.blue, PAINT.grape, PAINT.cream],
    [PAINT.teal]: [PAINT.coral, PAINT.grape, PAINT.sun, PAINT.cream],
    [PAINT.blue]: [PAINT.sun, PAINT.pink, PAINT.teal, PAINT.coral],
};

function weighted(rng, weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let x = rng.next() * total;
    for (let i = 0; i < weights.length; i++) {
        x -= weights[i];
        if (x < 0) return i;
    }
    return weights.length - 1;
}

/**
 * A look from any string (a player id, a name): the same on every screen,
 * varied, and always from pleasing colour pairs.
 */
export function lookFromSeed(seed) {
    const rng = createRandom(`party-folk:${seed}`);
    const skin = rng.chance(0.12) ? rng.pick(FUN_SKINS) : rng.pick(SKINS);
    const outfit = rng.pick(ACCENTS);
    const accent = rng.pick(PAIRS[outfit]);
    const pieceId = weighted(rng, PIECE_WEIGHTS);
    const piece = PIECES[pieceId];
    const hair = rng.chance(0.15) ? rng.pick(FUN_HAIRS) : rng.pick(HAIRS);
    let pieceColor;
    let pieceAlt;
    if (HAIRY.has(piece)) {
        pieceColor = hair;
        // Bunny ears are cloth on a band; buns and tufts are the hair.
        pieceAlt =
            piece === "bunny"
                ? rng.pick([PAINT.white, PAINT.pink, PAINT.cream, accent])
                : hair;
    } else {
        // A hat in an accent that is neither the shirt nor too close to it.
        const others = ACCENTS.filter((c) => c !== outfit);
        pieceColor =
            rng.chance(0.4) && accent !== PAINT.cream
                ? accent
                : rng.pick(others);
        pieceAlt = rng.pick([PAINT.white, PAINT.cream, PAINT.sun, outfit]);
        if (pieceAlt === pieceColor) pieceAlt = PAINT.white;
    }
    return {
        skin,
        outfit,
        accent,
        piece,
        pieceColor,
        pieceAlt,
        shoe: rng.chance(0.25) ? accent : rng.pick(SHOES),
        head: weighted(rng, [0.5, 0.25, 0.25]),
        body: rng.chance(0.5) ? 1 : 0,
        eyes: rng.chance(0.5) ? 1 : 0,
        blush: rng.chance(0.6),
        height: Math.round((1 + rng.range(-0.08, 0.08)) * 1000) / 1000,
    };
}

/** Fill in a partial look (an explicit object) with defaults. */
export function normalizeLook(look = {}) {
    const base = {
        skin: SKINS[2],
        outfit: PAINT.coral,
        accent: PAINT.sun,
        piece: "none",
        pieceColor: HAIRS[1],
        pieceAlt: PAINT.white,
        shoe: PAINT.cream,
        head: 0,
        body: 0,
        eyes: 1,
        blush: true,
        height: 1,
    };
    const out = { ...base, ...look };
    if (!PIECES.includes(out.piece)) out.piece = "none";
    out.head = clampInt(out.head, 0, HEADS.length - 1);
    out.body = clampInt(out.body, 0, 1);
    out.eyes = clampInt(out.eyes, 0, 1);
    out.height = Math.min(1.2, Math.max(0.8, Number(out.height) || 1));
    return out;
}

function clampInt(v, lo, hi) {
    return Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
}

/** Look flags as one float: piece | head << 3 | body << 5 | eyes << 6 | blush << 7. */
export function lookFlags(look) {
    return (
        PIECES.indexOf(look.piece) +
        look.head * 8 +
        look.body * 32 +
        look.eyes * 64 +
        (look.blush ? 128 : 0)
    );
}

/** Undo `lookFlags` (for tests and inspection). */
export function unpackFlags(f) {
    return {
        piece: PIECES[f % 8],
        head: Math.floor(f / 8) % 4,
        body: Math.floor(f / 32) % 2,
        eyes: Math.floor(f / 64) % 2,
        blush: Math.floor(f / 128) % 2 === 1,
    };
}

/**
 * A look as 8 floats, the crowd's two per-character look vec4s:
 * [skin, outfit, accent, pieceColor] and [flags, height, pieceAlt, shoe].
 * Colours are 24-bit sRGB integers, exact in a float32.
 */
export function packLook(look, out = new Float32Array(8), at = 0) {
    const l = normalizeLook(look);
    out[at] = l.skin & 0xffffff;
    out[at + 1] = l.outfit & 0xffffff;
    out[at + 2] = l.accent & 0xffffff;
    out[at + 3] = l.pieceColor & 0xffffff;
    out[at + 4] = lookFlags(l);
    out[at + 5] = l.height;
    out[at + 6] = l.pieceAlt & 0xffffff;
    out[at + 7] = l.shoe & 0xffffff;
    return out;
}

/** Extra height a piece adds above the head, in head radii. */
const PIECE_TOP = {
    none: 0,
    beanie: 0.44,
    cap: 0.11,
    cone: 0.92,
    bob: 0.1,
    buns: 0.16,
    bunny: 0.82,
    tuft: 0.4,
};
/** Head scale (x, y, z) per head shape. */
export const HEAD_SCALE = [
    [1, 1, 1],
    [0.95, 1.08, 0.97],
    [1.09, 0.95, 1.02],
];

/**
 * Height of the top of the character (hat included) above its feet, in
 * metres, standing. Put name tags a little above this.
 */
export function headHeight(look) {
    const l = normalizeLook(look);
    const sy = HEAD_SCALE[l.head][1];
    const top = FIGURE.head.y + FIGURE.head.r * sy * (1 + PIECE_TOP[l.piece]);
    return Math.round(top * l.height * 1000) / 1000;
}

/** Animation states, as the shader numbers them. */
export const STATES = {
    idle: 0,
    walk: 1,
    run: 2,
    jump: 3,
    cheer: 4,
    knocked: 5,
    action: 6,
    wave: 7,
    sad: 8,
    crouch: 9,
};
export const STATE_NAMES = Object.keys(STATES);

/** The state for a moving character when none is given. */
export function stateFor({ speed = 0, grounded = true }) {
    if (!grounded) return STATES.jump;
    if (speed > 2.6) return STATES.run;
    if (speed > 0.2) return STATES.walk;
    return STATES.idle;
}

/** Steps per second (cycles of the walk) for a speed in m/s. */
export function cadence(state, speed) {
    if (state === STATES.run) return Math.min(3.2, Math.max(1.6, speed / 1.5));
    if (state === STATES.walk) return Math.min(2.2, Math.max(0.9, speed / 0.8));
    return 0;
}
