// The web renderer belongs here so another host can replace it without
// changing the game rules. The host supplies the surface and its size.
import { WebGPURenderer } from "three/webgpu";

export function createRenderer(graphics) {
    // Three tries WebGPU first and falls back to WebGL 2 if init fails.
    return new WebGPURenderer({
        canvas: graphics.canvas,
        antialias: graphics.pixelRatio >= 1,
        powerPreference: "high-performance",
    });
}
