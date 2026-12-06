import * as THREE from "three/webgpu";
import { drawStraightToScreen } from "./screenOutput";

function fakeRenderer(target: unknown = null) {
    return {
        outputColorSpace: THREE.SRGBColorSpace,
        toneMapping: THREE.NoToneMapping,
        contextNode: { value: {} as Record<string, any>, needsUpdate: false },
        getRenderTarget: () => target,
    };
}

test("the renderer is left nothing to do after the scene, so it draws to the screen", () => {
    const renderer = fakeRenderer();
    drawStraightToScreen(renderer as unknown as THREE.WebGPURenderer);
    expect(renderer.outputColorSpace).toBe(
        THREE.ColorManagement.workingColorSpace
    );
    expect(renderer.toneMapping).toBe(THREE.NoToneMapping);
    expect(renderer.contextNode.needsUpdate).toBe(true);
});

test("materials turn colours into the screen's only when drawing to the screen", () => {
    const renderer = fakeRenderer();
    drawStraightToScreen(renderer as unknown as THREE.WebGPURenderer);
    const getOutput = renderer.contextNode.value.getOutput;
    const colour = { isNode: true };

    const toScreen = getOutput(colour, { renderer });
    expect(toScreen).not.toBe(colour);
    expect(toScreen.outputColorSpace).toBe(THREE.SRGBColorSpace);

    const toTarget = getOutput(colour, {
        renderer: fakeRenderer({ isRenderTarget: true }),
    });
    expect(toTarget).toBe(colour);
});
