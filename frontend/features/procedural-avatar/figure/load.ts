import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { styleFigure, type StyleFigureOptions } from "./createFigure";
import type { FigureStyle } from "./style";

/** The figures there are, and where each is served from. */
export const FIGURE_URLS = {
    /**
     * The figure's file packed for the wire, at two thirds the size
     * (`tasks/avatar-figure`'s `pack` makes it from `figure_male.vrm`,
     * which the tools and the tests read).
     */
    male: "/models/figure_male.packed.vrm",
} as const;

/**
 * Load a figure and make it the character a style describes. Each call
 * loads its own copy, because styling changes the figure in place.
 */
export async function loadFigure(
    url: string,
    style: FigureStyle,
    options: StyleFigureOptions = {}
) {
    // (A figure packed for the wire is unpacked by the loader.)
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.register(
        (parser) => new VRMLoaderPlugin(parser, { autoUpdateHumanBones: true })
    );
    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm;
    // A figure is a VRM 0.x model, which faces the other way.
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.updateMatrixWorld(true);
    return { vrm, figure: styleFigure(vrm, style, options) };
}
