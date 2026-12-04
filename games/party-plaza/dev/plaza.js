// The plaza on the preview stage. ?cam=x,y,z,tx,ty,tz, ?seed=, ?quality=low,
// ?t=seconds (motion time), plus the stage's switches (?renderer=webgl,
// ?look=off, ?ink=off, ?bloom=off, ?msaa=N). Without ?still it animates.
import { createStage } from "../src/dev/stage.js";
import { buildPlaza } from "../src/plaza/index.js";

const params = new URLSearchParams(location.search);
const s = await createStage({
    canvas: document.getElementById("c"),
    shadowSize: 70,
});
const { THREE, scene, renderer, camera } = s;
const t0 = performance.now();
const plaza = await buildPlaza({
    THREE,
    scene,
    seed: params.get("seed") || "plaza",
    quality: params.get("quality") || "high",
});
const built = performance.now() - t0;
plaza.update(Number(params.get("t") || 0));
await renderer.compileAsync(scene, camera);
s.render();
await new Promise((r) => setTimeout(r, 200));
s.render();
window.__facts = {
    ...plaza.inspect(),
    buildMs: Math.round(built),
    frame: s.info(),
};
window.__plaza = plaza;
window.__ready = true;
if (!params.has("still")) {
    let last = performance.now();
    const loop = () => {
        const now = performance.now();
        plaza.update((now - last) / 1000, now / 1000);
        last = now;
        s.render();
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
}
