// The look's one surface material, shared by the van, the camp and the
// people's headwear. Its own module, so a live edit of the van (world.ts)
// keeps these and the people as they are.
import * as THREE from "three/webgpu";
import { surface, type SurfaceParams } from "@oncyber/kit-look/webgpu";

const cache = new Map<string, THREE.Material>();
/** One shared material per look. */
export function mat(c: number, extra: Partial<SurfaceParams> = {}) {
    const key = c + JSON.stringify(extra, (k, v) => (k === "map" ? !!v : v));
    let m = cache.get(key);
    if (!m || extra.map) {
        m = surface({ color: c, ...extra });
        if (!extra.map) cache.set(key, m);
    }
    return m;
}
