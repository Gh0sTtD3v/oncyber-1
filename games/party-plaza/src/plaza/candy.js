// The candy tones of Oncyber's stepped-cube spaces, as lighter and darker
// steps of the game's palette (palette.js), for sculptures, towers and the
// stepped bases. Proposed for palette.js as CANDY.
import { PAINT } from "../palette.js";
import { blend, tint } from "./kit.js";

export const CANDY = {
    pink: tint(PAINT.pink, 0.42), // ~#F6A9C3
    sand: tint(PAINT.path, 0.08),
    red: tint(PAINT.coral, -0.04),
    orange: blend(PAINT.wood, PAINT.sun, 0.35), // ~#FE8D4A
    yellow: tint(PAINT.sun, 0.05),
    white: tint(PAINT.cream, -0.08), // off-white
    green: tint(blend(PAINT.teal, PAINT.grassDeep, 0.5), -0.6), // deep green
    cyan: tint(blend(PAINT.teal, PAINT.sky, 0.5), -0.12),
    teal: tint(PAINT.teal, -0.55),
};

export const CANDY_LIST = [
    CANDY.pink,
    CANDY.sand,
    CANDY.red,
    CANDY.orange,
    CANDY.yellow,
    CANDY.white,
    CANDY.green,
    CANDY.cyan,
    CANDY.teal,
];
