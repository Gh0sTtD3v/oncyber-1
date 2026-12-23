import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import draco3d from "draco3dgltf";

/**
 * The reader/writer for rooms and models.
 *
 * It registers every extension glTF-Transform knows, not only the Khronos
 * ones. A reader drops any extension it has not registered, and the room
 * files lean on one that is not Khronos: EXT_mesh_gpu_instancing, which
 * the optimizer's own instance() step writes. Read without it, every
 * instanced mesh (a room's repeated walls, columns, lights) collapses to a
 * single copy at its node's origin, inside the room. That is how the KTX2
 * room copies of 2026-12-03 came out with walls through their lounges.
 */
export async function modelIO() {
    await MeshoptDecoder.ready;
    await MeshoptEncoder.ready;
    return new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .registerDependencies({
            "draco3d.decoder": await draco3d.createDecoderModule(),
            "draco3d.encoder": await draco3d.createEncoderModule(),
            "meshopt.decoder": MeshoptDecoder,
            "meshopt.encoder": MeshoptEncoder,
        });
}

/** Extensions a .glb declares, read from its JSON chunk. */
export function glbExtensionsUsed(glb: Uint8Array): string[] {
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    const length = view.getUint32(12, true);
    const json = JSON.parse(
        new TextDecoder().decode(glb.subarray(20, 20 + length))
    );
    return json.extensionsUsed || [];
}

// Texture formats a copy replaces on purpose (KTX2 takes their place).
const REPLACED = new Set(["EXT_texture_webp", "EXT_texture_avif"]);

/**
 * Extensions the source had that the copy lost. A copy must keep them all
 * (apart from the texture formats it swaps), or it draws something else.
 */
export function droppedExtensions(source: string[], copy: Document) {
    const kept = new Set(
        copy
            .getRoot()
            .listExtensionsUsed()
            .map((extension) => extension.extensionName)
    );
    return source.filter((name) => !kept.has(name) && !REPLACED.has(name));
}
