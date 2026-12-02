/**
 * Builds a page of this folder's tools into one script a browser can
 * run, with the copy of three the app itself uses.
 */
import { createRequire } from "node:module";
import path from "node:path";

const HERE = path.dirname(new URL(import.meta.url).pathname);
/** The repository's root. */
export const ROOT = path.resolve(HERE, "../../..");

export async function bundlePage(
    entry: string,
    outfile: string,
    /**
     * A module to start the worker that makes characters with, in place
     * of the app's own, which only the app's build can follow: see
     * bench/makerWorker.ts. Left out, characters are made on the page.
     */
    makerWorker?: string
) {
    // Packages come from this folder; failing that, from wherever Node
    // is told to look (NODE_PATH), as on machines that keep a browser
    // ready.
    const need = createRequire(import.meta.url);
    const { build } = need("esbuild") as typeof import("esbuild");
    const three = path.join(ROOT, "node_modules/three");
    await build({
        entryPoints: [entry],
        bundle: true,
        format: "iife",
        outfile,
        target: "es2022",
        logLevel: "error",
        nodePaths: [
            path.join(ROOT, "node_modules"),
            path.join(ROOT, "frontend/node_modules"),
        ],
        // One copy of three, the build the app uses.
        alias: {
            "three/webgpu": path.join(three, "build/three.webgpu.js"),
            "three/tsl": path.join(three, "build/three.tsl.js"),
            "three/examples/jsm/loaders/GLTFLoader.js": path.join(
                three,
                "examples/jsm/loaders/GLTFLoader.js"
            ),
            // Hair files are packed with meshopt: the reader's own unpacker.
            "three/examples/jsm/libs/meshopt_decoder.module.js": path.join(
                three,
                "examples/jsm/libs/meshopt_decoder.module.js"
            ),
            three: path.join(three, "build/three.webgpu.js"),
        },
        plugins: makerWorker
            ? [
                  {
                      name: "figure-maker-worker",
                      setup(build) {
                          build.onResolve(
                              { filter: /figureMakerWorkerFactory$/ },
                              () => ({ path: makerWorker })
                          );
                      },
                  },
              ]
            : [],
    });
    return outfile;
}
