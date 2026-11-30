/** @jest-environment node */
import { readFileSync } from "fs";
import path from "path";
import { TriangleTree } from "./bake";
import {
    HAIRLINE,
    HAIRLINE_ROUND,
    arch,
    buildHair,
    growGroup,
    growHair,
    hairlineAt,
    layLocks,
    locksOf,
    mulberry,
    packLock,
    scalpOf,
    turnOf,
    unpackLock,
    way,
    type HairCut,
    type HairMesh,
    type LockGroup,
} from "./hair";
import { HAIR_CUTS, cutOf } from "./hairCuts";
import type { V3 } from "./shape";

/**
 * A head to try hair on: a ball 9 cm across its radius, its middle 10 cm
 * above its joint, facing -z with its left at +x as a figure does.
 */
function ballHead(radius = 0.09, lumps = 0) {
    const positions: number[] = [];
    const indices: number[] = [];
    const [rows, round] = [24, 48];
    const centre: V3 = [0, 1.6, 0];
    for (let row = 0; row <= rows; row++)
        for (let k = 0; k < round; k++) {
            const up = (row / rows) * Math.PI - Math.PI / 2;
            const about = (k / round) * Math.PI * 2;
            const far =
                radius * (1 + lumps * Math.sin(about * 3) * Math.cos(up));
            positions.push(
                centre[0] + Math.sin(about) * Math.cos(up) * far,
                centre[1] + Math.sin(up) * far,
                centre[2] + Math.cos(about) * Math.cos(up) * far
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
    // Its joint under its middle, its eyes in front of that and above.
    const joint: V3 = [0, centre[1] - 0.105, 0];
    const eyes: V3 = [0, joint[1] + 0.0626, -0.0313];
    return { tree, centre, radius, scalp: scalpOf(tree, joint, eyes, 1, -1) };
}

/** How much room a closed mesh takes up: less than none if inside out. */
function volume(mesh: HairMesh, from = 0, to = mesh.index.length) {
    let total = 0;
    const at = (v: number) => [
        mesh.position[v * 3],
        mesh.position[v * 3 + 1],
        mesh.position[v * 3 + 2],
    ];
    for (let i = from; i < to; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at(mesh.index[i + k]));
        total +=
            (a[0] * (b[1] * c[2] - b[2] * c[1]) +
                a[1] * (b[2] * c[0] - b[0] * c[2]) +
                a[2] * (b[0] * c[1] - b[1] * c[0])) /
            6;
    }
    return total;
}

/**
 * Where a place of a grown lock is, on the head locks are combed over: a
 * ball of size 1 whose skin runs straight down below sixty degrees
 * under its middle, as a real head's is taken to.
 */
const placeOf = (point: { way: V3; off: number }): V3 => {
    const beside = Math.hypot(point.way[0], point.way[2]);
    const skin =
        point.way[1] >= -Math.sin(Math.PI / 3)
            ? 1
            : Math.cos(Math.PI / 3) / Math.max(0.2, beside);
    return point.way.map((c) => c * (skin + point.off)) as V3;
};

const GROUP: LockGroup = {
    count: 12,
    roots: { round: [-60, 60], up: [30, 70] },
    comb: [0, -1, 0.4],
    length: 0.9,
    width: 0.12,
};

describe("the hair generator's file", () => {
    it("brings in nothing but types, so the tools can load it as it is", () => {
        // tasks/avatar-figure's lock reader runs this file under Node,
        // which finds no module by a name without its ending.
        const source = readFileSync(path.join(__dirname, "hair.ts"), "utf8");
        const imports = source.match(/^import .*$/gm) ?? [];
        expect(imports.length).toBeGreaterThan(0);
        for (const line of imports) expect(line).toMatch(/^import type /);
    });
});

describe("ways about a head", () => {
    it("are told round and up, or over and aside", () => {
        // Straight ahead, over the left ear, behind, on top.
        expect(way(0, 0)).toEqual([0, 0, 1]);
        expect(way(90, 0)[0]).toBeCloseTo(1, 12);
        expect(way(180, 0)[2]).toBeCloseTo(-1, 12);
        expect(way(37, 90)[1]).toBeCloseTo(1, 12);
        for (const [round, up] of [
            [10, 20],
            [-120, -35],
            [170, 62],
        ]) {
            const [r, u] = turnOf(way(round, up));
            expect(r).toBeCloseTo(round, 9);
            expect(u).toBeCloseTo(up, 9);
        }
        // Along a parting: ahead, on top, behind; and down to the left.
        expect(arch(0, 0)[2]).toBeCloseTo(1, 12);
        expect(arch(90, 0)[1]).toBeCloseTo(1, 12);
        expect(arch(180, 0)[2]).toBeCloseTo(-1, 12);
        expect(arch(90, 90)[0]).toBeCloseTo(1, 12);
        expect(arch(90, -30)[0]).toBeCloseTo(-0.5, 12);
    });
});

describe("a head measured for hair", () => {
    it("has its middle and its size found from its joint and its eyes", () => {
        const head = ballHead();
        for (let k = 0; k < 3; k++)
            expect(head.scalp.centre[k]).toBeCloseTo(head.centre[k], 3);
        expect(head.scalp.size).toBeCloseTo(head.radius, 3);
        // Its skin is where it is, whichever way is looked.
        for (const d of [way(0, 0), way(75, 40), way(-150, -10), way(0, 90)]) {
            expect(head.scalp.skin(d)).toBeCloseTo(head.radius, 3);
            expect(head.scalp.exactly(d)).toBeCloseTo(head.radius, 3);
        }
        // A place is told in the head's own axes: its left is +x here,
        // and forwards -z.
        const left = head.scalp.at([1, 0, 0], 0.2);
        expect(left[0]).toBeCloseTo(head.centre[0] + 0.2, 6);
        const ahead = head.scalp.at([0, 0, 1], 0.2);
        expect(ahead[2]).toBeCloseTo(head.centre[2] - 0.2, 6);
    });

    it("smooths its skin for hair to lie by, and keeps it exact as well", () => {
        const head = ballHead(0.09, 0.08);
        // Three lumps round it: 7 mm out at each.
        const lump = way(30, 0);
        expect(head.scalp.exactly(lump)).toBeCloseTo(0.09 * 1.08, 3);
        expect(head.scalp.skin(lump)).toBeLessThan(0.09 * 1.075);
        expect(head.scalp.skin(lump)).toBeGreaterThan(0.09 * 1.02);
    });

    it("carries its skin straight down below the nape", () => {
        const head = ballHead();
        // Down to sixty degrees under its middle the skin is the
        // head's own; below that it is taken as a wall straight down
        // from there, not a ball's underside.
        expect(head.scalp.skin(way(40, -50))).toBeCloseTo(0.09, 3);
        const low = way(40, -75);
        const out = head.scalp.skin(low) * Math.cos((75 * Math.PI) / 180);
        expect(out).toBeCloseTo(0.09 * Math.cos((60 * Math.PI) / 180), 3);
    });
});

describe("a hairline", () => {
    it("runs through its eight places and no further than them", () => {
        HAIRLINE_ROUND.forEach((round, i) => {
            expect(hairlineAt(HAIRLINE, round)).toBeCloseTo(HAIRLINE.up[i], 9);
            // The same on the other side, and round and round.
            expect(hairlineAt(HAIRLINE, -round)).toBeCloseTo(HAIRLINE.up[i], 9);
            expect(hairlineAt(HAIRLINE, 360 - round)).toBeCloseTo(
                HAIRLINE.up[i],
                9
            );
        });
        // Between two places it stays between them.
        for (let i = 0; i + 1 < HAIRLINE_ROUND.length; i++)
            for (let t = 0.1; t < 1; t += 0.2) {
                const [from, to] = [HAIRLINE_ROUND[i], HAIRLINE_ROUND[i + 1]];
                const at = hairlineAt(HAIRLINE, from + (to - from) * t);
                const [a, b] = [HAIRLINE.up[i], HAIRLINE.up[i + 1]];
                expect(at).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
                expect(at).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
            }
        // High over the brow; a point in front of the ear that is
        // lower than the hair over the ear, and the nape lowest of all.
        const [front, , , sideburn, , ear, , nape] = HAIRLINE.up;
        expect(front).toBeGreaterThan(10);
        expect(sideburn).toBeLessThan(ear - 20);
        expect(nape).toBeLessThan(sideburn);
    });
});

describe("locks grown from a group", () => {
    it("are as many as asked, the same each time, from roots in the patch", () => {
        const locks = growGroup(GROUP, 0, mulberry(5));
        expect(locks).toHaveLength(12);
        expect(growGroup(GROUP, 0, mulberry(5))).toEqual(locks);
        expect(growGroup(GROUP, 0, mulberry(6))).not.toEqual(locks);
        for (const lock of locks) {
            const [round, up] = turnOf(lock.points[0].way);
            expect(Math.abs(round)).toBeLessThanOrEqual(60 + 1e-6);
            expect(up).toBeGreaterThanOrEqual(30 - 1e-6);
            expect(up).toBeLessThanOrEqual(70 + 1e-6);
            // On the scalp at the root, and nowhere inside the head.
            for (const point of lock.points)
                expect(point.off).toBeGreaterThan(0);
            expect(lock.points[0].off).toBeLessThan(0.1);
            // Widest part way along, a point at the tip.
            const widths = lock.points.map((point) => point.width);
            expect(Math.max(...widths)).toBeGreaterThan(widths[0]);
            expect(widths[widths.length - 1]).toBeLessThan(0.002);
        }
        // Grown again on the other side, as in a mirror.
        const both = growGroup(
            {
                ...GROUP,
                roots: { round: [20, 60], up: [30, 70] },
                mirror: true,
            },
            0,
            mulberry(5)
        );
        expect(both).toHaveLength(24);
        expect(both.filter((lock) => lock.points[0].way[0] > 0)).toHaveLength(
            12
        );
    });

    it("go the way they are combed, as long as asked", () => {
        const length = (points: { way: V3; off: number }[]) => {
            let total = 0;
            for (let i = 1; i < points.length; i++) {
                const [a, b] = [points[i - 1], points[i]].map((p) =>
                    p.way.map((c) => c * (1 + p.off))
                );
                total += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
            }
            return total;
        };
        const still = { ...GROUP, vary: 0 };
        const down = growGroup(still, 0, mulberry(1));
        for (const lock of down) {
            const [root, tip] = [lock.points[0], lock.points.at(-1)];
            // Its tip is lower than its root, and it is about as long
            // as asked (measured through a few places, a little less).
            expect(tip.way[1] * (1 + tip.off)).toBeLessThan(
                root.way[1] * (1 + root.off) - 0.3
            );
            expect(length(lock.points)).toBeGreaterThan(0.8);
            expect(length(lock.points)).toBeLessThanOrEqual(0.9 + 1e-9);
        }
        // Combed back, they end behind where they began.
        const back = growGroup(
            { ...still, comb: [0, 0, -1], length: 1.2 },
            0,
            mulberry(1)
        );
        for (const lock of back)
            expect(lock.points.at(-1).way[2]).toBeLessThan(
                lock.points[0].way[2] - 0.5
            );
        // Cut longer at one edge of the patch than at the other, each
        // is as long as where its root lies between the two asks.
        const graded = growGroup(
            { ...still, length: [0.5, 1.1] },
            0,
            mulberry(1)
        );
        for (const lock of graded) {
            const [round] = turnOf(lock.points[0].way);
            const asked = 0.5 + (0.6 * (round + 60)) / 120;
            expect(length(lock.points)).toBeGreaterThan(asked * 0.87);
            expect(length(lock.points)).toBeLessThanOrEqual(asked + 1e-9);
        }
        expect(
            Math.max(...graded.map((lock) => length(lock.points)))
        ).toBeGreaterThan(
            Math.min(...graded.map((lock) => length(lock.points))) + 0.35
        );
        // Lifted, they stand off the head; with body, further.
        const off = (group: LockGroup) =>
            Math.max(
                ...growGroup(group, 0, mulberry(1)).flatMap((lock) =>
                    lock.points.slice(0, 4).map((point) => point.off)
                )
            );
        expect(off({ ...still, lift: 1, turn: 0.1 })).toBeGreaterThan(
            off(still) + 0.2
        );
        expect(off({ ...still, body: 0.3 })).toBeGreaterThan(off(still) + 0.2);
    });

    it("can wave, curl and flick", () => {
        const still = { ...GROUP, vary: 0, count: 1 };
        const spread = (group: LockGroup) => {
            const [lock] = growGroup(group, 0, mulberry(1));
            return lock.points.map((point) =>
                point.way.map((c) => c * (1 + point.off))
            );
        };
        const plain = spread(still);
        const waved = spread({ ...still, wave: [0.1, 1.5] });
        const far = (a: number[], b: number[]) =>
            Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        // The root is held; further along it swings as far as asked.
        expect(far(plain[0], waved[0])).toBeLessThan(1e-9);
        const swings = plain.map((p, i) => far(p, waved[i]));
        expect(Math.max(...swings)).toBeGreaterThan(0.05);
        expect(Math.max(...swings)).toBeLessThanOrEqual(0.1 + 1e-9);
        // A flick turns the tip away from the head.
        const flicked = spread({ ...still, flick: 1 });
        expect(Math.hypot(...flicked.at(-1))).toBeGreaterThan(
            Math.hypot(...plain.at(-1)) + 0.05
        );
        const curled = spread({ ...still, curl: [0.08, 1.5] });
        expect(
            Math.max(...plain.map((p, i) => far(p, curled[i])))
        ).toBeGreaterThan(0.08);
        // A lock that winds more is said in more places.
        expect(spread({ ...still, curl: [0.08, 3] }).length).toBeGreaterThan(
            plain.length
        );
    });

    it("are held to the head, or left to stand off it", () => {
        const long = { ...GROUP, vary: 0, count: 6, length: 2.2 };
        const tips = (group: LockGroup) =>
            growGroup(group, 0, mulberry(1)).map((lock) =>
                placeOf(lock.points.at(-1))
            );
        // Held, a long lock combed down runs round the head to its
        // widest and hangs straight from there: it does not wrap under
        // the head, nor fly off it.
        for (const tip of tips({ ...long, comb: [0, -1, 0], hold: 1 })) {
            expect(tip[1]).toBeLessThan(-0.9);
            expect(Math.hypot(tip[0], tip[2])).toBeLessThan(1.25);
            expect(Math.hypot(tip[0], tip[2])).toBeGreaterThan(0.95);
        }
        // Hair that lies on the skin does wrap under it: rooted low on
        // the head, it keeps to the head all the way.
        const lying = growGroup(
            {
                ...GROUP,
                vary: 0,
                count: 4,
                roots: { round: [140, 220], up: [-20, -10] },
                comb: [0, -1, 0],
                length: 0.5,
                hold: 1,
                lie: true,
            },
            0,
            mulberry(1)
        );
        for (const lock of lying)
            for (const point of lock.points)
                expect(point.off).toBeLessThan(0.12);
        // Not held and lifted, it stands away from the head.
        for (const tip of tips({
            ...long,
            length: 0.8,
            comb: [0, 1, 0],
            fan: 1,
            lift: 1,
            turn: 0.1,
            hold: 0,
        }))
            expect(Math.hypot(...tip)).toBeGreaterThan(1.6);
        // With body, held hair lies that much further off the head.
        const high = (group: LockGroup) =>
            Math.max(
                ...growGroup(group, 0, mulberry(1)).flatMap((lock) =>
                    lock.points.map((point) => point.off)
                )
            );
        const flat = { ...long, length: 1, comb: [0, 0, -1] as V3, hold: 1 };
        expect(high({ ...flat, body: 0.3 })).toBeGreaterThan(high(flat) + 0.2);
        expect(high({ ...flat, body: 0.3 })).toBeLessThan(0.5);
    });

    it("lie over the locks they are combed onto, row on row like bricks", () => {
        const group: LockGroup = {
            ...GROUP,
            vary: 0,
            count: 12,
            roots: { round: [-60, 60], up: [20, 80] },
            comb: [0, -1, 0],
            stack: 0.1,
        };
        const locks = growGroup(group, 0, mulberry(1));
        const rooted = locks.map((lock) => ({
            up: turnOf(lock.points[0].way)[1],
            round: turnOf(lock.points[0].way)[0],
            off: lock.points[0].off,
        }));
        // Combed down: the higher a lock's root, the higher it lies.
        const [top, bottom] = [
            rooted.reduce((a, b) => (b.up > a.up ? b : a)),
            rooted.reduce((a, b) => (b.up < a.up ? b : a)),
        ];
        expect(top.off - bottom.off).toBeCloseTo(0.1, 6);
        // No two rows' roots are in line.
        const rows = new Map<number, number[]>();
        for (const root of rooted) {
            const row = Math.round(root.up);
            rows.set(row, [...(rows.get(row) ?? []), Math.round(root.round)]);
        }
        const [first, second] = [...rows.values()];
        expect(first.length).toBeGreaterThan(1);
        for (const round of first) expect(second).not.toContain(round);
    });

    it("can be tied: gathered to a place, and rooted at one", () => {
        const gathered = growGroup(
            {
                ...GROUP,
                count: 10,
                roots: { over: [20, 120], aside: [-70, 70] },
                gather: [180, 20],
                length: 3,
                vary: 0.1,
            },
            0,
            mulberry(2)
        );
        const tie = way(180, 20);
        for (const lock of gathered) {
            const tip = lock.points.at(-1);
            // Each ends at the place, however far it had to come, and
            // on the head all the way.
            for (let k = 0; k < 3; k++)
                expect(tip.way[k]).toBeCloseTo(tie[k], 1);
            for (const point of lock.points)
                expect(point.off).toBeLessThan(0.2);
        }
        const tail = growGroup(
            {
                ...GROUP,
                count: 6,
                roots: { at: [180, 20], within: 5 },
                comb: [0, -1, -0.5],
                lift: 0.9,
                hold: 0,
                fall: 1,
            },
            0,
            mulberry(2)
        );
        expect(tail).toHaveLength(6);
        for (const lock of tail) {
            const [round, up] = turnOf(lock.points[0].way);
            expect(Math.abs(Math.abs(round) - 180)).toBeLessThanOrEqual(5.01);
            expect(Math.abs(up - 20)).toBeLessThanOrEqual(5.01);
            // Let go, it falls.
            expect(placeOf(lock.points.at(-1))[1]).toBeLessThan(
                placeOf(lock.points[0])[1] - 0.5
            );
        }
    });

    it("come to a point, or are cut across", () => {
        const widths = (group: LockGroup) =>
            growGroup(
                { ...group, vary: 0, count: 1 },
                0,
                mulberry(1)
            )[0].points.map((point) => point.width);
        expect(widths(GROUP).at(-1)).toBeLessThan(0.001);
        const cut = widths({ ...GROUP, tip: 0.8 });
        expect(cut.at(-1)).toBeCloseTo(GROUP.width * 0.8, 6);
        // Half way from its widest to its tip it has kept most of its
        // width, as a leaf does; tapered, it has lost half by then.
        const belly = 3 / 7;
        expect(widths({ ...GROUP, belly })[5]).toBeCloseTo(
            GROUP.width * Math.sqrt(0.75),
            6
        );
        expect(widths({ ...GROUP, belly, taper: 1 })[5]).toBeCloseTo(
            GROUP.width / 2,
            6
        );
        expect(widths({ ...GROUP, belly, taper: 1 }).at(-1)).toBeLessThan(
            0.001
        );
        // Its root as wide as said.
        expect(widths({ ...GROUP, root: 1 })[0]).toBeCloseTo(GROUP.width, 6);
        expect(widths({ ...GROUP, root: 0.4 })[0]).toBeCloseTo(
            GROUP.width * 0.4,
            6
        );
    });
});

describe("a lock given outright", () => {
    it("is kept as whole numbers, to within a tenth of a millimetre", () => {
        const [lock] = growGroup(GROUP, 0, mulberry(3));
        const packed = packLock(lock);
        expect(packed).toHaveLength(lock.points.length * 6);
        for (const n of packed) expect(Number.isInteger(n)).toBe(true);
        const back = unpackLock(packed);
        expect(back.group).toBe(-1);
        back.points.forEach((point, i) => {
            const was = lock.points[i];
            for (let k = 0; k < 3; k++)
                expect(point.way[k]).toBeCloseTo(was.way[k], 2);
            expect(point.off).toBeCloseTo(was.off, 4);
            expect(point.width).toBeCloseTo(was.width, 4);
            expect(point.outer).toBeCloseTo(was.outer, 4);
            expect(point.inner).toBeCloseTo(was.inner, 4);
        });
        expect(packLock(back)).toEqual(packed);
    });
});

describe("hair laid on a head and made into a mesh", () => {
    const cut: HairCut = { id: "try", name: "Try", groups: [GROUP] };

    it("lies on the head: roots in the scalp, the rest outside it", () => {
        const head = ballHead();
        const laid = layLocks(locksOf(cut), head.scalp);
        expect(laid).toHaveLength(12);
        const far = (p: V3) =>
            Math.hypot(
                p[0] - head.centre[0],
                p[1] - head.centre[1],
                p[2] - head.centre[2]
            );
        for (const lock of laid) {
            expect(far(lock.places[0])).toBeLessThan(head.radius);
            expect(far(lock.places[0])).toBeGreaterThan(head.radius - 0.004);
            for (const place of lock.places.slice(2))
                expect(far(place)).toBeGreaterThan(head.radius);
            // Widths in metres now: a ninth of a head each side.
            expect(Math.max(...lock.width)).toBeGreaterThan(0.007);
            expect(Math.max(...lock.width)).toBeLessThan(0.016);
        }
        // A bigger head, bigger hair: the same cut, the same way.
        const big = ballHead(0.12);
        const wider = layLocks(locksOf(cut), big.scalp);
        expect(Math.max(...wider[0].width)).toBeCloseTo(
            (Math.max(...laid[0].width) * 0.12) / 0.09,
            3
        );
    });

    it("is closed locks the right way out, with a cover under them", () => {
        const head = ballHead();
        const mesh = growHair(cut, head.scalp);
        expect(mesh.locks).toBe(12);
        expect(mesh.cover).toBeGreaterThan(200);
        const count = mesh.position.length / 3;
        expect(mesh.normal).toHaveLength(count * 3);
        expect(mesh.strand).toHaveLength(count * 4);
        expect(Math.max(...mesh.index)).toBe(count - 1);
        // Every normal is whole, and what each vertex says of itself is
        // within bounds.
        for (let v = 0; v < count; v++) {
            expect(
                Math.hypot(
                    mesh.normal[v * 3],
                    mesh.normal[v * 3 + 1],
                    mesh.normal[v * 3 + 2]
                )
            ).toBeCloseTo(1, 5);
            const [along, across, lock, open] = mesh.strand.subarray(
                v * 4,
                v * 4 + 4
            );
            expect(along).toBeGreaterThanOrEqual(0);
            expect(along).toBeLessThanOrEqual(1);
            expect(Math.abs(across)).toBeLessThanOrEqual(1);
            expect(lock).toBeGreaterThanOrEqual(0);
            expect(lock).toBeLessThan(1);
            expect(open).toBeGreaterThan(0);
            expect(open).toBeLessThanOrEqual(1);
        }
        // The locks take up room, counted the right way out; and so
        // does the cover, which with the head's middle makes a cap.
        const locks = mesh.index.length - mesh.cover * 3;
        expect(volume(mesh, 0, locks)).toBeGreaterThan(1e-6);
        const shifted: HairMesh = {
            ...mesh,
            position: mesh.position.map((c, i) => c - head.scalp.centre[i % 3]),
        };
        expect(volume(shifted, locks)).toBeGreaterThan(1e-4);
        // Normals face the way their triangles do.
        let agree = 0;
        for (let i = 0; i < mesh.index.length; i += 3) {
            const [a, b, c] = [0, 1, 2].map((k) => {
                const v = mesh.index[i + k];
                return [0, 1, 2].map((axis) => mesh.position[v * 3 + axis]);
            });
            const face = [
                (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
                (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
                (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
            ];
            let dots = 0;
            for (let k = 0; k < 3; k++) {
                const v = mesh.index[i + k];
                dots +=
                    face[0] * mesh.normal[v * 3] +
                    face[1] * mesh.normal[v * 3 + 1] +
                    face[2] * mesh.normal[v * 3 + 2];
            }
            if (dots > 0) agree++;
        }
        expect(agree / (mesh.index.length / 3)).toBeGreaterThan(0.95);
    });

    it("is made of fewer triangles for a view that shows less", () => {
        const head = ballHead();
        const wavy: HairCut = {
            ...cut,
            groups: [{ ...GROUP, wave: [0.06, 2.5] }],
        };
        const [fine, coarse, coarsest] = [1, 0.4, 0.15].map(
            (detail) => growHair(wavy, head.scalp, { detail }).index.length / 3
        );
        expect(coarse).toBeLessThan(fine * 0.8);
        expect(coarsest).toBeLessThan(coarse * 0.8);
        // No cover, if a cut wants none.
        expect(growHair({ ...cut, cover: false }, head.scalp).cover).toBe(0);
    });

    /** Hair with body, down all round a head from its top. */
    const full: HairCut = {
        ...cut,
        groups: [
            {
                ...GROUP,
                count: 30,
                roots: { round: [-170, 170], up: [30, 80] },
                comb: [0, -1, 0],
                body: 0.25,
                hold: 1,
            },
        ],
    };

    it("keeps the cover on the skin, or out in the hair's body", () => {
        const head = ballHead();
        const far = (mesh: HairMesh, v: number) =>
            Math.hypot(
                mesh.position[v * 3] - head.centre[0],
                mesh.position[v * 3 + 1] - head.centre[1],
                mesh.position[v * 3 + 2] - head.centre[2]
            );
        const covers = (mesh: HairMesh) => {
            const vertices = new Set<number>();
            for (
                let i = mesh.index.length - mesh.cover * 3;
                i < mesh.index.length;
                i++
            )
                vertices.add(mesh.index[i]);
            return [...vertices];
        };
        // On the scalp: a hair's breadth off the skin all over (a few
        // millimetres where its pieces are long), and nowhere under
        // it, though it is flat pieces on a round head.
        const flat = growHair(full, head.scalp);
        for (const v of covers(flat)) {
            expect(far(flat, v)).toBeGreaterThan(head.radius);
            expect(far(flat, v)).toBeLessThan(head.radius + 0.007);
        }
        for (
            let i = flat.index.length - flat.cover * 3;
            i < flat.index.length;
            i += 3
        ) {
            const middle = [0, 1, 2].map(
                (k) =>
                    (flat.position[flat.index[i] * 3 + k] +
                        flat.position[flat.index[i + 1] * 3 + k] +
                        flat.position[flat.index[i + 2] * 3 + k]) /
                        3 -
                    head.centre[k]
            );
            expect(Math.hypot(...middle)).toBeGreaterThan(head.radius);
        }
        // Full: raised into the hair where there is hair over it, most
        // of the way to the locks; still on the skin at the brow, which
        // these locks leave bare.
        const raised = growHair({ ...full, fill: 0.8 }, head.scalp);
        const heights = covers(raised).map((v) => far(raised, v) - head.radius);
        expect(Math.max(...heights)).toBeGreaterThan(0.012);
        expect(Math.max(...heights)).toBeLessThan(0.035);
        expect(Math.min(...heights)).toBeLessThan(0.007);
        expect(raised.cover).toBe(flat.cover);
    });

    it("leaves no open air under its locks, where it is full", () => {
        const head = ballHead();
        // Of the rings along the first half and a bit of each lock, the
        // part that have open air under their inner side, a millimetre
        // of it or more, before more hair: light shows under those
        // where they are seen against the sky.
        const open = (fill?: number) => {
            const mesh = growHair({ ...full, fill }, head.scalp);
            const hair = new TriangleTree(mesh.position, mesh.index);
            const at = (v: number) =>
                [0, 1, 2].map((k) => mesh.position[v * 3 + k]);
            const locks = Math.min(
                ...mesh.index.slice(mesh.index.length - mesh.cover * 3)
            );
            let [rings, airy] = [0, 0];
            for (let v = 0; v + 3 < locks; v++) {
                // A ring is an edge, the ridge, the other edge and the
                // inner side, at one place along its lock.
                const [along, across] = mesh.strand.subarray(v * 4, v * 4 + 2);
                if (
                    across !== 1 ||
                    mesh.strand[(v + 1) * 4 + 1] !== 0 ||
                    mesh.strand[(v + 2) * 4 + 1] !== -1 ||
                    mesh.strand[(v + 3) * 4 + 1] !== 0 ||
                    mesh.strand[(v + 3) * 4] !== along
                )
                    continue;
                if (along >= 0.05 && along <= 0.6) {
                    const [ridge, inner] = [at(v + 1), at(v + 3)];
                    const down = inner.map((c, k) => c - ridge[k]);
                    const thick = Math.hypot(down[0], down[1], down[2]);
                    const gap = hair.cast(
                        inner[0] + (down[0] / thick) * 2e-4,
                        inner[1] + (down[1] / thick) * 2e-4,
                        inner[2] + (down[2] / thick) * 2e-4,
                        down[0] / thick,
                        down[1] / thick,
                        down[2] / thick,
                        0.05
                    );
                    rings++;
                    if (gap > 0.001 && gap < 0.05) airy++;
                }
                v += 3;
            }
            expect(rings).toBeGreaterThan(100);
            return airy / rings;
        };
        // On a bare scalp these locks stand centimetres clear of it.
        expect(open()).toBeGreaterThan(0.85);
        // Full, the cover comes up to their edges; a little less full,
        // their inner sides go down to it.
        expect(open(1)).toBeLessThan(0.1);
        expect(open(0.75)).toBeLessThan(0.2);
    });

    it("lights sleek hair as one head of it", () => {
        const head = ballHead();
        // How far a lock's edges face away from its flat side.
        const turned = (sleek: number) => {
            const mesh = growHair(
                { ...cut, cover: false, groups: [{ ...GROUP, sleek }] },
                head.scalp
            );
            let [total, count] = [0, 0];
            for (let v = 0; v < mesh.position.length / 3; v++) {
                if (Math.abs(mesh.strand[v * 4 + 1]) !== 1) continue;
                const out = [0, 1, 2].map(
                    (k) => mesh.position[v * 3 + k] - head.centre[k]
                );
                const size = Math.hypot(...out);
                total += Math.abs(
                    (mesh.normal[v * 3] * out[0] +
                        mesh.normal[v * 3 + 1] * out[1] +
                        mesh.normal[v * 3 + 2] * out[2]) /
                        size
                );
                count++;
            }
            return total / count;
        };
        expect(turned(0)).toBeLessThan(0.35);
        expect(turned(0.9)).toBeGreaterThan(0.85);
    });

    it("leaves in the head what was put there, and nothing else", () => {
        const head = ballHead();
        const far = (p: V3) =>
            Math.hypot(
                p[0] - head.centre[0],
                p[1] - head.centre[1],
                p[2] - head.centre[2]
            );
        const point = (off: number) => ({
            way: way(40, 30),
            off,
            width: 0.1,
            outer: 0.03,
            inner: 0.03,
        });
        // A lock that starts deep in the head and comes out of it, as
        // one read off another model can; and one whose middle would
        // dip just under this head's skin.
        const [buried, dipped] = layLocks(
            [
                { points: [point(-0.6), point(-0.3), point(0.1)], group: -1 },
                { points: [point(0), point(-0.01), point(0.1)], group: -1 },
            ],
            head.scalp
        );
        expect(far(buried.places[1])).toBeCloseTo(head.radius * 0.7, 3);
        expect(far(dipped.places[1])).toBeGreaterThan(head.radius);
    });
});

describe("the cuts there are", () => {
    it("each grow on a head, the same each time, within what hair may cost", () => {
        const head = ballHead();
        expect(Object.keys(HAIR_CUTS).length).toBeGreaterThanOrEqual(10);
        for (const [id, cut] of Object.entries(HAIR_CUTS)) {
            expect(cut.id).toBe(id);
            expect(cutOf(id)).toBe(cut);
            const mesh = growHair(cut, head.scalp);
            const triangles = mesh.index.length / 3;
            // No more than about half of what the figure itself is.
            expect(triangles).toBeLessThan(6500);
            expect(triangles).toBeGreaterThan(500);
            expect(mesh.locks).toBe(locksOf(cut).length);
            for (const c of mesh.position)
                expect(Number.isFinite(c)).toBe(true);
            for (const c of mesh.normal) expect(Number.isFinite(c)).toBe(true);
            expect(growHair(cut, head.scalp).position).toEqual(mesh.position);
            // Far off, a quarter of that or less.
            expect(
                growHair(cut, head.scalp, { detail: 0.06 }).index.length / 3
            ).toBeLessThan(Math.max(700, triangles * 0.35));
        }
        expect(cutOf(undefined)).toBeNull();
        expect(cutOf(HAIR_CUTS.crop)).toBe(HAIR_CUTS.crop);
        expect(() => cutOf("none-such")).toThrow(RangeError);
    });
});
