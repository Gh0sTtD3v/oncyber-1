import * as THREE from "three/webgpu";
import {
    Discard,
    Fn,
    If,
    Loop,
    abs,
    atan,
    attribute,
    cameraProjectionMatrix,
    clamp,
    cross,
    dFdx,
    dFdy,
    dot,
    exp,
    float as f32,
    floor,
    fract,
    fwidth,
    // As i32: the browser build leaves a bare `int` unbound.
    int as i32,
    ivec2,
    length,
    max,
    min,
    mix,
    normalGeometry,
    normalView,
    normalWorld,
    normalize,
    positionGeometry,
    positionLocal,
    positionView,
    pow,
    saturate,
    select,
    sin,
    smoothstep,
    texture,
    uniform,
    uniformArray,
    uv,
    varying,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { markCrowdMaterial } from "../../lobby/webgpu/crowdMaterial";
import { partId } from "./format";
export { CLOTH_KINDS } from "./outfitFiles";
import { CLOTH_FABRICS, CLOTH_SWINGS } from "./outfitFiles";
import type { ClothStripes } from "./outfitFiles";
import { LOOK_CELLS, createFigureLooks, type FigureLooks } from "./looks";
import {
    RIM_POINTS,
    type BrowLine,
    type EarFrame,
    type OpeningFrame,
    type V3,
} from "./shape";
import type { FigureStyle } from "./style";
import type { FigureLimbs } from "./suit";

/**
 * How a figure is drawn. Nothing is looked up in a picture: the skin is
 * lit from what is stored on its vertices, and every feature (irises, lid
 * lines, brows, lips, underwear) is a shape worked out per pixel from
 * where the point is on the resting figure, so it stays sharp at any size
 * and follows the face as it moves.
 *
 * What a shader needs to know of a character comes two ways. Its shape
 * (where its eyes, mouth, brows and ears are) is measured once on the
 * figure and is the same for everything drawn with these materials. Its
 * look (colours, line weights) is a row of a small table of numbers, see
 * looks.ts, so that figures of one shape can be drawn together, each
 * with a look of its own.
 *
 * The light is the same wherever the figure stands and whichever way it is
 * seen from: a broad key from over the viewer's left shoulder, a cool fill
 * from the right, light from behind on its edges, sky above and warm floor
 * below.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Where a figure's features are, measured on the figure itself. */
export interface FigureFrames {
    /** Which way the figure faces along z in its own space: +1 or -1. */
    forwardZ: number;
    /** The sign of x on the figure's left. */
    leftSign: number;
    eyes: { left: OpeningFrame; right: OpeningFrame };
    mouth: OpeningFrame;
    brows: { left: BrowLine; right: BrowLine };
    /** Corner to corner of an eye, and of the mouth, seen from the front. */
    eyeWidth: number;
    mouthWidth: number;
    /** Each eye's inner corner, and its own width. */
    corners: Record<"left" | "right", { x: number; y: number; width: number }>;
    /** The bowl of each ear, where the style has shaped them. */
    ears: { left: EarFrame; right: EarFrame } | null;
    /** Middle of each cheek: [out from the middle of the face, y, z]. */
    cheek: V3;
    /** The tip of the nose. */
    nose: V3;
    /**
     * The shade the nose casts under itself: where its middle is, how
     * far it reaches across, up and down, and in depth, and how deep it
     * is, 0 to 1.
     */
    noseShade: { centre: V3; reach: V3; depth: number };
    /**
     * Where the head went, if the figure was given another build: a
     * point of it as measured here is drawn at `to + (point - from) *
     * scale`. Everything else in these frames is where the head was.
     */
    head?: { from: V3; to: V3; scale: number } | null;
    /** Height of the hip joint off the floor, and how far forward it is. */
    hips: number;
    hipsZ: number;
    /**
     * Where its limbs are, for a bodysuit to be fitted to (suit.ts):
     * nothing if its skeleton has not the bones for it.
     */
    limbs?: FigureLimbs | null;
}

/** Most points a brow's line can have. */
export const BROW_KNOTS = 6;
/** How far below a brow its shadow reaches, in eye widths. */
export const BROW_SHADOW_REACH = 0.2;

// Light directions, as the viewer sees them: x to the right, y up, z
// towards the viewer.
const KEY = normalize(vec3(-0.42, 0.56, 0.72));
const FILL = normalize(vec3(0.82, 0.02, 0.57));
const BEHIND = normalize(vec3(0.55, 0.4, -0.73));
const KEY_LIGHT = vec3(1.0, 0.97, 0.93);
const FILL_LIGHT = vec3(0.8, 0.86, 1.0);
const SKY = vec3(0.93, 0.93, 1.0);
const FLOOR = vec3(0.97, 0.87, 0.84);

const linear = (hex: string) => {
    const c = new THREE.Color(hex);
    return new THREE.Vector3(c.r, c.g, c.b);
};
const v3 = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);

/** A figure's measurements as values a shader reads: its shape. */
function shapeUniforms(style: FigureStyle, frames: FigureFrames) {
    const eyes = [frames.eyes.left, frames.eyes.right];
    const openings = [...eyes, frames.mouth];
    // Each rim, closed: its first point again at the end.
    const rims = openings.flatMap((o) =>
        [...o.rim, o.rim[0]].map((p) => new THREE.Vector2(p[0], p[1]))
    );
    const brows = [frames.brows.left, frames.brows.right];
    const knots = brows.flatMap((brow) =>
        Array.from({ length: BROW_KNOTS }, (_, i) => {
            const k = brow.knots[Math.min(i, brow.knots.length - 1)];
            return new THREE.Vector3(k.along, k.up, k.width / 2);
        })
    );
    const ears = [frames.ears?.left, frames.ears?.right];
    return {
        cheek: uniform(v3(frames.cheek)),
        nose: uniform(v3(frames.nose)),
        noseShade: uniform(v3(frames.noseShade.centre)),
        noseReach: uniform(v3(frames.noseShade.reach)),
        noseDepth: uniform(frames.noseShade.depth),
        // Where the head is drawn against where it was measured.
        headFrom: uniform(v3(frames.head?.from ?? [0, 0, 0])),
        headTo: uniform(v3(frames.head?.to ?? [0, 0, 0])),
        headScale: uniform(frames.head?.scale ?? 1),
        headMoved: !!frames.head,
        leftSign: uniform(frames.leftSign),
        forwardZ: uniform(frames.forwardZ),
        // Per opening: where it is, and its two axes.
        centres: uniformArray(openings.map((o) => v3(o.centre))),
        across: uniformArray(openings.map((o) => v3(o.across))),
        ups: uniformArray(openings.map((o) => v3(o.up))),
        rims: uniformArray(rims),
        eyeSpan: uniform(frames.eyeWidth),
        // Where light that entered the eye from the key's side comes out
        // again, in the iris's own axes: across from it and below.
        irisGlow: uniform(new THREE.Vector2(0.55 * frames.forwardZ, -0.83)),
        // Each ear's bowl; with no ears shaped, somewhere nothing is.
        earCentre: uniformArray(
            ears.map((e) => (e ? v3(e.centre) : new THREE.Vector3(0, -9, 0)))
        ),
        earLong: uniformArray(
            ears.map((e) => (e ? v3(e.long) : new THREE.Vector3()))
        ),
        earShort: uniformArray(
            ears.map((e) => (e ? v3(e.short) : new THREE.Vector3()))
        ),
        earOut: uniformArray(
            ears.map((e) => (e ? v3(e.out) : new THREE.Vector3()))
        ),
        earShade: uniform(
            frames.ears
                ? Math.min(1, (style.shape.ears?.cup ?? 0) / 0.3) * 0.5
                : 0
        ),
        browKnots: uniformArray(knots),
        browCount: uniform(
            new THREE.Vector2(
                Math.min(BROW_KNOTS, brows[0].knots.length),
                Math.min(BROW_KNOTS, brows[1].knots.length)
            )
        ),
        browSize: uniform(
            new THREE.Vector4(
                brows[0].length,
                brows[0].height,
                brows[1].length,
                brows[1].height
            )
        ),
        mouthSpan: uniform(frames.mouthWidth),
        hipsZ: uniform(frames.hipsZ),
    };
}

/**
 * One cell of a table kept in a texture, by its column and row: whole
 * numbers, so nothing of how a texture is placed on a surface applies,
 * and nothing about it changes from frame to frame.
 */
export function tableCell(table: Node, column: Node | number, row: Node): Node {
    const cell = table.load(
        ivec2(typeof column === "number" ? i32(column) : column, row)
    );
    cell.updateMatrix = false;
    cell.updateType = "none";
    return cell;
}

/**
 * Where a character's measurements sit in a row of a table of them, for
 * crowds whose figures are not all one character: the cell each starts
 * at. A cell holds four numbers; what holds three has a single number
 * beside it (`FRAME_BESIDE`).
 */
export const FRAME = {
    cheek: 0,
    nose: 1,
    noseShade: 2,
    noseReach: 3,
    headFrom: 4,
    headTo: 5,
    browCount: 6,
    browSize: 7,
    centres: 8,
    across: 11,
    ups: 14,
    earCentre: 17,
    earLong: 19,
    earShort: 21,
    earOut: 23,
    browKnots: 25,
    rims: 25 + 2 * BROW_KNOTS,
} as const;
/** The single numbers, by the cell whose fourth place each takes. */
const FRAME_BESIDE = {
    noseDepth: FRAME.cheek,
    eyeSpan: FRAME.nose,
    mouthSpan: FRAME.noseShade,
    earShade: FRAME.noseReach,
    headScale: FRAME.headFrom,
} as const;
/**
 * After those, what sewn cloth's weave is wrapped round on the resting
 * character (see `createClothMaterial`): not a measurement of its face,
 * so `shapeRowOf` leaves it for whoever knows where its bones rest.
 */
export const FRAME_AXES = FRAME.rims + 3 * (RIM_POINTS + 1);
/** Cells in a row of measurements. */
export const FRAME_CELLS = FRAME_AXES + 1;

/**
 * A character's measurements as a row of such a table: the numbers
 * `shapeUniforms` would hand a shader, each where `FRAME` says. What is
 * the same for every character of a figure (which way it faces, which
 * side is its left, where its hips are) is not in it.
 */
export function shapeRowOf(style: FigureStyle, frames: FigureFrames) {
    const row = new Float32Array(FRAME_CELLS * 4);
    const put = (cell: number, values: readonly number[]) =>
        row.set(values, cell * 4);
    const openings = [frames.eyes.left, frames.eyes.right, frames.mouth];
    const brows = [frames.brows.left, frames.brows.right];
    const ears = [frames.ears?.left, frames.ears?.right];
    put(FRAME.cheek, [...frames.cheek, frames.noseShade.depth]);
    put(FRAME.nose, [...frames.nose, frames.eyeWidth]);
    put(FRAME.noseShade, [...frames.noseShade.centre, frames.mouthWidth]);
    put(FRAME.noseReach, [
        ...frames.noseShade.reach,
        frames.ears ? Math.min(1, (style.shape.ears?.cup ?? 0) / 0.3) * 0.5 : 0,
    ]);
    put(FRAME.headFrom, [
        ...(frames.head?.from ?? [0, 0, 0]),
        frames.head?.scale ?? 1,
    ]);
    put(FRAME.headTo, frames.head?.to ?? [0, 0, 0]);
    put(FRAME.browCount, [
        Math.min(BROW_KNOTS, brows[0].knots.length),
        Math.min(BROW_KNOTS, brows[1].knots.length),
    ]);
    put(FRAME.browSize, [
        brows[0].length,
        brows[0].height,
        brows[1].length,
        brows[1].height,
    ]);
    openings.forEach((opening, i) => {
        put(FRAME.centres + i, opening.centre);
        put(FRAME.across + i, opening.across);
        put(FRAME.ups + i, opening.up);
        [...opening.rim, opening.rim[0]].forEach((point, k) =>
            put(FRAME.rims + i * (RIM_POINTS + 1) + k, [point[0], point[1]])
        );
    });
    ears.forEach((ear, i) => {
        // With no ears shaped, somewhere nothing is.
        put(FRAME.earCentre + i, ear ? ear.centre : [0, -9, 0]);
        put(FRAME.earLong + i, ear ? ear.long : [0, 0, 0]);
        put(FRAME.earShort + i, ear ? ear.short : [0, 0, 0]);
        put(FRAME.earOut + i, ear ? ear.out : [0, 0, 0]);
    });
    brows.forEach((brow, i) => {
        for (let k = 0; k < BROW_KNOTS; k++) {
            const knot = brow.knots[Math.min(k, brow.knots.length - 1)];
            put(FRAME.browKnots + i * BROW_KNOTS + k, [
                knot.along,
                knot.up,
                knot.width / 2,
            ]);
        }
    });
    return row;
}

/**
 * A character's measurements as values a shader reads from a row of a
 * table of them: what `shapeUniforms` gives, for a crowd whose figures
 * each say which row is theirs. `same` is what every character of the
 * figure shares.
 */
function shapeCells(
    table: THREE.Texture,
    row: Node,
    same: Pick<FigureFrames, "forwardZ" | "leftSign" | "hipsZ">
): ReturnType<typeof shapeUniforms> {
    const from = texture(table);
    const cell = (column: Node | number): Node => tableCell(from, column, row);
    const cells = new Map<number, Node>();
    const at = (column: number): Node => {
        if (!cells.has(column)) cells.set(column, cell(column));
        return cells.get(column);
    };
    const each = (first: number, part: "xy" | "xyz") => ({
        element: (index: Node | number): Node =>
            cell(
                typeof index === "number"
                    ? first + index
                    : i32(first).add(index)
            )[part],
    });
    const nodes = {
        cheek: at(FRAME.cheek).xyz,
        nose: at(FRAME.nose).xyz,
        noseShade: at(FRAME.noseShade).xyz,
        noseReach: at(FRAME.noseReach).xyz,
        noseDepth: at(FRAME_BESIDE.noseDepth).w,
        headFrom: at(FRAME.headFrom).xyz,
        headTo: at(FRAME.headTo).xyz,
        headScale: at(FRAME_BESIDE.headScale).w,
        // A head that did not move is from nowhere to nowhere, as large
        // as it was: the same place comes out, to the last digit.
        headMoved: true,
        leftSign: uniform(same.leftSign),
        forwardZ: uniform(same.forwardZ),
        centres: each(FRAME.centres, "xyz"),
        across: each(FRAME.across, "xyz"),
        ups: each(FRAME.ups, "xyz"),
        rims: each(FRAME.rims, "xy"),
        eyeSpan: at(FRAME_BESIDE.eyeSpan).w,
        irisGlow: uniform(new THREE.Vector2(0.55 * same.forwardZ, -0.83)),
        earCentre: each(FRAME.earCentre, "xyz"),
        earLong: each(FRAME.earLong, "xyz"),
        earShort: each(FRAME.earShort, "xyz"),
        earOut: each(FRAME.earOut, "xyz"),
        earShade: at(FRAME_BESIDE.earShade).w,
        browKnots: each(FRAME.browKnots, "xyz"),
        browCount: at(FRAME.browCount).xy,
        browSize: at(FRAME.browSize),
        mouthSpan: at(FRAME_BESIDE.mouthSpan).w,
        hipsZ: uniform(same.hipsZ),
    };
    return nodes as unknown as ReturnType<typeof shapeUniforms>;
}

/**
 * Where a mesh's shaders find what is kept for each of its vertices: on
 * the mesh itself, unless whoever draws it keeps it somewhere else (a
 * crowd of many characters keeps each character's in a table).
 */
export interface FigureVertexData {
    /** Where the vertex rests, and which way the surface faces there. */
    rest: Node;
    normal: Node;
    /** What was worked out for it when the figure was built. */
    bake: Node;
    /**
     * How far a suit was eased over it, 0 to 1 (`easeSeat` in suit.ts):
     * its creases' shade is lifted by that much under the suit. Nothing
     * where the mesh's own `bake` already has it so.
     */
    eased: Node;
    /** Which part of the figure it is, as `partId` numbers them. */
    part: Node;
    /** Where it is on an ink piece's own flat sheet. */
    uv: Node;
    /** How far it travels to shut the eyes, and to open the mouth. */
    blink: Node;
    talk: Node;
}

/** What is kept on the mesh itself. */
const stored = (given: Partial<FigureVertexData> = {}): FigureVertexData => ({
    rest: given.rest ?? positionGeometry,
    normal: given.normal ?? normalGeometry,
    bake: given.bake ?? attribute("bake", "vec4"),
    eased: given.eased ?? f32(0),
    part: given.part ?? attribute("part", "vec4").x.mul(255),
    uv: given.uv ?? uv(),
    blink: given.blink ?? attribute(FACE_MOTION.blink, "vec3"),
    talk: given.talk ?? attribute(FACE_MOTION.talk, "vec3"),
});

/**
 * A look as values a shader reads: one row of a table of looks. Each cell
 * is fetched once wherever it is used, by its place in the table.
 *
 * `once` has each cell fetched for a vertex and handed on to its pixels
 * as it is, not blended between corners (every vertex of a figure reads
 * the same cell, so the pixels get the same numbers either way): a pixel
 * then reads no table for it, and a vertex reads more. A cell is one more
 * thing a vertex hands its pixels, of which a card allows only so many,
 * so this is for the materials that read few; and a bodysuit's seven
 * cells are read by the pixel either way, as with them a body's would be
 * more than every card allows.
 */
function lookNodes(looks: FigureLooks, row: Node, once = false) {
    const table = texture(looks.texture);
    const cell = (column: Node | number, byPixel = false): Node => {
        const read = tableCell(table, column, row);
        return once && !byPixel
            ? (varying(read) as Node).setInterpolation("flat", "either")
            : read;
    };
    const cells = LOOK_CELLS.map(([triple], column) =>
        cell(column, triple.startsWith("suit"))
    );
    const triple = (name: (typeof LOOK_CELLS)[number][0]): Node =>
        cells[LOOK_CELLS.findIndex((c) => c[0] === name)].xyz;
    const number = (name: (typeof LOOK_CELLS)[number][1]): Node =>
        cells[LOOK_CELLS.findIndex((c) => c[1] === name)].w;
    const firstGlint = LOOK_CELLS.findIndex((c) => c[0] === "glint0");
    return {
        tone: triple("tone"),
        scatter: triple("scatter"),
        blush: triple("blush"),
        flush: number("flush"),
        noseFlush: number("noseFlush"),
        sheen: number("sheen"),
        white: triple("white"),
        iris: triple("iris"),
        irisLight: triple("irisLight"),
        pupil: triple("pupil"),
        irisRadius: number("irisRadius"),
        pupilSize: number("pupilSize"),
        // The catchlights follow one another in the table.
        glints: {
            element: (index: Node): Node =>
                cell(i32(firstGlint).add(index)).xyz,
        },
        eyeShade: number("eyeShade"),
        glintGlow: number("glintGlow"),
        lid: triple("lid"),
        lidUpper: triple("lidUpper"),
        lidLower: triple("lidLower"),
        wing: vec2(number("wingLength"), number("wingLift")),
        crease: vec2(number("creaseHeight"), number("creaseWidth")),
        brow: triple("brow"),
        browShadow: number("browShadow"),
        mouthLine: triple("mouthLine"),
        mouthWidth: number("mouthWidth"),
        mouthSoft: number("mouthSoft"),
        lip: triple("lip"),
        lipTint: number("lipTint"),
        cloth: triple("cloth"),
        band: triple("band"),
        waist: number("waist"),
        hem: number("hem"),
        // Its bodysuit, fitted to it: see `LOOK_CELLS` and suit.ts.
        suit: {
            colour: triple("suit"),
            accent: triple("suitAccent"),
            shoes: triple("suitShoes"),
            sleeve: number("suitSleeve"),
            leg: number("suitLeg"),
            shoe: number("suitShoe"),
            top: triple("suitTop"),
            neck: number("suitNeck"),
            marks: triple("suitMarks"),
            gusset: number("suitGusset"),
            arm: triple("suitArm"),
            wristZ: number("suitWristZ"),
            trim: triple("suitTrim"),
            wrist: number("suitWrist"),
        },
        hair: triple("hair"),
        hairTip: triple("hairTip"),
        hairSheen: number("hairSheen"),
        hairDepth: number("hairDepth"),
    };
}

type Uniforms = ReturnType<typeof shapeUniforms> & ReturnType<typeof lookNodes>;

/**
 * Where a point of the head is on the figure as it was measured: what is
 * drawn on a face is worked out there, wherever the head is drawn and
 * whatever its size.
 */
const resting = (
    u: { headMoved: boolean } & Record<string, Node>,
    rest: Node = positionGeometry
): Node =>
    u.headMoved ? u.headFrom.add(rest.sub(u.headTo).div(u.headScale)) : rest;

/** What the lighting needs to know about a pixel at a resting place. */
const surface = (p: Node = positionGeometry) => {
    const n = normalize(normalView).toVar();
    const v = normalize(positionView.negate()).toVar();
    return {
        n,
        v,
        upward: normalize(normalWorld).y.toVar(),
        ndl: dot(n, KEY).toVar(),
        fresnel: pow(saturate(f32(1).sub(dot(n, v))), 3).toVar(),
        // How much of the figure a pixel covers, for soft edges on ink.
        pixel: length(fwidth(p)).mul(0.7).toVar(),
    };
};
type Surface = ReturnType<typeof surface>;

/**
 * Skin in the light. The edge of the key light is not a line: light runs
 * on under the skin, red furthest, and further still where the surface
 * turns sharply, so shadows begin warm. Creases keep their red too, and
 * flesh thin enough to see through glows.
 */
function litSkin(u: Uniforms, s: Surface, albedo: Node, bake: Node): Node {
    const open = bake.x;
    const sky = bake.y;
    const round = bake.z.sub(0.5).mul(2);
    const thin = bake.w;
    const reach = u.scatter
        .mul(clamp(round.mul(0.8).add(0.7), 0.35, 1.5))
        .mul(0.45);
    const key = smoothstep(reach.negate(), vec3(1), vec3(s.ndl)).toVar();
    const creases = pow(vec3(open), vec3(0.85, 1.1, 1.2)).toVar();
    const fill = pow(saturate(dot(s.n, FILL).mul(0.5).add(0.5)), 2);
    // What stands in the key's way: red gets round it a little.
    const shadowed = pow(vec3(sky), vec3(0.9, 1.05, 1.1)).mul(
        mix(f32(1), open, 0.35)
    );
    // Under something, less comes back from round about as well.
    const sheltered = mix(f32(1), sky, 0.3);
    const light = key
        .mul(KEY_LIGHT)
        .mul(shadowed)
        .mul(0.64)
        .add(
            mix(FLOOR, SKY, s.upward.mul(0.5).add(0.5))
                .mul(creases)
                .mul(sheltered)
                .mul(0.4)
        )
        .add(FILL_LIGHT.mul(fill).mul(open).mul(0.14));
    const halfway = normalize(KEY.add(s.v));
    const nh = saturate(dot(s.n, halfway));
    const shine = pow(nh, 48)
        .mul(0.3)
        .add(pow(nh, 9).mul(0.07))
        .mul(u.sheen)
        .mul(open)
        .mul(key.x);
    const edge = s.fresnel
        .mul(saturate(dot(s.n, BEHIND).mul(0.5).add(0.6)))
        .mul(open);
    const glow = u.scatter
        .mul(thin)
        .mul(f32(0.25).add(f32(1).sub(key.x).mul(0.55)))
        .mul(0.3);
    // Turning away from the viewer the skin deepens, as under a broad
    // light from the front.
    const facing = smoothstep(0, 0.8, dot(s.n, s.v));
    const turned = mix(vec3(0.76, 0.7, 0.71), vec3(1), facing);
    return albedo
        .mul(light.mul(turned).add(edge.mul(0.12)).add(glow))
        .add(vec3(shine))
        .add(SKY.mul(edge).mul(0.04));
}

/** Anything matte in the same light: cloth, the inside of the mouth. */
function litMatte(
    s: { n: Node; upward: Node; ndl: Node; fresnel: Node },
    albedo: Node,
    open: Node
): Node {
    const key = smoothstep(-0.25, 1, s.ndl);
    const fill = pow(saturate(dot(s.n, FILL).mul(0.5).add(0.5)), 2);
    const light = KEY_LIGHT.mul(key)
        .mul(mix(f32(1), open, 0.5))
        .mul(0.6)
        .add(mix(FLOOR, SKY, s.upward.mul(0.5).add(0.5)).mul(open).mul(0.43))
        .add(FILL_LIGHT.mul(fill).mul(open).mul(0.15));
    return albedo.mul(light.add(s.fresnel.mul(0.1)));
}

/** A number from 0 to 1 that looks unrelated to the one it is made from. */
const hash = (x: Node) => fract(sin(x.mul(12.9898)).mul(43758.5453));

/** How much of a pixel lies within `width` of an edge `distance` away. */
const cover = (distance: Node, width: Node, pixel: Node) =>
    saturate(width.sub(distance).div(max(pixel, 1e-6)).add(0.5)).mul(
        smoothstep(0, 0.00005, width)
    );

/** A point in an opening's own flat frame, and how far in front of it. */
const inFrame = (u: Uniforms, p: Node, which: Node) => {
    const d = p.sub(u.centres.element(which)).toVar();
    return vec2(
        dot(d, u.across.element(which)),
        dot(d, u.ups.element(which))
    ).toVar();
};

/**
 * Distances from a point to an opening's upper and lower edges, and how
 * far along each the nearest point is (0 at the first corner, 1 at the
 * far one).
 */
function rimDistances(u: Uniforms, q: Node, which: Node) {
    const half = RIM_POINTS / 2;
    const base = which.mul(RIM_POINTS + 1);
    const upper = f32(1).toVar();
    const lower = f32(1).toVar();
    const along = f32(0).toVar();
    const alongLower = f32(0).toVar();
    // Height of the nearest point of the upper edge.
    const edgeY = f32(0).toVar();
    // -1 inside the opening, 1 outside: flips at every edge crossed.
    const outside = f32(1).toVar();
    Loop(RIM_POINTS, ({ i }: { i: Node }) => {
        const a = u.rims.element(base.add(i));
        const b = u.rims.element(base.add(i).add(1));
        const pa = q.sub(a);
        const ba = b.sub(a);
        If(
            a.y
                .greaterThan(q.y)
                .notEqual(b.y.greaterThan(q.y))
                .and(pa.x.lessThan(ba.x.mul(pa.y).div(ba.y))),
            () => {
                outside.assign(outside.negate());
            }
        );
        const h = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-12)), 0, 1);
        const d = length(pa.sub(ba.mul(h)));
        If(i.lessThan(half), () => {
            If(d.lessThan(upper), () => {
                upper.assign(d);
                along.assign(f32(i).add(h).div(half));
                edgeY.assign(a.y.add(ba.y.mul(h)));
            });
        }).Else(() => {
            If(d.lessThan(lower), () => {
                lower.assign(d);
                alongLower.assign(
                    f32(1).sub(f32(i).sub(half).add(h).div(half))
                );
            });
        });
    });
    return { upper, lower, along, alongLower, edgeY, outside };
}

/**
 * The lines drawn round an eye, at a point in its frame: along the upper
 * lid, along the lower, a flick past the outer corner and the fold above.
 * `over` is how far the lines reach in over the eye itself, as a part of
 * their thickness: skin stops at the lid's edge, the ink's own pieces
 * carry them on across it.
 */
function lidInk(
    u: Uniforms,
    q: Node,
    which: Node,
    rim: ReturnType<typeof rimDistances>,
    pixel: Node,
    over: number
) {
    const half = RIM_POINTS / 2;
    const base = which.mul(RIM_POINTS + 1);
    const at = (i: number) => u.rims.element(base.add(i));
    const inner = at(0);
    const outer = at(half);
    // Drawn with a soft edge, as lashes are.
    pixel = pixel.add(u.lidUpper.y.mul(0.14));
    // Which way each edge runs as it leaves and reaches the corners.
    const upperOut = normalize(at(1).sub(inner));
    const upperIn = normalize(outer.sub(at(half - 1)));
    const lowerOut = normalize(at(half + 1).sub(outer));
    const lowerIn = normalize(at(RIM_POINTS).sub(at(RIM_POINTS - 1)));
    /** 1 past a corner along `way`, 0 before it: lines end square. */
    const past = (corner: Node, way: Node) =>
        saturate(dot(q.sub(corner), way).div(max(pixel, 1e-6)).add(0.5));
    // How far a line reaches in over the eye: not at all at the corners,
    // where it would hang down inside them.
    const band = (distance: Node, width: Node, along: Node) =>
        cover(distance.mul(rim.outside), width, pixel).mul(
            over
                ? saturate(
                      distance
                          .mul(rim.outside)
                          .add(
                              width
                                  .mul(over)
                                  .add(min(width, 0.0004))
                                  .mul(smoothstep(0, 0.12, along))
                                  .mul(smoothstep(1, 0.88, along))
                          )
                          .div(max(pixel, 1e-6))
                          .add(0.5)
                  )
                : f32(1)
        );
    const upper = band(rim.upper, alongEdge(u.lidUpper, rim.along), rim.along)
        .mul(past(inner, upperOut))
        .mul(f32(1).sub(past(outer, upperIn)));
    // The lower lid is an edge more than a line: drawn fainter.
    const lower = band(
        rim.lower,
        alongEdge(u.lidLower, rim.alongLower),
        rim.alongLower
    )
        .mul(past(outer, lowerOut))
        .mul(f32(1).sub(past(inner, lowerIn)))
        .mul(0.5);
    // The flick: the upper line carried on past the corner, running out
    // to a point.
    const up = vec2(upperIn.y.negate(), upperIn.x);
    const outward = up.mul(select(up.y.lessThan(0), f32(-1), f32(1)));
    const from = outer.add(outward.mul(u.lidUpper.z.mul(0.5)));
    const run = upperIn.mul(u.wing.x).add(outward.mul(u.wing.y));
    const pf = q.sub(from);
    const h = clamp(dot(pf, run).div(max(dot(run, run), 1e-12)), 0, 1);
    const wing = cover(
        length(pf.sub(run.mul(h))),
        u.lidUpper.z.mul(0.5).mul(f32(1).sub(h)),
        pixel
    ).mul(smoothstep(0, 0.0005, u.wing.x));
    // The fold above the lid.
    const fold = cover(abs(rim.upper.sub(u.crease.x)), u.crease.y, pixel)
        .mul(smoothstep(0.08, 0.3, rim.along))
        .mul(smoothstep(0.98, 0.7, rim.along))
        .mul(smoothstep(0, 0.0002, u.crease.y))
        .mul(rim.outside.mul(0.5).add(0.5))
        .mul(0.45);
    return max(max(upper, lower), max(wing, fold));
}

/** A width that changes along an edge: at its start, middle and end. */
const alongEdge = (widths: Node, t: Node) =>
    mix(
        mix(widths.x, widths.y, smoothstep(0, 0.5, t)),
        widths.z,
        smoothstep(0.5, 1, t)
    );

/** The face: skin with its drawn features, eye whites, the mouth. */
function faceColour(u: Uniforms, v: FigureVertexData) {
    return Fn(() => {
        const p = resting(u, v.rest);
        const { bake, part } = v;
        const s = surface(p);
        const colour = vec3(0).toVar();
        // Which eye the point is nearer: 0 the left, 1 the right.
        const which = select(
            p.x.mul(u.leftSign).greaterThan(0),
            i32(0),
            i32(1)
        );

        If(part.lessThan(partId("skin") + 0.5), () => {
            const albedo = vec3(u.tone).toVar();
            const ink = f32(0).toVar();
            const round = bake.z.sub(0.5).mul(2);

            // Warmth: cheeks, and wherever the flesh comes to a point.
            const cheek = vec3(abs(p.x), p.y, p.z).sub(u.cheek);
            const nose = p.sub(u.nose);
            const flushed = max(
                max(
                    smoothstep(0.038, 0.004, length(cheek)),
                    smoothstep(0.024, 0.002, length(nose)).mul(u.noseFlush)
                ),
                smoothstep(0.45, 1, round).mul(0.35)
            ).mul(u.flush);
            albedo.assign(mix(albedo, u.blush, flushed));

            // What the nose keeps the light off: under it.
            const under = p.sub(u.noseShade).div(u.noseReach);
            albedo.assign(
                mix(
                    albedo,
                    albedo.mul(vec3(0.66, 0.56, 0.56)),
                    smoothstep(1, 2 / 11, length(under)).mul(u.noseDepth)
                )
            );

            // In the bowl of each ear, on the side that shows: deeper.
            const fromEar = p.sub(u.earCentre.element(which));
            const inBowl = f32(1)
                .sub(
                    smoothstep(
                        0.2,
                        0.85,
                        length(
                            vec2(
                                dot(fromEar, u.earLong.element(which)),
                                dot(fromEar, u.earShort.element(which))
                            )
                        )
                    )
                )
                .mul(smoothstep(0, 0.5, dot(v.normal, u.earOut.element(which))))
                .mul(smoothstep(0.03, 0.02, length(fromEar)));
            albedo.assign(
                mix(
                    albedo,
                    albedo.mul(vec3(0.74, 0.58, 0.56)),
                    inBowl.mul(u.earShade)
                )
            );

            // Round each eye.
            const q = inFrame(u, p, which);
            If(length(q).lessThan(0.04), () => {
                const rim = rimDistances(u, q, which);
                // The socket. Deepest by the inner corner, where the
                // brow and the bridge of the nose shut the light out; a
                // soft fold under the lower lid; a little all round.
                const span = u.eyeSpan;
                const corner = u.rims.element(which.mul(RIM_POINTS + 1));
                const nook = smoothstep(
                    span.mul(0.42),
                    span.mul(0.04),
                    length(
                        q.sub(corner).sub(vec2(span.mul(-0.04), span.mul(0.1)))
                    )
                );
                const fold = exp(rim.lower.div(span.mul(-0.07))).mul(
                    smoothstep(span.mul(0.005), span.mul(0.03), rim.lower)
                );
                const around = exp(
                    min(rim.upper, rim.lower).div(span.mul(-0.1))
                );
                albedo.assign(
                    mix(
                        albedo,
                        albedo.mul(vec3(0.72, 0.56, 0.54)),
                        saturate(
                            nook
                                .mul(0.65)
                                .add(fold.mul(0.1))
                                .add(around.mul(0.12))
                        )
                    )
                );
                ink.assign(lidInk(u, q, which, rim, s.pixel, 0));
            });

            // Round the mouth.
            const m = inFrame(u, p, i32(2));
            If(length(m).lessThan(0.05), () => {
                const rim = rimDistances(u, m, i32(2));
                const nearest = min(rim.upper, rim.lower);
                const t = select(
                    rim.upper.lessThan(rim.lower),
                    rim.along,
                    rim.alongLower
                );
                const middle = sin(t.mul(3.14159));
                // The lips: a shallow one above the line, a fuller below.
                const above = m.y.greaterThan(rim.edgeY);
                const depth = select(above, f32(0.0034), f32(0.0052)).mul(
                    middle.mul(0.75).add(0.25)
                );
                const lips = smoothstep(depth, depth.mul(0.35), nearest)
                    .mul(smoothstep(0.02, 0.2, t))
                    .mul(smoothstep(0.98, 0.8, t));
                albedo.assign(mix(albedo, u.lip, lips.mul(u.lipTint)));
                // The lower lip's own shadow, below it.
                const below = vec2(
                    m.x,
                    m.y.sub(rim.edgeY).add(u.mouthSpan.mul(0.27))
                );
                albedo.assign(
                    mix(
                        albedo,
                        albedo.mul(vec3(0.7, 0.6, 0.6)),
                        smoothstep(
                            1,
                            0.2,
                            length(
                                below.div(
                                    vec2(
                                        u.mouthSpan.mul(0.36),
                                        u.mouthSpan.mul(0.1)
                                    )
                                )
                            )
                        ).mul(0.4)
                    )
                );
                // Where the lips meet: a line, or the soft shade
                // between them, broader and fading out.
                const width = u.mouthWidth.mul(middle.mul(0.6).add(0.4));
                const line = cover(nearest, width, s.pixel);
                // It lies in the upper lip's shadow: deeper above the
                // line than on the lower lip, which the light reaches.
                const shade = smoothstep(
                    width.mul(select(above, f32(4), f32(2.4))),
                    width.mul(0.4),
                    nearest
                );
                albedo.assign(
                    mix(
                        albedo,
                        u.mouthLine,
                        mix(line, shade, u.mouthSoft).mul(0.9)
                    )
                );
            });

            colour.assign(litSkin(u, s, albedo, bake));
            colour.assign(mix(colour, u.lid, ink));
        })
            .ElseIf(part.lessThan(partId("eyeWhite") - 0.5), () => {
                // Inside the mouth: teeth, tongue, and the dark behind.
                const inward = saturate(
                    u.centres
                        .element(i32(2))
                        .z.sub(p.z)
                        .mul(u.forwardZ)
                        .div(0.03)
                );
                const flesh = select(
                    part.lessThan(partId("teeth") + 0.5),
                    vec3(0.93, 0.91, 0.87),
                    select(
                        part.lessThan(partId("tongue") + 0.5),
                        vec3(0.78, 0.3, 0.3),
                        vec3(0.32, 0.09, 0.09)
                    )
                );
                colour.assign(
                    litMatte(s, flesh, f32(1)).mul(
                        mix(f32(1), f32(0.45), inward)
                    )
                );
            })
            .Else(() => {
                // The white of the eye. It is a ball behind the lids,
                // not paper: shaded under the upper lid and into both
                // corners, a little warm where it meets the lower lid.
                const q = inFrame(u, p, which);
                const rim = rimDistances(u, q, which);
                const span = u.eyeSpan;
                const lidShadow = smoothstep(span.mul(0.2), 0, rim.upper)
                    .pow(1.25)
                    .mul(u.eyeShade);
                // The inner corner lies in the shadow of the brow and the
                // nose, and takes the skin's colour with it.
                const base = which.mul(RIM_POINTS + 1);
                const inner = smoothstep(
                    span.mul(0.42),
                    span.mul(0.02),
                    length(q.sub(u.rims.element(base)))
                );
                const outer = smoothstep(
                    span.mul(0.16),
                    0,
                    length(q.sub(u.rims.element(base.add(RIM_POINTS / 2))))
                );
                const white = u.white
                    .mul(mix(vec3(1), vec3(0.6, 0.58, 0.6), lidShadow))
                    .mul(mix(vec3(1), vec3(0.72, 0.62, 0.63), inner.mul(0.9)))
                    .mul(mix(vec3(1), vec3(0.8, 0.72, 0.72), outer.mul(0.5)));
                colour.assign(white);
            });
        return colour;
    })();
}

/**
 * A body's colour with its figure's bodysuit over it, where it wears one
 * (suit.ts): `skin` is what the body is without. Worked out from where
 * each point of the figure rests (`p`), so a suit goes with the body
 * however that is posed, and its edges are as soft as a pixel at any
 * size (`high` is how much of the figure's height a pixel covers). A
 * mark narrower than a pixel is as faint as the share of the pixel it
 * covers, so seams leave a far figure without flickering on it.
 *
 * The figure rests with its arms held out to its sides, so along an arm
 * is out from the middle, and under an arm is below it. A point is in
 * front of the seam down the figure's side or behind it; the seam runs
 * on along the arm to the wrist.
 */
function suited(
    u: Uniforms,
    s: Surface,
    p: Node,
    bake: Node,
    skin: Node,
    eased: Node
) {
    const { suit } = u;
    const high = max(fwidth(p.y), 1e-6);
    const wide = max(fwidth(p.x), 1e-6);
    const deep = max(fwidth(p.z), 1e-6);
    /** How much of a pixel lies where `value` is under `edge`. */
    const under = (value: Node, edge: Node, size: Node): Node =>
        saturate(edge.sub(value).div(size).add(0.5));
    /** How much of a pixel lies within `half` of where `value` is nought. */
    const within = (value: Node, half: Node, size: Node): Node =>
        saturate(half.sub(abs(value)).div(size).add(0.5)).sub(
            saturate(half.negate().sub(abs(value)).div(size).add(0.5))
        );
    const shoulder = suit.arm.x;
    const armHigh = suit.arm.y;
    const out = abs(p.x);
    const along = saturate(
        out.sub(shoulder).div(max(suit.wrist.sub(shoulder), 1e-4))
    ).toVar();
    const fore = p.z
        .sub(mix(suit.arm.z, suit.wristZ, along))
        .mul(u.forwardZ)
        .toVar();
    const front = smoothstep(-0.02, 0.02, fore).toVar();
    const hem = suit.top.x;
    const band = suit.top.y;

    // --- What it covers. The collar is notched at the middle of the
    // front. Below the hem are the trousers and the shoes: a shoe shows
    // below the leg's end, and where the two meet, or the leg comes
    // down over the shoe, no skin shows between them (what a pixel
    // sees of the two together is the sum of what it sees of each, up
    // to all of what lies below the hem). Top and trousers meet at the
    // hem the same way.
    const notch = front.mul(f32(1).sub(smoothstep(0, shoulder.mul(0.32), out)));
    const collar = suit.top.z.sub(suit.trim.x.mul(notch)).toVar();
    const top = under(hem, p.y, high)
        .mul(under(p.y, collar, high))
        .mul(under(out, suit.sleeve, wide))
        .toVar();
    const belowHem = under(p.y, hem, high).toVar();
    const legs = belowHem.mul(under(suit.leg, p.y, high)).toVar();
    const lower = min(belowHem, legs.add(under(p.y, suit.shoe, high))).toVar();
    const shoe = saturate(lower.sub(legs));

    // --- Its marks, in the other colour. The stripe: down the middle of
    // the back from the collar's foot.
    const stripe = top
        .mul(f32(1).sub(front))
        .mul(within(p.x, suit.marks.x, wide))
        .mul(under(suit.marks.y, p.y, high))
        .mul(under(p.y, suit.neck, high));
    // The panel down each side: a point at the band, widening to its
    // whole width well below the arm; then on under the arm, narrowing,
    // to where it ends. On the trunk it is as wide as the trunk is
    // there (a wedge of it, seen from above), so it shows as much from
    // the front as from behind whatever the build. Under the arm it is
    // a share of the way round the arm (a wedge of it, seen from its
    // end), so its edges run straight along an arm however thick the
    // arm is at each place.
    const onArm = smoothstep(shoulder.sub(0.02), shoulder.add(0.03), out).mul(
        smoothstep(armHigh.sub(0.14), armHigh.sub(0.09), p.y)
    );
    const rise = saturate(
        p.y.sub(band).div(max(armHigh.sub(band).mul(0.45), 1e-4))
    );
    const breadth = suit.marks.z.div(max(shoulder, 1e-4));
    const round = breadth.mul(mix(f32(3.2), f32(2.3), along));
    const half = mix(
        suit.marks.z.mul(rise).mul(min(out.div(max(shoulder, 1e-4)), 1.2)),
        max(armHigh.sub(p.y), 0).mul(round),
        onArm
    );
    const panel = top
        .mul(within(fore, half, deep.add(high.mul(round).mul(onArm))))
        .mul(under(p.y, armHigh, high))
        .mul(under(out, suit.gusset, wide));

    // --- Its seams: ribbed bands at the cuffs, the ankles, the foot of
    // the top and the collar's rim, each a little darker than the
    // cloth; a line of stitching where each begins and at the collar's
    // foot; and the shade the top casts on the trousers under its hem.
    const stitch = (from: Node, size: Node): Node =>
        within(from, f32(0.0016), size);
    const ribbed = max(
        max(
            top.mul(under(suit.sleeve.sub(0.024), out, wide)),
            top.mul(under(p.y, band, high))
        ),
        max(
            top.mul(under(collar.sub(0.005), p.y, high)),
            legs.mul(under(p.y, suit.leg.add(0.022), high))
        )
    );
    const stitched = max(
        max(
            top.mul(stitch(out.sub(suit.sleeve.sub(0.024)), wide)),
            top.mul(stitch(p.y.sub(band), high))
        ),
        max(
            // Round the neck only: the shoulders rise past that height.
            top
                .mul(stitch(p.y.sub(suit.neck), high))
                .mul(under(out, shoulder.mul(0.4), wide)),
            legs.mul(stitch(p.y.sub(suit.leg.add(0.022)), high))
        )
    );
    const shaded = legs.mul(exp(hem.sub(p.y).div(-0.014)));
    const seams = suit.trim.z.mul(
        ribbed.mul(0.1).add(stitched.mul(0.3)).add(shaded.mul(0.22))
    );

    const cloth = mix(vec3(suit.colour), suit.accent, max(stripe, panel))
        .mul(f32(1).sub(seams))
        .toVar();
    // A shoe, on its sole.
    cloth.assign(
        mix(
            cloth,
            mix(suit.shoes, suit.accent, under(p.y, suit.trim.y, high)),
            shoe
        )
    );
    // Close-fitting cloth: the body's own form under it, and a little
    // glow where it turns from view. Where the suit was eased across a
    // crease, the crease's shade is lifted by as much.
    const worn = saturate(top.add(lower));
    const open = mix(bake.x, f32(1), eased);
    const lit = litFabric(s, cloth, f32(0.2)).mul(mix(f32(1), open, 0.45));
    // No suit is worn where the look has none (`LOOK_CELLS`): the skin
    // is then left exactly as it is.
    return select(shoulder.greaterThan(1e-6), mix(skin, lit, worn), skin);
}

/**
 * The body: skin, underwear between the waist and the hem, and over
 * both its bodysuit, where it wears one.
 */
function bodyColour(u: Uniforms, v: FigureVertexData) {
    return Fn(() => {
        const p = v.rest;
        const { bake } = v;
        const s = surface(p);
        const round = bake.z.sub(0.5).mul(2);
        const albedo = vec3(u.tone).toVar();
        albedo.assign(
            mix(
                albedo,
                u.blush,
                smoothstep(0.45, 1, round).mul(0.35).mul(u.flush)
            )
        );
        const colour = litSkin(u, s, albedo, bake).toVar();
        // Underwear: a band of the resting figure, by height. It sits
        // higher behind than in front.
        const pixel = max(fwidth(p.y), 1e-6);
        const behind = smoothstep(
            -0.07,
            0.08,
            u.hipsZ.sub(p.z).mul(u.forwardZ)
        );
        const waist = u.waist.add(behind.mul(0.035));
        const inside = saturate(waist.sub(p.y).div(pixel).add(0.5)).mul(
            saturate(p.y.sub(u.hem).div(pixel).add(0.5))
        );
        // Its hems: the waistband, and a narrow one round each leg.
        const waistband = saturate(
            p.y.sub(waist.sub(0.024)).div(pixel).add(0.5)
        );
        const legband = saturate(u.hem.add(0.007).sub(p.y).div(pixel).add(0.5));
        const ribs = sin(p.x.mul(2400))
            .mul(0.5)
            .add(0.5)
            .mul(0.08)
            .mul(waistband);
        const cloth = mix(u.cloth, u.band, max(waistband, legband)).mul(
            f32(1).sub(ribs)
        );
        // Skin is a little darker right beside the cloth's edge.
        const beside = max(
            exp(abs(p.y.sub(waist)).div(-0.002)),
            exp(abs(p.y.sub(u.hem)).div(-0.002))
        ).mul(0.16);
        colour.assign(
            mix(
                colour.mul(f32(1).sub(beside)),
                litMatte(s, cloth, bake.x.mul(0.5).add(0.5)),
                inside
            )
        );
        return suited(u, s, p, bake, colour, v.eased);
    })();
}

/** The face's ink: irises and brows, with soft edges, over what is behind. */
function inkColour(u: Uniforms, v: FigureVertexData) {
    return Fn(() => {
        const p = resting(u, v.rest);
        const { part } = v;
        const at = v.uv;
        const pixel = length(fwidth(p)).mul(0.7).toVar();
        const out = vec4(0).toVar();
        // The piece's own frame as the viewer sees it: the directions its
        // two coordinates grow in, and the way it faces. Worked out from
        // how those coordinates change across the screen, and here, before
        // anything is decided per part: rates of change may only be asked
        // for where every pixel takes the same path.
        const view = positionView;
        const [vx, vy, ax, ay] = [dFdx(view), dFdy(view), dFdx(at), dFdy(at)];
        const area = ax.x.mul(ay.y).sub(ax.y.mul(ay.x));
        const safe = select(abs(area).greaterThan(1e-20), area, f32(1));
        const alongX = normalize(
            vx.mul(ay.y).sub(vy.mul(ax.y)).div(safe)
        ).toVar();
        const alongY = normalize(
            vy.mul(ax.x).sub(vx.mul(ay.x)).div(safe)
        ).toVar();
        const eye = normalize(view.negate()).toVar();
        const facing = normalize(cross(alongX, alongY)).toVar();
        const toViewer = facing
            .mul(select(dot(facing, eye).lessThan(0), f32(-1), f32(1)))
            .toVar();
        // For the iris: how far its middle slides behind its rim.
        const slide = vec2(dot(eye, alongX), dot(eye, alongY))
            .div(max(abs(dot(eye, facing)), 0.4))
            .toVar();
        // 0 on the figure's left, 1 on its right.
        const right = select(
            p.x.mul(u.leftSign).greaterThan(0),
            i32(0),
            i32(1)
        );

        If(abs(part.sub(partId("iris"))).lessThan(0.5), () => {
            const edge = pixel.div(u.irisRadius);
            const flat = at.div(u.irisRadius).toVar();
            const far = length(flat);
            // The iris lies in the eye, under the clear front of it: seen
            // from the side its middle slides away behind its rim.
            const sunk = f32(1).sub(smoothstep(0.5, 1, far)).mul(0.22);
            const c = flat.sub(slide.mul(sunk)).toVar();
            const r = length(c);
            const ring = smoothstep(u.pupilSize, 1, r);
            // Lighter round the pupil, darker out to the rim.
            const tint = mix(u.irisLight, u.iris, ring.pow(0.8)).toVar();
            // Fine threads running out from the pupil.
            const turn = atan(c.y, c.x);
            const threads = sin(turn.mul(41))
                .mul(sin(turn.mul(17).add(1.3)))
                .mul(0.5)
                .add(sin(turn.mul(97)).mul(0.25));
            tint.mulAssign(
                f32(1).add(
                    threads
                        .mul(0.16)
                        .mul(smoothstep(0, 0.3, ring))
                        .mul(smoothstep(1, 0.6, r))
                )
            );
            // Light that came in at the top comes out below, across from
            // the catchlight: a soft glow in the lower iris.
            const glow = saturate(dot(c.div(max(r, 1e-4)), u.irisGlow))
                .pow(1.5)
                .mul(smoothstep(u.pupilSize, u.pupilSize.add(0.25), r))
                .mul(smoothstep(1, 0.7, r));
            tint.assign(mix(tint, u.irisLight.mul(1.6), glow.mul(0.45)));
            // The dark ring where the iris ends.
            tint.mulAssign(mix(f32(1), f32(0.4), smoothstep(0.7, 1, r)));
            tint.assign(
                mix(
                    tint,
                    u.pupil,
                    f32(1).sub(
                        smoothstep(
                            u.pupilSize.sub(0.07),
                            u.pupilSize.add(0.03),
                            r
                        )
                    )
                )
            );
            // The upper lid's shadow, where the lid is.
            const q = inFrame(u, p, right);
            const rim = rimDistances(u, q, right);
            const lidShadow = smoothstep(u.eyeSpan.mul(0.2), 0, rim.upper)
                .pow(1.4)
                .mul(u.eyeShade);
            tint.mulAssign(mix(f32(1), f32(0.35), lidShadow));
            // The whole front of the eye is wet: a breath of sky on it.
            tint.addAssign(
                vec3(0.55, 0.62, 0.75).mul(
                    smoothstep(-0.2, 0.9, flat.y)
                        .mul(0.05)
                        .mul(f32(1).sub(lidShadow))
                )
            );
            // Catchlights, soft at the edge; the lid's shadow dims them.
            Loop(2, ({ i }: { i: Node }) => {
                const g = u.glints.element(i);
                const lit = smoothstep(
                    g.z,
                    g.z.mul(0.45),
                    length(flat.sub(g.xy))
                )
                    .mul(smoothstep(0, 0.00001, g.z))
                    .mul(mix(u.glintGlow, u.glintGlow.mul(0.5), lidShadow));
                tint.assign(mix(tint, u.white, lit));
            });
            out.assign(
                vec4(
                    tint,
                    f32(1).sub(
                        smoothstep(f32(0.95).sub(edge), f32(1).add(edge), far)
                    )
                )
            );
        })
            .ElseIf(abs(part.sub(partId("brow"))).lessThan(0.5), () => {
                const first = right.mul(BROW_KNOTS);
                const count = select(
                    right.equal(0),
                    u.browCount.x,
                    u.browCount.y
                );
                const size = select(
                    right.equal(0),
                    u.browSize.xy,
                    u.browSize.zw
                );
                // The line's middle and half its thickness, here along it.
                const k0 = u.browKnots.element(first);
                const middle = f32(k0.y).toVar();
                const halfWidth = f32(k0.z).toVar();
                const start = f32(k0.x).toVar();
                const end = f32(k0.x).toVar();
                Loop(BROW_KNOTS - 1, ({ i }: { i: Node }) => {
                    If(f32(i).add(1.5).lessThan(count), () => {
                        const a = u.browKnots.element(first.add(i));
                        const b = u.browKnots.element(first.add(i).add(1));
                        const t = saturate(
                            at.x.sub(a.x).div(max(b.x.sub(a.x), 1e-5))
                        );
                        If(at.x.greaterThanEqual(a.x), () => {
                            middle.assign(mix(a.y, b.y, t));
                            halfWidth.assign(mix(a.z, b.z, t));
                        });
                        end.assign(b.x);
                    });
                });
                // Metres along the brow, and up from its middle line.
                const run = at.x.mul(size.x).toVar();
                const up = at.y.sub(middle).mul(size.y).toVar();
                // Its hairs lie along it and climb towards its tail. Each
                // has a shade of its own, in pieces along its length.
                const hairWidth = u.eyeSpan.mul(0.0065);
                const hair = floor(up.sub(run.mul(0.32)).div(hairWidth));
                const piece = floor(
                    run.div(u.eyeSpan.mul(0.09)).add(hash(hair).mul(7))
                );
                const shade = hash(hair.add(piece.mul(57.3))).toVar();
                // Too far off to tell hairs apart, they are not drawn.
                const fine = smoothstep(
                    hairWidth.mul(2.5),
                    hairWidth.mul(0.6),
                    pixel
                ).toVar();
                // Its outline: rounded at the nose, run out to nothing at
                // the temple, and ragged with the ends of its hairs.
                const corner = min(halfWidth, u.eyeSpan.mul(0.035));
                const box = vec2(
                    start.mul(size.x).add(corner).sub(run),
                    abs(up).sub(halfWidth.sub(corner))
                );
                const outline = max(
                    length(max(box, 0))
                        .add(min(max(box.x, box.y), 0))
                        .sub(corner),
                    run.sub(end.mul(size.x))
                ).sub(shade.sub(0.5).mul(u.eyeSpan.mul(0.022)).mul(fine));
                const soft = pixel.add(u.eyeSpan.mul(0.006));
                const alpha = saturate(f32(0.5).sub(outline.div(soft)));
                // It stands off the face like a soft ridge: its upper side
                // turns up to the light and its lower side away from it.
                const across = clamp(up.div(max(halfWidth, 1e-5)), -1, 1);
                const n = normalize(
                    toViewer.add(alongY.mul(across.mul(0.8)))
                ).toVar();
                const tone = u.brow
                    .mul(mix(f32(1), mix(f32(0.8), f32(1.28), shade), fine))
                    // Darker where it meets the skin below.
                    .mul(mix(f32(0.72), f32(1), smoothstep(-1, -0.2, across)));
                const lit = litMatte(
                    {
                        n,
                        upward: n.y,
                        ndl: dot(n, KEY),
                        fresnel: pow(saturate(f32(1).sub(dot(n, eye))), 3),
                    },
                    tone,
                    f32(1)
                );
                // A sheen runs along the hairs where they turn to the light.
                const sheen = pow(saturate(dot(n, normalize(KEY.add(eye)))), 10)
                    .mul(mix(f32(1), shade.mul(1.6), fine))
                    .mul(0.11);
                const colour = lit.add(vec3(0.62, 0.5, 0.46).mul(sheen));
                // The shadow it casts on the lid and the eye below it.
                const cast = smoothstep(
                    u.eyeSpan.mul(BROW_SHADOW_REACH),
                    0,
                    up.negate().sub(halfWidth)
                )
                    .pow(1.5)
                    // Below it only.
                    .mul(saturate(f32(0.5).sub(up.div(soft))))
                    .mul(smoothstep(0, u.eyeSpan.mul(0.05), halfWidth))
                    .mul(saturate(run.sub(start.mul(size.x)).div(soft.mul(4))))
                    .mul(saturate(end.mul(size.x).sub(run).div(soft.mul(4))))
                    .mul(smoothstep(0, 0.1, at.y))
                    .mul(u.browShadow);
                const both = alpha.add(cast.mul(f32(1).sub(alpha)));
                out.assign(
                    vec4(
                        mix(
                            u.tone.mul(vec3(0.3, 0.17, 0.16)),
                            colour,
                            alpha.div(max(both, 1e-4))
                        ),
                        both
                    )
                );
            })
            .ElseIf(abs(part.sub(partId("lidLine"))).lessThan(0.5), () => {
                // The lid's lines again, on a piece that lies over the
                // lid's edge: here they run on across it, so the edge of
                // the mesh never shows through them.
                const q = inFrame(u, p, right);
                const rim = rimDistances(u, q, right);
                out.assign(vec4(u.lid, lidInk(u, q, right, rim, pixel, 0.35)));
            });
        If(out.a.lessThan(0.004), () => {
            Discard();
        });
        return out;
    })();
}

/**
 * Hair in the same light. Each vertex says where it is on its lock
 * (`strand`: how far along it, how far across, a number of the lock's
 * own, and how open it is to the light), and the colour is made from
 * that: the hair's own going to its tips' along a lock, no two locks
 * quite alike, fine strands across each. Where one lock lies under
 * another it goes dark, and where a lock's back turns to the light it
 * shines, in a streak along the lock.
 */
function hairColour(u: Uniforms): Node {
    const s = surface();
    const strand = attribute("strand", "vec4");
    const along = strand.x;
    const across = strand.y;
    const lock = strand.z;
    const open = strand.w;
    // Strands across a lock: uneven, and no two locks' alike.
    const fine = sin(across.mul(31).add(lock.mul(41)))
        .mul(sin(across.mul(13).add(lock.mul(97))))
        .mul(0.5)
        .add(0.5)
        .toVar();
    const albedo = mix(u.hair, u.hairTip, smoothstep(0.3, 1, along).mul(0.45))
        .mul(mix(f32(0.88), f32(1.1), lock))
        .mul(mix(f32(0.84), f32(1.06), fine));
    // What the hair above keeps off it, and the next lock beside it:
    // a lock is lightest along its ridge, dark in the dip at its edge.
    const ridge = f32(1).sub(across.mul(across)).toVar();
    const under = mix(
        f32(1).sub(u.hairDepth),
        f32(1),
        open.mul(mix(f32(0.7), f32(1), ridge))
    ).toVar();
    const key = smoothstep(-0.35, 1, s.ndl).toVar();
    const fill = pow(saturate(dot(s.n, FILL).mul(0.5).add(0.5)), 2);
    const light = KEY_LIGHT.mul(key)
        .mul(under)
        .mul(0.66)
        .add(mix(FLOOR, SKY, s.upward.mul(0.5).add(0.5)).mul(under).mul(0.42))
        .add(FILL_LIGHT.mul(fill).mul(under).mul(0.16));
    const halfway = normalize(KEY.add(s.v));
    const nh = saturate(dot(s.n, halfway));
    // A streak of shine along the ridge of each lock that turns to the
    // light, in a broad soft one; none at the roots, nor on the scalp
    // under them.
    const shine = pow(nh, 36)
        .mul(1.1)
        .add(pow(nh, 5).mul(0.2))
        .mul(u.hairSheen)
        .mul(under)
        .mul(key)
        .mul(mix(f32(0.5), f32(1), fine))
        .mul(smoothstep(0.02, 0.22, along));
    // Light from behind catches its edges.
    const edge = s.fresnel
        .mul(saturate(dot(s.n, BEHIND).mul(0.5).add(0.6)))
        .mul(under);
    // It shines in its tips' colour, lightened.
    const lit = mix(u.hairTip.mul(2.6), vec3(1), 0.1);
    return albedo
        .mul(light.add(edge.mul(0.3)))
        .add(lit.mul(shine))
        .add(lit.mul(edge).mul(u.hairSheen).mul(0.5));
}

/** How the three materials come by what differs from figure to figure. */
export interface FigureMaterialOptions {
    /**
     * The table of looks to draw from, where several figures share one.
     * Left out, a table of its own is made, holding the style's look.
     */
    looks?: FigureLooks;
    /**
     * Which row of the table a figure is drawn with, as a whole number:
     * the first if left out. Where many figures are drawn as one mesh, a
     * value each instance has.
     */
    row?: Node;
    /**
     * Where the character's measurements come from, for figures that are
     * not all one character: a table of rows as `shapeRowOf` makes them,
     * and which row a figure is drawn with. Left out, they are the
     * style's on these frames, the same for everything drawn.
     */
    shapes?: { table: THREE.Texture; row: Node };
    /**
     * Where each mesh's shaders find what is kept for its vertices, for
     * whatever is not kept on the mesh itself.
     */
    vertex?: Partial<
        Record<"body" | "face" | "ink", Partial<FigureVertexData>>
    >;
    /**
     * Have the body and the hair read their figure's look once a vertex
     * and not once a pixel (see `lookNodes`): the same picture, with the
     * table read where there are fewer to read it. Which that is depends
     * on how large figures are drawn (a small one has more vertices than
     * pixels), so not unless asked. The face and its ink read too many
     * cells for it, and go on reading them for each pixel.
     */
    looksOnce?: boolean;
}

/** The materials a figure is drawn with: its three, and its hair's. */
export function createFigureMaterials(
    style: FigureStyle,
    frames: FigureFrames,
    options: FigureMaterialOptions = {}
) {
    let { looks } = options;
    let ownLooks = false;
    if (!looks) {
        looks = createFigureLooks(frames);
        looks.set(0, style);
        ownLooks = true;
    }
    const shape = options.shapes
        ? shapeCells(options.shapes.table, options.shapes.row, frames)
        : shapeUniforms(style, frames);
    const row = options.row ?? i32(0);
    const u: Uniforms = { ...shape, ...lookNodes(looks, row) };
    /** What the body and the hair read it through. */
    const few: Uniforms = options.looksOnce
        ? { ...shape, ...lookNodes(looks, row, true) }
        : u;
    const vertex = {
        body: stored(options.vertex?.body),
        face: stored(options.vertex?.face),
        ink: stored(options.vertex?.ink),
    };
    const body = new THREE.MeshBasicNodeMaterial();
    body.name = "figure-body";
    body.colorNode = bodyColour(few, vertex.body);
    const face = new THREE.MeshBasicNodeMaterial();
    face.name = "figure-face";
    face.colorNode = faceColour(u, vertex.face);
    const ink = new THREE.MeshBasicNodeMaterial();
    ink.name = "figure-ink";
    ink.colorNode = inkColour(u, vertex.ink);
    ink.transparent = true;
    ink.depthWrite = false;
    // Its pieces face either way; they do not overlap themselves, so one
    // pass draws them.
    ink.side = THREE.DoubleSide;
    ink.forceSinglePass = true;
    // The ink lies a hair off the skin, and the skin moves under it with
    // every expression. Drawn as if a little nearer the viewer (and in
    // the same place on screen) it is never cut off by the face it is
    // on: the brows by more, as they have furthest to travel; the irises
    // not at all, as they belong behind the lids.
    const { part } = vertex.ink;
    const nearer = select(
        abs(part.sub(partId("brow"))).lessThan(0.5),
        f32(0.008),
        select(abs(part.sub(partId("iris"))).lessThan(0.5), f32(0), f32(0.0015))
    );
    ink.vertexNode = cameraProjectionMatrix.mul(
        vec4(positionView.mul(f32(1).sub(nearer.div(length(positionView)))), 1)
    );
    // Its hair, if it has any: drawn only where a figure wears a cut.
    const hair = new THREE.MeshBasicNodeMaterial();
    hair.name = "figure-hair";
    hair.colorNode = hairColour(few);
    // Everything above is worked out from the resting figure and from
    // where the surface ends up, however it got there: by its own bones,
    // or posed by a crowd.
    for (const material of [body, face, ink, hair]) markCrowdMaterial(material);
    return {
        body,
        face,
        ink,
        hair,
        looks,
        /** Where each mesh's shaders find what is kept for its vertices. */
        vertex,
        dispose() {
            body.dispose();
            face.dispose();
            ink.dispose();
            hair.dispose();
            if (ownLooks) looks.dispose();
        },
    };
}

/**
 * Run a step on a material's vertices before anything else moves them:
 * before the mesh's own bones, and before any step added earlier. `name`
 * tells the material apart from one without the step.
 */
export function beforePosition(
    material: THREE.NodeMaterial,
    name: string,
    step: () => void
) {
    const base = material.setupPosition;
    material.setupPosition = function (builder) {
        step();
        return base.call(this, builder);
    };
    const baseKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${name}-${baseKey()}`;
}

/** The names a figure in its basic form keeps its face's motion under. */
export const FACE_MOTION = { blink: "faceBlink", talk: "faceTalk" } as const;

/**
 * Give a material of the basic form its face's motion: how far each
 * vertex travels to shut the eyes and to open the mouth is stored on the
 * mesh, and `blink` and `talk` say how much of each to take, 0 to 1.
 */
export function moveFace(
    material: THREE.NodeMaterial,
    face: { blink: Node; talk: Node },
    kept: Pick<FigureVertexData, "blink" | "talk"> = stored()
) {
    beforePosition(material, "figure-face-motion", () => {
        positionLocal.addAssign(
            kept.blink.mul(face.blink).add(kept.talk.mul(face.talk))
        );
    });
}

/** How a blink goes, seconds: how often, how long shutting and opening. */
const BLINK = { every: 3.7, shut: 0.07, open: 0.16 };

/**
 * How shut a figure's eyes are, 0 to 1, at a time in seconds. Each `seed`
 * (0 to 1) blinks at a pace and a moment of its own.
 */
export function blinkAt(seconds: number, seed = 0) {
    const cycle = BLINK.every * (0.75 + 0.5 * seed);
    const into = (((seconds + seed * 20) % cycle) + cycle) % cycle;
    const ease = (x: number) => {
        const t = Math.min(1, Math.max(0, x));
        return t * t * (3 - 2 * t);
    };
    return (
        ease(into / BLINK.shut) * (1 - ease((into - BLINK.shut) / BLINK.open))
    );
}

/** `blinkAt` in a shader: `seconds` and `seed` are values it reads. */
export function blinkNode(seconds: Node, seed: Node): Node {
    const cycle = seed.mul(0.5).add(0.75).mul(BLINK.every);
    const into = seconds.add(seed.mul(20)).mod(cycle);
    return smoothstep(0, BLINK.shut, into).mul(
        f32(1).sub(smoothstep(BLINK.shut, BLINK.shut + BLINK.open, into))
    );
}

/**
 * Soft cloth under the figure's lights. The lights are fixed to the view,
 * so a matte surface lit by them alone is the same flat colour from every
 * side; what gives cloth its roundness in a drawing is that it deepens
 * where it turns from the light and from the eye, and that its shadows
 * are its own colour made richer, not greyer (a yellow's shadow is
 * ochre). `sheen` is the glow of its fuzz at the edges.
 */
function litFabric(s: Surface, albedo: Node, sheen: Node): Node {
    const key = smoothstep(-0.3, 0.85, s.ndl);
    const fill = pow(saturate(dot(s.n, FILL).mul(0.5).add(0.5)), 2);
    const facing = smoothstep(0.05, 0.95, dot(s.n, s.v));
    // The cloth's own hue, at full strength, to tint its shadows with.
    const hue = albedo.div(max(max(albedo.x, albedo.y), max(albedo.z, 1e-3)));
    const deep = mix(vec3(0.5), pow(hue, vec3(1.5)).mul(0.82), 0.72);
    const round = mix(deep, vec3(1), key.mul(0.65).add(0.35));
    const turned = mix(deep.mul(1.08), vec3(1), facing);
    const light = KEY_LIGHT.mul(key)
        .mul(0.66)
        .add(mix(FLOOR, SKY, s.upward.mul(0.5).add(0.5)).mul(0.42))
        .add(FILL_LIGHT.mul(fill).mul(0.12));
    const fuzz = pow(saturate(f32(1).sub(dot(s.n, s.v))), 2.2);
    const behind = saturate(dot(s.n, BEHIND).mul(0.5).add(0.6));
    return albedo
        .mul(light)
        .mul(round)
        .mul(turned)
        .add(
            SKY.mul(fuzz).mul(behind).mul(sheen).mul(albedo.mul(0.75).add(0.08))
        );
}

/**
 * Fabric, worked out per pixel from where the point is on the resting
 * garment. The body of the cloth is a grain with no direction (the nap of
 * a fleece, the slub of a jersey, the tooth of a twill differ in size and
 * depth only), read off the point's place in space: a weave with a
 * direction has to change direction between a trunk and a sleeve, and
 * every such change showed as a seam. Only a ribbed band (a cuff, a hem)
 * has a direction, and a band lies wholly on one part. Darkens `albedo`
 * and answers how much the cloth glows at its edges. Each pattern fades
 * to its average where a pixel is too big to show it.
 */
function weave(albedo: Node, s: Surface, axes: Node): Node {
    const cloth = attribute("_cloth", "vec4");
    const p = positionGeometry;
    const fabric = cloth.z;
    const knit = saturate(fabric.div(CLOTH_FABRICS.knit)).mul(
        f32(1).sub(saturate(fabric.sub(CLOTH_FABRICS.knit).div(0.5)))
    );
    const twill = saturate(fabric.sub(CLOTH_FABRICS.knit).div(0.5));
    // The grain: three waves bent by each other, at two sizes.
    const grain = (size: Node) => {
        const q = p.div(size);
        return sin(q.x.add(sin(q.y.mul(1.31)).mul(1.7)))
            .mul(sin(q.y.mul(1.13).add(sin(q.z.mul(0.87)).mul(1.3))))
            .mul(sin(q.z.mul(1.21).add(sin(q.x.mul(0.93)).mul(1.9))));
    };
    const pixel = length(fwidth(p));
    const shown = (size: Node) =>
        f32(1).sub(smoothstep(0.5, 1.6, pixel.div(size)));
    // A knit's nap is coarser and softer than a woven cloth's tooth.
    const fine = mix(f32(0.0006), f32(0.0011), knit);
    const depth = mix(f32(0.05), f32(0.085), knit).add(twill.mul(0.02));
    const nap = grain(fine)
        .mul(shown(fine.mul(3)))
        .mul(depth);
    const slub = grain(f32(0.0042))
        .mul(shown(f32(0.012)))
        .mul(0.022);
    // Ribbing: rounded ridges round the part the band is on (an angle
    // about the trunk, an arm held out along x, or a leg), a whole number
    // of them, so they close on themselves.
    const swing = floor(cloth.y.mul(CLOTH_SWINGS.length));
    const sleeve = swing.greaterThan(0.5).and(swing.lessThan(2.5));
    const leg = swing.greaterThan(2.5);
    const side = p.x.sign();
    const about = select(
        sleeve,
        vec2(p.y.sub(axes.x), p.z.sub(axes.y)),
        select(
            leg,
            vec2(p.x.sub(side.mul(axes.z)), p.z.sub(axes.w)),
            vec2(p.x, p.z.sub(axes.w))
        )
    );
    const ribs = select(sleeve, f32(20), select(leg, f32(34), f32(68)));
    const turn = atan(about.x, about.y);
    // The angle a pixel spans, from the direction and not the angle
    // itself, which jumps where it comes full circle.
    const spans = length(fwidth(normalize(about))).mul(ribs);
    const rib = pow(sin(turn.mul(ribs).mul(0.5)).abs(), 0.7)
        .oneMinus()
        .mul(0.3)
        .mul(f32(1).sub(smoothstep(1.2, 3.2, spans)))
        .add(0.06);
    const banded = smoothstep(0.35, 0.65, cloth.w);
    albedo.mulAssign(f32(1).sub(mix(nap.add(slub), rib, banded)));
    void s;
    return mix(f32(0.14), f32(0.34), knit);
}

/**
 * Let a sewn garment's cloth swing: each vertex is carried by the spring
 * of what it hangs from (`springs`, one offset per CLOTH_SWINGS, in the
 * mesh's own space) as far as it is free to, after its bones have placed
 * it. Neighbours go together (the file's amounts are smooth), so the
 * surface keeps its shape; the skin under it is not drawn.
 */
export function swayCloth(
    material: THREE.NodeMaterial,
    springs: Node,
    /** Where the hips are, in the mesh's own space. */
    hips: Node
) {
    const base = material.setupPosition;
    material.setupPosition = function (builder) {
        const placed = base.call(this, builder);
        const cloth = attribute("_cloth", "vec4");
        const which = i32(floor(cloth.y.mul(CLOTH_SWINGS.length)));
        const pull = springs.element(which).mul(cloth.x).toVar();
        // What hangs from the hips (a top's hem, a skirt) lies over other
        // cloth, so it swings out from the body and along it but not in:
        // in is taken as toward the upright line through the hips, which
        // turns smoothly round the figure where the cloth's own folds
        // would not.
        const away = positionLocal.xz.sub(hips.xz);
        const out = away.div(max(length(away), 1e-4));
        const inward = min(dot(pull.xz, out), 0).mul(
            which.equal(i32(0)).select(f32(1), f32(0))
        );
        pull.xz.subAssign(out.mul(inward));
        positionLocal.addAssign(pull);
        return placed;
    };
    const baseKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `cloth-sway-${baseKey()}`;
}

/**
 * A sewn garment's texture is grey: its folds and stitching, one number a
 * pixel, kept as a picture's values are. As a picture it lies on the card
 * at four bytes a pixel (6.3 MB for an outfit's, with its smaller
 * copies). This is the same picture kept as one byte a pixel, a quarter
 * of that: its red alone, as stored, for the shader to turn to light
 * (`storedToLight`).
 *
 * The card then blends the stored values of neighbouring pixels where it
 * blended their light, so where the texture is drawn larger or smaller
 * than it is a pixel may come out a shade different. Each picture is
 * made lean once, for all who read it so.
 */
const leanOf = new WeakMap<THREE.Texture, THREE.Texture>();
export function leanFolds(map: THREE.Texture) {
    let made = leanOf.get(map);
    if (!made) {
        made = new THREE.Texture(map.image);
        made.name = `${map.name}-lean`;
        made.format = THREE.RedFormat;
        made.type = THREE.UnsignedByteType;
        // Numbers as stored: nothing is to be made of them on the way.
        made.colorSpace = THREE.NoColorSpace;
        made.wrapS = map.wrapS;
        made.wrapT = map.wrapT;
        made.magFilter = map.magFilter;
        made.minFilter = map.minFilter;
        made.anisotropy = map.anisotropy;
        made.generateMipmaps = map.generateMipmaps;
        made.flipY = map.flipY;
        made.premultiplyAlpha = map.premultiplyAlpha;
        made.needsUpdate = true;
        leanOf.set(map, made);
    }
    return made;
}
/** A picture's stored value as light: what a card makes of a picture's own. */
const storedToLight = (stored: Node): Node =>
    select(
        stored.lessThanEqual(0.04045),
        stored.mul(0.0773993808),
        stored.mul(0.9478672986).add(0.0521327014).pow(2.4)
    );

/**
 * The material clothes are drawn with: lit by the same lights as the
 * figure's skin (they are fixed to the view, not taken from the scene),
 * so a dressed figure looks one piece wherever it stands. Colour and
 * creases come from the vertices.
 */
export function createClothMaterial(
    stripes: ClothStripes = { colour: "#e9edf6", period: 0.028, width: 0.4 },
    /**
     * The outfit's painted texture, if it has one: its colour multiplies
     * the vertices', and its alpha cuts the cloth's ragged edges away.
     */
    map?: THREE.Texture,
    /**
     * A sewn garment, whose vertices say what their cloth is like
     * (`_cloth`, see CLOTH_SWINGS): drawn as fabric, knit or woven, with
     * ribbed bands, and able to swing (`swayCloth`).
     */
    sewn = false,
    /**
     * What its weave is wrapped round, where that differs from wearer to
     * wearer of one mesh (a cast's): a value each of them has. Left out,
     * it is the material's own, `material.userData.axes.value` to set.
     */
    wrapped?: Node,
    /**
     * Keep a sewn garment's texture on the card at one byte a pixel, not
     * four (`leanFolds`). Not unless asked: it is read a shade
     * differently where it is drawn larger or smaller than it is.
     */
    lean = false
) {
    const material = new THREE.MeshBasicNodeMaterial();
    material.name = sewn ? "figure-fabric" : "figure-cloth";
    const folds = lean && sewn && map ? leanFolds(map) : undefined;
    if (map) {
        // A sewn garment's texture cuts nothing away.
        if (!sewn) material.alphaTest = 0.5;
        // Painted garments are single sheets, seen from both sides.
        material.side = THREE.DoubleSide;
    }
    // What a sewn garment's weave is wrapped round, on the resting
    // figure: an arm's height and depth, a leg's distance from the middle,
    // and the trunk's depth. `material.userData.axes.value` to set.
    const own = uniform(new THREE.Vector4(1.38, -0.02, 0.09, 0));
    material.userData.axes = own;
    const axes = wrapped ?? own;
    const stripeColour = uniform(linear(stripes.colour));
    const period = uniform(stripes.period);
    const width = uniform(stripes.width);
    material.colorNode = Fn(() => {
        const c = attribute("color", "vec4");
        const s = surface();
        const kind = c.w;
        const albedo = c.xyz.toVar();
        const painted = map ? texture(folds ?? map, uv()) : vec4(1, 1, 1, 1);
        // A sewn garment's is its folds and stitching, in grey, which
        // may lighten as well as darken (see DETAIL_GAIN in the builder).
        albedo.mulAssign(
            sewn && map
                ? (folds ? vec3(storedToLight(painted.r)) : painted.rgb).mul(
                      1.25
                  )
                : painted.rgb
        );
        // Stripes: by where the point is on the resting figure.
        const striped = smoothstep(0.6, 0.55, kind);
        const p = positionGeometry;
        const across = select(kind.lessThan(0.375), f32(-0.7), f32(0.7));
        const u = p.x.mul(across).add(p.y.mul(0.7)).div(period);
        const f = fract(u);
        const pixel = max(fwidth(u), 1e-4);
        // Soft by a pixel at its edges; far off, where a pixel spans a
        // stripe and its gap, the two blend to their average.
        const band = mix(
            saturate(min(f, width.sub(f)).div(pixel).add(0.5)),
            width,
            smoothstep(0.35, 0.9, pixel)
        );
        albedo.assign(mix(albedo, stripeColour, band.mul(striped)));
        const sheen = f32(0.06).toVar();
        if (sewn) sheen.assign(weave(albedo, s, axes));
        const lit = (
            sewn ? litFabric(s, albedo, sheen) : litMatte(s, albedo, f32(1))
        ).toVar();
        // Cloth catches light at its edges.
        if (!sewn)
            lit.addAssign(SKY.mul(s.fresnel).mul(0.06).mul(albedo.add(0.2)));
        // Polish: a tight highlight from the key, and the sky at the edges.
        const polished = smoothstep(1, 0.75, kind).mul(
            smoothstep(0.55, 0.65, kind)
        );
        const halfway = normalize(KEY.add(s.v));
        const nh = saturate(dot(s.n, halfway));
        lit.addAssign(
            vec3(pow(nh, 70).mul(0.55).add(pow(nh, 12).mul(0.06)))
                .add(SKY.mul(s.fresnel).mul(0.18))
                .mul(polished)
        );
        return vec4(lit, sewn ? f32(1) : painted.a);
    })();
    // Worked out from the resting figure and where the surface ends up.
    markCrowdMaterial(material);
    return material;
}
