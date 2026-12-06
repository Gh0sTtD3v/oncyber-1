/**
 * A figure avatar a visitor makes with sliders: which character it starts
 * from, then its skin, hair, eyes, bodysuit, build, weight and height.
 * Kept free of the generator's code, so the picker can show the sliders
 * without loading it.
 *
 * Every value is a whole number, and the whole avatar is written in its
 * address (`?made=1.<skin>.<hair>.<eyes>.<suit>.<build>.<weight>.<height>`
 * after the character's path), so it is saved as any avatar is, and
 * everyone who sees it builds the same person.
 *
 * Colours and height are part of a figure's look, which costs nothing per
 * figure. Build and weight change its shape, and a crowd keeps a set of
 * tables on the card for each shape there is (figure/cast.ts): so they
 * come in a few steps, and visitors who choose the same steps share one.
 */

/** The characters a made avatar can start from, by catalogue id. */
export const MADE_BASES = [
    // Its own skin, for the picker to show where the skin slider's middle is.
    { id: "figure", name: "Stagehand", tone: "#c98162" },
    { id: "usher", name: "Usher", tone: "#d08c6b" },
] as const;
export type MadeBase = (typeof MADE_BASES)[number]["id"];

/** Natural hair colours, darkest first; brows and lid lines follow. */
export const HAIR_COLOURS = [
    { name: "Black", colour: "#16120f" },
    { name: "Dark brown", colour: "#33211f" },
    { name: "Brown", colour: "#5a3622" },
    { name: "Chestnut", colour: "#7a4a2a" },
    { name: "Auburn", colour: "#8a3b22" },
    { name: "Copper", colour: "#b35a2e" },
    { name: "Dark blonde", colour: "#9a7448" },
    { name: "Blonde", colour: "#c9a26b" },
    { name: "Platinum", colour: "#e2d3b4" },
    { name: "Grey", colour: "#8d8a86" },
    { name: "White", colour: "#e8e6e2" },
];

/** Iris colours: at the rim and towards the middle. */
export const EYE_COLOURS = [
    { name: "Dark brown", iris: "#2e1915", light: "#5e382c" },
    { name: "Brown", iris: "#4a2a18", light: "#8a5a34" },
    { name: "Hazel", iris: "#5a4320", light: "#9a8040" },
    { name: "Amber", iris: "#7a4a14", light: "#c08a30" },
    { name: "Green", iris: "#2f4a2a", light: "#6a8a4a" },
    { name: "Grey-green", iris: "#46564a", light: "#8a9a88" },
    { name: "Blue", iris: "#24405e", light: "#5a86b0" },
    { name: "Light blue", iris: "#3a5a7a", light: "#8ab0d0" },
    { name: "Grey", iris: "#4a5058", light: "#8a929a" },
];

/** Bodysuit colours: its cloth, its stripe and panels, its shoes. */
export const SUIT_COLOURS = [
    { name: "White", colour: "#eceef2", accent: "#17181c", shoes: "#e6e8ec" },
    { name: "Black", colour: "#1b1c20", accent: "#eceef2", shoes: "#202125" },
    { name: "Grey", colour: "#7c8088", accent: "#17181c", shoes: "#8a8e96" },
    { name: "Red", colour: "#b8322c", accent: "#17181c", shoes: "#c03c36" },
    { name: "Orange", colour: "#d8692a", accent: "#17181c", shoes: "#de7434" },
    { name: "Yellow", colour: "#e2c03a", accent: "#17181c", shoes: "#e6c64a" },
    { name: "Green", colour: "#3f8a4a", accent: "#17181c", shoes: "#4a9454" },
    { name: "Teal", colour: "#2a8a8a", accent: "#17181c", shoes: "#349494" },
    { name: "Blue", colour: "#2d5bb8", accent: "#eceef2", shoes: "#3664c0" },
    { name: "Navy", colour: "#1f2a4a", accent: "#eceef2", shoes: "#263254" },
    { name: "Purple", colour: "#6a3fa0", accent: "#eceef2", shoes: "#7448aa" },
    { name: "Pink", colour: "#e08ab0", accent: "#17181c", shoes: "#e494b8" },
];

/**
 * The fairest and the deepest skin the skin slider runs to; at its middle
 * a made avatar has its character's own (figure/vary.ts).
 */
export const FAIREST_SKIN = "#f1cfb6";
export const DEEPEST_SKIN = "#6a4230";

export interface MadeFigure {
    base: MadeBase;
    /** From -10, the fairest skin, through 0, the character's own, to 10. */
    skin: number;
    /** An index into `HAIR_COLOURS`, `EYE_COLOURS`, `SUIT_COLOURS`. */
    hair: number;
    eyes: number;
    suit: number;
    /** From -2, slight, to 2, broad: shoulders, chest, arms and muscle. */
    build: number;
    /** From -2, lean, to 3, heavy. */
    weight: number;
    /** From -5 to 5, about two centimetres a step. */
    height: number;
}

type Slider = Exclude<keyof MadeFigure, "base">;

/** The sliders, in the order the address writes them and the picker shows them. */
export const MADE_SLIDERS: {
    key: Slider;
    label: string;
    min: number;
    max: number;
    /** What the two ends are, for the picker. */
    ends: [string, string];
}[] = [
    { key: "skin", label: "Skin", min: -10, max: 10, ends: ["Fair", "Deep"] },
    {
        key: "hair",
        label: "Hair",
        min: 0,
        max: HAIR_COLOURS.length - 1,
        ends: ["Dark", "Light"],
    },
    {
        key: "eyes",
        label: "Eyes",
        min: 0,
        max: EYE_COLOURS.length - 1,
        ends: ["Brown", "Grey"],
    },
    {
        key: "suit",
        label: "Bodysuit",
        min: 0,
        max: SUIT_COLOURS.length - 1,
        ends: ["White", "Pink"],
    },
    {
        key: "build",
        label: "Build",
        min: -2,
        max: 2,
        ends: ["Slight", "Broad"],
    },
    {
        key: "weight",
        label: "Weight",
        min: -2,
        max: 3,
        ends: ["Lean", "Heavy"],
    },
    {
        key: "height",
        label: "Height",
        min: -5,
        max: 5,
        ends: ["Shorter", "Taller"],
    },
];

/** Each character as drawn: where its own colours sit on the sliders. */
export function madeDefault(base: MadeBase = "figure"): MadeFigure {
    return {
        base,
        skin: 0,
        hair: base === "usher" ? 3 : 1,
        eyes: base === "usher" ? 1 : 0,
        suit: 0,
        build: 0,
        weight: 0,
        height: 0,
    };
}

const VERSION = 1;

/** The `made` value of an avatar's address. */
export function madeCode(made: MadeFigure) {
    return [VERSION, ...MADE_SLIDERS.map(({ key }) => made[key])].join(".");
}

/**
 * The sliders an address's `made` value sets, each held within its range;
 * null if it is not one.
 */
export function readMadeCode(
    code: string | null | undefined,
    base: MadeBase
): MadeFigure | null {
    if (!code) return null;
    const parts = code.split(".").map(Number);
    if (parts[0] !== VERSION || parts.length !== MADE_SLIDERS.length + 1)
        return null;
    if (!parts.every(Number.isInteger)) return null;
    const made = madeDefault(base);
    MADE_SLIDERS.forEach(({ key, min, max }, i) => {
        made[key] = Math.min(max, Math.max(min, parts[i + 1]));
    });
    return made;
}

/** Whether a character can be the start of a made avatar. */
export const isMadeBase = (id: string): id is MadeBase =>
    MADE_BASES.some((base) => base.id === id);
