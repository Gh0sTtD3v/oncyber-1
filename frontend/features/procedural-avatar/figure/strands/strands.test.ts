/** @jest-environment node */
import { TriangleTree } from "../bake";
import { HAIRLINE, hairlineAt, scalpOf, turnOf, type Scalp } from "../hair";
import { fitEllipsoid, fitGroom, inMetres, toCanonical } from "./fit";
import {
    lengthsOf,
    occlusion,
    readUscData,
    readYukselHair,
    toGroom,
    writeUscData,
    type Groom,
    type V3,
} from "./groom";
import { growGroom } from "./grow";

/**
 * A head to grow hair on: an ellipsoid (radii across, up, front to back),
 * its middle 10 cm above its joint, facing -z with its left at +x as a
 * figure does.
 */
function head(radii: V3 = [0.085, 0.095, 0.1]): Scalp {
    const positions: number[] = [];
    const indices: number[] = [];
    const [rows, round] = [32, 64];
    const centre: V3 = [0, 1.6, 0];
    for (let row = 0; row <= rows; row++)
        for (let k = 0; k < round; k++) {
            const up = (row / rows) * Math.PI - Math.PI / 2;
            const about = (k / round) * Math.PI * 2;
            positions.push(
                centre[0] + Math.sin(about) * Math.cos(up) * radii[0],
                centre[1] + Math.sin(up) * radii[1],
                centre[2] + Math.cos(about) * Math.cos(up) * radii[2]
            );
        }
    for (let row = 0; row < rows; row++)
        for (let k = 0; k < round; k++) {
            const a = row * round + k;
            const b = row * round + ((k + 1) % round);
            indices.push(a, b, b + round, a, b + round, a + round);
        }
    const tree = new TriangleTree(
        Float32Array.from(positions),
        Uint32Array.from(indices)
    );
    const joint: V3 = [0, centre[1] - 0.105, 0];
    const eyes: V3 = [0, joint[1] + 0.0626, -0.0313];
    return scalpOf(tree, joint, eyes, 1, -1);
}

/** How far a place is off the skin (in metres, negative inside). */
function offSkin(scalp: Scalp, p: V3) {
    const d = scalp.out([
        p[0] - scalp.centre[0],
        p[1] - scalp.centre[1],
        p[2] - scalp.centre[2],
    ]);
    const far = Math.hypot(d[0], d[1], d[2]);
    return far - scalp.skin(d.map((v) => v / far) as V3);
}

const place = (g: Groom, s: number, k: number): V3 => {
    const i = (s * g.points + k) * 3;
    return [g.position[i], g.position[i + 1], g.position[i + 2]];
};

describe("strand files", () => {
    const strands = [
        Float32Array.from([0, 0, 0, 0, 1, 0, 0, 3, 0]),
        Float32Array.from([1, 0, 0, 1, 0, 2]),
    ];

    it("reads back a .data file it writes", () => {
        const groom = toGroom(strands, 5);
        const back = readUscData(writeUscData(groom));
        expect(back).toHaveLength(2);
        expect(Array.from(back[0])).toEqual(
            Array.from(groom.position.subarray(0, 15))
        );
    });

    it("reads a .hair file", () => {
        const points = Float32Array.from([...strands[0], ...strands[1]]);
        const buffer = new ArrayBuffer(128 + 4 + points.byteLength);
        const view = new DataView(buffer);
        "HAIR".split("").forEach((c, i) => view.setUint8(i, c.charCodeAt(0)));
        view.setUint32(4, 2, true);
        view.setUint32(8, 5, true);
        view.setUint32(12, 3, true);
        view.setUint16(128, 2, true);
        view.setUint16(130, 1, true);
        new Float32Array(buffer, 132).set(points);
        const read = readYukselHair(buffer);
        expect(read.map((s) => s.length / 3)).toEqual([3, 2]);
        expect(Array.from(read[1])).toEqual([1, 0, 0, 1, 0, 2]);
    });

    it("gives every strand as many places, evenly along it", () => {
        const groom = toGroom(strands, 4);
        expect(groom.count).toBe(2);
        const lengths = Array.from(lengthsOf(groom)).sort();
        expect(lengths[0]).toBeCloseTo(2);
        expect(lengths[1]).toBeCloseTo(3);
        // The three-long strand at a place every unit.
        const s = groom.position[1] === 0 && groom.position[4] === 1 ? 0 : 1;
        expect([1, 2, 3].map((k) => place(groom, s, k)[1])).toEqual([1, 2, 3]);
    });

    it("tells millimetres from metres", () => {
        const mm = toGroom([Float32Array.from([0, 0, 0, 0, 120, 0])], 2);
        expect(inMetres(mm).position[4]).toBeCloseTo(0.12);
        expect(inMetres(inMetres(mm)).position[4]).toBeCloseTo(0.12);
    });
});

describe("fitting", () => {
    it("finds an ellipsoid from places on its top half", () => {
        const points: V3[] = [];
        for (let i = 0; i < 400; i++) {
            const up = (i / 400) * 1.3 + 0.1;
            const about = i * 2.4;
            points.push([
                5 + Math.sin(about) * Math.cos(up) * 70,
                -20 + Math.sin(up) * 90,
                3 + Math.cos(about) * Math.cos(up) * 100,
            ]);
        }
        const found = fitEllipsoid(points);
        expect(found.centre[0]).toBeCloseTo(5, 3);
        expect(found.centre[1]).toBeCloseTo(-20, 3);
        expect(found.radii[0]).toBeCloseTo(70, 3);
        expect(found.radii[1]).toBeCloseTo(90, 3);
        expect(found.radii[2]).toBeCloseTo(100, 3);
    });

    it("sets a groom from another head on this one, roots on its skin", () => {
        const scalp = head();
        const grown = growGroom(scalp, { strands: 600, clumps: 40 });
        // As a reconstruction would give it: millimetres, its own middle,
        // a narrower, longer head.
        const canonical = toCanonical(grown, scalp);
        const other: Groom = {
            ...canonical,
            position: canonical.position.map(
                (v, i) => v * [0.8, 0.92, 1.1][i % 3] + [0, -28, 12][i % 3]
            ),
        };
        const { groom } = fitGroom(inMetres(other), scalp);
        expect(groom.count).toBe(600);
        let worst = 0;
        let inside = 0;
        for (let s = 0; s < groom.count; s++) {
            worst = Math.max(
                worst,
                Math.abs(offSkin(scalp, place(groom, s, 0)))
            );
            for (let k = 1; k < groom.points; k++)
                if (offSkin(scalp, place(groom, s, k)) < 0) inside++;
        }
        // On the smoothed skin, within a millimetre or two.
        expect(worst).toBeLessThan(0.003);
        expect(inside).toBe(0);
    });

    it("puts a groom of this head back where it was", () => {
        const scalp = head();
        const grown = growGroom(scalp, { strands: 300, clumps: 30 });
        const { groom } = fitGroom(inMetres(toCanonical(grown, scalp)), scalp);
        let worst = 0;
        for (let i = 0; i < groom.position.length; i++)
            worst = Math.max(
                worst,
                Math.abs(groom.position[i] - grown.position[i])
            );
        // Within a millimetre: what keeps strands off the skin moves some.
        expect(worst).toBeLessThan(0.001);
    });
});

describe("growing", () => {
    const scalp = head();
    const groom = growGroom(scalp, { strands: 1500, clumps: 80 });

    it("grows as many strands as asked, the same each time", () => {
        expect(groom.count).toBe(1500);
        expect(groom.position.length).toBe(1500 * groom.points * 3);
        const again = growGroom(scalp, { strands: 1500, clumps: 80 });
        expect(again.position).toEqual(groom.position);
    });

    it("roots every strand on the skin above the hairline", () => {
        for (let s = 0; s < groom.count; s++) {
            const root = place(groom, s, 0);
            expect(Math.abs(offSkin(scalp, root))).toBeLessThan(0.002);
            const d = scalp.out([
                root[0] - scalp.centre[0],
                root[1] - scalp.centre[1],
                root[2] - scalp.centre[2],
            ]);
            const [round, up] = turnOf(d);
            expect(up).toBeGreaterThan(hairlineAt(HAIRLINE, round) - 0.5);
        }
    });

    it("keeps every strand out of the head", () => {
        for (let s = 0; s < groom.count; s++)
            for (let k = 1; k < groom.points; k++)
                expect(offSkin(scalp, place(groom, s, k))).toBeGreaterThan(0);
    });

    it("gives places deep in the hair less light than its outside", () => {
        const light = occlusion(groom, scalp.centre, scalp.size * 0.07);
        // Roots lie under everything else; tips mostly on the outside.
        let roots = 0;
        let tips = 0;
        for (let s = 0; s < groom.count; s++) {
            roots += light[s * groom.points + 1];
            tips += light[s * groom.points + groom.points - 1];
        }
        expect(roots / groom.count).toBeLessThan(tips / groom.count);
        expect(Math.max(...light)).toBeLessThanOrEqual(1);
    });
});
