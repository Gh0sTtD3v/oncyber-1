// The party-folk parts as one merged mesh per level of detail. Pure arrays,
// no three.js. Every vertex carries:
//   position, normal   the part at rest (feet at 0, facing +z)
//   aPart  (vec4)      pivot xyz, part id
//   aLocal (vec4)      the part's own coordinates, for the shader: a unit
//                      direction for round parts, (angle, t, under, return)
//                      for the hat shell, (cos, sin, t, 0) along an arm
// Hats and hair are two parametric parts (a shell round the head and a pair
// of blobs) that the vertex shader shapes into every piece, so all pieces
// cost the triangles of one.
import { FIGURE } from "./look.js";

export const PART = {
    head: 0,
    body: 1,
    armL: 2,
    armR: 3,
    legL: 4,
    legR: 5,
    shell: 6,
    pairL: 7,
    pairR: 8,
};

/** Segments per part for each level of detail: [around, along]. */
export const LODS = [
    {
        name: "near",
        head: [16, 9],
        body: [12, 7],
        arm: [7, 5],
        shoe: [8, 5],
        stub: 6,
        shell: [12, 5],
        pair: [6, 4],
    },
    {
        name: "mid",
        head: [9, 6],
        body: [6, 4],
        arm: [4, 3],
        shoe: [5, 3],
        stub: 0,
        shell: [7, 2],
        pair: [4, 3],
    },
    {
        name: "far",
        head: [6, 4],
        body: [5, 3],
        arm: [3, 1],
        shoe: [4, 2],
        stub: 0,
        shell: [5, 1],
        pair: [3, 2],
    },
];

function builder() {
    const pos = [];
    const nrm = [];
    const part = [];
    const local = [];
    const index = [];
    return {
        vertex(p, n, pv, id, l) {
            pos.push(p[0], p[1], p[2]);
            nrm.push(n[0], n[1], n[2]);
            part.push(pv[0], pv[1], pv[2], id);
            local.push(l[0], l[1], l[2], l[3] ?? 0);
            return pos.length / 3 - 1;
        },
        tri(a, b, c) {
            index.push(a, b, c);
        },
        get count() {
            return pos.length / 3;
        },
        done() {
            return {
                position: new Float32Array(pos),
                normal: new Float32Array(nrm),
                aPart: new Float32Array(part),
                aLocal: new Float32Array(local),
                index:
                    pos.length / 3 > 65535
                        ? new Uint32Array(index)
                        : new Uint16Array(index),
                vertices: pos.length / 3,
                triangles: index.length / 3,
            };
        },
    };
}

/**
 * A closed surface of revolution round +y: `rings` are [y, r] from the top
 * pole (r 0) to the bottom pole (r 0); `at(ring, angle)` gives the vertex.
 * Triangles: 2 n (rings - 2) for rings including both poles.
 */
function revolve(b, n, rings, at) {
    const first = b.count;
    const top = at(0, 0);
    const iTop = b.vertex(...top);
    const ringStart = [];
    for (let r = 1; r < rings - 1; r++) {
        ringStart.push(b.count);
        for (let i = 0; i < n; i++) b.vertex(...at(r, (i / n) * Math.PI * 2));
    }
    const iBottom = b.vertex(...at(rings - 1, 0));
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.tri(iTop, ringStart[0] + i, ringStart[0] + j);
    }
    for (let r = 0; r < ringStart.length - 1; r++) {
        const a0 = ringStart[r];
        const a1 = ringStart[r + 1];
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            b.tri(a0 + i, a1 + i, a0 + j);
            b.tri(a0 + j, a1 + i, a1 + j);
        }
    }
    const last = ringStart[ringStart.length - 1];
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.tri(iBottom, last + j, last + i);
    }
    return b.count - first;
}

/**
 * An ellipsoid with a lat-long grid; aLocal is the unit direction. `flare`
 * widens the lower half (a pear: tummy and hips).
 */
function ellipsoid(b, [n, m], c, rad, pivot, id, w = 0, flare = 0) {
    revolve(b, n, m + 1, (ring, a) => {
        const th = (ring / m) * Math.PI;
        const u = [
            Math.sin(th) * Math.sin(a),
            Math.cos(th),
            Math.sin(th) * Math.cos(a),
        ];
        const k = 1 + flare * Math.max(0, -u[1]) * (1 + u[1]) * 2.2;
        const p = [
            c[0] + u[0] * rad[0] * k,
            c[1] + u[1] * rad[1],
            c[2] + u[2] * rad[2] * k,
        ];
        const nn = norm([
            u[0] / (rad[0] * k),
            u[1] / rad[1],
            u[2] / (rad[2] * k),
        ]);
        return [p, nn, pivot, id, [u[0], u[1], u[2], w]];
    });
}

function norm(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
}

/** An arm hanging from its shoulder: sleeve then a round mitten. */
function arm(b, [n, m], side, id) {
    const { shoulder, arm: A } = FIGURE;
    const pivot = [side * shoulder.x, shoulder.y, 0];
    // Profile along the arm (t 0 at the shoulder, 1 at the fingertip).
    const prof = [];
    for (let k = 0; k <= m + 1; k++) {
        const t = k / (m + 1);
        let r;
        if (k === 0 || k === m + 1) r = 0;
        else if (t < 0.62) r = A.r * (1.05 - 0.15 * t);
        else {
            // The mitten: a ball centred at t = 0.8.
            const d = (t - 0.8) / 0.2;
            r = A.hand * Math.sqrt(Math.max(0.05, 1 - d * d * 0.9));
        }
        prof.push([t, r]);
    }
    // Stretch the ends so the poles round off instead of pointing.
    const y0 = 0.03; // start a little inside the body
    revolve(b, n, prof.length, (k, a) => {
        const [t, r] = prof[k];
        const len = A.length + y0;
        const y = pivot[1] + y0 - t * len;
        const p = [pivot[0] + Math.sin(a) * r, y, Math.cos(a) * r];
        // Normal from the profile's slope.
        const k0 = Math.max(0, k - 1);
        const k1 = Math.min(prof.length - 1, k + 1);
        const dr =
            (prof[k1][1] - prof[k0][1]) / ((prof[k1][0] - prof[k0][0]) * len);
        let nn = norm([Math.sin(a), dr, Math.cos(a)]);
        if (k === 0) nn = [0, 1, 0];
        if (k === prof.length - 1) nn = [0, -1, 0];
        return [p, nn, pivot, id, [Math.cos(a), Math.sin(a), t, 0]];
    });
}

/** A short open tube from the hip down into the shoe (pants). */
function stub(b, n, side, id) {
    const { hip, shoe } = FIGURE;
    const pivot = [side * hip.x, hip.y, 0];
    const r = 0.048;
    const y0 = hip.y + 0.02;
    const y1 = shoe.y + 0.02;
    const top = b.count;
    for (const y of [y0, y1])
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            b.vertex(
                [pivot[0] + Math.sin(a) * r, y, Math.cos(a) * r],
                [Math.sin(a), 0, Math.cos(a)],
                pivot,
                id,
                [Math.sin(a), y === y0 ? 1 : -1, Math.cos(a), 1]
            );
        }
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.tri(top + i, top + n + i, top + j);
        b.tri(top + j, top + n + i, top + n + j);
    }
}

/**
 * The hat shell: a pole at the top, `m` rings down to the rim, the rim
 * again facing down (under = 1) and a return ring tucked inside (w = 1).
 * The shader places every vertex from (angle, t).
 */
function shell(b, [n, m], id) {
    const { head } = FIGURE;
    const pivot = [0, FIGURE.neck.y, 0];
    const c = [0, head.y, 0];
    const rings = [[0, 0, 0]];
    for (let k = 1; k <= m; k++) rings.push([k / m, 0, 0]);
    rings.push([1, 1, 0], [1, 1, 1]);
    const iTop = b.vertex(c, [0, 1, 0], pivot, id, [0, 0, 0, 0]);
    const start = [];
    for (let r = 1; r < rings.length; r++) {
        start.push(b.count);
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const [t, under, ret] = rings[r];
            b.vertex(c, [0, 1, 0], pivot, id, [a, t, under, ret]);
        }
    }
    for (let i = 0; i < n; i++)
        b.tri(iTop, start[0] + i, start[0] + ((i + 1) % n));
    for (let r = 0; r < start.length - 1; r++) {
        // No band between the rim and its own copy (same place).
        if (r === m - 1) continue;
        const a0 = start[r];
        const a1 = start[r + 1];
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n;
            b.tri(a0 + i, a1 + i, a0 + j);
            b.tri(a0 + j, a1 + i, a1 + j);
        }
    }
}

/** The pair: two unit blobs the shader turns into ears, buns, pompoms. */
function pair(b, seg, id, side) {
    const { head } = FIGURE;
    ellipsoid(
        b,
        seg,
        [0, head.y, 0],
        [0.001, 0.001, 0.001],
        [side, FIGURE.neck.y, 0],
        id
    );
}

/** Build one level of detail. */
export function buildPartGeometry(lod = 0) {
    const L = LODS[lod];
    const b = builder();
    const F = FIGURE;
    ellipsoid(
        b,
        L.head,
        [0, F.head.y, 0],
        [F.head.r, F.head.r, F.head.r],
        [0, F.neck.y, 0],
        PART.head
    );
    ellipsoid(
        b,
        L.body,
        [0, F.body.y, 0],
        [F.body.rx, F.body.ry, F.body.rz],
        [0, F.body.y, 0],
        PART.body,
        0,
        F.body.flare
    );
    for (const [side, id] of [
        [1, PART.armL],
        [-1, PART.armR],
    ])
        arm(b, L.arm, side, id);
    for (const [side, id] of [
        [1, PART.legL],
        [-1, PART.legR],
    ]) {
        const pivot = [side * F.hip.x, F.hip.y, 0];
        ellipsoid(
            b,
            L.shoe,
            [side * (F.hip.x + 0.008), F.shoe.y, F.shoe.z],
            [F.shoe.rx, F.shoe.ry, F.shoe.rz],
            pivot,
            id
        );
        if (L.stub) stub(b, L.stub, side, id);
    }
    shell(b, L.shell, PART.shell);
    pair(b, L.pair, PART.pairL, 1);
    pair(b, L.pair, PART.pairR, -1);
    return b.done();
}

/** Triangles per level, for reports. */
export function lodTriangles() {
    return LODS.map((_, i) => buildPartGeometry(i).triangles);
}
