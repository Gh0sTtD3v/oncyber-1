// tokens-ok-file: paint for a 3D scene (sky, grass, sand, props).
// The plaza's materials, all TSL on the look's toon material, made once in
// buildPlaza (none during play). One `time` uniform drives every bit of
// motion in the vertex shaders: leaves sway, balloons bob, pennants flap,
// clouds drift. Every procedural edge is antialiased (aaStep / aaBand).
import * as THREE from "three/webgpu";
import {
    Fn,
    abs,
    atan,
    attribute,
    clamp,
    color,
    cos,
    dot,
    float,
    instanceIndex,
    length,
    max,
    mix,
    mx_noise_float,
    normalView,
    normalWorld,
    normalize,
    positionGeometry,
    positionLocal,
    positionWorld,
    positionWorldDirection,
    sin,
    smoothstep,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { ToonSurfaceMaterial, aaBand, aaStep } from "@oncyber/kit-look/webgpu";
import { ARENA_RADIUS, BOOTHS, PATH, PLAZA } from "../layout.js";
import { PAINT } from "../palette.js";
import { PLAZA_SAND, STAGE_SAND } from "./plan.js";

const col = (hex) => color(new THREE.Color(hex));
const TAU = Math.PI * 2;

/** Paint grain: a broad wash and a fine tooth (as the look's surface()). */
function grain(p, amount = 0.35) {
    const broad = mx_noise_float(p.mul(0.7));
    const fine = mx_noise_float(p.mul(27.9));
    return float(1).add(
        broad
            .mul(0.07)
            .add(fine.mul(0.05))
            .mul(amount * 2)
    );
}

/** A glossy dot where the surface faces a light just above the camera. */
function highlight(sharp = 0.9) {
    const toward = normalize(vec3(-0.35, 0.55, 0.76));
    const d = dot(normalView, toward);
    return aaStep(sharp, d).mul(0.7).add(smoothstep(0.7, 1.0, d).mul(0.1));
}

/**
 * The one material for every static part (./kit.js writes its attributes):
 * colour per vertex, a pattern by kind, grain, crevice darkening above
 * each part's base, and glow or gloss.
 */
export function uberMaterial() {
    const m = new ToonSurfaceMaterial();
    const paint = attribute("paint", "vec3");
    const paint2 = attribute("paint2", "vec3");
    const surf = attribute("surf", "vec4");
    const lp = attribute("lp", "vec3");
    const kind = surf.x;
    const is = (k) => float(1).sub(clamp(abs(kind.sub(k)), 0, 1));
    const body = Fn(() => {
        // panel: a darker border near the box's edges, rivets at corners.
        const ex = aaStep(0.415, abs(lp.x));
        const ey = aaStep(0.415, abs(lp.y));
        const ez = aaStep(0.415, abs(lp.z));
        const panel = clamp(ex.mul(ey).add(ey.mul(ez)).add(ex.mul(ez)), 0, 1);
        // stripes: diagonal, in local metres.
        const stripes = aaStep(
            0,
            sin(
                lp.x
                    .add(lp.y)
                    .add(lp.z)
                    .mul(TAU * 2.2)
            )
        );
        // swirl: a two-armed spiral in local xy.
        const r = length(lp.xz);
        const ang = atan(lp.z, lp.x);
        const swirl = aaStep(0, sin(ang.mul(3).add(r.mul(11))));
        // stage: an inset ring line on the top.
        const top = smoothstep(0.6, 0.9, normalWorld.y);
        const rr = length(lp.xz);
        const stage = aaBand(ARENA_RADIUS - 0.62, ARENA_RADIUS - 0.42, rr)
            .add(aaStep(rr, 0.55))
            .mul(top);
        // ribbon: a band across x and across z (gift box).
        const ribbon = max(aaStep(abs(lp.x), 0.09), aaStep(abs(lp.z), 0.09));
        // rings: bands up local y (party popper).
        const rings = aaStep(0, sin(lp.y.mul(TAU * 2.4)));
        const amount = panel
            .mul(is(1))
            .add(stripes.mul(is(2)))
            .add(swirl.mul(is(3)))
            .add(stage.mul(is(4)))
            .add(ribbon.mul(is(5)))
            .add(rings.mul(is(6)));
        let c = mix(paint, paint2, clamp(amount, 0, 1));
        c = c.mul(grain(positionWorld, 0.3));
        // Crevices: darker just above the part's base.
        const above = positionWorld.y.sub(surf.y);
        const side = float(1).sub(smoothstep(0.5, 0.9, normalWorld.y));
        const ao = float(1).sub(
            surf.w.mul(side).mul(float(1).sub(smoothstep(0.0, 0.65, above)))
        );
        return c.mul(ao);
    })();
    m.colorNode = body;
    const glow = max(surf.z, 0);
    const gloss = max(surf.z.negate(), 0);
    m.emissiveNode = body
        .mul(glow)
        .add(vec3(1, 1, 1).mul(gloss).mul(highlight(0.975)));
    return m;
}

/**
 * The ground: grass with mowing stripes and patches, the sand path from
 * the spawn into the plaza's sand disc, sand round every stage, darker
 * edges. All one disc, drawn by the shader (no overlapping decals).
 */
export function groundMaterial() {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.2;
    const body = Fn(() => {
        const p = positionWorld.xz;
        const x = p.x;
        const z = p.y;
        // Path: its half width flares into the plaza (plan.pathHalfWidth).
        const flare = clamp(
            float(PATH.toZ + 9)
                .sub(z)
                .div(9),
            0,
            1
        );
        const half = float(PATH.width / 2).add(flare.mul(flare).mul(4));
        const wob = mx_noise_float(vec3(z.mul(0.35), 0, 3)).mul(0.25);
        let d = abs(x).sub(half).sub(wob);
        d = max(d, float(PATH.toZ - 3).sub(z)); // starts at the plaza
        // Plaza disc and stage rings, joined smoothly.
        const smin = (a, b, k) => {
            const h = clamp(float(0.5).add(b.sub(a).mul(0.5 / k)), 0, 1);
            return mix(b, a, h).sub(h.mul(float(1).sub(h)).mul(k));
        };
        const disc = length(p.sub(vec2(PLAZA.x, PLAZA.z))).sub(PLAZA_SAND);
        d = smin(d, disc, 2.5);
        for (const b of BOOTHS) {
            const ring = length(p.sub(vec2(b.arena.x, b.arena.z))).sub(
                STAGE_SAND
            );
            d = smin(d, ring, 2.2);
        }
        const edgeWob = mx_noise_float(vec3(x.mul(0.5), z.mul(0.5), 7)).mul(
            0.18
        );
        d = d.add(edgeWob);
        const sand = float(1).sub(aaStep(0, d));
        const rim = aaBand(-0.55, 0.0, d);
        // Grass: mowing stripes across the view, broad patches, a tooth.
        const stripe = aaStep(0, sin(x.add(z.mul(0.35)).mul(TAU / 6)));
        const patch = smoothstep(
            0.1,
            0.5,
            mx_noise_float(vec3(x.mul(0.06), z.mul(0.06), 1))
        );
        let grass = mix(col(PAINT.grass), col(PAINT.grass).mul(1.08), stripe);
        grass = mix(grass, col(PAINT.grassDeep), patch.mul(0.55));
        // Little darker tufts.
        const tuft = aaStep(
            0.42,
            mx_noise_float(vec3(x.mul(1.7), z.mul(1.7), 5))
        );
        grass = mix(grass, col(PAINT.grassDeep), tuft.mul(0.35));
        // Sand: speckles and soft worn tracks.
        const speck = aaStep(0.5, mx_noise_float(vec3(x.mul(4), z.mul(4), 9)));
        let sandC = mix(col(PAINT.path), col(PAINT.pathEdge), speck.mul(0.35));
        const worn = smoothstep(
            0.2,
            0.6,
            mx_noise_float(vec3(x.mul(0.15), z.mul(0.15), 2))
        );
        sandC = mix(sandC, col(PAINT.path).mul(1.06), worn.mul(0.6));
        sandC = mix(sandC, col(PAINT.pathEdge), rim);
        const c = mix(grass, sandC, sand);
        return c.mul(grain(positionWorld, 0.25));
    })();
    m.colorNode = body;
    return m;
}

/**
 * The painted sky for scene.backgroundNode: deep blue overhead to a pale
 * horizon, with flat toon cumulus (white tops, blue-grey bellies) that
 * drift slowly round.
 */
export function skyNode(time) {
    return Fn(() => {
        const d = normalize(positionWorldDirection);
        const h = clamp(d.y, -0.2, 1);
        let sky = mix(
            col(PAINT.horizon),
            col(PAINT.skyMid),
            smoothstep(0.0, 0.18, h)
        );
        sky = mix(sky, col(PAINT.skyTop), smoothstep(0.12, 0.6, h));
        // Clouds: noise on the view direction, squashed so they read long
        // and low, in a band above the horizon. Drift = turn round y.
        const a = time.mul(0.0035);
        const ca = cos(a),
            sa = sin(a);
        const dx = d.x.mul(ca).sub(d.z.mul(sa));
        const dz = d.x.mul(sa).add(d.z.mul(ca));
        const field = (y) => {
            const q = vec3(dx.mul(1.9), y.mul(6.6), dz.mul(1.9));
            return mx_noise_float(q)
                .add(mx_noise_float(q.mul(2.3).add(4.1)).mul(0.35))
                .add(mx_noise_float(q.mul(5.1).add(9.7)).mul(0.1));
        };
        // Band: clouds live between the horizon and ~35 degrees.
        const band = smoothstep(0.03, 0.12, h).mul(
            float(1).sub(smoothstep(0.32, 0.62, h))
        );
        const thr = float(0.62).sub(band.mul(0.45));
        const n = field(d.y);
        const cloud = smoothstep(thr, thr.add(0.05), n).mul(
            smoothstep(0.01, 0.06, h)
        );
        // Bellies: the field a little lower is thinner -> shade.
        const below = field(d.y.sub(0.045));
        const belly = float(1).sub(
            smoothstep(thr.add(0.02), thr.add(0.14), below)
        );
        const cc = mix(
            col(PAINT.cloud),
            col(PAINT.cloudShade),
            belly.mul(0.85)
        );
        // Far clouds take a little of the haze.
        const cfar = mix(
            cc,
            col(PAINT.horizon),
            float(1).sub(smoothstep(0.02, 0.2, h)).mul(0.45)
        );
        sky = mix(sky, cfar, cloud);
        return sky;
    })();
}

/**
 * Balloons: glossy, instanced (colour from instanceColor), each bobbing
 * and drifting on its own phase.
 */
export function balloonMaterial(time) {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.4; // rubber lets light through: a soft terminator
    const phase = float(instanceIndex).mul(1.618);
    const bob = sin(time.mul(1.4).add(phase)).mul(0.09);
    const side = sin(time.mul(0.9).add(phase.mul(1.7))).mul(0.05);
    m.positionNode = positionLocal.add(vec3(side, bob, side.mul(0.6)));
    m.colorNode = vec3(1, 1, 1).mul(grain(positionGeometry.mul(3), 0.15));
    // Rubber: a broad sheen and a crisp window highlight toward the light,
    // and a pale rim where the surface turns away (the sky in it).
    const toward = normalize(vec3(-0.35, 0.55, 0.76));
    const d = dot(normalView, toward);
    const sheen = smoothstep(0.55, 1.0, d).mul(0.22);
    const spot = aaStep(0.93, d).mul(0.75);
    const rim = smoothstep(0.55, 0.95, float(1).sub(abs(normalView.z))).mul(
        0.16
    );
    m.emissiveNode = vec3(1, 1, 1)
        .mul(sheen.add(spot))
        .add(vec3(0.75, 0.88, 1).mul(rim));
    return m;
}

/** The bell: polished gold with a highlight. */
export function bellMaterial() {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.18;
    const paint = attribute("paint", "vec3");
    m.colorNode = paint;
    m.emissiveNode = vec3(1, 0.95, 0.8).mul(highlight(0.975));
    return m;
}

/**
 * Leaves: lumpy canopies (instanced, colour from instanceColor) with a
 * lighter top and a darker underside, swaying with a wind that rolls
 * across the plaza.
 */
export function foliageMaterial(time) {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.16;
    const p = positionLocal;
    const lift = max(positionGeometry.y.add(0.2), 0);
    const wave = sin(time.mul(1.3).add(p.x.mul(0.18)).add(p.z.mul(0.11)));
    const flutter = sin(time.mul(3.1).add(p.x.mul(1.3)).add(p.y.mul(1.7)));
    const sway = wave.mul(0.07).add(flutter.mul(0.025)).mul(lift);
    m.positionNode = p.add(vec3(sway, 0, sway.mul(0.6)));
    const top = smoothstep(-0.3, 0.9, normalWorld.y);
    const clump = aaStep(0.25, mx_noise_float(positionWorld.mul(1.25)));
    m.colorNode = Fn(() => {
        const base = vec3(1, 1, 1).mul(mix(float(0.86), float(1.08), top));
        return base.mul(mix(float(1), float(0.88), clump));
    })();
    return m;
}

/** Trunks and other instanced plain parts: colour from instanceColor. */
export function instancedPlain() {
    const m = new ToonSurfaceMaterial();
    m.colorNode = vec3(1, 1, 1).mul(grain(positionWorld, 0.35));
    return m;
}

/** Pennants: flat triangles that flap about the string they hang from. */
export function pennantMaterial(time) {
    const m = new ToonSurfaceMaterial({ side: THREE.DoubleSide });
    m.rampSoft = 0.3;
    const phase = float(instanceIndex).mul(0.7);
    const down = positionGeometry.y.negate().max(0);
    const flap = sin(time.mul(2.2).sub(phase)).mul(down).mul(0.45);
    m.positionNode = positionLocal.add(vec3(0, 0, flap));
    m.colorNode = vec3(1, 1, 1);
    return m;
}

/** Flowers: a little brighter than their colour so they pop on the grass. */
export function flowerMaterial(time) {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.3;
    const h = max(positionGeometry.y, 0);
    const nod = sin(
        time
            .mul(1.7)
            .add(positionLocal.x.mul(0.9))
            .add(positionLocal.z.mul(0.7))
    );
    m.positionNode = positionLocal.add(vec3(nod.mul(h).mul(0.12), 0, 0));
    m.colorNode = vec3(1, 1, 1);
    return m;
}

export function timeUniform() {
    return uniform(0);
}
