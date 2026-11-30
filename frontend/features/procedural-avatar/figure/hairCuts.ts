import { LAYERED_CUT } from "./cuts/layered";
import type { HairCut, LockGroup } from "./hair";

/**
 * Cuts grown from a few numbers (see `LockGroup` in hair.ts). Lengths
 * are in head sizes, about 10 cm; a patch of the scalp is given round
 * the head and up it, or over it from the brow and aside of the parting.
 */

/** Short on top and combed forwards; the sides and back cut close. */
const CROP_CUT: HairCut = {
    id: "crop",
    name: "Crop",
    groups: [
        {
            count: 44,
            roots: { over: [20, 150], aside: [-52, 52] },
            comb: [0.15, -0.15, 1],
            length: 0.55,
            lift: 0.22,
            width: 0.18,
            thick: 0.05,
            vary: 0.6,
        },
    ],
};

/** Standing out from the head in points. */
const SPIKES_CUT: HairCut = {
    id: "spikes",
    name: "Spikes",
    groups: [
        {
            count: 28,
            roots: { over: [22, 200], aside: [-75, 75] },
            comb: [0, 0.5, -0.5],
            fan: 0.8,
            lift: 0.85,
            turn: 0.2,
            hold: 0,
            fall: 0.25,
            length: 0.9,
            // As thick as they are wide: points, from any side.
            width: 0.22,
            thick: 0.2,
            belly: 0.15,
            root: 1,
            taper: 0.6,
            vary: 0.6,
        },
    ],
};

/**
 * Behind each ear and down the nape, hair hanging to long points on the
 * neck, longest in the middle: for cuts that leave the ears bare. (In
 * front of an ear the hairline itself comes down to a point.)
 */
const NAPE: LockGroup = {
    count: 5,
    roots: { round: [110, 180], up: [-24, -2] },
    mirror: true,
    comb: [0, -1, -0.45],
    fall: 0.9,
    hold: 0.6,
    length: [0.6, 1.0],
    body: 0.03,
    width: 0.17,
    thick: 0.035,
    belly: 0.5,
    root: 0.9,
    taper: 0.8,
    wave: [0.025, 0.8],
    sleek: 0.7,
    vary: 0.4,
};

/**
 * The Stagehand's own, off his sheet: thick and wavy, parted over the
 * brow. From the parting and the crown it runs in long bands, up off
 * the brow and out over the sides and the back, their ends flicked out
 * over the ears; under them it falls to points at the nape, and a lock
 * hangs by the face each side.
 */
const SWEPT_CUT: HairCut = {
    id: "swept",
    name: "Swept",
    // The point in front of each ear comes further down than most.
    hairline: { up: [18, 12, 3, -44, -15, -4, -44, -56] },
    fill: 0.95,
    groups: [
        // Up off the brow each side of the parting, and back over the
        // head.
        {
            count: 6,
            roots: { over: [19, 24], aside: [3, 46] },
            mirror: true,
            comb: [0.45, 0.15, -1],
            lift: 0.55,
            turn: 0.5,
            fall: 0.6,
            hold: 0.8,
            // Over the hair that comes off the parting behind them.
            off: 0.04,
            length: 1.9,
            body: 0.5,
            wave: [0.09, 1.1, 0.2],
            flick: 0.6,
            width: 0.22,
            thick: 0.075,
            belly: 0.5,
            root: 0.35,
            taper: 0.5,
            stack: 0.09,
            sleek: 0.5,
            vary: 0.35,
        },
        // From the parting out over the top and back down the sides.
        {
            count: 8,
            roots: { over: [32, 118], aside: [3, 12] },
            mirror: true,
            comb: [0.75, 0, -1],
            fan: 0.2,
            lift: 0.5,
            turn: 0.4,
            fall: 0.6,
            hold: 0.8,
            length: 1.8,
            body: 0.42,
            wave: [0.09, 1.1, 0.5],
            flick: 0.6,
            width: 0.22,
            thick: 0.075,
            belly: 0.55,
            root: 0.35,
            taper: 0.5,
            stack: 0.04,
            sleek: 0.5,
            vary: 0.35,
        },
        // Behind the parting, back along the middle of the head and
        // over the crown: the parting shows over the brow and no
        // further.
        {
            count: 4,
            roots: { over: [48, 112], aside: [-4, 4] },
            comb: [0, 0, -1],
            lift: 0.2,
            fall: 0.5,
            hold: 0.9,
            off: 0.03,
            length: 1.5,
            body: 0.27,
            wave: [0.07, 1, 0.3],
            flick: 0.5,
            width: 0.22,
            thick: 0.075,
            belly: 0.5,
            root: 0.2,
            taper: 0.5,
            stack: 0.04,
            sleek: 0.5,
            vary: 0.35,
        },
        // From the temples back over the ears, their ends turned out.
        {
            count: 5,
            roots: { over: [30, 100], aside: [46, 72] },
            mirror: true,
            comb: [0.25, -0.9, -0.7],
            lift: 0.35,
            fall: 0.5,
            hold: 0.8,
            length: 1.35,
            body: 0.3,
            wave: [0.06, 1, 0.5],
            flick: 0.6,
            width: 0.2,
            thick: 0.07,
            belly: 0.5,
            root: 0.35,
            taper: 0.5,
            sleek: 0.5,
            vary: 0.3,
        },
        // From the crown down the back.
        {
            count: 11,
            roots: { round: [112, 248], up: [42, 68] },
            comb: [0, -1, -0.25],
            fan: 0.5,
            lift: 0.4,
            fall: 0.6,
            hold: 0.8,
            length: 1.55,
            body: 0.3,
            wave: [0.06, 1, 0.5],
            flick: 0.55,
            width: 0.22,
            thick: 0.075,
            belly: 0.55,
            root: 0.35,
            taper: 0.5,
            stack: 0.04,
            sleek: 0.5,
            vary: 0.35,
        },
        NAPE,
        // A lock down the side of the face each side, between the eye
        // and the ear, and a strand in the middle of the brow.
        {
            count: 1,
            roots: { round: [56, 60], up: [4, 8] },
            mirror: true,
            comb: [0, -1, 0.12],
            lie: true,
            hold: 1,
            off: 0.008,
            body: 0.012,
            length: 0.92,
            flick: 0.1,
            wave: [0.02, 0.6],
            width: 0.1,
            thick: 0.03,
            belly: 0.25,
            root: 0.8,
            taper: 1,
            sleek: 0.6,
            vary: 0.15,
        },
        {
            count: 1,
            roots: { over: [19, 21], aside: [-5, -3] },
            comb: [0.08, -1, 0.35],
            lift: 0.25,
            hold: 0,
            fall: 0.6,
            length: 0.75,
            wave: [0.012, 0.8],
            width: 0.04,
            thick: 0.022,
            belly: 0.2,
            taper: 1,
            vary: 0,
        },
    ],
};

/** To the jaw, parted in the middle, with a fringe. */
const BOB_CUT: HairCut = {
    id: "bob",
    name: "Bob",
    groups: [
        {
            count: 10,
            roots: { over: [30, 165], aside: [4, 58] },
            mirror: true,
            comb: [0.7, -1, 0],
            length: 1.7,
            fall: 1,
            flick: -0.2,
            width: 0.3,
            thick: 0.05,
            tip: 0.75,
            sleek: 0.8,
            vary: 0.12,
        },
        {
            count: 12,
            roots: { round: [108, 252], up: [10, 60] },
            comb: [0, -1, -0.3],
            length: 1.6,
            fall: 1,
            flick: -0.2,
            width: 0.3,
            thick: 0.05,
            tip: 0.75,
            sleek: 0.8,
            vary: 0.12,
        },
        {
            count: 7,
            roots: { over: [22, 30], aside: [-42, 42] },
            comb: [0, -1, 0.5],
            length: 0.6,
            width: 0.2,
            thick: 0.05,
            tip: 0.7,
            sleek: 0.8,
            vary: 0.12,
        },
    ],
};

/** Cut to the scalp all over: the cover and nothing on it. */
const BUZZ_CUT: HairCut = { id: "buzz", name: "Buzz", groups: [] };

/** Combed flat and straight back. */
const SLICK_CUT: HairCut = {
    id: "slick",
    name: "Slick",
    fill: 1,
    groups: [
        {
            count: 18,
            roots: { over: [17, 100], aside: [-50, 50] },
            comb: [0, -0.2, -1],
            lift: 0.15,
            hold: 1,
            body: 0.06,
            fall: 0.5,
            length: 1.6,
            width: 0.2,
            thick: 0.05,
            sleek: 0.7,
            vary: 0.15,
        },
        {
            count: 7,
            roots: { over: [20, 100], aside: [50, 80] },
            mirror: true,
            comb: [0, -0.3, -1],
            lift: 0.1,
            hold: 1,
            body: 0.04,
            fall: 0.5,
            length: 1.15,
            width: 0.19,
            thick: 0.05,
            sleek: 0.7,
            vary: 0.15,
        },
        {
            count: 12,
            roots: { round: [118, 242], up: [-5, 55] },
            comb: [0, -1, -0.2],
            lift: 0.1,
            hold: 1,
            body: 0.04,
            length: 0.75,
            width: 0.2,
            thick: 0.05,
            sleek: 0.7,
            vary: 0.15,
        },
        { ...NAPE, length: [0.35, 0.55], wave: undefined },
    ],
};

/** A crest down the middle of the head, the sides cut close. */
const MOHAWK_CUT: HairCut = {
    id: "mohawk",
    name: "Mohawk",
    groups: [
        {
            count: 18,
            roots: { over: [18, 205], aside: [-9, 9] },
            comb: [0, 1, -0.1],
            fan: 0.6,
            lift: 1,
            turn: 0.1,
            hold: 0,
            length: 0.8,
            width: 0.19,
            thick: 0.17,
            belly: 0.3,
            root: 1,
            taper: 0.6,
            vary: 0.3,
        },
    ],
};

/** Tied back in a tail. */
const TAIL_CUT: HairCut = {
    id: "tail",
    name: "Tail",
    fill: 1,
    groups: [
        {
            count: 24,
            roots: { over: [17, 150], aside: [-78, 78] },
            comb: [0, 0, -1],
            gather: [180, 20],
            hold: 1,
            body: 0.03,
            length: 2.2,
            width: 0.2,
            thick: 0.045,
            belly: 0.3,
            tip: 0.5,
            sleek: 0.7,
            vary: 0.15,
        },
        {
            count: 10,
            roots: { round: [112, 248], up: [-44, 2] },
            comb: [0, 1, 0],
            gather: [180, 20],
            hold: 1,
            body: 0.03,
            length: 1.4,
            width: 0.19,
            thick: 0.045,
            belly: 0.3,
            tip: 0.5,
            sleek: 0.7,
            vary: 0.15,
        },
        {
            count: 9,
            roots: { at: [180, 20], within: 5 },
            comb: [0, -1, -0.6],
            lift: 0.9,
            turn: 0.25,
            hold: 0,
            fall: 1.2,
            length: 1.7,
            wave: [0.04, 1.2, 0.3],
            width: 0.16,
            thick: 0.07,
            root: 0.9,
            vary: 0.3,
        },
    ],
};

/** Short curls all over. */
const CURLS_CUT: HairCut = {
    id: "curls",
    name: "Curls",
    fill: 0.9,
    groups: [
        {
            count: 64,
            roots: { over: [17, 215], aside: [-84, 84] },
            comb: [0, -0.3, 0],
            fan: 1,
            lift: 0.75,
            hold: 0.3,
            body: 0.12,
            length: 0.5,
            curl: [0.045, 1.3],
            width: 0.15,
            thick: 0.08,
            belly: 0.5,
            root: 0.8,
            tip: 0.5,
            vary: 0.5,
        },
    ],
};

/** Down all round from the crown, with a fringe to the brows. */
const FRINGE_CUT: HairCut = {
    id: "fringe",
    name: "Fringe",
    fill: 0.9,
    groups: [
        {
            count: 13,
            roots: { over: [42, 100], aside: [-52, 52] },
            comb: [0, -0.5, 1],
            hold: 1,
            body: 0.08,
            fall: 0.6,
            length: 1.1,
            width: 0.17,
            thick: 0.06,
            vary: 0.3,
        },
        {
            count: 9,
            roots: { over: [50, 122], aside: [40, 80] },
            mirror: true,
            comb: [1, -1, 0],
            hold: 1,
            body: 0.08,
            fall: 0.6,
            length: 1.05,
            width: 0.17,
            thick: 0.06,
            vary: 0.3,
        },
        {
            count: 15,
            roots: { round: [108, 252], up: [5, 70] },
            comb: [0, -1, -0.3],
            hold: 1,
            body: 0.08,
            length: 1.05,
            width: 0.17,
            thick: 0.06,
            vary: 0.3,
        },
    ],
};

/**
 * The cuts a figure can wear, by id. Each is data (see hair.ts): a new
 * cut is a new entry here.
 */
export const HAIR_CUTS: Record<string, HairCut> = Object.fromEntries(
    [
        LAYERED_CUT,
        SWEPT_CUT,
        CROP_CUT,
        BUZZ_CUT,
        SLICK_CUT,
        FRINGE_CUT,
        SPIKES_CUT,
        MOHAWK_CUT,
        CURLS_CUT,
        TAIL_CUT,
        BOB_CUT,
    ].map((cut) => [cut.id, cut])
);

/** The cut a style names or gives, or null for none. */
export function cutOf(hair: string | HairCut | undefined): HairCut | null {
    if (!hair) return null;
    if (typeof hair !== "string") return hair;
    const cut = HAIR_CUTS[hair];
    if (!cut) throw new RangeError(`There is no cut called "${hair}"`);
    return cut;
}
