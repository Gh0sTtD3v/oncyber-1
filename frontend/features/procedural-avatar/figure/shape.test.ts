import {
    RIM_POINTS,
    eyeWarp,
    faceWarp,
    layBrow,
    levelsWarp,
    measureBrow,
    measureNose,
    chinFeatures,
    measureProfile,
    monotone,
    mouthBendWarp,
    noseLine,
    openingFrame,
    outlineWarp,
    profileOf,
    profileWarp,
    raiseNose,
    renewNormals,
    resample,
    ridged,
    roundEar,
    roundOff,
    shutLips,
    silhouette,
    smoothCurve,
    surfacePatch,
    warpGeometry,
    wearMorphs,
    type FaceMarks,
    type V2,
    type V3,
} from "./shape";
import type { FaceNose } from "./style";

/** A rim like an eye's: an ellipse in a plane turned about the upright. */
function eyeRim(turnDegrees: number, count = 16) {
    const turn = (turnDegrees * Math.PI) / 180;
    const position: number[] = [];
    const normal: number[] = [];
    for (let i = 0; i < count; i++) {
        // From the inner corner over the top to the outer, then back below.
        const angle = Math.PI - (i / count) * Math.PI * 2;
        const u = Math.cos(angle) * 0.02;
        const v = Math.sin(angle) * 0.01;
        // The figure faces -z; its left eye is at +x here.
        position.push(
            0.045 + u * Math.cos(turn),
            1.6 + v,
            -0.09 + u * Math.sin(turn)
        );
        normal.push(Math.sin(turn), 0, -Math.cos(turn));
    }
    return {
        position,
        normal,
        rim: {
            loop: position.map((_, i) => i).slice(0, count),
            turn: count / 2,
        },
    };
}

describe("an opening's own frame", () => {
    const { position, normal, rim } = eyeRim(20);
    const frame = openingFrame(position, normal, rim, -1);

    it("faces out of the face, runs corner to corner and has up upwards", () => {
        expect(frame.out[2]).toBeLessThan(-0.9);
        // Tilted with the rim's plane, not straight ahead.
        expect(Math.abs(frame.out[0])).toBeGreaterThan(0.3);
        expect(frame.across[0]).toBeGreaterThan(0.9);
        expect(frame.up[1]).toBeCloseTo(1, 6);
        const dot =
            frame.across[0] * frame.out[0] +
            frame.across[1] * frame.out[1] +
            frame.across[2] * frame.out[2];
        expect(dot).toBeCloseTo(0, 6);
    });

    it("describes the edge by a set number of points: above, then below", () => {
        expect(frame.rim).toHaveLength(RIM_POINTS);
        const half = RIM_POINTS / 2;
        // Corners at the two ends of the long axis.
        expect(frame.rim[0][0]).toBeCloseTo(-0.02, 4);
        expect(frame.rim[half][0]).toBeCloseTo(0.02, 4);
        for (let i = 1; i < half; i++) {
            expect(frame.rim[i][1]).toBeGreaterThan(0);
            expect(frame.rim[half + i][1]).toBeLessThan(0);
        }
        // Rounded off, it stays inside the mesh's own polygon.
        expect(frame.rim[half / 2][1]).toBeLessThan(0.01);
        expect(frame.rim[half / 2][1]).toBeGreaterThan(0.009);
    });

    it("takes the skin's own facing where the opening is shut", () => {
        // A mouth closed to a line: no area to be square to.
        const line = eyeRim(0);
        for (let i = 0; i < 16; i++) line.position[i * 3 + 1] = 1.5;
        const shut = openingFrame(line.position, line.normal, line.rim, -1);
        expect(shut.out[2]).toBeCloseTo(-1, 6);
        expect(shut.up[1]).toBeCloseTo(1, 6);
    });
});

describe("lines of points", () => {
    it("spaces points evenly along a line, keeping its ends", () => {
        const even = resample(
            [
                [0, 0],
                [1, 0],
                [1, 3],
            ],
            5
        );
        expect(even).toHaveLength(5);
        expect(even[0]).toEqual([0, 0]);
        expect(even[4]).toEqual([1, 3]);
        expect(even[1]).toEqual([1, 0]);
        expect(even[2][1]).toBeCloseTo(1, 9);
    });

    it("rounds a corner off without moving the ends", () => {
        const corner: V2[] = [
            [0, 0],
            [1, 0],
            [1, 1],
        ];
        const round = roundOff(corner, 2);
        expect(round[0]).toEqual([0, 0]);
        expect(round[round.length - 1]).toEqual([1, 1]);
        // Nothing reaches the corner itself any more.
        for (const p of round)
            expect(Math.hypot(p[0] - 1, p[1]) > 0.1).toBe(true);
    });
});

describe("an eye's own outline", () => {
    // A rim as a figure has it: an ellipse 40 mm wide, level.
    const rim: [number, number, number][] = [];
    for (let i = 0; i < 16; i++) {
        const angle = Math.PI - (i / 16) * Math.PI * 2;
        rim.push([
            0.045 + Math.cos(angle) * 0.02,
            1.6 + Math.sin(angle) * 0.01,
            -0.09,
        ]);
    }
    // Flat on top, its outer corner raised.
    const outline = {
        upper: [
            [0, 0],
            [0.3, 0.28],
            [1, 0.34],
        ] as V2[],
        lower: [
            [0, 0],
            [0.5, -0.12],
            [1, 0.34],
        ] as V2[],
    };
    const fit = {
        rim,
        turn: 8,
        side: 1,
        forwardZ: -1,
        outline,
        size: 1.2,
        inset: [-0.1, 0.05] as V2,
    };
    const warp = eyeWarp(fit);
    const inner = rim[0];
    /** A point seen from the front, in the new eye's widths. */
    const seen = (p: number[]): V2 => [
        (p[0] - inner[0] - -0.1 * 0.04) / (0.04 * 1.2),
        (p[1] - inner[1] - 0.05 * 0.04) / (0.04 * 1.2),
    ];

    it("draws a smooth curve through its points", () => {
        const curve = smoothCurve(outline.upper, 8);
        expect(curve[0]).toEqual([0, 0]);
        expect(curve[8]).toEqual([0.3, 0.28]);
        expect(curve[curve.length - 1]).toEqual([1, 0.34]);
        // It turns the corner at a point gradually: just past it, it is
        // still rising faster than the straight line to the next point.
        expect(curve[12][1]).toBeGreaterThan(0.32);
        const slope = (i: number) =>
            (curve[i + 1][1] - curve[i][1]) / (curve[i + 1][0] - curve[i][0]);
        // Straight lines between the points would turn by 0.85 there.
        expect(Math.abs(slope(7) - slope(8))).toBeLessThan(0.3);
    });

    it("puts the corners where the style says, at the size it says", () => {
        // To within a few microns: each vertex goes with all the rim,
        // its own place counting for nearly everything.
        const [ix, iy] = seen(warp(rim[0]));
        const [ox, oy] = seen(warp(rim[8]));
        expect(ix).toBeCloseTo(0, 3);
        expect(iy).toBeCloseTo(0, 3);
        expect(ox).toBeCloseTo(1, 3);
        expect(oy).toBeCloseTo(0.34, 3);
    });

    it("lays every vertex of the rim on the outline", () => {
        const upper = smoothCurve(outline.upper, 32);
        const lower = smoothCurve(outline.lower, 32);
        const off = (p: V2, curve: V2[]) =>
            Math.min(...curve.map((c) => Math.hypot(c[0] - p[0], c[1] - p[1])));
        for (let i = 0; i <= 8; i++)
            expect(off(seen(warp(rim[i])), upper)).toBeLessThan(0.02);
        for (let i = 8; i < 16; i++)
            expect(off(seen(warp(rim[i])), lower)).toBeLessThan(0.02);
        // The lower edge stays below the upper.
        expect(warp(rim[12])[1]).toBeLessThan(warp(rim[4])[1]);
    });

    it("moves what is inside with the rim, and nothing far off or across the face", () => {
        // The middle of the opening, a little behind it (the eye itself).
        const middle = warp([0.045, 1.6, -0.085]);
        expect(middle[1]).toBeGreaterThan(1.6);
        expect(middle[2]).toBe(-0.085);
        expect(warp([0.045, 1.7, -0.09])).toEqual([0.045, 1.7, -0.09]);
        expect(warp([0.045, 1.6, 0.05])).toEqual([0.045, 1.6, 0.05]);
        expect(warp([-0.045, 1.6, -0.09])).toEqual([-0.045, 1.6, -0.09]);
        expect(warp([0, 1.6, -0.1])).toEqual([0, 1.6, -0.1]);
    });

    it("mirrors for the other eye", () => {
        const other = eyeWarp({
            ...fit,
            rim: rim.map((p) => [-p[0], p[1], p[2]]),
            side: -1,
        });
        const a = warp(rim[5]);
        const b = other([-rim[5][0], rim[5][1], rim[5][2]]);
        expect(b[0]).toBeCloseTo(-a[0], 9);
        expect(b[1]).toBeCloseTo(a[1], 9);
    });
});

describe("a head's levels and outline", () => {
    it("draws a curve through points that never turns back", () => {
        const curve = monotone([0, 1, 2, 4], [0, 1, 3, 4]);
        for (const [x, y] of [
            [0, 0],
            [1, 1],
            [2, 3],
            [4, 4],
        ])
            expect(curve(x)).toBeCloseTo(y, 9);
        let last = -Infinity;
        for (let x = -1; x <= 5; x += 0.05) {
            expect(curve(x)).toBeGreaterThanOrEqual(last);
            last = curve(x);
        }
        // Beyond its ends it only moves things along.
        expect(curve(-3)).toBeCloseTo(-3, 9);
        expect(curve(9) - curve(8)).toBeCloseTo(1, 9);
    });

    it("moves features to new heights and what lies beyond with them", () => {
        // A mouth at 1.50 goes to 1.48 and a chin at 1.46 to 1.43;
        // nothing above 1.58 moves.
        const warp = levelsWarp([1.58, 1.5, 1.46], [1.58, 1.48, 1.43]);
        expect(warp([0.01, 1.5, 0.02])).toEqual([0.01, 1.48, 0.02]);
        expect(warp([0, 1.46, 0])[1]).toBeCloseTo(1.43, 9);
        expect(warp([0, 1.7, 0])[1]).toBeCloseTo(1.7, 9);
        // Below the chin everything is 3 cm lower, and in between the
        // order of things is kept.
        expect(warp([0, 1.4, 0])[1]).toBeCloseTo(1.37, 9);
        expect(warp([0, 1.55, 0])[1]).toBeGreaterThan(warp([0, 1.54, 0])[1]);
    });

    // A diamond in the plane z = 0: 8 cm wide at y = 1, coming to
    // points 10 cm above and below.
    const diamond = {
        position: [0, 1.1, 0, 0.04, 1, 0, 0, 0.9, 0, -0.04, 1, 0],
        indices: [0, 1, 3, 1, 2, 3],
    };

    it("measures how wide surfaces are at each height", () => {
        const width = silhouette([diamond], 0);
        expect(width(1)).toBeCloseTo(0.04, 6);
        expect(width(1.05)).toBeCloseTo(0.02, 6);
        expect(width(0.925)).toBeCloseTo(0.01, 6);
        expect(width(1.2)).toBe(0);
        // Off its middle line, it is the furthest reach that counts.
        expect(silhouette([diamond], 0.01)(1)).toBeCloseTo(0.05, 6);
        // Triangles can be left out.
        const upper = silhouette(
            [{ ...diamond, keep: (a: number) => a === 0 }],
            0
        );
        expect(upper(0.95)).toBe(0);
    });

    it("gives a head another outline and leaves its middle alone", () => {
        const warp = outlineWarp({
            centre: 0,
            width: () => 0.08,
            widen: (y) => (y > 1 ? 0.9 : 1.2),
            core: () => 0.5,
        });
        // The edge goes to the new width, on both sides.
        expect(warp([0.08, 1.1, 0])[0]).toBeCloseTo(0.072, 9);
        expect(warp([-0.08, 1.1, 0])[0]).toBeCloseTo(-0.072, 9);
        expect(warp([0.08, 0.9, 0])[0]).toBeCloseTo(0.096, 9);
        // The core does not move; between, less than the edge does.
        expect(warp([0.03, 1.1, 0.01])).toEqual([0.03, 1.1, 0.01]);
        // Halfway from the core to the edge, half as much as the edge.
        expect(warp([0.06, 1.1, 0])[0]).toBeCloseTo(0.056, 9);
        // An ear, outside the edge, goes with it and keeps its size.
        expect(warp([0.1, 1.1, 0])[0]).toBeCloseTo(0.092, 9);
        // Nothing folds: further out stays further out.
        let last = 0;
        for (let x = 0; x <= 0.1; x += 0.002) {
            const to = warp([x, 1.1, 0])[0];
            expect(to).toBeGreaterThanOrEqual(last);
            last = to;
        }
    });

    it("narrows without folding even when little is held back", () => {
        const warp = outlineWarp({
            centre: 0,
            width: () => 0.08,
            widen: () => 0.75,
            core: () => 0.9,
        });
        let last = 0;
        for (let x = 0; x <= 0.09; x += 0.001) {
            const to = warp([x, 1, 0])[0];
            expect(to).toBeGreaterThanOrEqual(last);
            last = to;
        }
        expect(warp([0.08, 1, 0])[0]).toBeCloseTo(0.06, 9);
    });
});

describe("reshaping by degrees, with normals", () => {
    it("moves each vertex by its own share, expressions too", () => {
        const geometry = {
            position: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]),
            morphs: [Float32Array.from([0, 0.5, 0, 0, 0.5, 0, 0, 0, 0])],
        };
        // Twice as tall.
        warpGeometry(geometry, (p) => [p[0], p[1] * 2, p[2]], [1, 0.5, 0]);
        expect([...geometry.position]).toEqual([0, 2, 0, 0, 1.5, 0, 0, 1, 0]);
        // What the expression added is stretched by the same share.
        expect(geometry.morphs[0][1]).toBeCloseTo(1, 6);
        expect(geometry.morphs[0][4]).toBeCloseTo(0.75, 6);
        expect(geometry.morphs[0][7]).toBe(0);
    });

    it("turns normals as the surface turns", () => {
        // A slope at 45 degrees, squeezed to half its width: it gets
        // steeper, and its normal leans over further.
        const lean = Math.SQRT1_2;
        const geometry = {
            position: Float32Array.from([0.1, 1, 0]),
            morphs: [],
            normal: Float32Array.from([lean, lean, 0]),
        };
        warpGeometry(geometry, (p) => [p[0] * 0.5, p[1], p[2]]);
        const [nx, ny, nz] = geometry.normal;
        expect(nx / ny).toBeCloseTo(2, 4);
        expect(nz).toBeCloseTo(0, 6);
        expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
        // Moving a surface along turns nothing.
        const moved = {
            position: Float32Array.from([0.1, 1, 0]),
            morphs: [],
            normal: Float32Array.from([lean, lean, 0]),
        };
        warpGeometry(moved, (p) => [p[0] + 0.02, p[1] - 0.01, p[2]]);
        expect(moved.normal[0]).toBeCloseTo(lean, 6);
        expect(moved.normal[1]).toBeCloseTo(lean, 6);
    });
});

describe("rounding an ear", () => {
    // A flap standing off the side of the head: a diamond, 100 mm tall
    // and 33 mm deep, leaning out at 45 degrees. A ring of vertices
    // round its outline, two more inside, one in the middle, and a root
    // where it joins the head at the front.
    const make = () => {
        const outline: [number, number][] = [];
        for (let i = 0; i < 24; i++) {
            const angle = (i / 24) * Math.PI * 2;
            // A diamond: far out along its axes, drawn in between them.
            const r =
                0.03 /
                (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)) * 0.6);
            outline.push([Math.cos(angle) * r * 0.55, Math.sin(angle) * r]);
        }
        const flat: [number, number][] = [];
        for (const ring of [1, 0.66, 0.33])
            for (const p of outline) flat.push([p[0] * ring, p[1] * ring]);
        flat.push([0, 0]);
        // In the flap's plane: u towards the back and out, v up.
        const lean = Math.SQRT1_2;
        const position = new Float32Array(flat.length * 3);
        flat.forEach(([u, v], i) => {
            position.set(
                [0.08 + (u + 0.0165) * lean, 1.6 + v, (u + 0.0165) * lean],
                i * 3
            );
        });
        const all = flat.map((_, i) => i);
        // The front edge of the outline is where it joins the head.
        const root = all.filter((i) => i < 24 && flat[i][0] < -0.012);
        return { position, all, root, flat };
    };
    /** How far from round an outline is: the spread of its radii. */
    const unevenness = (position: Float32Array, ids: number[]) => {
        const lean = Math.SQRT1_2;
        const pts = ids.map((i) => [
            (position[i * 3] - 0.08) * lean + position[i * 3 + 2] * lean,
            position[i * 3 + 1] - 1.6,
        ]);
        const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
        const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        // Along the outline's own long and short axes, as an oval would be.
        const radii = pts.map((p) =>
            Math.hypot((p[0] - cx) / 0.0165, (p[1] - cy) / 0.05)
        );
        const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
        return Math.sqrt(
            radii.reduce((a, r) => a + (r - mean) ** 2, 0) / radii.length
        );
    };
    const rim = Array.from({ length: 24 }, (_, i) => i);

    it("draws the outline towards an oval, and leaves the join alone", () => {
        const ear = make();
        const before = Float32Array.from(ear.position);
        const frame = roundEar(ear.position, ear, -1, 1);
        expect(frame).not.toBeNull();
        expect(unevenness(ear.position, rim)).toBeLessThan(
            unevenness(before, rim) * 0.6
        );
        for (const v of ear.root)
            for (let k = 0; k < 3; k++)
                expect(ear.position[v * 3 + k]).toBe(before[v * 3 + k]);
        // The point at the top has come down.
        expect(ear.position[6 * 3 + 1]).toBeLessThan(before[6 * 3 + 1] - 0.002);
        // It stayed in its own plane: out and back still move together.
        for (const v of rim) {
            const out = ear.position[v * 3] - 0.08;
            const back = ear.position[v * 3 + 2];
            expect(out).toBeCloseTo(back, 5);
        }
    });

    it("does nothing at 0, and less than everything in between", () => {
        const ear = make();
        const before = Float32Array.from(ear.position);
        roundEar(ear.position, ear, -1, 0);
        for (let i = 0; i < before.length; i++)
            expect(ear.position[i]).toBeCloseTo(before[i], 7);
        const half = make();
        roundEar(half.position, half, -1, 0.5);
        const whole = make();
        roundEar(whole.position, whole, -1, 1);
        const top = (e: { position: Float32Array }) => e.position[6 * 3 + 1];
        expect(top(half)).toBeLessThan(before[6 * 3 + 1]);
        expect(top(half)).toBeGreaterThan(top(whole));
    });

    it("hollows it towards the head, deepest in the middle", () => {
        const ear = make();
        const before = Float32Array.from(ear.position);
        const frame = roundEar(ear.position, ear, -1, 0, 1, 0.3);
        // Out of the face that shows: away from the head, and forwards.
        expect(frame.out[0]).toBeGreaterThan(0.5);
        expect(frame.out[2]).toBeLessThan(-0.5);
        const sunk = (v: number) =>
            (before[v * 3] - ear.position[v * 3]) * frame.out[0] +
            (before[v * 3 + 2] - ear.position[v * 3 + 2]) * frame.out[2];
        const middle = ear.all.length - 1;
        expect(sunk(middle)).toBeGreaterThan(0.003);
        // The far rim stays where it was.
        expect(Math.abs(sunk(0))).toBeLessThan(0.0005);
        // What shades it finds the bowl at its middle, the rim at 1.
        const along = (v: number, axis: number[]) =>
            [0, 1, 2].reduce(
                (sum, k) =>
                    sum + (before[v * 3 + k] - frame.centre[k]) * axis[k],
                0
            );
        const far = (v: number) =>
            Math.hypot(along(v, frame.long), along(v, frame.short));
        expect(far(middle)).toBeLessThan(0.35);
        expect(far(6)).toBeGreaterThan(0.8);
    });

    it("makes it larger about where it joins", () => {
        const ear = make();
        const before = Float32Array.from(ear.position);
        roundEar(ear.position, ear, -1, 0, 1.2);
        const height = (p: Float32Array) =>
            Math.max(...rim.map((v) => p[v * 3 + 1])) -
            Math.min(...rim.map((v) => p[v * 3 + 1]));
        expect(height(ear.position)).toBeGreaterThan(height(before) * 1.1);
        for (const v of ear.root)
            expect(ear.position[v * 3 + 1]).toBe(before[v * 3 + 1]);
    });

    it("gives a turned surface the normals of its triangles", () => {
        // Two triangles folded along an edge, their normals all stale.
        const position = Float32Array.from([
            0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1,
        ]);
        const normal = Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
        renewNormals(position, normal, [0, 1, 2, 1, 3, 2], [0, 3]);
        // The corner only the flat triangle touches faces straight out.
        expect([...normal.slice(0, 3)]).toEqual([0, 0, 1]);
        // The far corner belongs to the tilted one.
        expect(normal[11]).toBeGreaterThan(0.5);
        expect(normal[9]).toBeLessThan(-0.3);
        // Vertices that were not asked for are left as they were.
        expect([...normal.slice(3, 6)]).toEqual([0, 1, 0]);
    });
});

describe("wearing an expression as the resting face", () => {
    const names = [
        "Fcl_EYE_Angry",
        "Fcl_EYE_Close",
        "Fcl_EYE_Sorrow",
        "Fcl_MTH_A",
        "Fcl_MTH_Close",
        "Fcl_EYE_Close_R",
    ];
    // Vertex 0: an upper lid, 10 mm above where it shuts. Vertex 1: a lip.
    // Vertex 2: the corner of that eye, which a blink leaves alone.
    // Vertex 3: the other eye's upper lid.
    const make = () => ({
        position: Float32Array.from([
            0.04, 0.01, 0, 0, -0.05, 0, 0.02, 0.005, 0, -0.04, 0.01, 0,
        ]),
        morphs: [
            Float32Array.from([
                0, -0.002, 0, 0, 0, 0, 0, -0.001, 0, 0, -0.002, 0,
            ]),
            Float32Array.from([0, -0.01, 0, 0, 0, 0, 0, 0, 0, 0, -0.01, 0]),
            Float32Array.from([
                0, -0.004, 0.001, 0, 0, 0, 0, 0, 0, 0, -0.004, 0.001,
            ]),
            Float32Array.from([0, 0, 0, 0, -0.006, 0, 0, 0, 0, 0, 0, 0]),
            Float32Array.from([0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0, 0, 0]),
            // A wink, with a trace of movement on the other side.
            Float32Array.from([0, -0.01, 0, 0, 0, 0, 0, 0, 0, 0, -0.00001, 0]),
        ],
    });
    const wornFace = { EYE_Angry: 1, EYE_Close: 0.3, MTH_Close: 1 };

    it("moves the resting face", () => {
        const g = make();
        wearMorphs(g, names, wornFace);
        // 2 mm of the angry lid and 3 mm of the blink.
        expect(g.position[1]).toBeCloseTo(0.005, 6);
        expect(g.position[7]).toBeCloseTo(0.004, 6);
        expect(g.position[4]).toBeCloseTo(-0.049, 6);
    });

    it("still shuts the eye exactly as the figure does, corners and all", () => {
        const g = make();
        wearMorphs(g, names, wornFace);
        const shut = (v: number) =>
            g.position[v * 3 + 1] + g.morphs[1][v * 3 + 1];
        // The lid ends where it always did, at 0; the corner, which the
        // worn face had lowered, goes back to its own place as it shuts.
        expect(shut(0)).toBeCloseTo(0, 6);
        expect(shut(2)).toBeCloseTo(0.005, 6);
        // The mouth stays as worn through a blink.
        expect(shut(1)).toBeCloseTo(-0.049, 6);
    });

    it("shuts one eye without touching the other", () => {
        const g = make();
        wearMorphs(g, names, wornFace);
        const wink = (v: number) =>
            g.position[v * 3 + 1] + g.morphs[5][v * 3 + 1];
        expect(wink(0)).toBeCloseTo(0, 6);
        expect(wink(2)).toBeCloseTo(0.005, 6);
        // The other eye rests as worn.
        expect(wink(3)).toBeCloseTo(0.005, 4);
    });

    it("lets other expressions lower a lid only by what travel is left", () => {
        const g = make();
        wearMorphs(g, names, wornFace);
        // The lid rests half shut, so the sad lid lowers half as far;
        // what it does across the travel is kept.
        expect(g.morphs[2][1]).toBeCloseTo(-0.002, 6);
        expect(g.morphs[2][2]).toBeCloseTo(0.001, 6);
        // The mouth has nothing to do with it.
        expect(g.morphs[3][4]).toBeCloseTo(-0.006, 6);
    });

    it("wears an expression the file keeps only as its parts", () => {
        // No blink of both eyes here: only each eye's own.
        const parts = ["Fcl_EYE_Close_L", "Fcl_EYE_Close_R"];
        const make2 = () => ({
            position: Float32Array.from([0.04, 0.01, 0, -0.04, 0.01, 0]),
            morphs: [
                Float32Array.from([0, 0, 0, 0, -0.01, 0]),
                Float32Array.from([0, -0.01, 0, 0, 0, 0]),
            ],
        });
        const g = make2();
        wearMorphs(
            g,
            parts,
            { EYE_Close: 0.5 },
            { EYE_Close: ["EYE_Close_L", "EYE_Close_R"] }
        );
        expect(g.position[1]).toBeCloseTo(0.005, 6);
        expect(g.position[4]).toBeCloseTo(0.005, 6);
        // And each eye's own blink still shuts it where it did.
        expect(g.position[4] + g.morphs[0][4]).toBeCloseTo(0, 6);
        // One that is nowhere to be found is an error, not a shrug.
        expect(() => wearMorphs(make2(), parts, { EYE_Wink: 1 })).toThrow(
            /no expression called EYE_Wink/
        );
    });

    it("changes nothing when nothing is worn", () => {
        const g = make();
        wearMorphs(g, names, {});
        expect([...g.position]).toEqual([...make().position]);
        expect([...g.morphs[1]]).toEqual([...make().morphs[1]]);
    });
});

describe("reshaping a face", () => {
    const marks: FaceMarks = {
        eye: [0.045, 1.6, -0.09],
        nose: [0, 1.56, -0.12],
        mouth: [0, 1.53, -0.1],
        chin: [0, 1.5, -0.095],
        jaw: [0.07, 1.52, -0.05],
        ear: [0.1, 1.59, 0.01],
    };

    it("scales about a landmark on both sides of the face alike", () => {
        const warp = faceWarp(
            [
                {
                    name: "big eyes",
                    at: "eye",
                    radius: 0.05,
                    scale: [1.5, 1.5, 1],
                },
            ],
            marks,
            -1
        );
        const left = warp([0.055, 1.6, -0.09]);
        const right = warp([-0.055, 1.6, -0.09]);
        expect(left[0]).toBeGreaterThan(0.058);
        expect(right[0]).toBeCloseTo(-left[0], 6);
        // The landmark itself stays, and so does anything out of reach.
        expect(warp([0.045, 1.6, -0.09])).toEqual([0.045, 1.6, -0.09]);
        expect(warp([0.045, 1.2, -0.09])).toEqual([0.045, 1.2, -0.09]);
    });

    it("moves forwards whichever way the figure faces, and never across the middle", () => {
        const feature = [
            {
                name: "nose",
                at: "nose" as const,
                radius: 0.03,
                move: [0.01, 0, 0.004] as [number, number, number],
            },
        ];
        const moved = faceWarp(feature, marks, -1)([0, 1.56, -0.12]);
        expect(moved.slice(0, 2)).toEqual([0, 1.56]);
        expect(moved[2]).toBeCloseTo(-0.124, 9);
        const facingPlus: FaceMarks = { ...marks, nose: [0, 1.56, 0.12] };
        expect(
            faceWarp(feature, facingPlus, 1)([0, 1.56, 0.12])[2]
        ).toBeCloseTo(0.124, 6);
    });

    it("turns the outer side up", () => {
        const warp = faceWarp(
            [{ name: "tilt", at: "eye", radius: 0.05, turn: 10 }],
            marks,
            -1
        );
        expect(warp([0.06, 1.6, -0.09])[1]).toBeGreaterThan(1.601);
        expect(warp([0.03, 1.6, -0.09])[1]).toBeLessThan(1.599);
        expect(warp([-0.06, 1.6, -0.09])[1]).toBeGreaterThan(1.601);
    });

    it("carries expressions along: lids that met still meet", () => {
        // An upper and a lower lid vertex that a blink brings together.
        const geometry = {
            position: Float32Array.from([
                0.05, 1.608, -0.09, 0.05, 1.592, -0.09,
            ]),
            morphs: [Float32Array.from([0, -0.014, 0, 0, 0.002, 0])],
        };
        const warp = faceWarp(
            [
                {
                    name: "eyes",
                    at: "eye",
                    radius: 0.05,
                    scale: [1.3, 1.4, 1],
                    move: [-0.004, 0.001, 0],
                    turn: 8,
                },
            ],
            marks,
            -1
        );
        warpGeometry(geometry, warp);
        const shut = (v: number, k: number) =>
            geometry.position[v * 3 + k] + geometry.morphs[0][v * 3 + k];
        for (let k = 0; k < 3; k++)
            expect(shut(0, k)).toBeCloseTo(shut(1, k), 6);
        // And the eye did open wider.
        expect(geometry.position[1] - geometry.position[4]).toBeGreaterThan(
            0.02
        );
    });
});

describe("room for a brow's shadow", () => {
    it("widens the strip below the line only, and says where the line is", () => {
        const coords: number[] = [];
        const position = new Float32Array(15 * 3);
        for (let c = 0; c < 5; c++)
            for (let r = 0; r < 3; r++) coords.push(c / 4, r / 2);
        const args = {
            position,
            coords,
            vertices: Array.from({ length: 15 }, (_, i) => i),
            side: 1,
            path: [
                [0.02, 1.61],
                [0.04, 1.61],
                [0.06, 1.61],
            ] as V2[],
            widths: [0.008, 0.008, 0.008],
            eyeLine: 0,
            depth: () => -0.1,
            forwardZ: -1,
        };
        const plain = layBrow(args);
        const top = position[(2 * 3 + 2) * 3 + 1];
        const bottom = position[(2 * 3 + 0) * 3 + 1];
        const roomy = layBrow({ ...args, shadow: 0.006 });
        expect(roomy.height).toBeCloseTo(plain.height + 0.006, 6);
        // The top edge is where it was; the bottom is 6 mm lower.
        expect(position[(2 * 3 + 2) * 3 + 1]).toBeCloseTo(top, 6);
        expect(position[(2 * 3 + 0) * 3 + 1]).toBeCloseTo(bottom - 0.006, 6);
        // The line itself has not moved: it is further up the strip.
        const up = roomy.knots[1].up;
        expect(up).toBeGreaterThan(0.5);
        expect(bottom - 0.006 + up * roomy.height).toBeCloseTo(1.61, 6);
    });
});

describe("laying a brow", () => {
    // A strip of 5 columns and 3 rows, wherever it was before.
    const coords: number[] = [];
    const position = new Float32Array(15 * 3);
    for (let c = 0; c < 5; c++)
        for (let r = 0; r < 3; r++) {
            coords.push(c / 4, r / 2);
            position.set(
                [0.03 + c * 0.01, 1.63 + r * 0.01, -0.1],
                (c * 3 + r) * 3
            );
        }
    const vertices = Array.from({ length: 15 }, (_, i) => i);
    const path: V2[] = [
        [0.02, 1.61],
        [0.04, 1.63],
        [0.06, 1.62],
    ];

    it("measures the strip as the figure has it", () => {
        const size = measureBrow(position, coords, vertices);
        expect(size.length).toBeCloseTo(0.04, 6);
        expect(size.height).toBeCloseTo(0.02, 6);
    });

    it("runs the strip along the path, a column at each of its points", () => {
        const laid = Float32Array.from(position);
        const morph = new Float32Array(15 * 3);
        // An expression that lifts the whole brow 5 mm.
        for (let v = 0; v < 15; v++) morph[v * 3 + 1] = 0.005;
        const line = layBrow({
            position: laid,
            coords,
            vertices,
            side: -1,
            path,
            widths: [0.006, 0.008, 0.002],
            eyeLine: 0,
            // A face that slopes back towards its sides and its top.
            depth: (x, y) => -0.1 + Math.abs(x) * 0.5 + (y - 1.6) * 0.2,
            forwardZ: -1,
            morphs: [morph],
        });
        expect(line.knots.map((k) => k.up)).toEqual([0.5, 0.5, 0.5]);
        expect(line.knots.map((k) => k.along)).toEqual([0.25, 0.5, 0.75]);
        expect(line.knots.map((k) => k.width)).toEqual([0.006, 0.008, 0.002]);
        expect(line.height).toBeCloseTo(0.008 + 0.007, 6);
        // The middle row of each of those columns is on the path, on the
        // strip's own side of the face.
        [1, 2, 3].forEach((column, i) => {
            const v = column * 3 + 1;
            expect(laid[v * 3]).toBeCloseTo(-path[i][0], 6);
            expect(laid[v * 3 + 1]).toBeCloseTo(path[i][1], 6);
        });
        for (let v = 0; v < 15; v++) {
            const skin =
                -0.1 +
                Math.abs(laid[v * 3]) * 0.5 +
                (laid[v * 3 + 1] - 1.6) * 0.2;
            // Just in front of the skin, at rest and with the brow raised.
            expect(laid[v * 3 + 2]).toBeCloseTo(skin - 0.0009, 6);
            expect(laid[v * 3 + 2] + morph[v * 3 + 2]).toBeCloseTo(
                skin + 0.005 * 0.2 - 0.0009,
                6
            );
        }
    });
});

/**
 * A small face to try noses on, facing -z as the figure does: a gently
 * rounded surface with a ridged nose on it and a lip that stands a little
 * forward, as a grid of vertices 2 mm apart. The eyes' corners are level
 * with 1.6, an eye is 40 mm wide, and the mouth is at 1.52.
 */
function smallFace() {
    const EYES = 1.6;
    const UNIT = 0.04;
    const forward = (x: number, y: number) => {
        const skin = 0.1 - 1.5 * x * x;
        // The nose: its tip at 1.56, its ridge running up to 1.605, its
        // underside down to 1.548, 12 mm to each side.
        const up = y >= 1.56 ? (y - 1.56) / 0.045 : (1.56 - y) / 0.012;
        const nose = 0.016 * Math.max(0, 1 - Math.abs(x) / 0.012 - up);
        const lip =
            Math.abs(x) < 0.02
                ? 0.003 * Math.max(0, 1 - Math.abs(y - 1.524) / 0.006)
                : 0;
        return skin + nose + lip;
    };
    const columns = 41;
    const rows = 61;
    const position: number[] = [];
    const at = (i: number, j: number) => j * columns + i;
    for (let j = 0; j < rows; j++)
        for (let i = 0; i < columns; i++) {
            const x = (i - 20) * 0.002;
            const y = 1.5 + j * 0.002;
            position.push(x, y, -forward(x, y));
        }
    // Its triangles mirror each other across the middle, as a face's do.
    const indices: number[] = [];
    for (let j = 0; j + 1 < rows; j++)
        for (let i = 0; i + 1 < columns; i++)
            if (i >= 20)
                indices.push(
                    at(i, j),
                    at(i + 1, j),
                    at(i + 1, j + 1),
                    at(i, j),
                    at(i + 1, j + 1),
                    at(i, j + 1)
                );
            else
                indices.push(
                    at(i, j),
                    at(i + 1, j),
                    at(i, j + 1),
                    at(i + 1, j),
                    at(i + 1, j + 1),
                    at(i, j + 1)
                );
    // The mouth: a few vertices along 1.52, enough to say how high it is.
    const mouth = [18, 19, 20, 21, 22].map((i) => at(i, 10));
    const landmarks = {
        eyes: {
            left: { loop: [], turn: 0 },
            right: { loop: [], turn: 0 },
        },
        mouth: { loop: mouth, turn: 2 },
        ears: { left: { all: [], root: [] }, right: { all: [], root: [] } },
        nose: [],
    };
    return {
        position: Float32Array.from(position),
        indices: Uint32Array.from(indices),
        landmarks,
        at,
        forward,
        EYES,
        UNIT,
        measure: (positions: ArrayLike<number>) =>
            measureNose(positions, () => true, landmarks, -1, 0, EYES, UNIT),
    };
}

describe("a face's middle line", () => {
    it("is read off the vertices on the middle itself, lowest first", () => {
        const face = smallFace();
        const profile = profileOf(face.position, () => true, 0, -1, 1.52, 1.62);
        // One for each row between the two heights, and none from beside
        // the ridge, which lie further back.
        expect(profile).toHaveLength(49);
        for (let i = 1; i < profile.length; i++)
            expect(profile[i][0]).toBeGreaterThan(profile[i - 1][0]);
        for (const [y, forward] of profile)
            expect(forward).toBeCloseTo(face.forward(0, y), 6);
    });

    it("makes do with what lies nearest where nothing is on the middle", () => {
        const position = Float32Array.from(
            [1.53, 1.55, 1.57, 1.59].flatMap((y, i) => [
                i % 2 ? 0.002 : -0.002,
                y,
                -0.1,
            ])
        );
        expect(profileOf(position, () => true, 0, -1, 1.5, 1.6)).toHaveLength(
            4
        );
    });
});

describe("a nose of a character's own", () => {
    const wanted: FaceNose = {
        tip: [0.3, 0.5],
        ball: 0.15,
        wings: [0.3, 0.15],
        bridge: [0.15, 0.25],
        full: 0.3,
    };
    /**
     * The small face with a nose made on it, as a figure is styled: the
     * part of it round its nose taken as a patch, its own nose smoothed
     * away, the new one raised.
     */
    const made = (nose: FaceNose) => {
        const face = smallFace();
        const frame = face.measure(face.position);
        const position = Float32Array.from(face.position);
        const part: number[] = [];
        for (let v = 0; v < position.length / 3; v++)
            if (
                Math.abs(position[v * 3]) < 0.0241 &&
                position[v * 3 + 1] > 1.5299 &&
                position[v * 3 + 1] < 1.6121
            )
                part.push(v);
        const patch = surfacePatch(position, face.indices, part);
        patch.smooth(60, 0.7);
        const smoothed = Float32Array.from(position);
        const stands = raiseNose(position, patch, nose, frame);
        return { face, frame, position, part, patch, smoothed, stands };
    };

    it("is measured down the middle of the face", () => {
        const face = smallFace();
        const frame = face.measure(face.position);
        // Its tip is read between the vertices: to within a millimetre
        // of the sharp one this face has.
        expect(Math.abs(frame.tip[0] - 1.56)).toBeLessThan(0.001);
        expect(Math.abs(frame.tip[1] - 0.116)).toBeLessThan(0.0003);
        // It meets the lip where its underside comes down to it, and its
        // ridge starts where it leaves the face.
        expect(frame.root[0]).toBeCloseTo(1.548, 6);
        expect(frame.root[1]).toBeCloseTo(0.1, 6);
        expect(frame.lip[0]).toBeCloseTo(1.524, 6);
        expect(frame.top[0]).toBeGreaterThan(1.6);
        expect(frame.top[0]).toBeLessThan(1.612);
        // A face with no middle line has no nose to measure.
        expect(
            measureNose(
                new Float32Array(9),
                () => true,
                face.landmarks,
                -1,
                0,
                1.6,
                0.04
            )
        ).toBeNull();
    });

    it("finds where it meets the lip between two vertices", () => {
        // A middle line whose vertices miss the corner under the nose:
        // its underside comes down a metre for a metre to a lip that
        // stands at 0.1, which it would reach at 1.545.
        const line: V2[] = [
            [1.519, 0.1],
            [1.521, 0.1005],
            [1.524, 0.103],
            [1.53, 0.1],
            [1.54, 0.1],
            [1.555, 0.11],
            [1.56, 0.115],
            [1.565, 0.12],
            [1.575, 0.116],
            [1.59, 0.108],
            [1.599, 0.104],
            [1.61, 0.102],
        ];
        const position = Float32Array.from(
            line.flatMap(([y, forward]) => [0, y, -forward])
        );
        const frame = measureNose(
            position,
            () => true,
            {
                eyes: {
                    left: { loop: [], turn: 0 },
                    right: { loop: [], turn: 0 },
                },
                mouth: { loop: [0, 1], turn: 1 },
                ears: {
                    left: { all: [], root: [] },
                    right: { all: [], root: [] },
                },
                nose: [],
            },
            -1,
            0,
            1.6,
            0.04
        );
        expect(frame.root[0]).toBeCloseTo(1.545, 5);
        expect(frame.root[1]).toBeCloseTo(0.1, 5);
    });

    it("puts its tip where the character has it", () => {
        const { face, position } = made(wanted);
        const after = face.measure(position);
        // 0.3 eye widths above where it meets the lip and half an eye's
        // width in front of it, of eyes 40 mm wide: to within the 2 mm
        // the face's vertices are apart.
        expect(Math.abs(after.tip[0] - after.root[0] - 0.012)).toBeLessThan(
            0.002
        );
        expect(Math.abs(after.tip[1] - after.root[1] - 0.02)).toBeLessThan(
            0.001
        );
    });

    it("follows a line drawn tight over its tip, seen from the side", () => {
        const { face, position, frame } = made(wanted);
        const profile = profileOf(
            position,
            () => true,
            0,
            -1,
            frame.root[0] - 1e-6,
            frame.top[0] + 1e-6
        );
        // Nowhere does the line dip between its neighbours: from between
        // the eyes to the lip it only ever turns one way.
        for (let i = 1; i + 1 < profile.length; i++) {
            const [a, b, c] = [profile[i - 1], profile[i], profile[i + 1]];
            const between =
                a[1] + ((c[1] - a[1]) * (b[0] - a[0])) / (c[0] - a[0]);
            expect(b[1]).toBeGreaterThan(between - 0.0002);
        }
        // Its ridge is straight: half way down it, as far forward as
        // half way between the points a centimetre above and below.
        const at = (y: number) =>
            profile.reduce((a, b) =>
                Math.abs(b[0] - y) < Math.abs(a[0] - y) ? b : a
            )[1];
        const tip = face.measure(position).tip[0];
        const middle = (tip + frame.top[0]) / 2 + 0.004;
        expect(
            Math.abs(at(middle) - (at(middle - 0.006) + at(middle + 0.006)) / 2)
        ).toBeLessThan(0.0003);
    });

    it("stands off the face down its middle and not at all past its sides", () => {
        const { stands, frame, face, position } = made(wanted);
        const tip = face.measure(position).tip[0];
        // Highest down the middle, lower to each side alike, nothing
        // past its wings or below where it meets the lip.
        expect(stands(0, tip)).toBeGreaterThan(0.015);
        expect(stands(0.004, tip)).toBeLessThan(stands(0, tip));
        expect(stands(0.004, tip)).toBeCloseTo(stands(-0.004, tip), 9);
        expect(stands(0.3 * 0.04 + 1e-4, tip)).toBe(0);
        expect(stands(0, frame.root[0] - 0.001)).toBe(0);
        expect(stands(0, frame.top[0] + 0.001)).toBe(0);
        // It comes down to the face without a step at its edge.
        expect(stands(0.3 * 0.04 - 2e-4, tip)).toBeLessThan(0.0002);
    });

    it("is the same on both sides", () => {
        const { face, position } = made(wanted);
        for (let j = 0; j < 61; j += 3)
            for (let i = 1; i <= 20; i += 2) {
                const [a, b] = [face.at(20 + i, j), face.at(20 - i, j)];
                expect(position[a * 3]).toBeCloseTo(-position[b * 3], 5);
                expect(position[a * 3 + 1]).toBeCloseTo(position[b * 3 + 1], 5);
                expect(position[a * 3 + 2]).toBeCloseTo(position[b * 3 + 2], 5);
            }
    });

    it("moves its own part of the face and nothing else", () => {
        const { face, position, part, patch } = made(wanted);
        const inner = new Set(patch.inner);
        let moved = 0;
        for (let v = 0; v < position.length / 3; v++) {
            const apart = Math.hypot(
                ...[0, 1, 2].map(
                    (k) => position[v * 3 + k] - face.position[v * 3 + k]
                )
            );
            // The patch's own edge holds it to the face round it.
            if (!inner.has(v)) expect(apart).toBe(0);
            else moved = Math.max(moved, apart);
        }
        expect(part.length).toBeGreaterThan(inner.size);
        expect(moved).toBeGreaterThan(0.005);
    });

    it("lays its vertices on the surface it describes", () => {
        const { position, patch, smoothed, stands } = made(wanted);
        // Each vertex stands as far off the smoothed face as the nose
        // does at the place it ended up: the smoothed face there is not
        // known exactly, so this holds to within what the face curves
        // over the couple of millimetres a vertex may slide.
        let most = 0;
        for (const v of patch.inner) {
            const raised = -position[v * 3 + 2] - -smoothed[v * 3 + 2];
            const wanted = stands(position[v * 3], position[v * 3 + 1]);
            most = Math.max(most, Math.abs(raised - wanted));
        }
        expect(most).toBeLessThan(0.002);
    });

    it("has no room above where its ridge starts", () => {
        const { stands } = made({ ...wanted, tip: [3, 0.5] });
        expect(stands).toBeNull();
    });
});

describe("a nose's line from the side", () => {
    const top: V2 = [1.6, 0.1];
    const root: V2 = [1.55, 0.1];
    const tip: V2 = [1.565, 0.12];
    const line = noseLine(top, root, tip, 0.006);

    it("runs from between the eyes over the tip to the lip", () => {
        expect(line(1.6)).toBeCloseTo(0.1, 6);
        expect(line(1.55)).toBeCloseTo(0.1, 6);
        // The tip is the furthest forward it gets.
        expect(line(1.565)).toBeCloseTo(0.12, 4);
        for (let y = 1.55; y <= 1.6; y += 0.001)
            expect(line(y)).toBeLessThan(0.12 + 1e-6);
        // Above and below the nose there is no line.
        expect(line(1.61)).toBeNull();
        expect(line(1.54)).toBeNull();
    });

    it("is straight down its ridge and round at its tip", () => {
        // Straight: three places down the ridge lie on one line.
        expect(line(1.585)).toBeCloseTo((line(1.58) + line(1.59)) / 2, 5);
        // Round: across the tip it bows by what a ball of 6 mm does over
        // 2 mm each way, a third of a millimetre.
        const bow = line(1.565) - (line(1.563) + line(1.567)) / 2;
        expect(bow).toBeGreaterThan(0.0002);
        expect(bow).toBeLessThan(0.0005);
        // A sharper tip bows more over the same stretch.
        const sharp = noseLine(top, root, tip, 0.003);
        expect(
            sharp(1.565) - (sharp(1.563) + sharp(1.567)) / 2
        ).toBeGreaterThan(bow);
    });
});

describe("a ridge seen end on", () => {
    it("is whole down its middle and nothing at its edge", () => {
        expect(ridged(0, 0.2)).toBeCloseTo(1, 9);
        expect(ridged(1, 0.2)).toBe(0);
        expect(ridged(1.5, 0.2)).toBe(0);
        expect(ridged(-0.4, 0.2)).toBeCloseTo(ridged(0.4, 0.2), 9);
        for (let a = 0.05; a < 1; a += 0.05)
            expect(ridged(a, 0.2)).toBeLessThan(ridged(a - 0.05, 0.2));
    });

    it("has flat sides between a rounded top and a soft landing", () => {
        const slope = (a: number, crest: number) =>
            (ridged(a + 1e-4, crest) - ridged(a - 1e-4, crest)) / 2e-4;
        // Level along its top and where it lands.
        expect(Math.abs(slope(0, 0.2))).toBeLessThan(1e-3);
        expect(Math.abs(slope(0.9999, 0.2))).toBeLessThan(1e-3);
        // One slope from the edge of the crest to where it lands.
        expect(slope(0.3, 0.2)).toBeCloseTo(slope(0.6, 0.2), 6);
        expect(slope(0.3, 0.2)).toBeLessThan(-1);
    });

    it("is fuller the broader its crest", () => {
        expect(ridged(0.3, 0.6)).toBeGreaterThan(ridged(0.3, 0.1));
        expect(ridged(0.5, 0.6)).toBeGreaterThan(ridged(0.5, 0.1));
    });
});

describe("a face's lips and chin from the side", () => {
    it("are read off its middle line, from where the nose meets the lip", () => {
        const face = smallFace();
        const frame = face.measure(face.position);
        const profile = measureProfile(
            face.position,
            () => true,
            face.landmarks,
            -1,
            0,
            frame.root,
            1.5
        );
        // The lip stands 3 mm proud just above the mouth; under the
        // mouth this face is flat, level with where the nose ends.
        expect(profile.upper[0]).toBeCloseTo(1.524, 6);
        expect(profile.upper[1]).toBeCloseTo(0.003, 6);
        expect(profile.lower[0]).toBeLessThanOrEqual(1.52 + 1e-6);
        expect(profile.lower[1]).toBeCloseTo(0.001, 6);
        expect(profile.chin[0]).toBeLessThan(1.51);
        expect(profile.chin[1]).toBeCloseTo(0, 6);
        // The line where the lips meet: the mouth's edge, where it
        // crosses the middle of the face.
        expect(profile.line[0]).toBeCloseTo(1.52, 6);
        expect(profile.line[1]).toBeCloseTo(0.001, 4);
    });

    it("are brought forwards or back, each by its own amount", () => {
        // The lip at 1.50 comes 4 mm forward, the chin at 1.46 goes 2 mm
        // back, and nothing moves above 1.54 or below 1.40.
        const warp = profileWarp(
            [
                [1.46, -0.002],
                [1.5, 0.004],
            ],
            [1.54, 1.4],
            0,
            0.03,
            () => 0.1,
            -1
        );
        const at = (x: number, y: number, z = -0.1) => warp([x, y, z]);
        // Forwards as the figure faces, and neither up nor across.
        expect(at(0, 1.5).slice(0, 2)).toEqual([0, 1.5]);
        expect(at(0, 1.5)[2]).toBeCloseTo(-0.104, 9);
        expect(at(0, 1.46)[2]).toBeCloseTo(-0.098, 9);
        // Between two of them, eased from one to the other.
        expect(at(0, 1.52)[2]).toBeCloseTo(-0.102, 9);
        expect(at(0, 1.48)[2]).toBeCloseTo(-0.101, 9);
        expect(at(0, 1.43)[2]).toBeCloseTo(-0.099, 9);
        // Less to each side, and nothing past its width or its ends.
        expect(at(0.015, 1.5)[2]).toBeCloseTo(-0.1 - 0.004 * 0.5625, 9);
        for (const still of [
            [0.03, 1.5, -0.1],
            [0, 1.54, -0.1],
            [0, 1.4, -0.1],
            [0, 1.6, -0.1],
        ] as V3[])
            expect(warp(still)).toBe(still);
        // Nor what lies well behind the face: the back of the head.
        const behind: V3 = [0, 1.5, 0.05];
        expect(warp(behind)).toBe(behind);
    });

    it("gives a chin its breadth and length as a local change", () => {
        expect(chinFeatures(undefined, 0.04)).toEqual([]);
        expect(chinFeatures({ width: 1 }, 0.04)).toEqual([]);
        // How far it stands is not a change of this kind.
        expect(chinFeatures({ forward: -0.3 }, 0.04)).toEqual([]);
        const [chin] = chinFeatures({ width: 1.32, longer: 0.05 }, 0.04);
        // A broader chin is a little deeper, and longer by a part of an
        // eye's width, downwards.
        expect(chin.at).toBe("chin");
        expect(chin.scale[0]).toBe(1.32);
        expect(chin.scale[2]).toBeCloseTo(1.06, 6);
        expect(chin.move[1]).toBeCloseTo(-0.002, 9);
    });
});

/**
 * A small mouth facing -z, 40 mm from corner to corner: a strip of skin
 * above its upper edge and two below its lower one, and a tooth behind
 * it that nothing joins to the skin. `upper` and `lower` say how far
 * above the corners' height each edge is across the middle.
 */
function smallMouth(upper: number, lower: number) {
    const xs = [-0.02, -0.01, 0, 0.01, 0.02];
    const arch = (x: number) => 1 - (x / 0.02) ** 2;
    const position: number[] = [];
    const push = (x: number, y: number, z = 0) =>
        position.push(x, y, z) / 3 - 1;
    const top = xs.map((x) => push(x, 1.01));
    const left = push(-0.02, 1);
    const above = [-0.01, 0, 0.01].map((x) => push(x, 1 + upper * arch(x)));
    const right = push(0.02, 1);
    const below = [0.01, 0, -0.01].map((x) => push(x, 1 + lower * arch(x)));
    const under = xs.map((x) => push(x, 0.99));
    const further = xs.map((x) => push(x, 0.98));
    const tooth = [
        push(-0.003, 1, 0.005),
        push(0.003, 1, 0.005),
        push(0, 0.99, 0.005),
    ];
    const indices: number[] = [...tooth];
    const strip = (a: number[], b: number[]) => {
        for (let i = 0; i + 1 < a.length; i++)
            indices.push(a[i], a[i + 1], b[i + 1], a[i], b[i + 1], b[i]);
    };
    strip(top, [left, ...above, right]);
    strip([left, ...below.slice().reverse(), right], under);
    strip(under, further);
    const count = position.length / 3;
    // Opening it drops the lower lip a centimetre; a smile lifts both
    // lips alike.
    const open = new Float32Array(count * 3);
    for (const v of [...below, ...under, ...further]) open[v * 3 + 1] = -0.01;
    const smile = new Float32Array(count * 3);
    for (const v of [...above, ...below]) smile[v * 3 + 1] = 0.002;
    return {
        geometry: {
            position: Float32Array.from(position),
            morphs: [open, smile],
        },
        indices,
        rim: { loop: [left, ...above, right, ...below], turn: 4 },
        top,
        above,
        below,
        under,
        further,
        tooth,
    };
}

describe("shutting a mouth", () => {
    const y = (position: ArrayLike<number>, v: number) => position[v * 3 + 1];

    it("brings the lower lip up to the upper where they rest apart", () => {
        const mouth = smallMouth(0.001, -0.001);
        const before = Float32Array.from(mouth.geometry.position);
        expect(shutLips(mouth.geometry, mouth.indices, mouth.rim)).toBe(true);
        const { position } = mouth.geometry;
        // The lower edge lies on the upper one, which has not moved.
        mouth.above.forEach((v, i) => {
            expect(y(position, v)).toBe(y(before, v));
            const partner = mouth.below[2 - i];
            expect(y(position, partner)).toBeCloseTo(y(position, v), 6);
        });
        // The skin just under it follows by less, what lies further
        // off not at all; nor the upper lip's skin, nor the tooth.
        const middle = mouth.under[2];
        expect(y(position, middle)).toBeGreaterThan(y(before, middle) + 1e-4);
        expect(y(position, middle) - y(before, middle)).toBeLessThan(0.001);
        for (const v of [...mouth.further, ...mouth.top, ...mouth.tooth])
            for (let k = 0; k < 3; k++)
                expect(position[v * 3 + k]).toBe(before[v * 3 + k]);
    });

    it("brings it down where it rests tucked behind the upper", () => {
        const mouth = smallMouth(0.0005, 0.002);
        const before = Float32Array.from(mouth.geometry.position);
        expect(shutLips(mouth.geometry, mouth.indices, mouth.rim)).toBe(true);
        const { position } = mouth.geometry;
        mouth.above.forEach((v, i) => {
            expect(y(position, v)).toBe(y(before, v));
            expect(y(position, mouth.below[2 - i])).toBeCloseTo(
                y(position, v),
                6
            );
        });
    });

    it("leaves a mouth that is opened where it was, and a smile shut", () => {
        const mouth = smallMouth(0.001, -0.001);
        const rest = Float32Array.from(mouth.geometry.position);
        const [open, smile] = mouth.geometry.morphs.map((m) =>
            Float32Array.from(m)
        );
        shutLips(mouth.geometry, mouth.indices, mouth.rim);
        const { position, morphs } = mouth.geometry;
        // Wide open, every vertex is where opening it put it before.
        for (const v of [...mouth.below, ...mouth.under])
            expect(y(position, v) + morphs[0][v * 3 + 1]).toBeCloseTo(
                y(rest, v) + open[v * 3 + 1],
                6
            );
        // A smile, which parts nothing, is what it was: the lips it
        // lifts stay together.
        expect([...morphs[1]]).toEqual([...smile]);
    });

    it("does nothing to lips that already meet", () => {
        const mouth = smallMouth(0.001, 0.001);
        const before = Float32Array.from(mouth.geometry.position);
        expect(shutLips(mouth.geometry, mouth.indices, mouth.rim)).toBe(false);
        expect([...mouth.geometry.position]).toEqual([...before]);
    });
});

describe("bending the line of a mouth", () => {
    const corners: [V3, V3] = [
        [-0.02, 1, 0],
        [0.02, 1, 0],
    ];

    it("turns its corners down and leaves its middle", () => {
        const warp = mouthBendWarp(corners, 0.004);
        expect(warp(corners[0])[1]).toBeCloseTo(0.996, 9);
        expect(warp(corners[1])[1]).toBeCloseTo(0.996, 9);
        const middle: V3 = [0, 1, 0];
        expect(warp(middle)).toBe(middle);
        // Level across its middle: half way along, an eighth of it.
        expect(warp([0.01, 1, 0])[1]).toBeCloseTo(1 - 0.004 / 8, 9);
        // Only up and down, and nothing well away from the mouth.
        expect(warp(corners[0])[0]).toBe(-0.02);
        const far: V3 = [0.02, 1.05, 0];
        expect(warp(far)).toBe(far);
    });

    it("turns them up when asked the other way", () => {
        const warp = mouthBendWarp(corners, -0.003);
        expect(warp(corners[0])[1]).toBeCloseTo(1.003, 9);
    });
});

/**
 * A flat square of `side` by `side` vertices a centimetre apart, the
 * middle one raised by `peak`.
 */
function square(peak = 0, side = 5) {
    const position: number[] = [];
    const middle = (side - 1) / 2;
    for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++)
            position.push(
                i * 0.01,
                j * 0.01,
                i === middle && j === middle ? peak : 0
            );
    const indices: number[] = [];
    for (let j = 0; j + 1 < side; j++)
        for (let i = 0; i + 1 < side; i++) {
            const a = j * side + i;
            indices.push(a, a + 1, a + side + 1, a, a + side + 1, a + side);
        }
    /** Its vertices at least `rings` in from its edge. */
    const within = (rings: number) => {
        const found: number[] = [];
        for (let j = rings; j < side - rings; j++)
            for (let i = rings; i < side - rings; i++) found.push(j * side + i);
        return found;
    };
    return { position: Float32Array.from(position), indices, within };
}

describe("rounding a part of a surface off", () => {
    const peaked = () => square(0.01);
    const inner = [6, 7, 8, 11, 12, 13, 16, 17, 18];

    it("lowers a peak, more with every pass", () => {
        const once = peaked();
        surfacePatch(once.position, once.indices, inner).smooth(1);
        const thrice = peaked();
        surfacePatch(thrice.position, thrice.indices, inner).smooth(3);
        expect(once.position[12 * 3 + 2]).toBeLessThan(0.01);
        expect(once.position[12 * 3 + 2]).toBeGreaterThan(0);
        expect(thrice.position[12 * 3 + 2]).toBeLessThan(
            once.position[12 * 3 + 2]
        );
    });

    it("keeps the edge of what it is given where it was", () => {
        const { position, indices } = peaked();
        const before = Float32Array.from(position);
        const patch = surfacePatch(position, indices, inner);
        patch.smooth(4);
        // The middle nine were given; of those, only the one all of
        // whose neighbours were given may move.
        expect(patch.inner).toEqual([12]);
        expect(patch.all.slice().sort((a, b) => a - b)).toEqual(inner);
        for (let v = 0; v < 25; v++)
            if (v !== 12)
                for (let k = 0; k < 3; k++)
                    expect(position[v * 3 + k]).toBe(before[v * 3 + k]);
    });

    it("moves vertices that share a place as one", () => {
        const { position, indices } = peaked();
        // A second vertex at the peak, used by half its triangles.
        const doubled = Float32Array.from([...position, 0.02, 0.02, 0.01]);
        const split = indices.map((v, n) =>
            v === 12 && Math.floor(n / 3) % 2 ? 25 : v
        );
        surfacePatch(doubled, split, [...inner, 25]).smooth(2);
        for (let k = 0; k < 3; k++)
            expect(doubled[25 * 3 + k]).toBe(doubled[12 * 3 + k]);
        expect(doubled[12 * 3 + 2]).toBeLessThan(0.01);
    });
});

describe("putting a part of a surface on another shape", () => {
    // A slope that steepens to one side.
    const height = (_: number, x: number, y: number) =>
        4 * (x - 0.02) ** 2 + 0.2 * y;

    it("lays every vertex inside the part on it and holds its edge", () => {
        // Seven by seven; the part is all but the outermost ring, and
        // what is inside the part all but the next.
        const { position, indices, within } = square(0, 7);
        const before = Float32Array.from(position);
        const patch = surfacePatch(position, indices, within(1));
        const free = within(2);
        expect(patch.inner.slice().sort((a, b) => a - b)).toEqual(free);
        patch.settle(height, 8);
        for (let v = 0; v < 49; v++) {
            if (free.includes(v))
                expect(position[v * 3 + 2]).toBeCloseTo(
                    height(v, position[v * 3], position[v * 3 + 1]),
                    6
                );
            else
                for (let k = 0; k < 3; k++)
                    expect(position[v * 3 + k]).toBe(before[v * 3 + k]);
        }
    });

    it("slides its vertices along the surface to even them out", () => {
        const { position, indices, within } = square(0, 7);
        const patch = surfacePatch(position, indices, within(1));
        patch.settle(height, 8);
        // Seen from the front, something has moved off the grid it was
        // on, and nothing has left the part.
        let slid = 0;
        for (const v of within(2)) {
            slid = Math.max(
                slid,
                Math.abs(position[v * 3] - (v % 7) * 0.01),
                Math.abs(position[v * 3 + 1] - Math.floor(v / 7) * 0.01)
            );
            expect(position[v * 3]).toBeGreaterThan(0.01);
            expect(position[v * 3]).toBeLessThan(0.05);
        }
        expect(slid).toBeGreaterThan(0.0002);
        // With no passes they are only dropped onto it where they stood.
        const still = square(0, 7);
        surfacePatch(still.position, still.indices, still.within(1)).settle(
            height,
            0
        );
        expect(still.position[24 * 3]).toBe(Math.fround(0.03));
        expect(still.position[24 * 3 + 2]).toBeCloseTo(
            height(24, 0.03, 0.03),
            6
        );
    });

    it("keeps to its own upright what is told to", () => {
        const { position, indices, within } = square(0, 7);
        const patch = surfacePatch(position, indices, within(1));
        // The middle column: free to go up and down it, not off it.
        patch.settle(height, 8, (v) => v % 7 === 3);
        for (const v of within(2))
            if (v % 7 === 3) expect(position[v * 3]).toBe(Math.fround(0.03));
    });
});

describe("numbers that go with a part of a surface", () => {
    it("are made over across it from what its edge has", () => {
        const { position, indices, within } = square(0, 7);
        const part = within(1);
        const patch = surfacePatch(position, indices, part);
        const inside = new Set(within(2));
        // Along the part's edge, a number that goes up evenly from left
        // to right; inside, anything at all.
        const given = part.map((v) => (inside.has(v) ? 99 : (v % 7) * 10));
        const made = patch.inherit(given);
        // Inside it now runs evenly across as well.
        part.forEach((v, i) => expect(made[i]).toBeCloseTo((v % 7) * 10, 3));
    });

    it("are evened out over it, a little more each pass", () => {
        const { position, indices, within } = square(0, 7);
        const part = within(1);
        const patch = surfacePatch(position, indices, part);
        const spike = part.map((v) => (v === 24 ? 1 : 0));
        const of = (values: Float32Array, v: number) => values[part.indexOf(v)];
        const once = patch.even(spike, 1);
        const more = patch.even(spike, 4);
        expect(of(once, 24)).toBeCloseTo(0.5, 6);
        expect(of(once, 25)).toBeGreaterThan(0);
        expect(of(once, 8)).toBe(0);
        expect(of(more, 24)).toBeLessThan(of(once, 24));
        expect(of(more, 8)).toBeGreaterThan(0);
    });
});

describe("how sharply a part of a surface turns", () => {
    it("is nothing on a flat one and one over the radius on a ball", () => {
        // A cap of a ball of radius 20 mm, about its pole.
        const radius = 0.02;
        const position: number[] = [0, 0, radius];
        const normal: number[] = [0, 0, 1];
        const rings = 4;
        const around = 12;
        for (let ring = 1; ring <= rings; ring++)
            for (let k = 0; k < around; k++) {
                const tilt = ring * 0.12;
                const turn = (k / around) * Math.PI * 2;
                const n = [
                    Math.sin(tilt) * Math.cos(turn),
                    Math.sin(tilt) * Math.sin(turn),
                    Math.cos(tilt),
                ];
                position.push(...n.map((c) => c * radius));
                normal.push(...n);
            }
        const indices: number[] = [];
        for (let k = 0; k < around; k++)
            indices.push(0, 1 + k, 1 + ((k + 1) % around));
        for (let ring = 1; ring < rings; ring++)
            for (let k = 0; k < around; k++) {
                const a = 1 + (ring - 1) * around + k;
                const b = 1 + (ring - 1) * around + ((k + 1) % around);
                indices.push(a, a + around, b + around, a, b + around, b);
            }
        const inner = Array.from({ length: 1 + around }, (_, v) => v);
        const turn = surfacePatch(
            Float32Array.from(position),
            indices,
            inner
        ).turn(Float32Array.from(normal));
        for (const value of turn)
            expect(Math.abs(value - 1 / radius)).toBeLessThan(0.1 / radius);
        // The same cap pressed flat turns nowhere.
        const flat = position.map((c, i) => (i % 3 === 2 ? 0 : c));
        const level = normal.map((_, i) => (i % 3 === 2 ? 1 : 0));
        for (const value of surfacePatch(
            Float32Array.from(flat),
            indices,
            inner
        ).turn(Float32Array.from(level)))
            expect(Math.abs(value)).toBeLessThan(1e-6);
    });
});
