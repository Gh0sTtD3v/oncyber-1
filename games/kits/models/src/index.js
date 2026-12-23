// Load a game's own models (.glb, .gltf) in three.js.
//
// `oncyber build` (and so `check` and `publish`) can optimize eligible
// textures with KTX2 and meshes with meshopt. Loading those needs three's
// KTX2 and meshopt decoders. This kit
// sets both up, with a KTX2 transcoder bundled into the game's own build
// (a game's frame may load no script from anywhere else, and may not build
// code at runtime, which three's own transcoder does). A model that was
// not rewritten loads the same way.
//
//   import { createModelLoader } from "@oncyber/kit-models";
//
//   const models = createModelLoader(renderer);        // once, in prepare()
//   const bytes = await services.asset("models/fountain.glb", signal);
//   const gltf = await models.parse(bytes);            // a three.js GLTF
//   scene.add(gltf.scene);
//   models.dispose();                                  // in dispose()
//
// The avatar kit takes the same KTX2 loader: `loadVRM(bytes, { ktx2:
// models.ktx2 })`.
import {
    LoadingManager,
    TextureLoader,
    SRGBColorSpace,
    LinearSRGBColorSpace,
    NoColorSpace,
    RGBA_ASTC_4x4_Format,
    RGBA_BPTC_Format,
} from "three";
import { createTexturePolicy } from "./loose.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
// Not three's copy: that one builds code at runtime, which a game's frame
// refuses. This one is built without (transcoder/README.md).
import basisScript from "../transcoder/basis_transcoder.js?url";
import basisWasm from "../transcoder/basis_transcoder.wasm?url";

/** The two files KTX2Loader asks for by name, at the addresses the build gave them. */
export const TRANSCODER_FILES = {
    "basis_transcoder.js": basisScript,
    "basis_transcoder.wasm": basisWasm,
};

/** The file name at the end of a URL KTX2Loader builds from its path. */
const fileName = (url) => String(url).split("/").pop().split("?")[0];

/**
 * A KTX2 loader whose transcoder comes from the game's own build.
 *
 * @param {import("three").WebGLRenderer | object} renderer any three.js
 *   renderer (WebGL or WebGPU): it says which compressed formats the
 *   graphics card takes.
 * @param {{ workers?: number }} [options]
 */
export function createKTX2Loader(renderer, { workers = 1 } = {}) {
    const manager = new LoadingManager();
    manager.setURLModifier((url) => TRANSCODER_FILES[fileName(url)] ?? url);
    const loader = new KTX2Loader(manager)
        .setTranscoderPath("./")
        .setWorkerLimit(workers);
    if (renderer) loader.detectSupport(renderer);
    return loader;
}

/**
 * A loader for the game's models.
 *
 * @param {object} renderer the game's three.js renderer
 * @param {{ workers?: number }} [options] KTX2 transcoder workers (1)
 */
export function createModelLoader(renderer, options = {}) {
    const ktx2 = createKTX2Loader(renderer, options);
    const lifetime = new AbortController();
    const { loadTexture, basisuFallback } = createTexturePolicy({
        renderer,
        ktx2,
        images: new TextureLoader(),
        signal: lifetime.signal,
        constants: {
            SRGBColorSpace,
            LinearSRGBColorSpace,
            NoColorSpace,
            RGBA_ASTC_4x4_Format,
            RGBA_BPTC_Format,
        },
    });
    const gltf = new GLTFLoader()
        .setKTX2Loader(ktx2)
        .setMeshoptDecoder(MeshoptDecoder)
        .register(basisuFallback);
    return {
        /** The KTX2 loader, for the avatar kit's `loadVRM` or a .ktx2 file. */
        ktx2,
        /** The GLTFLoader itself, for plugins of your own. */
        gltf,
        /**
         * Load an explicit build texture descriptor. The optional KTX2
         * variant is vertically flipped offline for TextureLoader parity.
         * The caller owns and disposes the returned texture.
         * @param {{src: string, ktx2?: string, usage: "color" | "art" | "normal" | "data", width?: number, height?: number}} descriptor
         * @returns {Promise<import("three").Texture>}
         */
        loadTexture,
        /**
         * A model from its bytes (`services.asset(path)`).
         * @param {ArrayBuffer} bytes
         * @returns {Promise<import("three/addons/loaders/GLTFLoader.js").GLTF>}
         */
        parse: (bytes) => gltf.parseAsync(bytes, ""),
        /** Stops the transcoder's workers. */
        dispose: () => {
            lifetime.abort();
            ktx2.dispose();
        },
    };
}
