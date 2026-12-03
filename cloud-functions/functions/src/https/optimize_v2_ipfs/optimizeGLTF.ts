import { Document, NodeIO, VertexLayout } from "@gltf-transform/core";

import { toktx } from "./toktx";

import { KHRONOS_EXTENSIONS, EXTTextureWebP } from "@gltf-transform/extensions";

import { MeshoptSimplifier } from "meshoptimizer";

import sharp from "sharp";

import {
    prune,
    dedup,
    resample,
    simplify,
    metalRough,
    draco,
    weld,
    // textureCompress,
    instance,
    dequantize,
    join,
    palette,
    clearNodeTransform,
    transformMesh,
} from "@gltf-transform/functions";

import textureCompress from "./scripts/texturecompress.js";

import { textureResize } from "../vrmopti_ipfs/texturecompressetc/textureresize.js";

import draco3d from "draco3dgltf";

export async function optimizeGLTF(
    data: ArrayBuffer,
    ids: {
        high: string;
        low: string;
        lowCompressed: string;
        highCompressed: string;
    }
) {
    // Load file and print contents

    const io = new NodeIO()
        .registerExtensions(KHRONOS_EXTENSIONS)
        .registerExtensions([EXTTextureWebP]);

    io.registerDependencies({
        "draco3d.decoder": await draco3d.createDecoderModule(), // Optional.
        "draco3d.encoder": await draco3d.createEncoderModule(), // Optional.
    });

    const uint8 = new Uint8Array(data);

    // const highDocument = await io.readBinary(uint8);

    const originalDocument = await io.readBinary(uint8);

    await originalDocument.transform(
        metalRough(),

        palette({ min: 5 }),

        dequantize(),

        join(),

        instance(),

        prune(),

        dedup(),

        weld({ tolerance: 0.0001 }),

        simplify({
            simplifier: MeshoptSimplifier,
            ratio: 0.0,
            error: 0.001,
            lockBorder: true,
        }),

        draco()
    );

    const highDocument = originalDocument.clone();

    // high buffer

    await highDocument.transform(
        textureCompress({
            // targetFormat: 'webp',
            encoder: sharp,
            quality: 90,
            resize: [2048, 2048],
            slots: /^(?!normalTexture).*$/,
        })
    );

    const highBuffer = await io.writeBinary(highDocument);

    const resultHigh = {
        buffer: highBuffer,
        name: ids.high,
    };

    // =====================

    // low buffer

    const lowDocument = highDocument.clone();

    await lowDocument.transform(
        textureCompress({
            encoder: sharp,
            quality: 80,
            resize: [1024, 1024],
            slots: /^(?!normalTexture).*$/,
        })
    );

    const lowBuffer = await io.writeBinary(lowDocument);

    const resultlow = {
        buffer: lowBuffer,
        name: ids.low,
    };

    // =========

    // low compressed

    const lowCompressedDocument = lowDocument.clone();

    await lowCompressedDocument.transform(
        textureResize({ size: [1024, 1024], square: true } as any),

        toktx({
            mode: "etc1s",
            powerOfTwo: true,
        })
    );

    const lowCompressedBuffer = await io.writeBinary(lowCompressedDocument);

    const resultlowCompressed = {
        buffer: lowCompressedBuffer,
        name: ids.lowCompressed,
    };

    // high compressed: the high (2048) textures as KTX2, what a desktop
    // loads when it can read KTX2.

    const highCompressedDocument = highDocument.clone();

    await highCompressedDocument.transform(...ktx2Steps(2048));

    // basisu failing leaves a texture as it was; such a copy is no smaller.
    const resultHighCompressed = onlyKtx2(highCompressedDocument)
        ? {
              buffer: await io.writeBinary(highCompressedDocument),
              name: ids.highCompressed,
          }
        : null;

    return {
        high: resultHigh,
        low: resultlow,
        lowCompressed: resultlowCompressed,
        highCompressed: resultHighCompressed,
    };
}

/**
 * KTX2 encoding at `size`: colour textures in ETC1S (small), normal maps in
 * UASTC (ETC1S smears them), both power-of-two as WebGL needs for mipmaps.
 */
export function ktx2Steps(size: number) {
    return [
        textureResize({ size: [size, size] } as any),
        toktx({
            mode: "etc1s",
            quality: 255,
            powerOfTwo: true,
            slots: "!normalTexture",
        }),
        toktx({
            mode: "uastc",
            level: 2,
            rdo: 4,
            zstd: 18,
            powerOfTwo: true,
            slots: "normalTexture",
        }),
    ];
}

/** True when every texture in the document is KTX2. */
export function onlyKtx2(document: Document) {
    return document
        .getRoot()
        .listTextures()
        .every((texture) => texture.getMimeType() === "image/ktx2");
}
