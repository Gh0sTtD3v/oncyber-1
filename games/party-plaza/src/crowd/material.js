// The party-folk material: the world's toon surface, with every character
// posed, shaped and painted by the shader from its per-character numbers.
//
// Per-character (instanced) attributes, five vec4s:
//   iPos   x, y, z, heading
//   iAnim  state, previous state, blend 0..1, walk phase 0..1
//   iAnim2 seconds in state, unused, landing squash 0..1, slot
//   iLook0 skin, outfit, accent, piece colour (24-bit sRGB integers)
//   iLook1 flags, height, piece second colour, shoe colour
// Per-vertex: position, normal, aPart (pivot, part id), aLocal.
//
// Faces (eyes, mouth, blush) are drawn on the head in its own unit-sphere
// coordinates, so they cost no triangles; hats and hair are a shell and a
// pair of blobs shaped per piece (see geometry.js).
import {
    Fn,
    If,
    abs,
    atan,
    attribute,
    clamp,
    cos,
    exp,
    float,
    floor,
    fract,
    length,
    max,
    min,
    mix,
    mod,
    mrt,
    normalGeometry,
    normalLocal,
    normalView,
    normalize,
    positionGeometry,
    sRGBTransferEOTF,
    sin,
    smoothstep,
    step,
    uniform,
    varying,
    vec2,
    vec3,
    vec4,
    dot,
} from "three/tsl";
import { ToonSurfaceMaterial, aaBand, aaStep } from "@oncyber/kit-look/webgpu";
import { FIGURE, HEAD_SCALE } from "./look.js";
import { PART } from "./geometry.js";

const PI = Math.PI;

// ------------------------------------------------------------- helpers

const rotX = (v, a) => {
    const c = cos(a),
        s = sin(a);
    return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
};
const rotY = (v, a) => {
    const c = cos(a),
        s = sin(a);
    return vec3(
        v.x.mul(c).add(v.z.mul(s)),
        v.y,
        v.x.mul(s).negate().add(v.z.mul(c))
    );
};
const rotZ = (v, a) => {
    const c = cos(a),
        s = sin(a);
    return vec3(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)), v.z);
};
/** 1 when x is the whole number k, else 0. */
const is = (x, k) => float(1).sub(step(0.5, abs(x.sub(k))));
/** Pick among values by a whole-number id (a weighted sum of masks). */
const pick = (id, values) => {
    let acc = null;
    values.forEach((v, k) => {
        if (v === 0) return;
        const term = is(id, k).mul(v);
        acc = acc ? acc.add(term) : term;
    });
    return acc ?? float(0);
};
const pick3 = (id, values) =>
    vec3(
        pick(
            id,
            values.map((v) => v[0])
        ),
        pick(
            id,
            values.map((v) => v[1])
        ),
        pick(
            id,
            values.map((v) => v[2])
        )
    );
/** A 24-bit sRGB integer to a linear colour. */
const rgbOf = (v) =>
    sRGBTransferEOTF(
        vec3(floor(v.div(65536)), mod(floor(v.div(256)), 256), mod(v, 256)).div(
            255
        )
    );
const hex = (h) =>
    sRGBTransferEOTF(
        vec3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)
    );

// ------------------------------------------------------------- poses

/**
 * Pose channels per state. Each is a node (or number) in the walk phase
 * `ph` (radians), the character's own clock `T`, and seconds in state `st`.
 */
function statePoses(ph, T, st) {
    const s1 = sin(ph);
    const c1 = abs(cos(ph));
    const breathe = sin(T.mul(2.4));
    const hop = abs(sin(T.mul(7)));
    const pump = sin(T.mul(15));
    const kick = exp(st.mul(-0.7)).mul(0.8).add(0.2);
    return [
        // 0 idle
        {
            bob: breathe.mul(0.006),
            squash: breathe.mul(0.018),
            armPL: sin(T.mul(1.2)).mul(0.07),
            armPR: sin(T.mul(1.2).add(0.6)).mul(-0.07),
            headR: sin(T.mul(0.8)).mul(0.05),
            headP: sin(T.mul(1.1)).mul(0.03),
        },
        // 1 walk
        {
            legL: s1.mul(0.55),
            legR: s1.mul(-0.55),
            armPL: s1.mul(-0.55),
            armPR: s1.mul(0.55),
            bob: c1.mul(0.035),
            lean: 0.08,
            roll: s1.mul(0.05),
            headR: s1.mul(-0.03),
            squash: c1.mul(0.025).sub(0.01),
        },
        // 2 run
        {
            legL: s1.mul(0.95),
            legR: s1.mul(-0.95),
            armPL: s1.mul(-1.0).add(0.25),
            armPR: s1.mul(1.0).add(0.25),
            armRL: 0.22,
            armRR: 0.22,
            bob: c1.mul(0.065),
            lean: 0.27,
            roll: s1.mul(0.06),
            squash: c1.mul(0.05).sub(0.025),
            headP: -0.14,
            mouth: 0.3,
        },
        // 3 jump (airborne): tuck, arms up, stretch at take-off
        {
            legL: 0.55,
            legR: -0.2,
            tuck: 1,
            armRL: 1.8,
            armRR: 1.8,
            armPL: 0.25,
            armPR: 0.25,
            lean: -0.06,
            headP: -0.12,
            squash: exp(st.mul(-5)).mul(0.14),
            happy: 0.5,
            mouth: 0.8,
        },
        // 4 cheer: hop with both arms up
        {
            lift: hop.mul(0.09),
            squash: hop.mul(0.07).sub(0.03),
            armRL: sin(T.mul(14)).mul(0.25).add(2.55),
            armRR: sin(T.mul(14).add(1.6)).mul(0.25).add(2.55),
            legL: hop.mul(0.18),
            legR: hop.mul(-0.18),
            headP: -0.16,
            happy: 1,
            mouth: 1,
        },
        // 5 knocked: flat on the back, legs kicking, dizzy
        {
            flop: min(st.mul(4), 1),
            legL: sin(T.mul(11)).mul(kick).mul(0.5),
            legR: sin(T.mul(11).add(2)).mul(kick).mul(-0.5),
            armRL: sin(T.mul(9)).mul(kick).mul(0.35).add(1.2),
            armRR: sin(T.mul(9).add(1)).mul(kick).mul(0.35).add(1.2),
            headR: sin(T.mul(3)).mul(0.2),
            out: 1,
        },
        // 6 action: pump both arms
        {
            armPL: pump.mul(0.6).add(1.1),
            armPR: pump.mul(0.6).add(1.1),
            armRL: 0.12,
            armRR: 0.12,
            bob: abs(pump).mul(0.02),
            lean: 0.16,
            squash: pump.mul(-0.03),
            headP: 0.08,
            happy: 0.2,
            mouth: 0.6,
        },
        // 7 wave: right arm up and waving
        {
            armRR: sin(T.mul(9)).mul(0.38).add(2.55),
            armPR: 0.25,
            armPL: sin(T.mul(1.2)).mul(0.06),
            headR: 0.12,
            bob: breathe.mul(0.006),
            squash: breathe.mul(0.018),
            happy: 0.7,
        },
        // 8 sad: head down, slumped, swaying
        {
            headP: 0.4,
            lean: 0.12,
            armRL: -0.12,
            armRR: -0.12,
            armPL: 0.15,
            armPR: 0.15,
            roll: sin(T.mul(1.3)).mul(0.04),
            squash: -0.045,
            bob: -0.015,
            sad: 1,
        },
        // 9 crouch: the end of a trip from the lobby, low on bent knees,
        // leaning in, hands on the knees; standing up blends out of it.
        {
            bob: -0.13,
            tuck: 1,
            legL: 0.42,
            legR: 0.42,
            lean: 0.32,
            armPL: 0.55,
            armPR: 0.55,
            armRL: 0.1,
            armRR: 0.1,
            headP: -0.22,
            squash: -0.06,
        },
    ];
}

const CHANNELS = [
    "bob",
    "lean",
    "roll",
    "legL",
    "legR",
    "tuck",
    "armPL",
    "armPR",
    "armRL",
    "armRR",
    "headP",
    "headR",
    "squash",
    "flop",
    "happy",
    "sad",
    "out",
    "mouth",
    "lift",
];

// --------------------------------------------------------------- hats

/**
 * The shell, in head units (head radius 1, centre at 0), for piece `id`
 * at (angle a, ring t), on the rim's underside (`under`) or the return
 * ring (`ret`). Returns [position, normal].
 */
function shellShape(id, a, t, under, ret, around) {
    const sa = sin(a),
        ca = cos(a);
    const front = smoothstep(-0.2, 0.9, ca);
    // How far down each piece reaches (polar angle), and how far out.
    const thMax = pick(id, [
        0,
        mix(0.54 * PI, 0.39 * PI, front), // beanie
        mix(0.5 * PI, 0.43 * PI, front), // cap
        0.27 * PI, // cone (base ring)
        mix(0.8 * PI, 0.37 * PI, front), // bob
        mix(0.56 * PI, 0.36 * PI, front), // buns
        mix(0.56 * PI, 0.36 * PI, front), // bunny
        0,
    ]);
    const R = pick(id, [0, 1.07, 1.05, 1.0, 1.1, 1.045, 1.045, 0]);
    const isBeanie = is(id, 1),
        isCap = is(id, 2),
        isCone = is(id, 3),
        isBob = is(id, 4);
    const tt = min(t, 1);
    // Hair: the rim zigzags into bangs at the front (every other vertex).
    const hairy = is(id, 4).add(is(id, 5)).add(is(id, 6));
    const zig =
        around % 2 === 0
            ? cos(a.mul(around / 2))
                  .mul(0.5)
                  .add(0.5)
            : float(0.5);
    const bangs = hairy
        .mul(front)
        .mul(zig)
        .mul(tt.mul(tt))
        .mul(0.07 * PI);
    const th = tt
        .mul(thMax)
        .sub(bangs)
        .sub(ret.mul(isBob).mul(0.04 * PI));
    // Beanie: a folded rim; return rings tuck inside the head's surface.
    const r = R.add(isBeanie.mul(smoothstep(0.62, 0.8, tt)).mul(0.08))
        .mul(float(1).sub(ret))
        .add(ret.mul(0.95));
    const dir = vec3(sin(th).mul(sa), cos(th), sin(th).mul(ca));
    let q = dir.mul(r);
    // Cap: the front of the rim (and its underside) sticks out as a brim.
    const rim = step(0.999, t).mul(float(1).sub(ret));
    const brim = smoothstep(0.25, 0.9, ca).mul(isCap).mul(rim);
    q = q
        .add(vec3(sa, 0, ca).mul(brim.mul(0.62)))
        .sub(vec3(0, brim.mul(0.05), 0));
    // Cone: from the apex down to a ring on the head.
    const apex = vec3(0, 1.78, 0);
    const base = dir.mul(mix(1.0, 0.86, ret));
    const coneQ = mix(apex, base, tt);
    q = mix(q, coneQ, isCone);
    // Normals: outward on top, down underneath.
    const up = vec3(0, 1, 0);
    let n = normalize(mix(dir, up, brim.mul(0.85)));
    const coneN = normalize(vec3(sa.mul(1.08), 0.74, ca.mul(1.08)));
    n = normalize(mix(n, coneN, isCone));
    const below = max(under, ret);
    n = normalize(mix(n, vec3(dir.x.mul(0.35), -1, dir.z.mul(0.35)), below));
    // Tilt the cone a little, jauntily.
    q = mix(q, rotZ(rotX(q, -0.1), 0.2), isCone);
    n = mix(n, rotZ(rotX(n, -0.1), 0.2), isCone);
    // Pieces without a shell fold it away inside the head.
    const none = is(id, 0).add(is(id, 7));
    q = mix(q, vec3(0, 0.4, 0), none);
    return [q, n];
}

/** The pair of blobs for piece `id`, side `s` (+1 left, -1 right). */
function pairShape(id, s, u) {
    const c = pick3(id, [
        [0, 0.4, 0],
        [0, 1.2, -0.02], // beanie pompom
        [0, 1.04, 0], // cap button
        [0, 1.78, 0], // cone pompom
        [0, 0.4, 0],
        [0.56, 0.86, -0.3], // buns
        [0.33, 1.32, -0.06], // bunny ears
        [0.07, 1.12, 0.1], // tuft
    ]);
    const rad = pick3(id, [
        [0, 0, 0],
        [0.24, 0.24, 0.24],
        [0.1, 0.07, 0.1],
        [0.17, 0.17, 0.17],
        [0, 0, 0],
        [0.3, 0.3, 0.3],
        [0.16, 0.52, 0.085],
        [0.085, 0.32, 0.085],
    ]);
    const tiltZ = pick(id, [0, 0, 0, 0, 0, 0, -0.22, -0.5]).mul(s);
    const tiltX = pick(id, [0, 0, 0, 0, 0, 0, -0.08, 0.35]);
    const centre = vec3(c.x.mul(s), c.y, c.z);
    let q = rotZ(rotX(u.mul(rad), tiltX), tiltZ).add(centre);
    let n = rotZ(rotX(normalize(u.div(max(rad, vec3(0.001)))), tiltX), tiltZ);
    const isCone = is(id, 3);
    q = mix(q, rotZ(rotX(q, -0.1), 0.2), isCone);
    n = mix(n, rotZ(rotX(n, -0.1), 0.2), isCone);
    return [q, n];
}

// ------------------------------------------------------------ material

/**
 * The toon surface, writing its own per-character ink id only where the
 * look's multi-target pass is drawing (a plain render target, such as a
 * reflection or a preview, has no "ink" target to write to).
 */
class CrowdMaterial extends ToonSurfaceMaterial {
    setup(builder) {
        const own = this.mrtNode;
        if (builder.renderer.getMRT() === null) this.mrtNode = null;
        try {
            return super.setup(builder);
        } finally {
            this.mrtNode = own;
        }
    }
}

/**
 * The crowd's material for one level of detail. `time` is a shared
 * uniform (seconds); `inkBase` + slot is each character's ink id.
 */
export function createCrowdMaterial({
    time,
    inkBase = 1000,
    lod = 0,
    shellAround = 12,
}) {
    const iPos = attribute("iPos", "vec4");
    const iAnim = attribute("iAnim", "vec4");
    const iAnim2 = attribute("iAnim2", "vec4");
    const iLook0 = attribute("iLook0", "vec4");
    const iLook1 = attribute("iLook1", "vec4");
    const aPart = attribute("aPart", "vec4");
    const aLocal = attribute("aLocal", "vec4");

    const pid = aPart.w;
    const slot = iAnim2.w;
    const flags = iLook1.x;
    const hatId = mod(flags, 8);
    const headShape = mod(floor(flags.div(8)), 4);
    const bodyType = mod(floor(flags.div(32)), 2);
    const eyeStyle = mod(floor(flags.div(64)), 2);
    const blush = mod(floor(flags.div(128)), 2);

    // The character's own clock, so a crowd doesn't breathe in step.
    const T = time.add(slot.mul(3.7311)).add(fract(slot.mul(0.618)).mul(10));
    const st = iAnim2.x;
    const ph = iAnim.w.mul(2 * PI);
    const poses = statePoses(ph, T, st);
    const weight = (k) =>
        is(iAnim.x, k)
            .mul(iAnim.z)
            .add(is(iAnim.y, k).mul(float(1).sub(iAnim.z)));
    const W = poses.map((_, k) => weight(k));
    const P = {};
    for (const ch of CHANNELS) {
        let acc = null;
        poses.forEach((pose, k) => {
            const v = pose[ch];
            if (v == null || v === 0) return;
            const term = W[k].mul(v);
            acc = acc ? acc.add(term) : term;
        });
        P[ch] = acc ?? float(0);
    }
    // Blink every few seconds, each on its own beat.
    const blinkBeat = fract(T.div(3.3).add(fract(slot.mul(0.37))));
    const blink = float(1).sub(
        smoothstep(0.0, 0.025, abs(blinkBeat.sub(0.03)))
    );

    const F = FIGURE;
    const HEAD_C = vec3(0, F.head.y, 0);
    const NECK = vec3(0, F.neck.y, 0);
    const HIP = vec3(0, F.hip.y, 0);
    const BODY_C = vec3(0, F.body.y, 0);

    const isHead = is(pid, PART.head);
    const isBody = is(pid, PART.body);
    const isArm = is(pid, PART.armL).add(is(pid, PART.armR));
    const isLeg = is(pid, PART.legL).add(is(pid, PART.legR));
    const isShell = is(pid, PART.shell);
    const isPair = is(pid, PART.pairL).add(is(pid, PART.pairR));
    const isHeadGroup = isHead.add(isShell).add(isPair);
    const side = aPart.x.sign();

    const headScale = pick3(headShape, HEAD_SCALE);
    const bodyScale = mix(
        vec3(0.93, 0.98, 0.93),
        vec3(1.17, 1.03, 1.15),
        bodyType
    );
    const widen = mix(-0.012, 0.028, bodyType);

    const deform = Fn(() => {
        const p = vec3(positionGeometry).toVar();
        const n = vec3(normalGeometry).toVar();
        const pivot = vec3(aPart.xyz).toVar();

        // Hats and hair: placed from their parameters, in head units.
        If(isShell.greaterThan(0.5), () => {
            const [q, qn] = shellShape(
                hatId,
                aLocal.x,
                aLocal.y,
                aLocal.z,
                aLocal.w,
                shellAround
            );
            p.assign(HEAD_C.add(q.mul(F.head.r)));
            n.assign(qn);
        });
        If(isPair.greaterThan(0.5), () => {
            const [q, qn] = pairShape(hatId, side, aLocal.xyz);
            p.assign(HEAD_C.add(q.mul(F.head.r)));
            n.assign(qn);
        });
        pivot.assign(mix(pivot, NECK, isPair));

        // Shape: head (with its hat), body build, limbs set wider.
        const hs = mix(vec3(1), headScale, isHeadGroup);
        const bs = mix(vec3(1), bodyScale, isBody);
        p.assign(mix(p, HEAD_C.add(p.sub(HEAD_C).mul(hs)), isHeadGroup));
        p.assign(mix(p, BODY_C.add(p.sub(BODY_C).mul(bs)), isBody));
        n.assign(normalize(n.div(hs.mul(bs))));
        const out = side.mul(widen).mul(isArm.add(isLeg.mul(0.6)));
        p.x.addAssign(out);
        pivot.x.addAssign(out);

        // Limbs and head turn about their pivots.
        const isL = step(0, side);
        const armP = mix(P.armPR, P.armPL, isL);
        const armR = mix(P.armRR, P.armRL, isL).add(0.2);
        const leg = mix(P.legR, P.legL, isL);
        const local = p.sub(pivot).toVar();
        const ln = n.toVar();
        If(isArm.greaterThan(0.5), () => {
            local.assign(rotX(rotZ(local, armR.mul(side)), armP.negate()));
            ln.assign(rotX(rotZ(ln, armR.mul(side)), armP.negate()));
        });
        If(isLeg.greaterThan(0.5), () => {
            local.assign(rotX(local, leg.negate()));
            ln.assign(rotX(ln, leg.negate()));
            local.y.addAssign(P.tuck.mul(0.07));
        });
        If(isHeadGroup.greaterThan(0.5), () => {
            local.assign(rotZ(rotX(local, P.headP), P.headR));
            ln.assign(rotZ(rotX(ln, P.headP), P.headR));
        });
        p.assign(pivot.add(local));
        n.assign(ln);

        // The upper body leans and rolls about the hips, and bobs.
        const upper = float(1).sub(isLeg);
        const fromHip = p.sub(HIP);
        const leaned = HIP.add(rotZ(rotX(fromHip, P.lean), P.roll)).add(
            vec3(0, P.bob, 0)
        );
        p.assign(mix(p, leaned, upper));
        n.assign(mix(n, rotZ(rotX(n, P.lean), P.roll), upper));

        // Squash and stretch about the feet; landings squash.
        const s = float(1).add(P.squash).sub(iAnim2.z.mul(0.22));
        const xz = float(1).div(s.max(0.5).sqrt());
        p.assign(vec3(p.x.mul(xz), p.y.mul(s), p.z.mul(xz)));

        // Knocked: flat on the back.
        const flop = P.flop;
        p.assign(
            rotX(p, flop.mul(-1.5)).add(vec3(0, flop.mul(0.17), flop.mul(0.1)))
        );
        n.assign(rotX(n, flop.mul(-1.5)));

        // Height, heading, place (hops lift the whole character).
        p.y.addAssign(P.lift);
        p.assign(rotY(p.mul(iLook1.y), iPos.w).add(iPos.xyz));
        n.assign(rotY(n, iPos.w));
        normalLocal.assign(normalize(n));
        return p;
    })();

    // ------------------------------------------------------- colours

    const skin = rgbOf(iLook0.x);
    const outfit = rgbOf(iLook0.y);
    const accent = rgbOf(iLook0.z);
    const piece = rgbOf(iLook0.w);
    const pieceAlt = rgbOf(iLook1.z);
    const shoe = rgbOf(iLook1.w);
    const isPairNode = isPair;
    const colA = skin
        .mul(isHead)
        .add(outfit.mul(isBody.add(isArm)))
        .add(shoe.mul(isLeg))
        .add(piece.mul(isShell))
        .add(pieceAlt.mul(isPairNode));
    const colB = skin
        .mul(isHead.add(isArm))
        .add(accent.mul(isBody.add(isLeg)))
        .add(pieceAlt.mul(isShell))
        .add(piece.mul(isPairNode));
    const shellLocal = vec4(
        cos(aLocal.x),
        sin(aLocal.x),
        aLocal.y,
        max(aLocal.z, aLocal.w)
    );
    const vLoc = varying(mix(aLocal, shellLocal, isShell));
    const vPid = varying(pid);
    const vA = varying(colA);
    const vB = varying(colB);
    const vFace = varying(vec4(P.happy, P.sad, P.out, blink));
    const vFace2 = varying(vec4(eyeStyle, blush, P.mouth, hatId));
    const vSlot = varying(slot);

    const INK = hex(0x2a2238);
    const MOUTH = hex(0x7a2436);
    const TONGUE = hex(0xff7a8c);
    const BLUSH = hex(0xff7d99);
    const WHITE = hex(0xffffff);
    const EAR = hex(0xffb3c9);

    const paint = Fn(() => {
        const L = vLoc;
        const id = vPid;
        const c = vec3(vA).toVar();
        const isB = is(id, PART.body);
        const isA = is(id, PART.armL).add(is(id, PART.armR));
        const isG = is(id, PART.legL).add(is(id, PART.legR));
        const isS = is(id, PART.shell);
        const isP = is(id, PART.pairL).add(is(id, PART.pairR));
        const hat = vFace2.w;
        // Body: shirt over shorts, and a round badge on the chest.
        const shorts = aaStep(0.34, L.y.negate());
        const badge = float(1)
            .sub(aaStep(0.17, length(vec2(L.x, L.y.sub(0.22)))))
            .mul(step(0, L.z));
        c.assign(mix(c, vB, shorts.add(badge).min(1).mul(isB)));
        // Arms: sleeve, then the mitten in skin.
        c.assign(mix(c, vB, aaStep(0.6, L.z).mul(isA)));
        // Legs: pants above, shoe with a lighter sole below.
        const sole = aaStep(0.42, L.y.negate()).mul(step(L.w, 0.5));
        c.assign(mix(c, vB, step(0.5, L.w).mul(isG)));
        c.assign(mix(c, mix(c, WHITE, 0.75), sole.mul(isG)));
        // Shell: a swirl on the cone, a ribbed fold on the beanie, shade under.
        const ang = atan(L.y, L.x).div(2 * PI);
        const swirl = aaStep(0.5, fract(L.z.mul(2.2).add(ang)));
        c.assign(mix(c, vB, swirl.mul(is(hat, 3)).mul(isS)));
        const fold = aaStep(0.66, L.z).mul(is(hat, 1));
        c.assign(mix(c, c.mul(0.8), fold.mul(isS)));
        c.assign(mix(c, c.mul(0.7), step(0.5, L.w).mul(isS)));
        // Bunny ears: pink inside.
        const inner = aaStep(0.35, L.z)
            .mul(float(1).sub(aaStep(0.55, abs(L.x))))
            .mul(is(hat, 6));
        c.assign(mix(c, EAR, inner.mul(isP)));
        // Head: the face, in the head's unit-sphere coordinates.
        If(is(id, PART.head).greaterThan(0.5), () => {
            const happy = vFace.x,
                sad = vFace.y,
                out = vFace.z,
                blinkV = vFace.w;
            const eyes = vFace2.x,
                blushOn = vFace2.y,
                mouthOpen = vFace2.z;
            const facing = step(0.1, L.z);
            const fx = L.x,
                fy = L.y;
            const ax = abs(fx).sub(0.33);
            const dy = fy.sub(0.06);
            // Blush.
            const bd = length(
                vec2(abs(fx).sub(0.5).div(0.11), fy.add(0.15).div(0.065))
            );
            const blushM = float(1)
                .sub(smoothstep(0.45, 1.0, bd))
                .mul(0.65)
                .mul(blushOn)
                .mul(facing);
            c.assign(mix(c, BLUSH, blushM));
            // Eyes: dots or tall ovals, blinking; arcs when happy; X when out.
            const rx = mix(0.068, 0.085, eyes);
            const ry = mix(0.078, 0.138, eyes).mul(
                max(float(1).sub(blinkV), 0.12)
            );
            const eyeD = length(vec2(ax.div(rx), dy.div(ry)));
            let open = float(1).sub(aaStep(1, eyeD));
            // Sad: the inner top corners droop.
            const droop = aaStep(0, dy.sub(float(0.05).sub(ax.mul(0.9)))).mul(
                step(0.5, sad)
            );
            open = open.mul(float(1).sub(droop));
            const arcD = length(vec2(ax, fy.sub(0.02)));
            const arc = aaBand(0.055, 0.082, arcD).mul(aaStep(0.02, fy));
            const xd = length(vec2(ax, dy));
            const cross = max(
                float(1).sub(aaStep(0.018, abs(ax.sub(dy)))),
                float(1).sub(aaStep(0.018, abs(ax.add(dy))))
            ).mul(float(1).sub(aaStep(0.085, xd)));
            const happyEyes = step(0.5, happy).mul(
                float(1).sub(step(0.5, blinkV))
            );
            let eyeM = mix(open, arc, happyEyes);
            eyeM = mix(eyeM, cross, step(0.5, out)).mul(facing);
            c.assign(mix(c, INK, eyeM));
            // A highlight in each open eye, on the same side for both.
            const hx = fx.sub(fx.sign().mul(0.33)).sub(0.022);
            const hl = float(1)
                .sub(
                    aaStep(
                        mix(0.018, 0.027, eyes),
                        length(vec2(hx, dy.sub(0.035)))
                    )
                )
                .mul(open)
                .mul(float(1).sub(happyEyes))
                .mul(float(1).sub(step(0.5, out)))
                .mul(facing)
                .mul(step(0.3, float(1).sub(blinkV)));
            c.assign(mix(c, WHITE, hl));
            // Mouth: a smile, open when cheering, a frown when sad, an O when out.
            const my = fy.add(0.12);
            const smile = aaBand(0.12, 0.148, length(vec2(fx, my))).mul(
                float(1).sub(aaStep(-0.2, fy))
            );
            const od = length(vec2(fx.div(0.12), fy.add(0.2).div(0.11)));
            const openM = float(1)
                .sub(aaStep(1, od))
                .mul(float(1).sub(aaStep(-0.2, fy)));
            const tongue = openM.mul(
                float(1).sub(
                    aaStep(
                        0.6,
                        length(vec2(fx.div(0.08), fy.add(0.31).div(0.06)))
                    )
                )
            );
            const frown = aaBand(
                0.09,
                0.115,
                length(vec2(fx, fy.add(0.39)))
            ).mul(aaStep(-0.31, fy));
            const oM = float(1).sub(
                aaStep(1, length(vec2(fx.div(0.05), fy.add(0.24).div(0.065))))
            );
            const kindOpen = step(0.5, mouthOpen).mul(
                float(1).sub(step(0.5, out))
            );
            const kindSad = step(0.5, sad).mul(float(1).sub(kindOpen));
            const kindO = step(0.5, out);
            const kindSmile = float(1)
                .sub(kindOpen)
                .sub(kindSad)
                .sub(kindO)
                .max(0);
            const line = smile
                .mul(kindSmile)
                .add(frown.mul(kindSad))
                .mul(facing);
            c.assign(mix(c, INK, line));
            const inside = openM
                .mul(kindOpen)
                .add(oM.mul(kindO))
                .min(1)
                .mul(facing);
            c.assign(mix(c, MOUTH, inside));
            c.assign(mix(c, TONGUE, tongue.mul(kindOpen).mul(facing)));
        });
        return c;
    })();

    const material = new CrowdMaterial();
    material.colorNode = paint;
    material.positionNode = deform;
    // A soft toy-like shine, fixed to the view (sun-independent).
    const shineDir = normalize(vec3(-0.35, 0.6, 0.75));
    const shine = smoothstep(0.86, 0.93, dot(normalView, shineDir)).mul(
        lod === 2 ? 0 : 0.18
    );
    material.emissiveNode = vec3(shine);
    // Each character its own ink id, so lines appear between characters.
    material.mrtNode = mrt({ ink: vec4(float(inkBase).add(vSlot), 0, 0, 1) });
    material.name = `party-folk-${lod}`;
    return material;
}
