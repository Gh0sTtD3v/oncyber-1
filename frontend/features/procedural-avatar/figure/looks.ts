import * as THREE from "three/webgpu";
import type { FigureFrames } from "./shading";
import type { FigureStyle } from "./style";
import { fitSuit } from "./suit";

/**
 * A figure's look: everything of a style that is drawn on the figure and
 * that no mesh depends on. Its colours, how heavy its lines are, its
 * irises and catchlights, its underwear, its bodysuit. The rest of a style
 * is its shape: what is done to the mesh.
 *
 * Looks are kept in a table the shaders read, one row a look. Figures that
 * share a shape can then be drawn together, each with a look of its own: a
 * figure only says which row is its. Which cut its hair is belongs to
 * its shape; the hair's colours are part of its look.
 */

/**
 * A row's cells. Each holds three numbers, often a colour, and one more
 * number. Cells that are read together sit together: the body reads the
 * first twelve, of which the last seven are its bodysuit (suit.ts). Of
 * those, three hold a colour and a length; `suitTop` is where the top
 * ends over the trousers, where its band begins and the collar's upper
 * edge; `suitMarks` half the stripe's width, where the stripe ends and
 * half a side panel's width; `suitArm` how far out the shoulder's joint
 * is (0: no suit is worn), how high the arm lies and how far forward it
 * is there; `suitTrim` how deep the collar dips in front, how high the
 * sole comes and how strongly seams are marked.
 */
export const LOOK_CELLS = [
    ["tone", "flush"],
    ["scatter", "sheen"],
    ["blush", "eyeShade"],
    ["cloth", "waist"],
    ["band", "hem"],
    ["suit", "suitSleeve"],
    ["suitAccent", "suitLeg"],
    ["suitShoes", "suitShoe"],
    ["suitTop", "suitNeck"],
    ["suitMarks", "suitGusset"],
    ["suitArm", "suitWristZ"],
    ["suitTrim", "suitWrist"],
    ["lid", "lipTint"],
    ["lidUpper", "wingLength"],
    ["lidLower", "wingLift"],
    ["lip", "creaseHeight"],
    ["mouthLine", "creaseWidth"],
    ["white", "mouthWidth"],
    ["iris", "irisRadius"],
    ["irisLight", "pupilSize"],
    ["pupil", "browShadow"],
    ["brow", "glintGlow"],
    ["glint0", "noseFlush"],
    ["glint1", "mouthSoft"],
    ["hair", "hairSheen"],
    ["hairTip", "hairDepth"],
] as const;

type Cell = (typeof LOOK_CELLS)[number];
/** What a row holds as three numbers, and what as one. */
export type LookTriple = Cell[0];
export type LookNumber = Cell[1];

/** Numbers in a row: four to a cell. */
export const LOOK_SIZE = LOOK_CELLS.length * 4;

const linear = (hex: string) => {
    const colour = new THREE.Color(hex);
    return [colour.r, colour.g, colour.b];
};

/**
 * The look of a style on a figure of a given shape, as a row of the table.
 * Lengths a style gives in eye widths, mouth widths, parts of the hips'
 * height or shares of a limb are in metres here, so a row belongs to that
 * shape. Its bodysuit is fitted to the shape's limbs (`frames.limbs`):
 * measurements without them, and a style without a suit, come to no suit.
 */
export function lookOf(
    style: FigureStyle,
    frames: Pick<
        FigureFrames,
        "eyeWidth" | "mouthWidth" | "hips" | "forwardZ" | "limbs"
    >
) {
    const eye = frames.eyeWidth;
    const suit =
        style.suit && frames.limbs ? fitSuit(style.suit, frames.limbs) : null;
    // Only the colour of the light inside the skin counts, not how
    // bright it is.
    const scatter = linear(style.skin.scatter);
    const brightest = Math.max(...scatter, 1e-6);
    const glint = (index: number) => {
        const g = style.eyes.glints[index];
        return g ? [g[0] * frames.forwardZ, g[1], g[2]] : [0, 0, 0];
    };
    const triples: Record<LookTriple, number[]> = {
        tone: linear(style.skin.tone),
        scatter: scatter.map((c) => c / brightest),
        blush: linear(style.skin.blush),
        cloth: linear(style.underwear.colour),
        band: linear(style.underwear.band),
        suit: suit ? linear(style.suit.colour) : [0, 0, 0],
        suitAccent: suit ? linear(style.suit.accent) : [0, 0, 0],
        suitShoes: suit ? linear(style.suit.shoes) : [0, 0, 0],
        suitTop: suit ? [suit.hem, suit.band, suit.collar] : [0, 0, 0],
        suitMarks: suit ? [suit.stripe, suit.stripeEnd, suit.panel] : [0, 0, 0],
        suitArm: suit ? [suit.shoulder, suit.arm, suit.shoulderZ] : [0, 0, 0],
        suitTrim: suit ? [suit.dip, suit.sole, suit.seams] : [0, 0, 0],
        lid: linear(style.lids.colour),
        lidUpper: style.lids.upper.map((w) => w * eye),
        lidLower: style.lids.lower.map((w) => w * eye),
        lip: linear(style.mouth.lip),
        mouthLine: linear(style.mouth.line),
        white: linear(style.eyes.white),
        iris: linear(style.eyes.iris),
        irisLight: linear(style.eyes.irisLight),
        pupil: linear(style.eyes.pupil),
        brow: linear(style.brows.colour),
        glint0: glint(0),
        glint1: glint(1),
        // tokens-ok: a hair material's fallback paint, not interface colour.
        hair: linear(style.hair?.colour ?? "#000000"),
        // tokens-ok: as above.
        hairTip: linear(style.hair?.tip ?? style.hair?.colour ?? "#000000"),
    };
    const numbers: Record<LookNumber, number> = {
        flush: style.skin.flush,
        noseFlush: style.skin.noseFlush ?? 0.8,
        sheen: style.skin.sheen,
        eyeShade: style.eyes.shade,
        waist: style.underwear.waist * frames.hips,
        hem: style.underwear.hem * frames.hips,
        suitSleeve: suit?.sleeve ?? 0,
        suitLeg: suit?.leg ?? 0,
        suitShoe: suit?.shoe ?? 0,
        suitNeck: suit?.neck ?? 0,
        suitGusset: suit?.gusset ?? 0,
        suitWristZ: suit?.wristZ ?? 0,
        suitWrist: suit?.wrist ?? 0,
        lipTint: style.mouth.lipTint,
        wingLength: style.lids.wing[0] * eye,
        wingLift: style.lids.wing[1] * eye,
        creaseHeight: style.lids.crease[0] * eye,
        creaseWidth: style.lids.crease[1] * eye,
        mouthWidth: style.mouth.lineWidth * frames.mouthWidth,
        mouthSoft: style.mouth.soft ?? 0,
        irisRadius: style.eyes.radius * eye,
        pupilSize: style.eyes.pupilSize,
        browShadow: style.brows.shadow ?? 0.4,
        glintGlow: style.eyes.glow,
        hairSheen: style.hair?.sheen ?? 0.5,
        hairDepth: style.hair?.depth ?? 0.6,
    };
    const row = new Float32Array(LOOK_SIZE);
    LOOK_CELLS.forEach(([triple, number], cell) => {
        row.set(triples[triple], cell * 4);
        row[cell * 4 + 3] = numbers[number];
    });
    return row;
}

/** A table of looks for figures of one shape. */
export interface FigureLooks {
    /** One row a look, `LOOK_CELLS.length` across. */
    texture: THREE.DataTexture;
    /** How many looks it has room for. */
    capacity: number;
    /** Give a row the look of a style. */
    set(row: number, style: FigureStyle): void;
    dispose(): void;
}

/**
 * A table of looks for figures of the shape these measurements were
 * taken from, with room for `capacity` of them.
 */
export function createFigureLooks(
    frames: FigureFrames,
    capacity = 1
): FigureLooks {
    if (!Number.isInteger(capacity) || capacity < 1)
        throw new RangeError("A table of looks holds one look or more");
    // Kept as the 32-bit numbers a uniform would hold, so nothing is
    // rounded on the way to the shader.
    const data = new Float32Array(LOOK_SIZE * capacity);
    const texture = new THREE.DataTexture(
        data,
        LOOK_CELLS.length,
        capacity,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    texture.name = "figure-looks";
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return {
        texture,
        capacity,
        set(row, style) {
            if (!Number.isInteger(row) || row < 0 || row >= capacity)
                throw new RangeError(`The table has no row ${row}`);
            data.set(lookOf(style, frames), row * LOOK_SIZE);
            texture.needsUpdate = true;
        },
        dispose() {
            texture.dispose();
        },
    };
}
