/**
 * Kept apart so Jest (CommonJS) never parses `import.meta`; jest.config maps
 * this module to figureMakerWorkerFactory.jest.ts.
 */
export function createFigureMakerWorker(): Worker | null {
    if (typeof Worker === "undefined") return null;
    return new Worker(new URL("./makeWorker.ts", import.meta.url), {
        name: "figure-maker",
    });
}

/**
 * What changes whenever the making does: the address the worker's script
 * is served from, which a production build names after its contents.
 * Empty where it is not so named, and nothing made can then be trusted to
 * be what would be made now.
 */
export function figureMakerVersion(): string {
    if (typeof process === "undefined" || process.env.NODE_ENV !== "production")
        return "";
    return new URL("./makeWorker.ts", import.meta.url).href;
}
