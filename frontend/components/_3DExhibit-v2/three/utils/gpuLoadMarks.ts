/**
 * On a preview build (NEXT_PUBLIC_LOAD_STAGES=1): in the first seconds of a
 * visit, marks what the renderer asked of the GPU in each fifth of a
 * second (pipelines built, textures created and filled, mipmaps made, the
 * canvas resized), as performance marks named world:gpu ..., so a framed
 * world's load report (features/worlds/loadReport) can set a frame the GPU
 * held beside what was asked of it then.
 */
export function markGpuGrowth(renderer: any, forMs = 30_000, everyMs = 200) {
    if (process.env.NEXT_PUBLIC_LOAD_STAGES !== "1") return;
    if (typeof performance === "undefined" || !renderer?.backend) return;
    const backend = renderer.backend;
    const counts: Record<string, number> = {};
    const restore: Array<() => void> = [];
    const count = (
        target: any,
        method: string,
        name: string,
        extra?: (...args: any[]) => string | null
    ) => {
        const own = target?.[method];
        if (typeof own !== "function") return;
        target[method] = function (...args: any[]) {
            const key = extra?.(...args) ?? name;
            counts[key] = (counts[key] || 0) + 1;
            return own.apply(this, args);
        };
        restore.push(() => (target[method] = own));
    };
    count(backend, "createRenderPipeline", "render pipelines");
    count(backend, "createComputePipeline", "compute pipelines");
    count(backend, "createTexture", "textures made");
    count(backend, "updateTexture", "texture uploads", (texture) => {
        const image = texture?.image;
        const width = image?.width || image?.videoWidth || 0;
        return width >= 2048 ? "big texture uploads (2048+)" : null;
    });
    count(backend, "generateMipmaps", "mipmaps made");
    count(renderer, "setSize", "resizes");
    count(renderer, "setPixelRatio", "pixel ratio changes");
    const started = performance.now();
    const timer = setInterval(() => {
        const said = Object.entries(counts)
            .map(([name, n]) => `${name} ${n}`)
            .join(", ");
        for (const key of Object.keys(counts)) delete counts[key];
        if (said)
            try {
                performance.mark(
                    `world:gpu ${said}, samples ${renderer._samples}`
                );
            } catch {}
        if (performance.now() - started > forMs) {
            clearInterval(timer);
            restore.forEach((undo) => undo());
        }
    }, everyMs);
}
