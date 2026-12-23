import test from "node:test";
import assert from "node:assert/strict";
import { Document, NodeIO } from "@gltf-transform/core";
import {
    EXTMeshGPUInstancing,
    KHRONOS_EXTENSIONS,
} from "@gltf-transform/extensions";
import { droppedExtensions, glbExtensionsUsed, modelIO } from "./modelIO";

// A room-like file: one wall mesh drawn three times through instancing.
async function instancedRoom() {
    const doc = new Document();
    doc.createBuffer();
    const instancing = doc.createExtension(EXTMeshGPUInstancing);
    const position = doc
        .createAccessor()
        .setType("VEC3")
        .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]));
    const wall = doc
        .createMesh()
        .addPrimitive(doc.createPrimitive().setAttribute("POSITION", position));
    const places = doc
        .createAccessor()
        .setType("VEC3")
        .setArray(new Float32Array([0, 0, 0, 10, 0, 0, 20, 0, 0]));
    const node = doc
        .createNode()
        .setMesh(wall)
        .setExtension(
            "EXT_mesh_gpu_instancing",
            instancing.createInstancedMesh().setAttribute("TRANSLATION", places)
        );
    doc.createScene().addChild(node);
    return new NodeIO()
        .registerExtensions([EXTMeshGPUInstancing])
        .writeBinary(doc);
}

test("a copy keeps a room's instanced meshes", async () => {
    const glb = await instancedRoom();
    const io = await modelIO();
    const copy = await io.readBinary(
        await io.writeBinary(await io.readBinary(glb))
    );
    assert.deepEqual(droppedExtensions(glbExtensionsUsed(glb), copy), []);
    const node = copy.getRoot().listNodes()[0];
    assert.ok(node.getExtension("EXT_mesh_gpu_instancing"));
});

test("the guard names an extension a reader dropped", async () => {
    const glb = await instancedRoom();
    // How the 2026-12-03 copies were read: Khronos extensions only.
    const lossy = await new NodeIO()
        .registerExtensions(KHRONOS_EXTENSIONS)
        .readBinary(glb);
    assert.deepEqual(droppedExtensions(glbExtensionsUsed(glb), lossy), [
        "EXT_mesh_gpu_instancing",
    ]);
});
