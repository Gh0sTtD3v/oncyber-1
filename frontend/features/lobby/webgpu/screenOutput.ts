import * as THREE from "three/webgpu";
import { renderOutput } from "three/tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/**
 * Draw the lobby straight to the screen, each material turning its own
 * colour into the screen's as it writes it, instead of into a picture of
 * floating-point colours that a second pass turns into the screen's.
 *
 * Why: with the picture between, its four samples to a pixel are averaged
 * in linear light, before the colours are made the screen's. A light edge
 * against the lobby's black then comes out stepped (a quarter of a bright
 * pixel is already half as bright on screen), which the lobby hid by
 * drawing at twice the screen's size and more. Written as the screen's
 * colours, the samples are averaged as they are shown, as a lobby drawn by
 * WebGL always was, and edges are smooth at the screen's own size. It also
 * saves the picture between (eight bytes a sample) and the pass that
 * copies it to the screen.
 *
 * The lobby draws nothing into a picture of its own. Anything that does
 * is left in linear light here, as three expects; but a material drawn
 * both ways would be built only once (three keys what it builds by the
 * material, not by where it draws), so keep any such material apart from
 * those drawn to the screen.
 */
export function drawStraightToScreen(renderer: THREE.WebGPURenderer) {
    const colourSpace = renderer.outputColorSpace;
    const toneMapping = renderer.toneMapping;
    // The renderer draws to the screen directly when nothing is left for
    // a pass after it to do.
    renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    // (The engine's types do not list it yet.)
    const { contextNode } = renderer as unknown as {
        contextNode: { value: Record<string, unknown>; needsUpdate: boolean };
    };
    const data = contextNode.value;
    data.getOutput = (colour: Node, builder: { renderer: THREE.Renderer }) =>
        builder.renderer.getRenderTarget() === null
            ? renderOutput(colour, toneMapping, colourSpace)
            : colour;
    contextNode.needsUpdate = true;
}
