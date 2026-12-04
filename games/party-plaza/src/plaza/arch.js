// The balloon arch over the path: two steel trusses (a half circle on
// straight legs) with zigzag bracing and ties between them, crates and
// open gates at its feet, original party emblems among the balloons (a
// stepped cube cluster, a gift box, a lollipop, a die, a party popper),
// the bell under its crown and bunting strung beneath.
//
// Static parts go into the Builder; the moving parts come back as lists
// (balloons, pennants) and a bell builder, for instanced meshes.
import * as THREE from "three/webgpu";
import { ACCENTS, PAINT } from "../palette.js";
import { KIND, blend, place, tint } from "./kit.js";
import { ARCH_PLAN } from "./plan.js";
import { CANDY } from "./candy.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A point on the arch's centre line at t in [0, 1] (left foot to right foot), offset `off` outward. */
export function archPoint(t, off = 0) {
    const { half, radius, legTop } = ARCH_PLAN;
    const legLen = legTop;
    const arc = Math.PI * radius;
    const total = legLen * 2 + arc;
    let s = t * total;
    if (s < legLen) return { x: -half - off, y: s, nx: -1, ny: 0 };
    s -= legLen;
    if (s < arc) {
        const a = Math.PI - s / radius;
        const nx = Math.cos(a),
            ny = Math.sin(a);
        return {
            x: nx * (radius + off),
            y: legTop + ny * (radius + off),
            nx,
            ny,
        };
    }
    s -= arc;
    return { x: half + off, y: legTop - s, nx: 1, ny: 0 };
}

/** A point on the half circle at angle a (radians, PI = left, 0 = right). */
function arcAt(a, off = 0) {
    const { radius, legTop } = ARCH_PLAN;
    return {
        x: Math.cos(a) * (radius + off),
        y: legTop + Math.sin(a) * (radius + off),
    };
}

export function buildArch(B, S, rand) {
    const { z: Z, half, radius, legTop, depth, crate } = ARCH_PLAN;
    const steel = tint(PAINT.steel, 0.05);
    const steelDark = PAINT.steelDark;
    const chordR = 0.14;
    const braceR = 0.065;
    const inner = -0.42,
        outer = 0.42;
    // Samples along the centre line: legs every ~1 m, the arc every ~0.9 m.
    const samples = [];
    const legN = 3;
    for (let i = 0; i <= legN; i++)
        samples.push({ x: -half, y: (legTop * i) / legN, nx: -1, ny: 0 });
    const arcN = 22;
    for (let i = 1; i < arcN; i++) {
        const a = Math.PI - (Math.PI * i) / arcN;
        samples.push({
            x: Math.cos(a) * radius,
            y: legTop + Math.sin(a) * radius,
            nx: Math.cos(a),
            ny: Math.sin(a),
        });
    }
    for (let i = legN; i >= 0; i--)
        samples.push({ x: half, y: (legTop * i) / legN, nx: 1, ny: 0 });
    const off = (s, o, z) => V(s.x + s.nx * o, s.y + s.ny * o, z);
    for (const zt of [Z - depth / 2, Z + depth / 2]) {
        for (let i = 0; i < samples.length - 1; i++) {
            const a = samples[i],
                b = samples[i + 1];
            B.rod(S.cyl8, off(a, inner, zt), off(b, inner, zt), chordR, {
                color: steel,
                gloss: 0.25,
            });
            B.rod(S.cyl8, off(a, outer, zt), off(b, outer, zt), chordR, {
                color: steel,
                gloss: 0.25,
            });
            // Zigzag bracing in the truss plane.
            const from = i % 2 ? off(a, inner, zt) : off(a, outer, zt);
            const to = i % 2 ? off(b, outer, zt) : off(b, inner, zt);
            B.rod(S.cyl8, from, to, braceR, { color: steelDark });
        }
    }
    // Ties between the trusses, and a cross brace every other sample.
    for (let i = 1; i < samples.length - 1; i++) {
        const s = samples[i];
        for (const o of [inner, outer])
            B.rod(
                S.cyl8,
                off(s, o, Z - depth / 2),
                off(s, o, Z + depth / 2),
                braceR,
                { color: steelDark }
            );
        if (i % 2 === 0)
            B.rod(
                S.cyl8,
                off(s, inner, Z - depth / 2),
                off(s, outer, Z + depth / 2),
                braceR * 0.85,
                { color: steelDark }
            );
    }
    // Joint knuckles where the legs meet the arc (chunky, reads at distance).
    for (const sx of [-1, 1])
        for (const zt of [Z - depth / 2, Z + depth / 2])
            B.box({
                x: sx * half,
                y: legTop,
                z: zt,
                w: 1.25,
                h: 0.5,
                d: 0.4,
                color: steelDark,
                bevel: 0.08,
            });

    // Crates at the feet (they hold the legs), riveted panels.
    const crateC = PAINT.crate;
    for (const sx of [-1, 1]) {
        const cx = sx * crate.x;
        const c = crate.size;
        B.box({
            x: cx,
            y: c / 2,
            z: crate.z,
            w: c,
            h: c,
            d: c,
            color: crateC,
            color2: tint(crateC, -0.22),
            kind: KIND.panel,
            bevel: 0.16,
        });
        // A cap plate the leg stands in.
        B.box({
            x: cx,
            y: c + 0.08,
            z: crate.z,
            w: c * 0.82,
            h: 0.16,
            d: c * 0.82,
            color: tint(crateC, -0.3),
            bevel: 0.05,
            ao: 0,
        });
        // Rivets on the front and inner faces.
        for (const [u, v] of [
            [-1, -1],
            [1, -1],
            [-1, 1],
            [1, 1],
        ]) {
            const r = 0.11;
            B.add(
                S.ball,
                place({
                    x: cx + u * c * 0.36,
                    y: c / 2 + v * c * 0.36,
                    z: crate.z + c / 2,
                    sx: r,
                    sy: r,
                    sz: r * 0.6,
                }),
                { color: tint(crateC, -0.35), ao: 0 }
            );
            B.add(
                S.ball,
                place({
                    x: cx - (sx * c) / 2,
                    y: c / 2 + v * c * 0.36,
                    z: crate.z + u * c * 0.36,
                    sx: r * 0.6,
                    sy: r,
                    sz: r,
                }),
                { color: tint(crateC, -0.35), ao: 0 }
            );
        }
        // The gate: hinged on the crate's inner front corner, swung open
        // toward the spawn, along the path's edge.
        const hinge = new THREE.Matrix4().compose(
            V(cx - (sx * c) / 2 + sx * 0.05, 0, crate.z + c / 2),
            new THREE.Quaternion().setFromAxisAngle(
                V(0, 1, 0),
                sx < 0 ? -Math.PI * 0.72 : Math.PI * 0.72
            ),
            V(1, 1, 1)
        );
        // Gate local: x from 0 (hinge) to L, y up. Turned so +x runs toward +z.
        const L = 2.1,
            H = 2.0;
        const g = PAINT.steel;
        const gd = PAINT.steelDark;
        const lx = sx < 0 ? 1 : -1; // so the gate runs toward +z on both sides
        B.box(
            {
                x: lx * 0.08,
                y: H / 2 + 0.1,
                z: 0,
                w: 0.16,
                h: H + 0.2,
                d: 0.16,
                color: gd,
                bevel: 0.03,
            },
            hinge
        );
        B.box(
            {
                x: lx * L,
                y: H / 2 + 0.05,
                z: 0,
                w: 0.14,
                h: H + 0.1,
                d: 0.14,
                color: gd,
                bevel: 0.03,
            },
            hinge
        );
        for (const y of [0.25, H - 0.05, H / 2 + 0.1])
            B.box(
                {
                    x: (lx * L) / 2,
                    y,
                    z: 0,
                    w: L,
                    h: 0.12,
                    d: 0.1,
                    color: g,
                    bevel: 0.025,
                },
                hinge
            );
        for (let k = 1; k < 8; k++)
            B.box(
                {
                    x: (lx * L * k) / 8,
                    y: H / 2 + 0.1,
                    z: 0,
                    w: 0.06,
                    h: H - 0.3,
                    d: 0.06,
                    color: g,
                    bevel: 0,
                },
                hinge
            );
    }

    // ---- Balloons: clusters riding the arc, leaving room for emblems.
    const balloons = [];
    const emblemAt = [168, 128, 90, 52, 13].map((d) => (d * Math.PI) / 180);
    const roomOf = [0.17, 0.16, 0.16, 0.15, 0.15];
    const colours = [
        PAINT.coral,
        PAINT.sun,
        PAINT.leaf,
        PAINT.sky,
        PAINT.grape,
        PAINT.pink,
        PAINT.teal,
        PAINT.blue,
        CANDY.pink,
        CANDY.cyan,
    ];
    let last = -1;
    const pickColour = () => {
        let k = rand.int(0, colours.length - 1);
        if (k === last) k = (k + 3) % colours.length;
        last = k;
        return colours[k];
    };
    // Two layers along the arc (front and back), plus a few inner ones.
    for (const layer of [0, 1, 2]) {
        const steps = layer === 2 ? 12 : 21;
        for (let i = 0; i <= steps; i++) {
            const a =
                Math.PI * (0.02 + (0.96 * i) / steps) + rand.range(-0.03, 0.03);
            const nearEmblem = emblemAt.some(
                (e, k) =>
                    Math.abs(a - e) < roomOf[k] * (layer === 1 ? 0.55 : 0.85)
            );
            if (nearEmblem && layer !== 2) continue;
            const r =
                layer === 2 ? rand.range(0.6, 0.75) : rand.range(0.85, 1.12);
            const o =
                layer === 2
                    ? outer + 0.2
                    : outer + r * 0.75 + rand.range(0, 0.25);
            const p = arcAt(a, o);
            const z =
                layer === 0
                    ? Z + 0.55 + rand.range(-0.1, 0.25)
                    : layer === 1
                    ? Z - 0.5 + rand.range(-0.2, 0.1)
                    : Z + rand.range(-0.2, 0.2);
            balloons.push({
                x: p.x,
                y: p.y,
                z,
                r,
                color: pickColour(),
                tilt: rand.range(-0.25, 0.25),
            });
        }
    }
    // A few down each leg's top, as in a real balloon arch.
    for (const sx of [-1, 1])
        for (let k = 0; k < 4; k++) {
            const r = rand.range(0.62, 0.8);
            balloons.push({
                x: sx * (half + outer + r * 0.5),
                y: legTop - 0.2 - k * 0.95,
                z: Z + (k % 2 ? -0.45 : 0.45),
                r,
                color: pickColour(),
                tilt: 0,
            });
        }

    // ---- Emblems (original): stepped cubes, gift, lollipop, die, popper.
    const emZ = Z + 0.75;
    // 1. Stepped cube cluster (low left).
    {
        const p = arcAt(emblemAt[0], outer + 0.75);
        const m = place({
            x: p.x - 0.2,
            y: p.y + 0.1,
            z: emZ,
            ry: 0.5,
            rx: 0.15,
            rz: 0.2,
            sx: 1.3,
            sy: 1.3,
            sz: 1.3,
        });
        const cells = [
            [0, 0, 1.1, CANDY.yellow],
            [0.55, 0, 0.8, CANDY.orange],
            [-0.55, 0, 0.6, CANDY.pink],
            [0, 0.55, 0.75, CANDY.cyan],
            [0, -0.55, 0.9, CANDY.red],
            [0.55, 0.55, 0.45, CANDY.white],
            [-0.55, -0.55, 0.5, CANDY.teal],
            [-0.55, 0.55, 0.35, CANDY.yellow],
            [0.55, -0.55, 0.65, CANDY.pink],
        ];
        for (const [x, z, h, c] of cells)
            B.box(
                {
                    x,
                    y: -0.6 + h / 2,
                    z,
                    w: 0.55,
                    h,
                    d: 0.55,
                    color: c,
                    bevel: 0.04,
                    gloss: 0.2,
                    ao: 0.2,
                },
                m
            );
        B.box(
            {
                x: 0,
                y: -0.75,
                z: 0,
                w: 1.7,
                h: 0.3,
                d: 1.7,
                color: CANDY.white,
                bevel: 0.05,
            },
            m
        );
    }
    // 2. Gift box with ribbon and bow.
    {
        const p = arcAt(emblemAt[1], outer + 1.05);
        const m = place({
            x: p.x,
            y: p.y,
            z: emZ,
            ry: 0.35,
            rz: 0.18,
            rx: 0.12,
            sx: 1.2,
            sy: 1.2,
            sz: 1.2,
        });
        B.box(
            {
                x: 0,
                y: 0,
                z: 0,
                w: 1.75,
                h: 1.45,
                d: 1.75,
                color: PAINT.coral,
                color2: PAINT.sun,
                kind: KIND.ribbon,
                bevel: 0.07,
                gloss: 0.35,
                ao: 0,
            },
            m
        );
        B.box(
            {
                x: 0,
                y: 0.82,
                z: 0,
                w: 1.95,
                h: 0.35,
                d: 1.95,
                color: tint(PAINT.coral, -0.08),
                color2: PAINT.sun,
                kind: KIND.ribbon,
                bevel: 0.07,
                gloss: 0.35,
                ao: 0,
            },
            m
        );
        for (const s of [-1, 1]) {
            B.add(
                S.sphere,
                m.clone().multiply(
                    place({
                        x: s * 0.36,
                        y: 1.18,
                        z: 0,
                        rz: s * 0.7,
                        sx: 0.42,
                        sy: 0.2,
                        sz: 0.26,
                    })
                ),
                { color: PAINT.sun, gloss: 0.4, ao: 0 }
            );
        }
        B.add(
            S.sphere,
            m
                .clone()
                .multiply(
                    place({ x: 0, y: 1.1, z: 0, sx: 0.16, sy: 0.14, sz: 0.16 })
                ),
            { color: tint(PAINT.sun, -0.1), ao: 0 }
        );
    }
    // 3. Lollipop swirl disc, the crown.
    {
        const p = arcAt(emblemAt[2], outer + 1.25);
        const m = place({ x: p.x, y: p.y, z: emZ + 0.1 });
        B.add(
            S.cyl32,
            m
                .clone()
                .multiply(
                    place({ rx: Math.PI / 2, sx: 1.35, sy: 0.4, sz: 1.35 })
                ),
            {
                color: tint(PAINT.pink, 0.15),
                color2: PAINT.white,
                kind: KIND.swirl,
                lpScale: [1, 1, 1],
                gloss: 0.45,
                ao: 0,
            }
        );
        B.rod(
            S.cyl12,
            V(0, -0.5, -0.3),
            V(0, -1.9, -0.3),
            0.12,
            { color: PAINT.cream, ao: 0 },
            m
        );
        // A little bow at the stick.
        for (const s of [-1, 1])
            B.add(
                S.sphere,
                m.clone().multiply(
                    place({
                        x: s * 0.26,
                        y: -1.35,
                        z: -0.15,
                        rz: s * 0.6,
                        sx: 0.3,
                        sy: 0.15,
                        sz: 0.15,
                    })
                ),
                { color: PAINT.sky, ao: 0 }
            );
    }
    // 4. A die, cream with ink pips, tumbling.
    {
        const p = arcAt(emblemAt[3], outer + 1.0);
        const m = place({
            x: p.x,
            y: p.y,
            z: emZ,
            rx: 0.42,
            ry: -0.55,
            rz: 0.2,
            order: "XYZ",
            sx: 1.2,
            sy: 1.2,
            sz: 1.2,
        });
        const s = 1.55;
        B.box(
            {
                x: 0,
                y: 0,
                z: 0,
                w: s,
                h: s,
                d: s,
                color: PAINT.cream,
                bevel: 0.22,
                gloss: 0.3,
                ao: 0,
            },
            m
        );
        const pip = (x, y, z, rx, rz) =>
            B.add(
                S.cyl12,
                m
                    .clone()
                    .multiply(
                        place({ x, y, z, rx, rz, sx: 0.15, sy: 0.06, sz: 0.15 })
                    ),
                { color: PAINT.ink, ao: 0 }
            );
        const h = s / 2 + 0.005,
            o = 0.38;
        // +z: five, +y: one, +x: three, -x: four, -y: six, -z: two.
        for (const [u, v] of [
            [0, 0],
            [-o, -o],
            [o, o],
            [-o, o],
            [o, -o],
        ])
            pip(u, v, h, Math.PI / 2, 0);
        pip(0, h, 0, 0, 0);
        for (const k of [-1, 0, 1]) pip(h, k * o, k * o, 0, Math.PI / 2);
        for (const [u, v] of [
            [-o, -o],
            [o, o],
            [-o, o],
            [o, -o],
        ])
            pip(-h, u, v, 0, Math.PI / 2);
    }
    // 5. Party popper (low right): a striped cone with a burst of confetti.
    {
        const p = arcAt(emblemAt[4], outer + 0.8);
        const m = place({
            x: p.x + 0.3,
            y: p.y + 0.2,
            z: emZ,
            rz: 0.55,
            sx: 1.25,
            sy: 1.25,
            sz: 1.25,
        });
        // The cone points down-right into the arch, its mouth up-left.
        B.add(
            S.cone16,
            m
                .clone()
                .multiply(
                    place({ y: 0, rz: Math.PI, sx: 0.7, sy: 1.7, sz: 0.7 })
                ),
            {
                color: PAINT.sky,
                color2: PAINT.sun,
                kind: KIND.rings,
                lpScale: [1, 1.7, 1],
                gloss: 0.3,
                ao: 0,
            }
        );
        B.add(
            S.cyl20,
            m
                .clone()
                .multiply(place({ y: 0.85, sx: 0.74, sy: 0.12, sz: 0.74 })),
            { color: PAINT.white, ao: 0 }
        );
        const conf = [
            PAINT.coral,
            PAINT.sun,
            PAINT.leaf,
            PAINT.grape,
            PAINT.pink,
            PAINT.teal,
            PAINT.white,
        ];
        for (let k = 0; k < 16; k++) {
            const a = rand.range(-1.1, 1.1);
            const d = rand.range(0.5, 1.6);
            const x = Math.sin(a) * d * 0.9;
            const y = 1.0 + Math.cos(a) * d;
            if (k % 3 === 0)
                B.add(
                    S.ball,
                    m.clone().multiply(
                        place({
                            x,
                            y,
                            z: rand.range(-0.4, 0.4),
                            sx: 0.12,
                            sy: 0.12,
                            sz: 0.12,
                        })
                    ),
                    { color: conf[k % conf.length], ao: 0 }
                );
            else
                B.box(
                    {
                        x,
                        y,
                        z: rand.range(-0.4, 0.4),
                        w: 0.2,
                        h: 0.08,
                        d: 0.14,
                        rz: rand.range(0, 3),
                        ry: rand.range(0, 3),
                        color: conf[k % conf.length],
                        bevel: 0,
                        ao: 0,
                    },
                    m
                );
        }
    }

    // ---- Bunting: two sagging strings from the legs to the bell.
    const pennants = [];
    const stringC = PAINT.ink;
    const bellY = legTop + radius + inner - 0.1; // just under the inner chord
    const strings = [
        { a: V(-half + 0.45, legTop + 2.4, Z), b: V(-0.35, bellY - 1.55, Z) },
        { a: V(0.35, bellY - 1.55, Z), b: V(half - 0.45, legTop + 2.4, Z) },
    ];
    const sagAt = (st, t) => {
        const p = st.a.clone().lerp(st.b, t);
        p.y -= Math.sin(Math.PI * t) * 0.75;
        return p;
    };
    let pc = 0;
    for (const st of strings) {
        const n = 10;
        for (let k = 0; k < n; k++)
            B.rod(S.cyl8, sagAt(st, k / n), sagAt(st, (k + 1) / n), 0.03, {
                color: stringC,
                ao: 0,
            });
        const count = 7;
        for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count;
            const p = sagAt(st, t);
            const q = sagAt(st, t + 0.01);
            const slope = Math.atan2(q.y - p.y, q.x - p.x);
            pennants.push({
                x: p.x,
                y: p.y,
                z: p.z,
                rz: slope,
                color: ACCENTS[pc++ % 7],
            });
        }
    }

    return { balloons, pennants, bell: { x: 0, y: bellY, z: Z } };
}

/** The bell and its bow, around a pivot at its hanger (0, 0, 0). */
export function buildBell(B, S) {
    const pts = [];
    // Profile (radius, y) from the lip up to the crown.
    const prof = [
        [0.0, -1.55],
        [0.8, -1.55],
        [0.86, -1.45],
        [0.78, -1.3],
        [0.62, -1.05],
        [0.52, -0.7],
        [0.48, -0.42],
        [0.42, -0.25],
        [0.26, -0.12],
        [0.0, -0.08],
    ];
    for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
    const lathe = new THREE.LatheGeometry(pts, 24);
    lathe.computeVertexNormals();
    const gold = blend(PAINT.sun, PAINT.wood, 0.25);
    B.add(lathe, new THREE.Matrix4(), { color: gold, ao: 0 });
    // Clapper and the hanger loop.
    B.add(S.sphere, place({ y: -1.5, sx: 0.2, sy: 0.2, sz: 0.2 }), {
        color: tint(gold, -0.35),
        ao: 0,
    });
    B.add(S.cyl12, place({ y: -0.02, sx: 0.12, sy: 0.18, sz: 0.12 }), {
        color: PAINT.steelDark,
        ao: 0,
    });
    // The bow on top, coral.
    for (const s of [-1, 1])
        B.add(
            S.sphere,
            place({
                x: s * 0.32,
                y: -0.2,
                z: 0.18,
                rz: s * 0.55,
                sx: 0.34,
                sy: 0.17,
                sz: 0.12,
            }),
            { color: PAINT.coral, ao: 0 }
        );
    for (const s of [-1, 1])
        B.add(
            S.cyl8,
            place({
                x: s * 0.16,
                y: -0.48,
                z: 0.24,
                rz: s * 0.35,
                sx: 0.07,
                sy: 0.4,
                sz: 0.04,
            }),
            { color: tint(PAINT.coral, -0.1), ao: 0 }
        );
    B.add(S.sphere, place({ y: -0.22, z: 0.22, sx: 0.12, sy: 0.12, sz: 0.1 }), {
        color: tint(PAINT.coral, -0.15),
        ao: 0,
    });
}
