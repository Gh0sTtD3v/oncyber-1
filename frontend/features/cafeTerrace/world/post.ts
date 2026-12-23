// The last pass over the frame, the one that makes it a canvas: the picture
// is re-laid in small oriented dabs, objects get a dark-blue contour where
// depth breaks (Van Gogh drew his outlines), and the weave of the canvas shows
// through. It costs seven texture reads per pixel.
//
// Dabs live in screen space, so they would crawl while you walk. They grow
// only as the camera settles (`stillness`): moving, the world-space strokes in
// the materials carry the look; standing still, the frame sets like paint.
import * as THREE from "three/webgpu";
import {
    abs,
    cos,
    float as f32,
    floor,
    fract,
    max,
    mix,
    pass,
    perspectiveDepthToViewZ,
    screenSize,
    screenUV,
    sin,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { bloom } from "three/examples/jsm/tsl/display/BloomNode.js";
import { hash21 } from "./paint";

export function createPipeline(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    options: { bloom: boolean } = { bloom: true }
) {
    // RenderPipeline is r187's name for PostProcessing; the bundled types predate it.
    const pipeline = new (THREE as any).RenderPipeline(renderer);
    const scenePass = pass(scene, camera);
    const color = scenePass.getTextureNode("output");
    const depth = scenePass.getTextureNode("depth");
    const stillness = uniform(1);
    const easel = uniform(1);
    const near = uniform(camera.near);
    const far = uniform(camera.far);

    // Work in a pixel grid normalised to a 900-pixel-tall frame, so lines are
    // the same weight on every screen.
    const unit = screenSize.y.div(900.0);
    const pixel = screenUV.mul(screenSize).div(unit);
    // The brushwork is in the textures now; this pass only draws and frames.
    let painted: any = color.sample(screenUV).rgb;

    // Outlines, drawn the way he drew them: dark and heavy. Their width is
    // constant (varying it per screen cell made them crawl as you walked).
    // 1/depth is flat across any plane, so its second difference finds both
    // silhouettes and the creases where two walls meet.
    const reach = vec2(1.9, 1.9).mul(unit).div(screenSize);
    const inverse = (offset: any) => {
        const z = (
            perspectiveDepthToViewZ(
                depth.sample(screenUV.add(offset)).r,
                near,
                far
            ) as any
        ).negate();
        return f32(1.0).div(z.max(0.05));
    };
    const centre = inverse(vec2(0.0, 0.0));
    const across = inverse(vec2(reach.x, 0.0))
        .add(inverse(vec2(reach.x.negate(), 0.0)))
        .sub(centre.mul(2.0));
    const down = inverse(vec2(0.0, reach.y))
        .add(inverse(vec2(0.0, reach.y.negate())))
        .sub(centre.mul(2.0));
    const bend = max(abs(across), abs(down)).div(centre);
    const z0 = f32(1.0).div(centre);
    const line = smoothstep(0.012, 0.045, bend).mul(
        smoothstep(260.0, 60.0, z0)
    );
    // Leaves over leaves get no contour. Only foliage is green in the
    // night's palette, so where all five samples lean green the crown stays
    // one mass of strokes; its edge against the sky, a wall or its trunk
    // keeps the line.
    const leafy = (offset: any) => {
        const c = color.sample(screenUV.add(offset)).rgb;
        return smoothstep(1.02, 1.12, c.g.div(max(c.r, c.b).add(0.015)));
    };
    const inLeaves = leafy(vec2(0.0, 0.0))
        .mul(leafy(vec2(reach.x, 0.0)))
        .mul(leafy(vec2(reach.x.negate(), 0.0)))
        .mul(leafy(vec2(0.0, reach.y)))
        .mul(leafy(vec2(0.0, reach.y.negate())));
    // At the easel the canvas has its own outlines; these fade in as you step out.
    const outline = line
        .mul(inLeaves.oneMinus())
        .mul(mix(f32(0.9), f32(0.0), easel));
    painted = mix(painted, vec3(0.012, 0.016, 0.05), outline);

    // Canvas weave, and a gentle darkening into the corners once you walk.
    const weave = sin(pixel.x.mul(2.1))
        .mul(sin(pixel.y.mul(2.1)))
        .mul(0.012)
        .add(1.0);
    const corner = screenUV.sub(0.5).length();
    const vignette = smoothstep(1.05, 0.35, corner).mul(0.22).add(0.78);
    painted = painted.mul(weave).mul(mix(vignette, f32(1.0), easel));

    if (options.bloom) {
        const glow = bloom(color, 0.1, 0.45, 0.93);
        painted = painted.add(
            glow.rgb.mul(vec3(1.0, 0.86, 0.6)).mul(easel.oneMinus())
        );
    }
    pipeline.outputNode = vec4(painted, 1.0);

    return {
        render(still: number, atEasel = 0) {
            stillness.value += (still - stillness.value) * 0.08;
            easel.value = atEasel;
            near.value = camera.near;
            far.value = camera.far;
            pipeline.render();
        },
        dispose() {
            pipeline.dispose?.();
        },
    };
}
