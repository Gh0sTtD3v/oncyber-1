import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { characterOf, type FigureCharacter, type HairLevelData } from "./cast";
import { styleFigure, type StyledFigure } from "./createFigure";
import type { FigureStyle } from "./style";

/**
 * Making a character where the page does not wait for it. A character is
 * made from a figure's file and a style by reading the file, reshaping
 * the figure and growing its hair: a tenth of a second or several, which
 * a page that did it itself would stand still for. Everything here runs
 * as well off the page's own thread as on it, and what comes out is plain
 * numbers (see `FigureCharacter`), which cross from one to the other
 * without being copied.
 */

/**
 * What of a style is only drawn on a figure: it moves no vertex and
 * changes no measurement, so two styles that differ in nothing else are
 * one shape. Whatever is not named here is taken to shape the figure.
 */
const DRAWN_ONLY: Record<string, true | string[]> = {
    id: true,
    name: true,
    skin: true,
    lids: true,
    mouth: true,
    underwear: true,
    // All of a bodysuit but how it is eased over the seat.
    suit: [
        "colour",
        "accent",
        "shoes",
        "sleeve",
        "leg",
        "collar",
        "dip",
        "hem",
        "band",
        "stripe",
        "panel",
        "gusset",
        "shoe",
        "sole",
        "seams",
    ],
    hair: true,
    eyes: [
        "white",
        "iris",
        "irisLight",
        "pupil",
        "radius",
        "pupilSize",
        "glints",
        "glow",
        "shade",
    ],
    brows: ["colour", "shadow"],
};

/** A value written the same way whatever order its parts were given in. */
function written(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(written).join(",")}]`;
    if (value && typeof value === "object")
        return `{${Object.keys(value)
            .sort()
            .filter((key) => (value as Record<string, unknown>)[key] != null)
            .map(
                (key) =>
                    `${JSON.stringify(key)}:${written(
                        (value as Record<string, unknown>)[key]
                    )}`
            )
            .join(",")}}`;
    return JSON.stringify(value ?? null);
}

/**
 * What tells a style's shape from another's: the same for two styles
 * that make the same character whatever their colours, so one making
 * serves both.
 */
export function shapeKeyOf(style: FigureStyle): string {
    const shaping: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(style)) {
        const drawn = DRAWN_ONLY[key];
        if (drawn === true) continue;
        if (!drawn || !value || typeof value !== "object") {
            shaping[key] = value;
            continue;
        }
        shaping[key] = Object.fromEntries(
            Object.entries(value).filter(([part]) => !drawn.includes(part))
        );
    }
    return written(shaping);
}

/** A character's hair as it is made: the levels asked for, by number. */
export interface MadeHair {
    key: string;
    /** Each level made, and which of `meshes` it is. */
    levels: [level: number, mesh: number][];
    /** The meshes those levels are: levels as coarse as one another share one. */
    meshes: HairLevelData[];
}

/** A character as it is made: plain numbers, and no more. */
export interface MadeCharacter extends Omit<FigureCharacter, "hair"> {
    hair: MadeHair | null;
}

/** A figure made into a character, as it stands before it is taken apart. */
export interface StyledFile {
    figure: StyledFigure;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vrm: any;
}

/** Read a figure's file and make it the character a style describes. */
export async function styleFile(
    file: ArrayBuffer,
    style: FigureStyle
): Promise<StyledFile> {
    // (A figure packed for the wire is unpacked by the loader.)
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(
        (parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true })
    );
    // The reader keeps what it is given: each making has its own copy.
    const gltf = await loader.parseAsync(file.slice(0), "");
    const vrm = gltf.userData.vrm;
    // A figure is a VRM 0.x model, which faces the other way.
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.updateMatrixWorld(true);
    return {
        vrm,
        // Styling changes what it is given: a style is often shared.
        figure: styleFigure(vrm, JSON.parse(JSON.stringify(style)), {
            form: "basic",
        }),
    };
}

/**
 * Take a styled figure apart into what a cast keeps, its hair at the
 * levels asked for (its whole mesh, level 0, always among them).
 */
export function takeCharacter(
    figure: StyledFigure,
    levels: readonly number[] = []
): MadeCharacter {
    const { hair, ...rest } = characterOf(figure);
    if (!hair) return { ...rest, hair: null };
    const meshes: HairLevelData[] = [];
    const made: [number, number][] = [];
    for (const level of new Set([0, ...levels])) {
        const mesh = hair.level(level);
        let at = meshes.indexOf(mesh);
        if (at < 0) at = meshes.push(mesh) - 1;
        made.push([level, at]);
    }
    return { ...rest, hair: { key: hair.key, levels: made, meshes } };
}

/** Only a character's hair, at some levels: for one that is already made. */
export function takeHair(
    figure: StyledFigure,
    levels: readonly number[]
): MadeHair | null {
    return takeCharacter(figure, levels).hair;
}

/** What of a made character can be handed over without being copied. */
export function buffersOf(
    made: { hair: MadeHair | null } & Partial<MadeCharacter>
) {
    const buffers = new Set<ArrayBufferLike>();
    for (const run of [
        made.body,
        made.face,
        made.ink,
        made.frames,
        made.joints,
    ])
        if (run) buffers.add(run.buffer);
    for (const mesh of made.hair?.meshes ?? [])
        for (const run of [mesh.position, mesh.normal, mesh.strand, mesh.index])
            buffers.add(run.buffer);
    return [...buffers] as ArrayBuffer[];
}
