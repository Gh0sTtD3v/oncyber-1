// tokens-ok-file: paint for a 3D scene (car colours).
// Procedural toy cars. A car is a set of numbers (its design): a body
// shape, proportions, paint and parts. `designCar(seed)` draws one at
// random from a few body families; `buildCar(design)` lofts it into a mesh:
// the body is a run of rounded cross-sections joined smoothly, the canopy a
// smaller teardrop loft on top, then wheels, lights, a wing or a fin.
// Same seed, same car, on every machine.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Merge parts that may mix indexed and plain geometries. */
const merge = (list) =>
    mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
import { createRandom } from "./rng.js";
import { paintMaterial, patternMaterial, toon } from "./materials.js";

/**
 * Body families. Each section is [along (-1 tail .. 1 nose), half width,
 * bottom, top], as fractions of the car's half length, half width and
 * height; `round` is how round the cross-section is (2 is an ellipse,
 * higher is boxier).
 */
const FAMILIES = {
    // A low endurance prototype: humped fenders, a long tail.
    proto: {
        round: 3.2,
        length: [4.3, 4.8],
        width: [1.95, 2.1],
        height: [0.85, 1.0],
        wheel: [0.34, 0.38],
        canopy: { at: 0.15, length: 0.42, width: 0.42, height: 0.42 },
        fin: true,
        sections: [
            [-1.0, 0.92, 0.18, 0.72],
            [-0.82, 1.0, 0.16, 0.78],
            [-0.55, 1.0, 0.14, 0.7],
            [-0.3, 0.84, 0.14, 0.52],
            [0.05, 0.8, 0.14, 0.5],
            [0.38, 0.98, 0.14, 0.66],
            [0.62, 1.0, 0.14, 0.6],
            [0.86, 0.86, 0.16, 0.36],
            [1.0, 0.6, 0.2, 0.26],
        ],
    },
    // A wedge: nose on the road, rising straight to a chopped tail.
    wedge: {
        round: 4,
        length: [4.1, 4.5],
        width: [1.9, 2.0],
        height: [0.95, 1.05],
        wheel: [0.33, 0.36],
        canopy: { at: -0.05, length: 0.46, width: 0.6, height: 0.36 },
        wing: true,
        sections: [
            [-1.0, 0.96, 0.2, 0.74],
            [-0.7, 1.0, 0.16, 0.74],
            [-0.2, 0.98, 0.15, 0.6],
            [0.3, 0.94, 0.15, 0.44],
            [0.7, 0.88, 0.16, 0.3],
            [1.0, 0.8, 0.2, 0.2],
        ],
    },
    // A muscle coupe: long bonnet, a scoop, fat rear wheels.
    muscle: {
        round: 5,
        length: [4.4, 4.7],
        width: [1.95, 2.05],
        height: [1.2, 1.3],
        wheel: [0.37, 0.4],
        rearWheel: 1.12,
        canopy: { at: -0.22, length: 0.5, width: 0.78, height: 0.42 },
        scoop: true,
        wing: true,
        sections: [
            [-1.0, 0.94, 0.24, 0.6],
            [-0.75, 1.0, 0.2, 0.62],
            [-0.3, 0.97, 0.2, 0.6],
            [0.3, 0.95, 0.2, 0.6],
            [0.8, 0.94, 0.22, 0.56],
            [1.0, 0.9, 0.26, 0.5],
        ],
    },
    // A round little bubble car: short, tall, cheerful.
    bubble: {
        round: 2.4,
        length: [3.4, 3.7],
        width: [1.85, 1.95],
        height: [1.25, 1.4],
        wheel: [0.35, 0.38],
        canopy: { at: -0.05, length: 0.6, width: 0.72, height: 0.5 },
        sections: [
            [-1.0, 0.7, 0.2, 0.62],
            [-0.75, 0.96, 0.16, 0.7],
            [-0.2, 1.0, 0.15, 0.66],
            [0.4, 0.98, 0.16, 0.58],
            [0.85, 0.84, 0.2, 0.46],
            [1.0, 0.6, 0.24, 0.38],
        ],
    },
    // A dune buggy: a slim tub, big exposed wheels, a roll hoop.
    buggy: {
        round: 3.5,
        length: [3.8, 4.1],
        width: [1.6, 1.7],
        height: [1.1, 1.2],
        wheel: [0.45, 0.5],
        clearance: 0.18,
        canopy: null,
        hoop: true,
        sections: [
            [-1.0, 0.7, 0.34, 0.66],
            [-0.6, 0.78, 0.3, 0.7],
            [0.1, 0.76, 0.3, 0.56],
            [0.7, 0.66, 0.32, 0.48],
            [1.0, 0.5, 0.36, 0.4],
        ],
    },
};

export const FAMILY_NAMES = Object.keys(FAMILIES);

/** Paint sets: [body, stripe, accent], bright toy colours. */
const PAINTS = [
    [0x2f6bff, 0xffffff, 0xffd23f],
    [0xff3b3b, 0xffffff, 0x1d1a2e],
    [0xffd23f, 0x1d1a2e, 0xff3b3b],
    [0x22c55e, 0xfff8ec, 0x1d1a2e],
    [0x9b5cff, 0x35f0ff, 0xffffff],
    [0xfff8ec, 0xff3b3b, 0x2f6bff],
    [0x10b8c8, 0xffffff, 0xff6a14],
    [0xff5fa2, 0xfff8ec, 0x2f6bff],
    [0x1d1a2e, 0xffd23f, 0xff3b3b],
    [0xff8a1f, 0x1d1a2e, 0xffffff],
    [0xb7f34a, 0x1d1a2e, 0x2f6bff],
    [0xc0c7d6, 0x2f6bff, 0xff3b3b],
];
const RIMS = [0xe8ecf4, 0xffd23f, 0x1d1a2e, 0xff3b3b];

/** A car's design from a seed: plain numbers, so it can be sent or saved. */
export function designCar(seed, { family, paint } = {}) {
    const rng = createRandom(`car:${seed}`);
    const name = family && FAMILIES[family] ? family : rng.pick(FAMILY_NAMES);
    const f = FAMILIES[name];
    const colours =
        paint != null ? PAINTS[paint % PAINTS.length] : rng.pick(PAINTS);
    return {
        seed: String(seed),
        family: name,
        length: rng.range(...f.length),
        width: rng.range(...f.width),
        height: rng.range(...f.height),
        wheel: rng.range(...f.wheel),
        body: colours[0],
        stripe: colours[1],
        accent: colours[2],
        stripes: rng.chance(0.65) ? rng.range(0.28, 0.42) : 0,
        band: rng.chance(0.5) ? rng.range(0.32, 0.42) : 0,
        rim: rng.pick(RIMS),
        wing: Boolean(f.wing) || rng.chance(0.25),
        fin: Boolean(f.fin),
        number: rng.int(1, 99),
    };
}

/** Catmull-Rom through four values. */
function cr(p0, p1, p2, p3, t) {
    const t2 = t * t,
        t3 = t2 * t;
    return (
        0.5 *
        (2 * p1 +
            (-p0 + p2) * t +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
            (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
}

/** Sections interpolated smoothly: `rings` rows of [along, hw, bottom, top]. */
function smoothSections(sections, rings) {
    const out = [];
    const n = sections.length;
    for (let r = 0; r < rings; r++) {
        const u = (r / (rings - 1)) * (n - 1);
        const i = Math.min(n - 2, Math.floor(u));
        const t = u - i;
        const get = (k) => sections[Math.max(0, Math.min(n - 1, k))];
        out.push(
            [0, 1, 2, 3].map((c) =>
                cr(get(i - 1)[c], get(i)[c], get(i + 1)[c], get(i + 2)[c], t),
            ),
        );
    }
    return out;
}

/**
 * A lofted solid: rings of a rounded rectangle (superellipse) along z,
 * each [z, half width, bottom, top], closed at both ends. `tumble` narrows
 * the upper half (a car's sides lean in toward the roof).
 */
function loft(rows, { round = 3, around = 28, tumble = 0.12 } = {}) {
    const pos = [];
    const index = [];
    const e = 2 / round;
    const sgnPow = (v) => Math.sign(v) * Math.pow(Math.abs(v), e);
    for (const [z, hw, yb, yt] of rows) {
        const cy = (yb + yt) / 2,
            hh = Math.max(0.001, (yt - yb) / 2);
        for (let k = 0; k < around; k++) {
            const a = (k / around) * Math.PI * 2;
            const sx = sgnPow(Math.cos(a)),
                sy = sgnPow(Math.sin(a));
            const narrow = 1 - tumble * Math.max(0, sy);
            pos.push(hw * sx * narrow, cy + hh * sy, z);
        }
    }
    const rings = rows.length;
    for (let r = 0; r < rings - 1; r++)
        for (let k = 0; k < around; k++) {
            const a = r * around + k,
                b = r * around + ((k + 1) % around),
                c = (r + 1) * around + k,
                d = (r + 1) * around + ((k + 1) % around);
            index.push(a, b, c, b, d, c);
        }
    // Caps: a centre point at each end.
    const capAt = (r, flip) => {
        const [z, , yb, yt] = rows[r];
        const centre = pos.length / 3;
        pos.push(0, (yb + yt) / 2, z);
        for (let k = 0; k < around; k++) {
            const a = r * around + k,
                b = r * around + ((k + 1) % around);
            if (flip) index.push(centre, b, a);
            else index.push(centre, a, b);
        }
    };
    capAt(0, true);
    capAt(rings - 1, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
}

/** The canopy: a teardrop of glass sitting on the body. */
function canopyGeometry(d, spec, roofAt) {
    const L = d.length / 2,
        W = d.width / 2;
    const len = spec.length * L,
        hw = spec.width * W,
        h = spec.height * d.height;
    const zc = spec.at * L;
    const base = roofAt(zc) - 0.06;
    const rows = smoothSections(
        [
            [-1.0, 0.35, 0, 0.25],
            [-0.6, 0.85, 0, 0.8],
            [-0.1, 1.0, 0, 1.0],
            [0.45, 0.9, 0, 0.82],
            [1.0, 0.25, 0, 0.12],
        ],
        14,
    ).map(([z, w, , t]) => [zc + z * len, w * hw, base - 0.05, base + t * h]);
    return loft(rows, { round: 2.6, around: 22, tumble: 0.25 });
}

const glassMaterial = () =>
    patternMaterial({
        name: "glass",
        color: 0x1f2a44,
        fragment: /* glsl */ `
            // A light streak across the glass, the toy's reflection.
            float streak = aaBand(0.0, 0.16, fract((vLocal.z * 0.9 + vLocal.y * 1.6) * 0.7));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.8, 1.0), streak * 0.75);
        `,
    });

/**
 * Build a car from its design. Returns { group, wheels, spinners, design,
 * length, width, setBrake(on) }. The group's origin is on the road, between
 * the wheels; +z is forward.
 */
export function buildCar(design) {
    const d = design;
    const f = FAMILIES[d.family];
    const L = d.length / 2,
        W = d.width / 2,
        H = d.height;
    const clearance = f.clearance ?? 0.12;
    const rows = smoothSections(
        f.sections.map(([z, w, b, t]) => [
            z * L,
            w * W,
            clearance + b * H * 0.3,
            t * H,
        ]),
        30,
    );
    const body = loft(rows, { round: f.round, around: 30, tumble: 0.16 });
    // Where the top of the body is at a point along it (for the canopy).
    const roofAt = (z) => {
        let best = rows[0];
        for (const r of rows)
            if (Math.abs(r[0] - z) < Math.abs(best[0] - z)) best = r;
        return best[3];
    };
    const group = new THREE.Group();
    group.name = `car-${d.seed}`;
    const paint = paintMaterial({
        base: d.body,
        stripe: d.stripe,
        accent: d.accent,
        stripeWidth: d.stripes * W,
        band: d.band * H,
    });
    const bodyMesh = new THREE.Mesh(body, paint);
    group.add(bodyMesh);

    const dark = [];
    const accent = [];
    const glass = [];
    if (f.canopy) glass.push(canopyGeometry(d, f.canopy, roofAt));
    else {
        // An open seat: a dark tub with a seat back.
        const seat = new THREE.BoxGeometry(W * 0.9, 0.5, L * 0.35);
        seat.translate(0, roofAt(-0.1 * L) + 0.05, -0.1 * L);
        dark.push(seat);
    }
    if (f.hoop) {
        const hoop = new THREE.TorusGeometry(W * 0.62, 0.07, 6, 16, Math.PI);
        hoop.translate(0, roofAt(-0.35 * L) - 0.05, -0.35 * L);
        accent.push(hoop);
    }
    if (d.fin) {
        // A shark fin down the spine of the tail.
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(L * 0.75, 0);
        shape.lineTo(L * 0.08, H * 0.45);
        shape.lineTo(0, H * 0.45);
        const fin = new THREE.ExtrudeGeometry(shape, {
            depth: 0.06,
            bevelEnabled: false,
        });
        fin.translate(0, 0, -0.03);
        fin.rotateY(Math.PI / 2);
        fin.translate(0, roofAt(-0.6 * L) - 0.05, -L * 0.98);
        accent.push(fin);
    }
    if (d.wing) {
        const y = roofAt(-0.85 * L) + 0.32;
        const blade = new THREE.BoxGeometry(d.width * 0.98, 0.07, 0.48);
        blade.rotateX(-0.12);
        blade.translate(0, y, -L * 0.86);
        accent.push(blade);
        for (const s of [-1, 1]) {
            const plate = new THREE.BoxGeometry(0.05, 0.34, 0.56);
            plate.translate(s * d.width * 0.49, y, -L * 0.86);
            accent.push(plate);
            const strut = new THREE.BoxGeometry(0.06, 0.36, 0.14);
            strut.translate(s * W * 0.45, y - 0.18, -L * 0.82);
            dark.push(strut);
        }
    }
    if (f.scoop) {
        const scoop = new THREE.BoxGeometry(W * 0.5, 0.16, L * 0.35);
        scoop.translate(0, roofAt(0.45 * L) + 0.04, 0.45 * L);
        dark.push(scoop);
    }
    // A grille slot at the nose and a diffuser under the tail.
    const grille = new THREE.BoxGeometry(W * 0.9, 0.12, 0.08);
    grille.translate(0, clearance + 0.22, L * 0.99);
    dark.push(grille);
    const diffuser = new THREE.BoxGeometry(W * 1.4, 0.16, 0.1);
    diffuser.translate(0, clearance + 0.12, -L * 0.99);
    dark.push(diffuser);

    if (glass.length) {
        const m = new THREE.Mesh(merge(glass), glassMaterial());
        group.add(m);
    }
    if (dark.length) group.add(new THREE.Mesh(merge(dark), toon(0x24212f)));
    if (accent.length) group.add(new THREE.Mesh(merge(accent), toon(d.accent)));

    // Lights: they glow (bloom picks them up).
    const lights = [];
    const tails = [];
    for (const s of [-1, 1]) {
        const head = new THREE.SphereGeometry(0.13, 10, 8);
        head.scale(1.3, 0.7, 0.6);
        head.translate(s * W * 0.62, clearance + H * 0.22, L * 0.97);
        lights.push(head);
        const tail = new THREE.BoxGeometry(W * 0.42, 0.09, 0.06);
        tail.translate(s * W * 0.45, rowsTop(rows, -L) * 0.82, -L * 1.0);
        tails.push(tail);
    }
    group.add(
        new THREE.Mesh(
            merge(lights),
            new THREE.MeshBasicMaterial({ color: 0xfffbe6 }),
        ),
    );
    const tailMaterial = new THREE.MeshBasicMaterial({ color: 0xff2a3d });
    group.add(new THREE.Mesh(merge(tails), tailMaterial));

    // Wheels: a tyre and a rim each, spun by the game.
    const wheels = [];
    const tyreMat = toon(0x26232f);
    const rimMat = toon(d.rim);
    const wheelZ = 0.64 * L;
    for (const [z, scale] of [
        [wheelZ, 1],
        [-wheelZ, f.rearWheel ?? 1],
    ])
        for (const s of [-1, 1]) {
            const r = d.wheel * scale;
            const pivot = new THREE.Group();
            pivot.position.set(s * (W - 0.12), r, z);
            const spin = new THREE.Group();
            const tyre = new THREE.Mesh(
                new THREE.CylinderGeometry(r, r, 0.34 * scale, 18).rotateZ(
                    Math.PI / 2,
                ),
                tyreMat,
            );
            const rim = new THREE.Mesh(
                new THREE.CylinderGeometry(
                    r * 0.58,
                    r * 0.58,
                    0.36 * scale,
                    6,
                ).rotateZ(Math.PI / 2),
                rimMat,
            );
            spin.add(tyre, rim);
            pivot.add(spin);
            group.add(pivot);
            wheels.push({ pivot, spin, front: z > 0, radius: r });
        }

    for (const m of group.children) {
        m.castShadow = true;
        m.receiveShadow = true;
    }
    group.traverse((o) => {
        if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
        }
    });
    return {
        group,
        wheels,
        design: d,
        length: d.length,
        width: d.width,
        setBrake(on) {
            tailMaterial.color.setHex(on ? 0xff6b78 : 0xff2a3d);
        },
        dispose() {
            group.traverse((o) => {
                if (o.isMesh) {
                    o.geometry.dispose();
                    o.material.dispose?.();
                }
            });
        },
    };
}

function rowsTop(rows, z) {
    let best = rows[0];
    for (const r of rows)
        if (Math.abs(r[0] - z) < Math.abs(best[0] - z)) best = r;
    return best[3];
}
