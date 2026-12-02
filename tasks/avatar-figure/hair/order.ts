/**
 * Gives the hair files as they lie the order their vertices can go in
 * (see ./file.ts), so that hair worn small is drawn with part of its
 * triangles and keeps its shape. Every other number of a file stays as
 * it was: the same vertices, colours and triangles, in the same order.
 *
 * Bundled and run by ../hair.ts (`npm run hair -- --order`); not run
 * directly.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { MeshoptEncoder } from "meshoptimizer";
import { coarser } from "../../../frontend/features/procedural-avatar/figure/detail";
import { affordable } from "../../../frontend/features/procedural-avatar/figure/format";
import { levelTolerance } from "../../../frontend/features/procedural-avatar/figure/levels";
import { pack } from "../packGlb";
import { glb, orderOf, type Mesh } from "./file";

declare const process: { argv: string[]; env: Record<string, string> };

const OUT = path.join(process.env.HAIR_ROOT, "frontend/public/models/hair");
const only = process.argv[2];

/** A hair file's one mesh, every number as the file has it. */
async function read(file: string): Promise<Mesh> {
    const bytes = readFileSync(file);
    const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(
            bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength
            ),
            ""
        );
    let geometry: THREE.BufferGeometry | undefined;
    gltf.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh && !geometry) geometry = mesh.geometry;
    });
    if (!geometry) throw new Error(`No hair in ${file}`);
    const list = (name: string) => geometry.getAttribute(name).array;
    const colours = list("color") as Uint8Array;
    if (!(colours instanceof Uint8Array))
        throw new Error(`${file} keeps its shade as something else`);
    const width = geometry.getAttribute("color").itemSize;
    return {
        positions: Float32Array.from(list("position")),
        normals: Float32Array.from(list("normal")),
        // A grey, written back as the same byte.
        shade: Float32Array.from(
            { length: colours.length / width },
            (_, v) => colours[v * width] / 255
        ),
        indices: Uint32Array.from(geometry.index.array),
    };
}

await MeshoptEncoder.ready;
for (const name of readdirSync(OUT).filter((one) => one.endsWith(".glb"))) {
    const id = name.replace(/\.glb$/, "");
    if (only && id !== only) continue;
    const started = Date.now();
    const file = path.join(OUT, name);
    const mesh = await read(file);
    const before = readFileSync(file).length;
    const made = pack(glb(mesh, id), false, false);
    writeFileSync(file, made);
    const order = orderOf(mesh);
    const parent = order.filter((_, at) => at % 2 === 0);
    const left = (metres: number) =>
        coarser(
            mesh.indices,
            parent,
            (v) => order[v * 2 + 1] <= affordable(metres)
        ).length / 3;
    console.log(
        `${id}: ${mesh.indices.length / 3} triangles; a view needs ` +
            [1, 4, 7, 10, 13, 16]
                .map(
                    (level) =>
                        `${left(levelTolerance(level))} at ` +
                        `${(levelTolerance(level) * 1000).toFixed(2)} mm`
                )
                .join(", ") +
            `; ${before} bytes -> ${made.length} bytes, ` +
            `${((Date.now() - started) / 1000).toFixed(1)} s`
    );
}
