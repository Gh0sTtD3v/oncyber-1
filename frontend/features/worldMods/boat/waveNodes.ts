import { PlaneGeometry, type Mesh, type NodeMaterial } from "three/webgpu";
import {
    dot,
    float as tslFloat,
    modelWorldMatrix,
    positionLocal,
    sin,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import type { Wave } from "./waves";

/** waveHeight (waves.ts) as a shader node: the same swell, on the GPU. */
export function waveHeightNode(waves: readonly Wave[], xz: any, time: any) {
    let height: any = tslFloat(0);
    for (const wave of waves) {
        const k = (2 * Math.PI) / wave.length;
        const along = dot(xz, vec2(Math.cos(wave.angle), Math.sin(wave.angle)));
        height = height.add(
            sin(along.sub(time.mul(wave.speed)).mul(k)).mul(wave.amplitude)
        );
    }
    return height;
}

/**
 * Makes the engine's flat water plane rise and fall with a swell. The plane
 * (a 1 x 1 quad lying on its back, scaled to the world) gets enough
 * vertices to bend, and its material moves them along the plane's normal.
 * Returns the clock to advance (seconds) and a function that puts the plane
 * back as it was.
 */
export function swellWater(
    water: Mesh,
    waves: readonly Wave[],
    segments: number
): { time: { value: number }; undo: () => void } {
    const time = uniform(0);
    const material = water.material as NodeMaterial;
    const flat = water.geometry;
    const before = material.positionNode;
    const world = modelWorldMatrix.mul(vec4(positionLocal, 1));
    water.geometry = new PlaneGeometry(1, 1, segments, segments);
    material.positionNode = positionLocal.add(
        vec3(0, 0, waveHeightNode(waves, world.xz, time))
    );
    material.needsUpdate = true;
    return {
        time,
        undo() {
            water.geometry.dispose();
            water.geometry = flat;
            material.positionNode = before;
            material.needsUpdate = true;
        },
    };
}
