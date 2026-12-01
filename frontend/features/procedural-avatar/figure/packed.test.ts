/** @jest-environment node */
import { createHash } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type * as THREE from "three/webgpu";
import { characterOf } from "./cast";
import { HAIR_FILES } from "./hairFiles";
import { styleFile } from "./make";
import { STAGEHAND_STYLE } from "./style";

/**
 * The figure packed for the wire (`figure_male.packed.vrm`, made by
 * `tasks/avatar-figure`'s `pack`) against the figure's own file.
 */
const MODELS = path.join(__dirname, "../../../public/models");
const read = (name: string) => readFileSync(path.join(MODELS, name));
const bytesOf = (file: Buffer) =>
    file.buffer.slice(
        file.byteOffset,
        file.byteOffset + file.byteLength
    ) as ArrayBuffer;
const jsonOf = (file: Buffer) =>
    JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString("utf8"));

describe("the figure packed for the wire", () => {
    const whole = read("figure_male.vrm");
    const packed = read("figure_male.packed.vrm");

    it("was packed from the figure's file as it stands", () => {
        // If this fails the figure was rebuilt and not packed again:
        // `npm run pack` in tasks/avatar-figure.
        expect(jsonOf(packed).asset.extras.packedFrom).toBe(
            createHash("sha256").update(new Uint8Array(whole)).digest("hex")
        );
    });

    it("is two thirds the size, and keeps every expression", () => {
        expect(packed.length).toBeLessThan(whole.length * 0.67);
        const [own, json] = [jsonOf(whole), jsonOf(packed)];
        expect(json.extensionsRequired).toContain("EXT_meshopt_compression");
        const targets = (file: typeof json) =>
            file.meshes.map((mesh: { primitives: { targets?: unknown[] }[] }) =>
                mesh.primitives.map(
                    (primitive) => primitive.targets?.length ?? 0
                )
            );
        expect(targets(json)).toEqual(targets(own));
        expect(json.extensions.VRM.blendShapeMaster).toEqual(
            own.extensions.VRM.blendShapeMaster
        );
        expect(json.nodes).toEqual(own.nodes);
        // What the expressions move is kept in two lists, not two each.
        expect(json.bufferViews.length).toBeLessThan(30);
        // The app's copy is the exact one.
        expect(json.asset.extras.rounded).toBeUndefined();
        // Every place keeps its bounds, which a loader looks for.
        for (const mesh of json.meshes)
            for (const primitive of mesh.primitives)
                for (const index of [
                    primitive.attributes.POSITION,
                    ...(primitive.targets ?? []).map(
                        (target: { POSITION: number }) => target.POSITION
                    ),
                ])
                    expect(json.accessors[index].min).toHaveLength(3);
    });

    it("makes the character the figure's own file makes, to the bit", async () => {
        const [own, basic] = await Promise.all(
            [whole, packed].map(async (file) =>
                characterOf(
                    (
                        await styleFile(bytesOf(file), STAGEHAND_STYLE)
                    ).figure
                )
            )
        );
        // Named by its numbers: the same name is the same character.
        expect(basic.key).toBe(own.key);
        expect(basic.hair.key).toBe(own.hair.key);
        const same = (a: ArrayLike<number>, b: ArrayLike<number>) => {
            if (a.length !== b.length) return false;
            for (let at = 0; at < a.length; at++)
                if (a[at] !== b[at]) return false;
            return true;
        };
        for (const key of ["body", "face", "ink", "frames", "joints"] as const)
            expect(same(own[key], basic[key])).toBe(true);
        const [hair, packedHair] = [own.hair.level(0), basic.hair.level(0)];
        for (const key of ["position", "normal", "strand", "index"] as const)
            expect(same(hair[key], packedHair[key])).toBe(true);
    });

    it("keeps every vertex and triangle its number, and what each size leaves out", async () => {
        const [own, basic] = await Promise.all(
            [whole, packed].map(
                async (file) =>
                    (
                        await styleFile(bytesOf(file), STAGEHAND_STYLE)
                    ).figure
            )
        );
        for (const key of ["body", "face", "ink"] as const) {
            for (const level of [0, 6, 12])
                expect(
                    Array.from(basic.levels.index(key, level).array)
                ).toEqual(Array.from(own.levels.index(key, level).array));
            expect(Array.from(basic.levels.gone(key))).toEqual(
                Array.from(own.levels.gone(key))
            );
            for (const name of ["skinIndex", "skinWeight"]) {
                const [a, b] = [own, basic].map(
                    (figure) => figure.meshes[key].geometry.attributes[name]
                );
                expect(Array.from(b.array)).toEqual(Array.from(a.array));
            }
        }
    });
});

/**
 * The hair files, packed where they lie (`npm run pack -- --hair`, and
 * `npm run hair` writes them so). What each unpacks to is pinned: the
 * name of its numbers as they were before it was packed. A cut that is
 * made again is other hair, and its name here is to be changed with it.
 */
const HAIR_AS_IT_WAS: Record<string, string> = {
    sakurada:
        "95057f34c5f07aa59d7b6d5dedb1e0f086ca355a0f0b7d0a51e68e7d95094a46",
    bob: "cd633184187ba1b5e450b6ae819e5ee6bbac867dfdd4d379b62f9552215dd3a3",
    short: "428b925aa1bfc6f3ed75b7fa2a0cad91a6ca3be7d1e17f50742f449f8f1ad17f",
};

describe("the hair files packed for the wire", () => {
    it.each(Object.keys(HAIR_FILES))(
        "%s is packed, and unpacks to the hair it was",
        async (id) => {
            const file = read(`hair/${id}.glb`);
            expect(jsonOf(file).extensionsRequired).toContain(
                "EXT_meshopt_compression"
            );
            const gltf = await new GLTFLoader()
                .setMeshoptDecoder(MeshoptDecoder)
                .parseAsync(bytesOf(file), "");
            let geometry: THREE.BufferGeometry | undefined;
            gltf.scene.traverse((object) => {
                const mesh = object as THREE.Mesh;
                if (mesh.isMesh && !geometry) geometry = mesh.geometry;
            });
            const named = createHash("sha256");
            for (const list of [
                geometry.getAttribute("position"),
                geometry.getAttribute("normal"),
                geometry.getAttribute("color"),
                geometry.index,
            ]) {
                const { array } = list as THREE.BufferAttribute;
                named.update(
                    new Uint8Array(
                        array.buffer,
                        array.byteOffset,
                        array.byteLength
                    )
                );
            }
            expect(named.digest("hex")).toBe(HAIR_AS_IT_WAS[id]);
        }
    );
});
