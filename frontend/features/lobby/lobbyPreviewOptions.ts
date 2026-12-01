import { CLASSIC_GAIT_FEEL, type LobbyGaitFeel } from "./locomotion";
import { PACED_GAITS, UNPACED_GAITS, type PacedGaits } from "./pacedGaits";

/**
 * How travelling to a space looks, while Rayan compares the options. One URL
 * switch, read from the page or from the parent lobby when a space runs in
 * the lobby's same-origin frame, without changing subsequent visits:
 *
 *   ?travel=cubes   (default) cube reveals for both departure and arrival
 *   ?reveal=sweep   preview the alternate sweep arrival
 *   ?travel=sweep   legacy alias for reveal=sweep; the space appears with a shader front
 *                   spreading from your feet (cheaper, faster)
 *   ?travel=portal  choosing a space opens the round portal in front of you
 *                   (the profile portal from codex/new-portals-for-profile);
 *                   walk into it to go
 */
export type TravelStyle = "cubes" | "sweep" | "portal";

/** Preview options are URL-only. A previous portal experiment must never
 * silently replace the default experience on a later visit. */
export function readPreviewOption(name: string): string | null {
    try {
        const local = new URLSearchParams(window.location.search).get(name);
        if (local) return local;
        if (window.parent !== window)
            return new URLSearchParams(window.parent.location.search).get(name);
    } catch {
        /* No preferences from a cross-origin parent. */
    }
    return null;
}

export function readTravelStyle(): TravelStyle {
    const value = readPreviewOption("travel");
    return value === "sweep" || value === "portal" ? value : "cubes";
}

/** Transport and destination reveal are independent choices. */
export function readTransportStyle(): "standard" | "portal" {
    return readTravelStyle() === "portal" ? "portal" : "standard";
}

export function readRevealStyle(): "tiles" | "sweep" {
    const reveal = readPreviewOption("reveal");
    if (reveal === "sweep") return "sweep";
    if (reveal === "tiles" || reveal === "cubes") return "tiles";
    return readTravelStyle() === "sweep" ? "sweep" : "tiles";
}

/**
 * How avatars move, while it is being tuned. For one visit:
 *
 *   ?gait=procedural   walk, jog and run made in code, not recorded
 *   ?pace=walk         the keys walk (there is no walk key: a walk is a
 *                      stick held part way) and Shift is the ordinary jog
 *   ?motion=classic    as it was: the pack's own run and sprint, and a
 *                      gait that follows a reversal's momentary stop
 *   ?jogPose=0.8       how much of the recorded jog the ordinary pace is,
 *                      the rest being the walk
 *   ?jog=0             the walk and the pack's run mixed, not the jog
 *   ?sync=0            gaits left on the feet they start on, as they were
 *   ?runPose=0.65      with no jog: how much of the pack's run the
 *                      ordinary pace is, the rest being the walk
 *   ?sprintPose=0.3    how much of the pack's sprint a sprint is, the rest
 *                      being the run
 *   ?turnSteps=1       gait cycles per full turn of the body (0 to 3)
 *   ?holdGait=1.2      seconds a run's pace is held through a reversal
 *   ?startRate=1.8     how fast the first step from rest is played
 */
const numbers = <T extends object>(base: Partial<T>, keys: (keyof T)[]) => {
    const out: Partial<T> = { ...base };
    for (const key of keys) {
        const text = readPreviewOption(String(key));
        const value = text === null || text === "" ? NaN : Number(text);
        if (Number.isFinite(value))
            (out as Record<keyof T, number>)[key] = value;
    }
    return out;
};
const classic = () => readPreviewOption("motion") === "classic";

/** Null when the link asks for nothing. */
export function readGaitFeel(): Partial<LobbyGaitFeel> | null {
    const feel = numbers<LobbyGaitFeel>(classic() ? CLASSIC_GAIT_FEEL : {}, [
        "turnSteps",
        "holdGait",
    ]);
    return Object.keys(feel).length ? feel : null;
}

/** `?gait=procedural`: walk, run and sprint made in code, to compare. */
export const readProceduralGait = () =>
    readPreviewOption("gait") === "procedural";

/** `?pace=walk`: the keyboard walks, so the walk can be seen without a stick. */
export const readWalkingVisit = () => readPreviewOption("pace") === "walk";

/** The gaits the paces are given, as the link has them. */
export function readPacedGaits(): PacedGaits {
    const base = classic() ? UNPACED_GAITS : PACED_GAITS;
    const gaits = numbers<PacedGaits>(base, [
        "runPose",
        "sprintPose",
        "jogPose",
    ]) as PacedGaits;
    const asked = (name: string) => readPreviewOption(name);
    return {
        ...gaits,
        runPose: Math.min(1, Math.max(0, gaits.runPose)),
        sprintPose: Math.min(1, Math.max(0, gaits.sprintPose)),
        ...(asked("sync") === "0" ? { sync: false } : {}),
        // Asking for a share of the pack's run asks for the mix, not the jog.
        ...(asked("jog") === "0" || asked("runPose") ? { jog: false } : {}),
    };
}

/**
 * How figure avatars are drawn, while the two ways are compared. For one
 * visit:
 *
 *   ?figures=apart   each kind of figure avatar a crowd of its own, as
 *                    avatars from files are; left out, every figure
 *                    avatar is drawn in one crowd (see
 *                    webgpu/figureFamily.ts)
 */
export const readFiguresApart = () => readPreviewOption("figures") === "apart";

/**
 * Where figure avatars' hair comes from, while the two are compared. For
 * one visit:
 *
 *   ?cuts=grown   hair grown on each character's own head from the cut
 *                 its hair's name stands for (figure/wornCut.ts); left
 *                 out, hair is worn from the hair files, as it has been
 */
export const readGrownHair = () => readPreviewOption("cuts") === "grown";

/**
 * When the card compiles what figure avatars are drawn with, while the two
 * are timed. For one visit:
 *
 *   ?shaders=late   when one is first drawn, the picture waiting on it;
 *                   left out, in the background before an avatar is
 *                   added (see webgpu/figureFamily.ts)
 */
export const readShadersLate = () => readPreviewOption("shaders") === "late";

/**
 * Figure avatars drawn small with their clothes as paint on their bodies,
 * while that is judged. For one visit:
 *
 *   ?paint=120   under 120 pixels tall, what an avatar wears is drawn as
 *                its body's own surface in the cloth's colours, with no
 *                mesh of its own (figure/clothPaint.ts); left out, cloth
 *                is cloth at every size
 */
export function readPaintUnder(): number | undefined {
    const value = readPreviewOption("paint");
    const pixels = value === null ? NaN : Number(value);
    return pixels > 0 && pixels <= 4000 ? pixels : undefined;
}

/**
 * Where a figure avatar's colours are read from their table, while the two
 * are timed. For one visit:
 *
 *   ?looks=vertex   by each vertex of a body or a head of hair, and
 *                   handed to its pixels; left out, by each pixel. The
 *                   picture is the same (figure/shading.ts, `looksOnce`)
 */
export const readLooksOnce = () => readPreviewOption("looks") === "vertex";

/**
 * How a sewn outfit's grey texture of folds lies on the card, while that
 * is judged. For one visit:
 *
 *   ?folds=lean   at one byte a pixel, a quarter of what it takes: a
 *                 shade different here and there (figure/shading.ts,
 *                 `leanFolds`); left out, as a picture, four bytes
 */
export const readLeanFolds = () => readPreviewOption("folds") === "lean";

/**
 * Shoes for figure avatars whose clothes have nothing on the feet, while
 * that is judged. For one visit:
 *
 *   ?shoes=all   everyone whose outfit has no shoes of its own wears the
 *                pair there is; left out, only those whose own address
 *                asks for shoes
 */
export const readShoesForAll = () => readPreviewOption("shoes") === "all";

/**
 * How much of a pixel a figure avatar's mesh may be off by where it is
 * drawn small, while that is judged. For one visit:
 *
 *   ?detail=1.5   a pixel and a half, as avatars from files are drawn far
 *                 off; left out, a quarter of a pixel (0 draws every
 *                 figure whole)
 */
export function readFigureDetail(): number | undefined {
    const value = readPreviewOption("detail");
    const pixels = value === null ? NaN : Number(value);
    return pixels >= 0 && pixels <= 8 ? pixels : undefined;
}
