/**
 * The tools' stand-in for the app's own way of starting the worker that
 * makes characters (figure/figureMakerWorkerFactory.ts): here the
 * worker's script is served beside the page. It keeps count, so a page
 * can say whether any was started.
 */
export function createFigureMakerWorker(): Worker | null {
    if (typeof Worker === "undefined") return null;
    const worker = new Worker("/maker.js", { name: "figure-maker" });
    const counts = globalThis as { __figureWorkers?: number };
    counts.__figureWorkers = (counts.__figureWorkers ?? 0) + 1;
    return worker;
}

/** Nothing made here is kept between visits. */
export function figureMakerVersion(): string {
    return "";
}
