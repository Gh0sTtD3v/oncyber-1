/**
 * On a preview build (NEXT_PUBLIC_LOAD_STAGES=1): marks when the renderer
 * gains shader programs, pipelines or textures in the first seconds of a
 * visit, as performance marks named world:..., so a framed world's load
 * report (features/worlds/loadReport) can set a frame the GPU held beside
 * what was being made for it then.
 */
export function markGpuGrowth(renderer: any, forMs = 30_000, everyMs = 200) {
    if (process.env.NEXT_PUBLIC_LOAD_STAGES !== "1") return;
    if (typeof performance === "undefined" || !renderer) return;
    const read = () => ({
        programs: renderer.info?.memory?.programs ?? 0,
        pipelines: renderer._pipelines?.caches?.size ?? 0,
        textures: renderer.info?.memory?.textures ?? 0,
        mb: Math.round((renderer.info?.memory?.texturesSize ?? 0) / 1048576),
    });
    let last = read();
    const started = performance.now();
    const timer = setInterval(() => {
        const now = read();
        if (
            now.programs !== last.programs ||
            now.pipelines !== last.pipelines ||
            now.textures !== last.textures
        )
            try {
                performance.mark(
                    `world:gpu programs ${last.programs}→${now.programs}, pipelines ${last.pipelines}→${now.pipelines}, textures ${last.textures}→${now.textures} (${now.mb} MB)`
                );
            } catch {}
        last = now;
        if (performance.now() - started > forMs) clearInterval(timer);
    }, everyMs);
}
