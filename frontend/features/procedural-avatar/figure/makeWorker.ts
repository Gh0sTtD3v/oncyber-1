import type { StyledFigure } from "./createFigure";
import { buffersOf, styleFile, takeCharacter, takeHair } from "./make";
import type { FigureStyle } from "./style";

/**
 * Makes characters off the page's own thread. It is first told the
 * figure's file (`{ file }`); then asked, by number, for a character
 * (`{ id, key, style, levels }`) or for more levels of the hair of one
 * (`{ id, key, style, hair: levels }`), and answers `{ id, made }`, its
 * numbers handed over, or `{ id, error }`.
 */
export interface MakeRequest {
    id: number;
    /** What tells the style's shape from others: see `shapeKeyOf`. */
    key: string;
    style: FigureStyle;
    levels?: number[];
    hair?: number[];
}

const scope = self as unknown as {
    onmessage: (
        event: MessageEvent<{ file?: ArrayBuffer } & Partial<MakeRequest>>
    ) => void;
    postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

let file: ArrayBuffer | null = null;
/**
 * The last few figures made, each still whole: more of one's hair is
 * usually asked for soon after, and is then not made from the start.
 */
const KEPT = 4;
const recent = new Map<string, StyledFigure>();
async function styled(key: string, style: FigureStyle) {
    let figure = recent.get(key);
    if (figure) recent.delete(key);
    else figure = (await styleFile(file, style)).figure;
    recent.set(key, figure);
    if (recent.size > KEPT) {
        const oldest = recent.keys().next().value;
        recent.get(oldest).dispose();
        recent.delete(oldest);
    }
    return figure;
}

/** One at a time, in the order asked. */
let busy: Promise<unknown> = Promise.resolve();
scope.onmessage = (event) => {
    const asked = event.data;
    if (asked.file) {
        file = asked.file;
        return;
    }
    busy = busy.then(async () => {
        try {
            if (!file) throw new Error("The figure's file was not given");
            const began = performance.now();
            const figure = await styled(asked.key, asked.style);
            const made = asked.hair
                ? { hair: takeHair(figure, asked.hair) }
                : takeCharacter(figure, asked.levels);
            // What is handed over is gone from here, and a figure kept
            // for later still needs its hair: a copy of that goes.
            const hair = made.hair && {
                ...made.hair,
                meshes: made.hair.meshes.map((mesh) => ({
                    position: mesh.position.slice(),
                    normal: mesh.normal.slice(),
                    strand: mesh.strand.slice(),
                    index: mesh.index.slice(),
                })),
            };
            const sent = { ...made, hair };
            scope.postMessage(
                { id: asked.id, made: sent, ms: performance.now() - began },
                buffersOf(sent)
            );
        } catch (error) {
            scope.postMessage({
                id: asked.id,
                error: String((error as Error)?.message || error),
            });
        }
    });
};
