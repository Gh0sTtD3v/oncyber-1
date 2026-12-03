// tokens-ok-file: paint for a 3D scene (car colours).
// Procedural toy cars. A car is a set of numbers (its design): a body
// shape, proportions, paint and parts. `designCar(seed)` draws one at
// random from a few body families; `buildCar(design)` lofts it into a mesh:
// the body is a run of rounded cross-sections joined smoothly, the canopy a
// smaller teardrop loft on top, then wheels, lights, a wing or a fin.
// Same seed, same car, on every machine.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Merge parts that may mix indexed and plain geometries. */
const merge = (list) =>
    mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
import { createRandom } from "./rng.js";
import { float, length, smoothstep, uniform, uv } from "three/tsl";
import { glassMaterial, neon, paintMaterial, toon } from "./materials.js";

/**
 * Body families. Each section is [along (-1 tail .. 1 nose), half width,
 * bottom, top], as fractions of the car's half length, half width and
 * height; `round` is how round the cross-section is (2 is an ellipse,
 * higher is boxier).
 */
const FAMILIES = {
    // A blade: a low prototype wedge, nose on the road, a long tail fin.
    blade: {
        round: 7,
        around: 14,
        length: [4.5, 4.9],
        width: [2.0, 2.15],
        height: [0.78, 0.88],
        wheel: [0.33, 0.36],
        canopy: { at: 0.05, length: 0.46, width: 0.5, height: 0.34 },
        fin: true,
        wing: true,
        sections: [
            [-1.0, 0.96, 0.2, 0.74],
            [-0.7, 1.0, 0.16, 0.76],
            [-0.3, 0.92, 0.14, 0.6],
            [0.2, 0.9, 0.14, 0.46],
            [0.65, 0.94, 0.15, 0.32],
            [1.0, 0.86, 0.18, 0.18],
        ],
    },
    // An interceptor: a slab-sided wedge with a huge rear wing.
    interceptor: {
        round: 9,
        around: 12,
        length: [4.4, 4.7],
        width: [2.0, 2.1],
        height: [0.95, 1.05],
        wheel: [0.36, 0.4],
        rearWheel: 1.12,
        canopy: { at: -0.12, length: 0.44, width: 0.72, height: 0.32 },
        wing: true,
        bigWing: true,
        scoop: true,
        sections: [
            [-1.0, 0.98, 0.22, 0.78],
            [-0.6, 1.0, 0.2, 0.78],
            [-0.1, 0.98, 0.18, 0.66],
            [0.45, 0.96, 0.18, 0.44],
            [1.0, 0.9, 0.22, 0.24],
        ],
    },
    // A hover: wide and flat, the wheels hidden in pods, neon fins.
    hover: {
        round: 6,
        around: 16,
        length: [4.2, 4.5],
        width: [2.1, 2.2],
        height: [0.7, 0.8],
        wheel: [0.3, 0.32],
        clearance: 0.16,
        canopy: { at: 0.0, length: 0.5, width: 0.46, height: 0.42 },
        pods: true,
        fins: true,
        sections: [
            [-1.0, 0.7, 0.24, 0.6],
            [-0.75, 1.0, 0.18, 0.7],
            [-0.2, 1.0, 0.16, 0.66],
            [0.4, 0.96, 0.16, 0.5],
            [0.8, 0.8, 0.18, 0.34],
            [1.0, 0.5, 0.22, 0.24],
        ],
    },
    // A runner: a narrow armoured tub on big exposed wheels, a roll cage.
    runner: {
        round: 8,
        around: 12,
        length: [3.9, 4.2],
        width: [1.7, 1.8],
        height: [1.05, 1.15],
        wheel: [0.46, 0.5],
        clearance: 0.2,
        canopy: null,
        hoop: true,
        wing: true,
        sections: [
            [-1.0, 0.72, 0.34, 0.7],
            [-0.6, 0.8, 0.3, 0.74],
            [0.1, 0.78, 0.3, 0.58],
            [0.7, 0.68, 0.32, 0.46],
            [1.0, 0.52, 0.36, 0.36],
        ],
    },
    // A pod: a compact cab-forward courier, tall glass, a light bar roof.
    pod: {
        round: 6,
        around: 14,
        length: [3.6, 3.9],
        width: [1.9, 2.0],
        height: [1.2, 1.3],
        wheel: [0.34, 0.37],
        canopy: { at: 0.2, length: 0.62, width: 0.78, height: 0.46 },
        roofBar: true,
        sections: [
            [-1.0, 0.92, 0.18, 0.7],
            [-0.6, 1.0, 0.16, 0.72],
            [0.0, 1.0, 0.15, 0.66],
            [0.6, 0.96, 0.16, 0.5],
            [1.0, 0.8, 0.2, 0.32],
        ],
    },
};

export const FAMILY_NAMES = Object.keys(FAMILIES);

/**
 * Paint sets: [body, stripe, neon accent]. Dark bodies (gunmetal, navy,
 * matte black, deep plum, a few loud ones) with hot neon.
 */
const PAINTS = [
    [0x1c2033, 0x3c5cff, 0x23e0ff],
    [0x14141c, 0xff3df0, 0xff3df0],
    [0x2a1d3d, 0x8a5cff, 0x23e0ff],
    [0x1a2a2e, 0x3dff9a, 0x3dff9a],
    [0x3a3f4f, 0xffb03a, 0xff2d55],
    [0x0f1730, 0x23e0ff, 0xff3df0],
    [0x2b0f1e, 0xff2d55, 0xffb03a],
    [0xd9dce6, 0x14141c, 0xff3df0],
    [0xffd23f, 0x14141c, 0x23e0ff],
    [0x101012, 0xffb03a, 0xffb03a],
    [0x23284a, 0xe9f0ff, 0x8a5cff],
    [0xff3d6e, 0x14141c, 0x23e0ff],
];
const RIMS = [0x14141c, 0x3a3f4f, 0xc8ccd8];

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
        wing: Boolean(f.wing) || rng.chance(0.4),
        fin: Boolean(f.fin) || rng.chance(0.3),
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
                cr(get(i - 1)[c], get(i)[c], get(i + 1)[c], get(i + 2)[c], t)
            )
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
        14
    ).map(([z, w, , t]) => [zc + z * len, w * hw, base - 0.05, base + t * h]);
    return loft(rows, { round: 2.6, around: 22, tumble: 0.25 });
}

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
        30
    );
    // Few sides and a boxy section: hard creases, drawn flat (each facet its
    // own normal) so the ink finds every fold.
    const body = loft(rows, {
        round: f.round,
        around: f.around ?? 14,
        tumble: 0.22,
    }).toNonIndexed();
    body.computeVertexNormals();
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
        // Its long side forward from the tail (shape x -> +z).
        fin.rotateY(-Math.PI / 2);
        fin.translate(0, roofAt(-0.6 * L) - 0.05, -L * 0.98);
        accent.push(fin);
    }
    const glowParts = [];
    if (d.wing) {
        const big = f.bigWing ? 1.6 : 1;
        const y = roofAt(-0.85 * L) + 0.34 * big;
        const blade = new THREE.BoxGeometry(d.width * 1.04, 0.08, 0.5 * big);
        blade.rotateX(-0.16);
        blade.translate(0, y, -L * 0.86);
        accent.push(blade);
        // A neon edge along the blade's trailing edge.
        const edge = new THREE.BoxGeometry(d.width * 1.02, 0.05, 0.05);
        edge.translate(0, y + 0.06, -L * 0.86 - 0.25 * big);
        glowParts.push(edge);
        for (const s of [-1, 1]) {
            const plate = new THREE.BoxGeometry(0.06, 0.42 * big, 0.66 * big);
            plate.translate(s * d.width * 0.52, y, -L * 0.86);
            accent.push(plate);
            const strut = new THREE.BoxGeometry(0.07, 0.4 * big, 0.16);
            strut.translate(s * W * 0.42, y - 0.2 * big, -L * 0.8);
            dark.push(strut);
        }
    }
    if (f.fins) {
        for (const s of [-1, 1]) {
            const fin = new THREE.BoxGeometry(0.05, 0.36, L * 0.7);
            fin.rotateX(0.18);
            fin.translate(s * W * 0.74, roofAt(-0.5 * L) + 0.08, -L * 0.5);
            accent.push(fin);
            const line = new THREE.BoxGeometry(0.06, 0.04, L * 0.68);
            line.rotateX(0.18);
            line.translate(s * W * 0.74, roofAt(-0.5 * L) + 0.27, -L * 0.52);
            glowParts.push(line);
        }
    }
    if (f.pods) {
        // Wheel pods: armoured covers over each wheel.
        for (const z of [0.64 * L, -0.64 * L])
            for (const s of [-1, 1]) {
                const pod = new THREE.BoxGeometry(
                    0.42,
                    d.wheel * 1.5,
                    d.wheel * 2.6
                );
                pod.translate(s * (W - 0.1), d.wheel * 1.1, z);
                dark.push(pod);
            }
    }
    if (f.roofBar) {
        const bar = new THREE.BoxGeometry(W * 1.2, 0.1, 0.18);
        bar.translate(0, roofAt(0.1 * L) + f.canopy.height * H + 0.12, 0.1 * L);
        glowParts.push(bar);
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
    if (dark.length) group.add(new THREE.Mesh(merge(dark), toon(0x16161f)));
    if (accent.length) group.add(new THREE.Mesh(merge(accent), toon(d.stripe)));
    if (glowParts.length)
        group.add(new THREE.Mesh(merge(glowParts), neon(d.accent, 2.6)));

    // Light bars, not lamps: one across the nose, one across the tail.
    const head = new THREE.BoxGeometry(W * 1.5, 0.06, 0.06);
    head.translate(0, clearance + H * 0.24, L * 0.985);
    group.add(new THREE.Mesh(head, neon(0xe9f6ff, 3)));
    const tail = new THREE.BoxGeometry(W * 1.8, 0.08, 0.06);
    tail.translate(0, rowsTop(rows, -L) * 0.84, -L * 1.0);
    const tailMaterial = neon(0xff2d55, 2.4);
    const tailColour = tailMaterial.colorNode;
    group.add(new THREE.Mesh(tail, tailMaterial));
    // Underglow: a soft pool of the accent's light on the road under it.
    const glowMat = neon(d.accent, 1.2, {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    glowMat.opacityNode = underglowFalloff();
    const under = new THREE.Mesh(
        new THREE.PlaneGeometry(d.width * 1.5, d.length * 1.2).rotateX(
            -Math.PI / 2
        ),
        glowMat
    );
    under.position.y = 0.04;
    under.renderOrder = 1;
    under.userData.noShadow = true;
    group.add(under);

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
                    Math.PI / 2
                ),
                tyreMat
            );
            const rim = new THREE.Mesh(
                new THREE.CylinderGeometry(
                    r * 0.58,
                    r * 0.58,
                    0.36 * scale,
                    6
                ).rotateZ(Math.PI / 2),
                rimMat
            );
            spin.add(tyre, rim);
            pivot.add(spin);
            group.add(pivot);
            wheels.push({ pivot, spin, front: z > 0, radius: r });
        }

    group.traverse((o) => {
        if (o.isMesh) {
            o.castShadow = !o.userData.noShadow;
            o.receiveShadow = !o.userData.noShadow;
        }
    });
    const brake = uniform(0);
    tailMaterial.colorNode = tailColour.mul(brake.mul(1.2).add(1));
    return {
        group,
        wheels,
        design: d,
        length: d.length,
        width: d.width,
        setBrake(on) {
            brake.value = on ? 1 : 0;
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

/** Brightest under the middle of the car, nothing at the plane's edge. */
function underglowFalloff() {
    const p = uv().sub(0.5).mul(2);
    return float(1)
        .sub(smoothstep(0.2, 1.0, length(p)))
        .mul(0.55);
}

function rowsTop(rows, z) {
    let best = rows[0];
    for (const r of rows)
        if (Math.abs(r[0] - z) < Math.abs(best[0] - z)) best = r;
    return best[3];
}
