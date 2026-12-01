/** @jest-environment node */
import { createHash } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import { characterOf } from "./cast";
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
