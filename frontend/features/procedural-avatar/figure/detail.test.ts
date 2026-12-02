import {
    bendOf,
    coarser,
    collapseOrder,
    collapseOrderAcrossSeams,
    goesWhole,
    type DetailInput,
} from "./detail";
import { NEVER, affordable, decodeCost, encodeCost } from "./format";

/** A square sheet of `n` by `n` vertices, a metre across, `lift`ed. */
function sheet(n: number, lift: (x: number, y: number) => number = () => 0) {
    const position = new Float32Array(n * n * 3);
    const indices: number[] = [];
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const [x, y] = [i / (n - 1), j / (n - 1)];
            position.set([x, y, lift(x, y)], (j * n + i) * 3);
            if (i === n - 1 || j === n - 1) continue;
            const a = j * n + i;
            indices.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
        }
    return { position, indices: Uint32Array.from(indices) };
}

/** A ball of the given radius: `rings` round it, `sides` to a ring. */
function ball(radius: number, rings = 10, sides = 14) {
    const position: number[] = [0, 0, radius];
    for (let r = 1; r < rings; r++)
        for (let s = 0; s < sides; s++) {
            const [polar, turn] = [
                (Math.PI * r) / rings,
                (2 * Math.PI * s) / sides,
            ];
            position.push(
                radius * Math.sin(polar) * Math.cos(turn),
                radius * Math.sin(polar) * Math.sin(turn),
                radius * Math.cos(polar)
            );
        }
    position.push(0, 0, -radius);
    const last = position.length / 3 - 1;
    const at = (r: number, s: number) => 1 + (r - 1) * sides + (s % sides);
    const indices: number[] = [];
    for (let s = 0; s < sides; s++) {
        indices.push(0, at(1, s), at(1, s + 1));
        indices.push(last, at(rings - 1, s + 1), at(rings - 1, s));
        for (let r = 1; r < rings - 1; r++)
            indices.push(
                at(r, s),
                at(r + 1, s),
                at(r, s + 1),
                at(r, s + 1),
                at(r + 1, s),
                at(r + 1, s + 1)
            );
    }
    return {
        position: Float32Array.from(position),
        indices: Uint32Array.from(indices),
    };
}

/** The triangles left for a view that can show nothing under `tolerance`. */
const left = (
    mesh: { indices: ArrayLike<number> },
    order: ReturnType<typeof collapseOrder>,
    tolerance: number
) => coarser(mesh.indices, order.parent, (v) => order.cost[v] <= tolerance);

describe("the order a mesh's vertices can go in", () => {
    it("lets a flat sheet go down to its corners for nothing", () => {
        const mesh = sheet(7);
        const order = collapseOrder(mesh);
        // Its corners hold its outline; nothing else is needed.
        const kept = left(mesh, order, 1e-7);
        expect(kept.length / 3).toBe(2);
        expect(new Set(kept)).toEqual(new Set([0, 6, 42, 48]));
        for (const corner of [0, 6, 42, 48])
            expect(order.cost[corner]).toBeGreaterThan(0.1);
    });

    it("keeps a bump until a view cannot show it", () => {
        // One vertex stands a centimetre off the sheet.
        const mesh = sheet(7);
        const peak = 3 * 7 + 3;
        mesh.position[peak * 3 + 2] = 0.01;
        const order = collapseOrder(mesh);
        expect(order.cost[peak]).toBeGreaterThan(0.004);
        expect(order.cost[peak]).toBeLessThan(0.0101);
        expect(left(mesh, order, 0.001)).toContain(peak);
        expect(left(mesh, order, 0.011)).not.toContain(peak);
    });

    it("never prices a vertex under one that went before it", () => {
        const mesh = ball(0.1);
        const order = collapseOrder(mesh);
        const count = mesh.position.length / 3;
        for (let v = 0; v < count; v++) {
            const into = order.parent[v];
            if (into === v) {
                expect(order.cost[v]).toBe(Infinity);
                continue;
            }
            // What it is folded into goes later, so costs no less.
            expect(order.cost[into]).toBeGreaterThanOrEqual(order.cost[v]);
        }
    });

    it("leaves a sound surface at every tolerance", () => {
        const mesh = ball(0.1);
        const order = collapseOrder(mesh);
        let before = Infinity;
        for (const tolerance of [0, 0.0005, 0.002, 0.005, 0.02, 0.05, 1]) {
            const kept = left(mesh, order, tolerance);
            expect(kept.length).toBeLessThanOrEqual(before);
            before = kept.length;
            const edges = new Map<string, number>();
            for (let t = 0; t < kept.length; t += 3) {
                const [a, b, c] = [kept[t], kept[t + 1], kept[t + 2]];
                // Only vertices that stay, three different ones.
                for (const v of [a, b, c])
                    expect(order.cost[v]).toBeGreaterThan(tolerance);
                expect(new Set([a, b, c]).size).toBe(3);
                // Still facing outwards.
                const p = (v: number, k: number) => mesh.position[v * 3 + k];
                const u = [0, 1, 2].map((k) => p(b, k) - p(a, k));
                const w = [0, 1, 2].map((k) => p(c, k) - p(a, k));
                const n = [
                    u[1] * w[2] - u[2] * w[1],
                    u[2] * w[0] - u[0] * w[2],
                    u[0] * w[1] - u[1] * w[0],
                ];
                expect(
                    n[0] * p(a, 0) + n[1] * p(a, 1) + n[2] * p(a, 2)
                ).toBeGreaterThan(0);
                for (const [from, to] of [
                    [a, b],
                    [b, c],
                    [c, a],
                ])
                    edges.set(
                        `${from} ${to}`,
                        (edges.get(`${from} ${to}`) || 0) + 1
                    );
            }
            // Closed: every edge is used once each way.
            for (const [edge, uses] of edges) {
                expect(uses).toBe(1);
                const [from, to] = edge.split(" ");
                expect(edges.get(`${to} ${from}`)).toBe(1);
            }
        }
        // The whole ball at first, and something of it to the last.
        expect(left(mesh, order, 0).length).toBe(mesh.indices.length);
        expect(before).toBeGreaterThanOrEqual(12);
        expect(before).toBeLessThan(mesh.indices.length / 8);
    });

    it("costs about what the surface moves by", () => {
        // Folding a ring of a ball away leaves chords for arcs: no vertex
        // goes for much less than a chord's sag, and half are gone by a
        // few times that.
        const radius = 0.1;
        const mesh = ball(radius, 16, 24);
        const order = collapseOrder(mesh);
        const sag = radius * (1 - Math.cos(Math.PI / 24));
        const costs = Array.from(order.cost).filter((c) => c < Infinity);
        expect(Math.min(...costs)).toBeGreaterThan(sag * 0.2);
        costs.sort((a, b) => a - b);
        expect(costs[Math.floor(costs.length / 2)]).toBeLessThan(sag * 12);
    });

    it("keeps what it is told to, and holds an outline", () => {
        const mesh = sheet(7);
        const middle = 3 * 7 + 3;
        const locked = new Uint8Array(49);
        locked[middle] = 1;
        const order = collapseOrder({ ...mesh, locked });
        expect(order.cost[middle]).toBe(Infinity);
        expect(order.parent[middle]).toBe(middle);
        expect(left(mesh, order, 1)).toContain(middle);
        // A notch in the outline: its vertex goes only along the edge,
        // and for what the outline then loses.
        const notched = sheet(7);
        notched.position[3 * 3 + 1] = 0.05;
        const outline = collapseOrder(notched);
        expect(outline.parent[3]).toBeLessThan(7);
        expect(outline.cost[3]).toBeGreaterThan(0.04);
    });

    it("counts a floor and a doubt for a vertex", () => {
        const mesh = sheet(7);
        mesh.position[(3 * 7 + 3) * 3 + 2] = 0.01;
        const plain = collapseOrder(mesh);
        const least = new Float32Array(49);
        least[10] = 0.02;
        const doubt = new Float32Array(49).fill(1);
        doubt[3 * 7 + 3] = 3;
        const order = collapseOrder({ ...mesh, least, doubt });
        expect(order.cost[10]).toBeGreaterThanOrEqual(Math.fround(0.02));
        expect(order.cost[3 * 7 + 3]).toBeGreaterThan(
            plain.cost[3 * 7 + 3] * 2
        );
    });

    it("counts what an expression would move apart", () => {
        // Flat at rest; one expression lifts a single vertex by 2 cm.
        const mesh = sheet(7);
        const lifted = 2 * 7 + 4;
        const morph = new Float32Array(49 * 3);
        morph[lifted * 3 + 2] = 0.02;
        const order = collapseOrder({ ...mesh, morphs: [morph] });
        expect(order.cost[lifted]).toBeGreaterThan(0.015);
        // Its neighbours can go, but not for nothing: the lift would
        // then spread over what they held.
        expect(order.cost[lifted + 1]).toBeGreaterThan(0.001);
        expect(collapseOrder(mesh).cost[lifted]).toBeLessThan(1e-6);
    });

    it("counts what a bending joint would move apart", () => {
        // A flat strip on two bones: the right half follows the second,
        // which turns about the strip's middle.
        const mesh = sheet(7);
        const input = (weightOf: (x: number) => number): DetailInput => ({
            ...mesh,
            skin: {
                joints: Float32Array.from({ length: 49 * 4 }, (_, i) =>
                    i % 4 === 1 ? 1 : 0
                ),
                weights: Float32Array.from({ length: 49 * 4 }, (_, i) => {
                    const second = weightOf(
                        mesh.position[Math.floor(i / 4) * 3]
                    );
                    return i % 4 === 0 ? 1 - second : i % 4 === 1 ? second : 0;
                }),
                parent: [-1, 0],
                pivot: [0, 0.5, 0, 0.5, 0.5, 0],
            },
        });
        // Weights that run evenly across cost nothing to thin out: the
        // sheet goes down to its corners.
        const even = collapseOrder(input((x) => x));
        expect(left(mesh, even, 1e-6).length / 3).toBe(2);
        // Weights that change all at once in the middle do. Along the
        // line of the change vertices can still go for nothing, but its
        // two ends on either edge are what keep the bend where it is.
        const sharp = collapseOrder(input((x) => (x > 0.55 ? 1 : 0)));
        const kept = new Set(left(mesh, sharp, 1e-6));
        for (const end of [3, 4, 6 * 7 + 3, 6 * 7 + 4]) {
            expect(kept.has(end)).toBe(true);
            expect(sharp.cost[end]).toBeGreaterThan(0.01);
        }
        expect(kept.size).toBe(8);
    });

    it("counts a joint's bend for as far as that joint goes", () => {
        // The strip of the test above, its weights changing all at once.
        const mesh = sheet(7);
        const bent = (bend?: number[]) =>
            collapseOrder({
                ...mesh,
                skin: {
                    joints: Float32Array.from({ length: 49 * 4 }, (_, i) =>
                        i % 4 === 1 ? 1 : 0
                    ),
                    weights: Float32Array.from({ length: 49 * 4 }, (_, i) => {
                        const second =
                            mesh.position[Math.floor(i / 4) * 3] > 0.55 ? 1 : 0;
                        return i % 4 === 0
                            ? 1 - second
                            : i % 4 === 1
                            ? second
                            : 0;
                    }),
                    parent: [-1, 0],
                    pivot: [0, 0.5, 0, 0.5, 0.5, 0],
                    bend,
                },
            });
        // Two thirds of a turn either way, said or not; a chord of a
        // metre for sixty degrees, and none for a joint that is stiff.
        expect(bendOf(120)).toBeCloseTo(Math.sqrt(3), 6);
        expect(bendOf(60)).toBeCloseTo(1, 6);
        const end = 3;
        const [whole, said, small, stiff] = [
            bent(),
            bent([bendOf(120), bendOf(120)]),
            bent([bendOf(120), bendOf(30)]),
            bent([bendOf(120), 0]),
        ];
        expect(said.cost[end]).toBeCloseTo(whole.cost[end], 6);
        // What keeps the bend where it is costs by how far it bends.
        expect(small.cost[end] / whole.cost[end]).toBeCloseTo(
            bendOf(30) / bendOf(120),
            3
        );
        expect(stiff.cost[end]).toBeLessThan(1e-6);
    });

    it("folds a vertex only into one that is everything it is", () => {
        // A flat sheet in two halves: nothing of one half goes into the
        // other, and the line between them, which is both, goes only
        // along itself.
        const mesh = sheet(7);
        const kinds = Uint8Array.from({ length: 49 }, (_, v) =>
            v % 7 < 3 ? 1 : v % 7 > 3 ? 2 : 3
        );
        const order = collapseOrder({ ...mesh, kinds });
        for (let v = 0; v < 49; v++) {
            if (order.parent[v] === v) continue;
            expect(kinds[v] & ~kinds[order.parent[v]]).toBe(0);
        }
        // It still goes down to its corners and the ends of the line.
        const kept = new Set(left(mesh, order, 1e-6));
        expect([...kept].sort((a, b) => a - b)).toEqual([0, 3, 6, 42, 45, 48]);
        // Without kinds the line is nothing, and its ends go too.
        expect(new Set(left(mesh, collapseOrder(mesh), 1e-6)).size).toBe(4);
    });

    describe("across seams", () => {
        /**
         * A ball whose top half and bottom half are cut apart along its
         * middle ring: the ring's vertices are there twice, once for
         * each half, in one place.
         */
        const halves = () => {
            const [rings, sides] = [10, 14];
            const whole = ball(0.1, rings, sides);
            const count = whole.position.length / 3;
            const ring = (v: number) => v >= 1 + 4 * sides && v < 1 + 5 * sides;
            const twin = new Map<number, number>();
            const position = Array.from(whole.position);
            for (let v = 0; v < count; v++)
                if (ring(v)) {
                    twin.set(v, position.length / 3);
                    position.push(...whole.position.subarray(v * 3, v * 3 + 3));
                }
            // The lower half uses the copies.
            const indices = Array.from(whole.indices);
            for (let t = 0; t < indices.length; t += 3) {
                const lower = [0, 1, 2].some(
                    (k) => whole.position[indices[t + k] * 3 + 2] < -0.011
                );
                if (lower)
                    for (let k = 0; k < 3; k++)
                        indices[t + k] =
                            twin.get(indices[t + k]) ?? indices[t + k];
            }
            const same = Uint32Array.from(
                { length: position.length / 3 },
                (_, v) => v
            );
            for (const [first, copy] of twin) same[copy] = first;
            return {
                mesh: {
                    position: Float32Array.from(position),
                    indices: Uint32Array.from(indices),
                },
                same,
                twin,
                whole,
            };
        };

        it("holds a seam's two sides for ever when it is left as two edges", () => {
            const { mesh, twin } = halves();
            const order = collapseOrder(mesh);
            // Along the seam a vertex can still go, but its two sides
            // are two meshes that only touch: by the coarsest each has
            // the three corners of its own edge left, and no fewer.
            const kept = new Set(left(mesh, order, 1));
            expect([...twin.keys()].filter((v) => kept.has(v))).toHaveLength(3);
            expect([...twin.values()].filter((v) => kept.has(v))).toHaveLength(
                3
            );
        });

        it("thins a seam as the one surface it is, both sides alike", () => {
            const { mesh, same, twin, whole } = halves();
            const order = collapseOrderAcrossSeams(mesh, same);
            const plain = collapseOrder(whole);
            // Each side of the seam goes when the other does...
            for (const [first, copy] of twin) {
                expect(order.cost[copy]).toBe(order.cost[first]);
                // ...as it would with no seam there at all...
                expect(order.cost[first]).toBeCloseTo(plain.cost[first], 6);
                if (order.parent[first] === first) continue;
                // ...and into the same place.
                const [a, b] = [order.parent[first], order.parent[copy]];
                expect(same[a]).toBe(same[b]);
            }
            // So at every tolerance the two halves still meet: no edge
            // is left that only one triangle uses.
            for (const tolerance of [0.001, 0.005, 0.02, 1]) {
                const kept = left(mesh, order, tolerance);
                const uses = new Map<string, number>();
                for (let t = 0; t < kept.length; t += 3)
                    for (let k = 0; k < 3; k++) {
                        const [a, b] = [
                            same[kept[t + k]],
                            same[kept[t + ((k + 1) % 3)]],
                        ].sort((x, y) => x - y);
                        uses.set(`${a} ${b}`, (uses.get(`${a} ${b}`) || 0) + 1);
                    }
                expect([...uses.values()].every((n) => n === 2)).toBe(true);
                // And as few triangles as the ball without a seam has.
                expect(kept.length).toBe(left(whole, plain, tolerance).length);
            }
        });

        it("keeps a seam between two kinds, each side going into its own", () => {
            const { mesh, same, twin } = halves();
            const copies = new Set(twin.values());
            const lower = new Set<number>(copies);
            for (let v = 0; v < mesh.position.length / 3; v++)
                if (mesh.position[v * 3 + 2] < -0.011) lower.add(v);
            const kinds = Uint8Array.from(
                { length: mesh.position.length / 3 },
                (_, v) => (lower.has(v) ? 2 : 1)
            );
            const order = collapseOrderAcrossSeams({ ...mesh, kinds }, same);
            for (let v = 0; v < kinds.length; v++)
                if (order.parent[v] !== v)
                    expect(kinds[order.parent[v]]).toBe(kinds[v]);
            // A vertex of the seam goes only along it.
            for (const [first, copy] of twin)
                for (const v of [first, copy])
                    if (order.parent[v] !== v)
                        expect(
                            twin.has(same[order.parent[v]]) ||
                                copies.has(order.parent[v])
                        ).toBe(true);
        });

        it("is the plain order for a mesh with no seams", () => {
            const mesh = ball(0.1);
            const same = Uint32Array.from(
                { length: mesh.position.length / 3 },
                (_, v) => v
            );
            const [a, b] = [
                collapseOrderAcrossSeams(mesh, same),
                collapseOrder(mesh),
            ];
            expect(Array.from(a.parent)).toEqual(Array.from(b.parent));
            expect(Array.from(a.cost)).toEqual(Array.from(b.cost));
        });
    });

    it("has a part go whole once it is too small to show", () => {
        // A ball: the order never closes it up.
        const mesh = ball(0.01);
        const count = mesh.position.length / 3;
        const order = collapseOrder(mesh);
        expect(left(mesh, order, 1).length).toBeGreaterThanOrEqual(12);
        // Told to, it is gone for a view that shows no less than 3 cm,
        // every vertex of it, and as it was for a view that shows more.
        const all = Array.from({ length: count }, (_, v) => v);
        const before = left(mesh, order, 0.02).length;
        // (Into a vertex the order itself keeps: nothing changes before.)
        const last = all.find((v) => order.cost[v] === Infinity);
        goesWhole(order, all, last, 0.03, false);
        expect(left(mesh, order, 0.02).length).toBe(before);
        expect(left(mesh, order, Math.fround(0.03)).length).toBe(0);
        for (let v = 0; v < count; v++)
            expect(order.cost[v]).toBeLessThanOrEqual(Math.fround(0.03));
        // What it went into stands for itself.
        expect(order.parent[last]).toBe(last);
        // A part of a mesh: what joined it to the rest closes on the
        // vertex it goes into, which stays.
        const cap = collapseOrder(mesh);
        const top = all.filter((v) => mesh.position[v * 3 + 2] > 0.004);
        const into = top[top.length - 1];
        goesWhole(cap, top, into, 0.001);
        expect(cap.cost[into]).toBe(Infinity);
        // (A cost is kept to seven figures.)
        const kept = left(mesh, cap, Math.fround(0.001));
        const used = new Set(kept);
        expect(top.filter((v) => used.has(v))).toEqual([into]);
        // Still closed: every edge has its two triangles.
        const uses = new Map<string, number>();
        for (let t = 0; t < kept.length; t += 3)
            for (let k = 0; k < 3; k++) {
                const [a, b] = [kept[t + k], kept[t + ((k + 1) % 3)]].sort(
                    (x, y) => x - y
                );
                uses.set(`${a} ${b}`, (uses.get(`${a} ${b}`) || 0) + 1);
            }
        expect([...uses.values()].every((n) => n === 2)).toBe(true);
    });

    it("counts a change of shade over the patch it changes", () => {
        const mesh = sheet(7);
        const light = new Float32Array(49).fill(1);
        const dark = 3 * 7 + 3;
        light[dark] = 0;
        const order = collapseOrder({
            ...mesh,
            fields: [{ data: light, width: 1, shade: 1 }],
        });
        // Black to white over the patch round it, and that patch is
        // most of the sheet by the time it is the dark one's turn.
        expect(order.cost[dark]).toBeGreaterThan(0.2);
        expect(order.cost[dark]).toBeLessThan(0.75);
        // Without it the sheet is of one shade and goes for nothing.
        expect(collapseOrder(mesh).cost[dark]).toBeLessThan(1e-6);
        // Something drawn in another place counts as that distance.
        const placed = collapseOrder({
            ...mesh,
            fields: [{ data: light, width: 1, place: 0.003 }],
        });
        expect(placed.cost[dark]).toBeCloseTo(0.003, 4);
    });
});

describe("a cost as a file stores it", () => {
    it("is never stored as less than it is, and close above", () => {
        for (const metres of [1e-7, 2.5e-6, 0.00025, 0.001, 0.0123, 0.5, 30]) {
            const back = decodeCost(encodeCost(metres));
            expect(back).toBeGreaterThanOrEqual(metres * (1 - 1e-12));
            expect(back).toBeLessThan(metres * 1.0005);
        }
        expect(encodeCost(0)).toBe(0);
        expect(encodeCost(Infinity)).toBe(NEVER);
        expect(decodeCost(NEVER)).toBe(Infinity);
        // However dear, a vertex that can go is not mistaken for one
        // that never does.
        expect(encodeCost(1e9)).toBe(NEVER - 1);
    });

    it("is affordable to exactly the views that can do without it", () => {
        for (const metres of [3e-6, 0.0004, 0.002, 0.07]) {
            const stored = encodeCost(metres);
            expect(stored).toBeLessThanOrEqual(affordable(metres * 1.001));
            expect(stored).toBeGreaterThan(affordable(metres * 0.999));
        }
        expect(affordable(0)).toBe(-1);
        expect(affordable(1e12)).toBe(NEVER - 1);
    });
});
