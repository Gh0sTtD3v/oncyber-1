/** @jest-environment node */
import * as THREE from "three/webgpu";
import { paintOf, pictureReader } from "./clothPaint";

/** Light as a picture keeps it, 0 to 255: what paint is stored as. */
const stored = (light: number) =>
    Math.round(
        255 *
            (light <= 0.0031308
                ? light * 12.92
                : 1.055 * Math.pow(light, 1 / 2.4) - 0.055)
    );

/** Cloth of a few vertices: where each is, its colour and its kind. */
function cloth(
    vertices: { at: number[]; colour: number[]; kind?: number; uv?: number[] }[]
) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
            vertices.flatMap((v) => v.at),
            3
        )
    );
    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(
            vertices.flatMap((v) => [...v.colour, v.kind ?? 1]),
            4
        )
    );
    if (vertices[0].uv)
        geometry.setAttribute(
            "uv",
            new THREE.Float32BufferAttribute(
                vertices.flatMap((v) => v.uv),
                2
            )
        );
    return geometry;
}

/** A body: a strip of four triangles up an arm, six vertices. */
const body = {
    positions: [
        0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0.1, 0.1, 0, 0, 0.2, 0, 0.1, 0.2, 0,
    ],
    index: [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5],
};

describe("an outfit as paint on the body", () => {
    it("covers the corners of the triangles it hides, each in the colour of the cloth nearest it", () => {
        const paint = paintOf(
            {
                // A red cuff low down and a blue sleeve above it, a
                // little off the skin.
                geometry: cloth([
                    { at: [0.05, 0.0, 0.02], colour: [1, 0, 0] },
                    { at: [0.05, 0.12, 0.02], colour: [0, 0, 0.5] },
                ]),
                // The first two triangles: the lower four vertices.
                hides: [0, 2],
            },
            body
        );
        expect(paint).toHaveLength(6 * 4);
        const at = (v: number) => Array.from(paint.subarray(v * 4, v * 4 + 4));
        expect(at(0)).toEqual([255, 0, 0, 255]);
        expect(at(1)).toEqual([255, 0, 0, 255]);
        // Nearer the sleeve: its blue, as a picture keeps half light.
        expect(at(2)).toEqual([0, 0, stored(0.5), 255]);
        expect(at(3)).toEqual([0, 0, stored(0.5), 255]);
        // What it does not cover is skin: no paint at all.
        expect(at(4)).toEqual([0, 0, 0, 0]);
        expect(at(5)).toEqual([0, 0, 0, 0]);
    });

    it("takes the mean of the cloth nearest a vertex and of what lies about as near, however far off", () => {
        let seed = 5;
        const random = () =>
            ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
        const vertices = Array.from({ length: 300 }, (_, i) => ({
            at: [random() * 0.6 - 0.3, random() * 1.8, random() * 0.4 - 0.2],
            colour: [(i % 16) / 16, Math.floor(i / 16) / 32, 0.25],
        }));
        const points = Array.from({ length: 60 }, () => [
            random() * 1.2 - 0.6,
            random() * 2.4 - 0.3,
            random() * 1.0 - 0.5,
        ]);
        const paint = paintOf(
            { geometry: cloth(vertices), hides: [0, 20] },
            {
                positions: points.flat(),
                index: Array.from({ length: 60 }, (_, i) => i),
            }
        );
        // Positions as the mesh keeps them: single precision.
        const far = (at: number[], point: number[]) =>
            Math.hypot(
                Math.fround(at[0]) - point[0],
                Math.fround(at[1]) - point[1],
                Math.fround(at[2]) - point[2]
            );
        points.forEach((point, v) => {
            const least = Math.min(...vertices.map(({ at }) => far(at, point)));
            // Within an inch of the nearest.
            const near = vertices.filter(
                ({ at }) => far(at, point) <= least + 0.025
            );
            expect(near.length).toBeGreaterThan(0);
            const mean = (k: number) =>
                near.reduce(
                    (sum, { colour }) => sum + Math.fround(colour[k]),
                    0
                ) / near.length;
            expect([paint[v * 4], paint[v * 4 + 1], paint[v * 4 + 3]]).toEqual([
                stored(mean(0)),
                stored(mean(1)),
                255,
            ]);
        });
    });

    it("gives striped cloth the mean of stripe and gap, and painted cloth its picture's colour", () => {
        const striped = paintOf(
            {
                geometry: cloth([
                    // Striped cloth says so by its kind.
                    { at: [0, 0, 0.01], colour: [0, 0, 0], kind: 0.5 },
                ]),
                hides: [0, 1],
                stripes: { colour: "#ffffff", period: 0.02, width: 0.25 },
            },
            body
        );
        // A quarter of it white.
        expect(Array.from(striped.subarray(0, 4))).toEqual([
            stored(0.25),
            stored(0.25),
            stored(0.25),
            255,
        ]);
        const pictured = paintOf(
            {
                geometry: cloth([
                    { at: [0, 0, 0.01], colour: [0.5, 1, 1], uv: [0.2, 0.7] },
                ]),
                hides: [0, 1],
                picture: (u, v) => [u, v, 0.1],
            },
            body
        );
        expect(Array.from(pictured.subarray(0, 4))).toEqual([
            stored(0.1),
            stored(0.7),
            stored(0.1),
            255,
        ]);
    });

    it("takes a bone mostly covered to be covered, as cloth keeps from view skin it does not hide", () => {
        const geometry = cloth([{ at: [0.05, 0.1, 0.02], colour: [0, 1, 0] }]);
        // The first triangle hidden: three of the lower bone's four
        // vertices, none of the upper bone's two.
        const painted = (carriers?: number[]) =>
            paintOf({ geometry, hides: [0, 1] }, { ...body, carriers });
        const coveredOf = (paint: Uint8Array) =>
            Array.from({ length: 6 }, (_, v) => paint[v * 4 + 3] / 255);
        expect(coveredOf(painted())).toEqual([1, 1, 1, 0, 0, 0]);
        expect(coveredOf(painted([7, 7, 7, 7, 9, 9]))).toEqual([
            1, 1, 1, 1, 0, 0,
        ]);
        // What it comes to cover takes its colour like the rest.
        expect(
            Array.from(painted([7, 7, 7, 7, 9, 9]).subarray(12, 16))
        ).toEqual([0, 255, 0, 255]);
        // Half is not most.
        expect(coveredOf(painted([7, 7, 7, 7, 7, 7]))).toEqual([
            1, 1, 1, 0, 0, 0,
        ]);
    });

    it("is no paint at all for cloth with no vertices, and reads no picture where a page cannot", () => {
        const none = paintOf(
            { geometry: new THREE.BufferGeometry(), hides: [0, 4] },
            body
        );
        expect(Array.from(none)).toEqual(new Array(24).fill(0));
        expect(pictureReader(undefined)).toBeUndefined();
        expect(
            pictureReader(
                new THREE.Texture({
                    width: 4,
                    height: 4,
                } as unknown as HTMLImageElement)
            )
        ).toBeUndefined();
    });
});
