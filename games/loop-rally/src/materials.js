// tokens-ok-file: paint for a 3D scene (track, cars, city colours).
// The game's materials as TSL node materials, for three.js's
// WebGPURenderer (and its WebGL2 fallback). Every surface is the look
// kit's toon material with its colour, and where it glows its emission,
// drawn by a few nodes from a per-vertex `pattern` attribute, the world
// position or the object's own position: the road's panels, neon lanes and
// boost chevrons, the barriers' light strips, the cars' neon lines, the
// streets. Nothing is a texture except what comes from the city's kit, and
// every edge is antialiased (aaStep: one pixel's blur from fwidth), so
// lines stay crisp up close and settle to their average far off instead of
// shimmering.
//
// The palette is the kit city's (a cyberpunk night: navy panels, blue and
// cyan neon, hot magenta and amber accents), so the track reads as the
// city's own elevated road.
import * as THREE from "three/webgpu";
import {
    Fn,
    abs,
    attribute,
    clamp,
    color,
    float,
    floor,
    fract,
    max,
    min,
    mix,
    mod,
    mx_noise_float,
    positionLocal,
    positionWorld,
    positionWorldDirection,
    sin,
    smoothstep,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import { ToonSurfaceMaterial, aaBand, aaStep } from "@oncyber/kit-look/webgpu";

/** The palette: picked as they should be seen (the look has no tone mapping). */
export const PAINT = {
    // The road and its structure: the kit's navy panels.
    road: 0x1b1f3d,
    roadPanel: 0x232850,
    roadLane: 0x10132a,
    structure: 0x252a52,
    structureDark: 0x14172f,
    trim: 0x3a4290,
    // Neon.
    blue: 0x3c5cff,
    cyan: 0x23e0ff,
    magenta: 0xff3df0,
    violet: 0x8a5cff,
    amber: 0xffb03a,
    red: 0xff2d55,
    green: 0x3dff9a,
    white: 0xe9f0ff,
    // The ground and the night.
    asphalt: 0x15172a,
    sidewalk: 0x24273f,
    glass: 0x0d1630,
    skyTop: 0x05061a,
    skyHorizon: 0x3a1f5c,
    haze: 0x2a1a48,
};

const c = (hex) => new THREE.Color(hex);
const col = (hex) => color(c(hex));

/** Plain toon colour, for parts with no pattern. */
export function toon(hex, { glow = 0, soft, side } = {}) {
    const m = new ToonSurfaceMaterial({ side: side ?? THREE.FrontSide });
    m.colorNode = col(hex);
    if (glow) m.emissiveNode = col(hex).mul(glow);
    if (soft != null) m.rampSoft = soft;
    return m;
}

/**
 * Light itself: a colour that glows, unlit, bright enough for the bloom.
 * `strength` above 1 pushes it over the bloom's threshold.
 */
export function neon(hex, strength = 2.2, options = {}) {
    const m = new THREE.MeshBasicNodeMaterial({
        side: options.side ?? THREE.FrontSide,
        transparent: options.transparent ?? false,
        depthWrite: options.depthWrite ?? true,
        blending: options.blending ?? THREE.NormalBlending,
        fog: options.fog ?? true,
    });
    m.colorNode = col(hex).mul(strength);
    m.userData.noInk = options.noInk ?? true;
    return m;
}

const pattern = () => attribute("pattern", "vec4");

/**
 * The road: the kit's navy deck panels, a seam every 6 m and across each
 * lane, a darker gutter along each barrier with a cyan neon line, dashed
 * centre and lane lines, the start line's checkers, and magenta chevrons on
 * the boost pads that scroll forward. pattern = (across in m, along in m,
 * boost 0/1, half width).
 */
export function roadMaterial() {
    const time = uniform(0);
    const trackLength = uniform(1000);
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.2;
    const p = pattern();
    const x = p.x,
        s = p.y,
        half = p.w;
    const ax = abs(x);
    // Deck panels: 6 m long, three across, with a soft bevel shade.
    const panelS = fract(s.div(6));
    const panelX = fract(x.add(half).div(half.mul(2).div(3)));
    const seam = max(aaBand(0.0, 0.012, panelS), aaBand(0.0, 0.01, panelX));
    const panelShade = mx_noise_float(vec3(floor(s.div(6)), floor(x.div(4)), 0))
        .mul(0.06)
        .add(1);
    let base = mix(
        col(PAINT.road),
        col(PAINT.roadPanel),
        aaStep(0.5, fract(s.div(12))).mul(0.35)
    );
    base = base.mul(panelShade);
    base = mix(base, col(PAINT.roadLane), seam.mul(0.8));
    // Gutters along the barriers.
    const gutter = aaStep(half.sub(1.5), ax);
    base = mix(base, col(PAINT.roadLane), gutter);
    // Lines: the neon edge, dashed lanes, the centre dash.
    const edge = aaBand(half.sub(1.62), half.sub(1.42), ax);
    const laneDash = aaBand(
        half.mul(1 / 3).sub(0.1),
        half.mul(1 / 3).add(0.1),
        ax
    ).mul(aaBand(0.0, 0.5, fract(s.div(5))));
    const centre = float(1)
        .sub(aaStep(0.12, ax))
        .mul(aaBand(0.0, 0.42, fract(s.div(8))));
    const white = col(PAINT.white);
    base = mix(base, white.mul(0.7), max(laneDash, centre));
    let glow = col(PAINT.cyan).mul(edge.mul(1.6));
    glow = glow.add(white.mul(max(laneDash, centre).mul(0.35)));
    // The start line: a band of checkers.
    const fromStart = min(s, trackLength.sub(s));
    const checker = abs(
        mod(floor(x.div(0.9)).add(floor(s.add(0.9).div(0.9))), 2)
    );
    const onLine = float(1).sub(aaStep(1.8, fromStart));
    base = mix(base, mix(col(PAINT.roadLane), white, checker), onLine);
    glow = glow.add(white.mul(checker.mul(onLine).mul(0.4)));
    // Boost chevrons scrolling forward.
    const chev = fract(s.sub(ax.mul(0.9)).div(2.2).sub(time.mul(1.6)));
    const boost = p.z
        .mul(aaBand(0.0, 0.45, chev))
        .mul(float(1).sub(aaStep(half.sub(2.4), ax)));
    base = mix(base, col(PAINT.magenta), boost);
    glow = glow.add(col(PAINT.magenta).mul(boost.mul(1.4)));
    m.colorNode = base;
    m.emissiveNode = glow;
    m.userData.uniforms = { time, trackLength };
    return m;
}

/**
 * The barriers and the deck's edge: navy panels with the kit's rail, a
 * neon strip along the top and amber running lights every 2 m.
 * pattern = (across, along in m, boost, height across the face 0..1).
 */
export function barrierMaterial({ strip = PAINT.blue } = {}) {
    const m = new ToonSurfaceMaterial();
    const p = pattern();
    const s = p.y,
        v = p.w;
    const panel = aaBand(0.0, 0.03, fract(s.div(4)));
    let base = mix(col(PAINT.structure), col(PAINT.structureDark), panel);
    base = mix(base, col(PAINT.trim), aaBand(0.42, 0.5, v));
    const top = aaBand(0.78, 0.92, v);
    const dot = aaBand(0.45, 0.55, fract(s.div(2))).mul(aaBand(0.2, 0.34, v));
    base = mix(base, col(strip), top);
    base = mix(base, col(PAINT.amber), dot);
    m.colorNode = base;
    m.emissiveNode = col(strip)
        .mul(top.mul(1.8))
        .add(col(PAINT.amber).mul(dot.mul(1.5)));
    return m;
}

/**
 * Structure (supports, beams, the deck's underside, the gate): dark metal
 * panels in world space, a seam grid and a thin trim light every few
 * metres up a column.
 */
export function structureMaterial({ light = PAINT.violet, scale = 1 } = {}) {
    const m = new ToonSurfaceMaterial();
    const p = positionWorld.mul(scale);
    const grid = max(
        aaBand(0.0, 0.02, fract(p.x.add(p.z).div(2.5))),
        aaBand(0.0, 0.02, fract(p.y.div(2.5)))
    );
    let base = mix(col(PAINT.structure), col(PAINT.structureDark), grid);
    const band = aaBand(0.0, 0.06, fract(p.y.div(7)));
    base = mix(base, col(light), band);
    m.colorNode = base;
    m.emissiveNode = col(light).mul(band.mul(1.4));
    return m;
}

/**
 * The ground: the kit's dark streets in a grid, sidewalks of tiles, neon
 * lane lines and crossings, all from the world position. `block` is the
 * grid's spacing and `street` a street's width.
 */
export function groundMaterial({ block, street, origin }) {
    const m = new ToonSurfaceMaterial();
    const p = positionWorld.xz.sub(vec2(origin.x, origin.y));
    const cell = mod(p, block);
    const d = min(cell, vec2(block).sub(cell));
    const halfStreet = float(street / 2);
    const inStreet = max(
        float(1).sub(aaStep(halfStreet, d.x)),
        float(1).sub(aaStep(halfStreet, d.y))
    );
    const tile = fract(p.div(2.5));
    const tiles = max(aaBand(0, 0.03, tile.x), aaBand(0, 0.03, tile.y));
    let base = mix(
        col(PAINT.sidewalk),
        col(PAINT.structureDark),
        tiles.mul(0.6)
    );
    base = mix(base, col(PAINT.asphalt), inStreet);
    // Lane lines down each street, dashed, and a neon kerb.
    const alongX = float(1).sub(aaStep(halfStreet, d.y));
    const alongZ = float(1).sub(aaStep(halfStreet, d.x));
    const dashX = float(1)
        .sub(aaStep(0.12, abs(d.y)))
        .mul(aaBand(0, 0.5, fract(p.x.div(6))))
        .mul(float(1).sub(alongZ));
    const dashZ = float(1)
        .sub(aaStep(0.12, abs(d.x)))
        .mul(aaBand(0, 0.5, fract(p.y.div(6))))
        .mul(float(1).sub(alongX));
    const kerb = max(
        aaBand(halfStreet.sub(0.12), halfStreet.add(0.12), d.x).mul(
            float(1).sub(alongX)
        ),
        aaBand(halfStreet.sub(0.12), halfStreet.add(0.12), d.y).mul(
            float(1).sub(alongZ)
        )
    );
    const lines = max(dashX, dashZ);
    base = mix(base, col(PAINT.white).mul(0.5), lines);
    m.colorNode = base;
    m.emissiveNode = col(PAINT.cyan)
        .mul(kerb.mul(0.9))
        .add(col(PAINT.white).mul(lines.mul(0.12)));
    return m;
}

/**
 * The night sky: navy overhead, violet at the horizon, a scatter of stars.
 * For `scene.backgroundNode`.
 */
export function skyNode() {
    return Fn(() => {
        const d = positionWorldDirection;
        const h = clamp(d.y, 0, 1);
        let sky = mix(
            col(PAINT.skyHorizon),
            col(PAINT.skyTop),
            smoothstep(0, 0.45, h)
        );
        const star = smoothstep(0.86, 0.9, mx_noise_float(d.mul(180)))
            .mul(smoothstep(0.08, 0.3, h))
            .mul(0.8);
        sky = sky.add(vec3(star));
        return sky;
    })();
}

/**
 * A surface drawn from a kit texture, in the look: lit by the toon ramp
 * and lit by itself, as the kit's baked textures are (its neon glows, its
 * panels keep their shading in the dark). `glow` is how much it lights
 * itself.
 */
export function kitMaterial(map, { glow = 0.85, side, alphaTest = 0 } = {}) {
    const m = new ToonSurfaceMaterial({ side: side ?? THREE.FrontSide });
    m.rampSoft = 0.3;
    const t = texture(map, uv());
    m.colorNode = t.rgb;
    m.emissiveNode = t.rgb.mul(glow);
    if (alphaTest) {
        m.opacityNode = t.a;
        m.alphaTest = alphaTest;
    }
    return m;
}

/**
 * A facade from a kit texture: one rectangle of its atlas (`rect`: u0, v0,
 * u1, v1) repeated over a wall every `tile` metres, from the wall's own
 * coordinates in metres (uv), so procedural buildings wear the kit's
 * windows and panels. The repeat's edge is antialiased in the sampling
 * gradient (no seam lines), and each tile gets a slight shade of its own.
 */
export function kitFacadeMaterial(
    map,
    rect,
    { tile = [6, 6], glow = 0.95 } = {}
) {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.3;
    const metres = uv();
    const cell = metres.div(vec2(tile[0], tile[1]));
    const f = fract(cell);
    const at = vec2(rect[0], rect[1]).add(
        f.mul(vec2(rect[2] - rect[0], rect[3] - rect[1]))
    );
    // Gradients from the unwrapped coordinate, so the wrap has no seam.
    const grad = vec2(rect[2] - rect[0], rect[3] - rect[1]);
    const t = texture(map, at).grad(
        cell.dFdx().mul(grad),
        cell.dFdy().mul(grad)
    );
    const shade = mx_noise_float(vec3(floor(cell), 0))
        .mul(0.25)
        .add(1);
    // Dark panels stay dark; only the atlas's lit windows and strips glow.
    const lit = smoothstep(0.18, 0.55, max(t.r, max(t.g, t.b)));
    m.colorNode = t.rgb.mul(shade).mul(0.8);
    m.emissiveNode = t.rgb
        .mul(shade)
        .mul(lit)
        .mul(glow * 1.6);
    return m;
}

/**
 * The cars' paint: a dark body, its hot accent in hard-edged neon lines
 * along the body (object space), a band round the sides and a lit stripe
 * over the top. `neonLine` glows.
 */
export function paintMaterial({ base, stripe, accent, stripeWidth, band }) {
    const m = new ToonSurfaceMaterial();
    m.rampSoft = 0.08;
    const p = positionLocal;
    const ax = abs(p.x);
    const stripes = aaBand(stripeWidth * 0.2, stripeWidth, ax)
        .mul(aaStep(band * 0.7, p.y))
        .mul(stripeWidth > 0.001 ? 1 : 0);
    const sideLine = aaBand(band - 0.035, band + 0.035, p.y).mul(
        band > 0 ? 1 : 0
    );
    // A hard crease: the lower body a shade darker than the upper.
    const lower = float(1).sub(aaStep(band, p.y)).mul(0.35);
    let body = mix(col(base), col(base).mul(0.55), lower);
    body = mix(body, col(stripe), stripes);
    body = mix(body, col(accent), sideLine);
    m.colorNode = body;
    m.emissiveNode = col(accent)
        .mul(sideLine.mul(2.2))
        .add(col(stripe).mul(stripes.mul(0.25)));
    return m;
}

/** Tinted glass: dark, with a sweep of light across it. */
export function glassMaterial() {
    const m = new ToonSurfaceMaterial();
    const p = positionLocal;
    const streak = aaBand(
        0.0,
        0.18,
        fract(p.x.mul(0.6).add(p.y.mul(1.1)).add(0.3))
    );
    m.colorNode = mix(
        col(PAINT.glass),
        col(PAINT.violet).mul(0.6),
        streak.mul(0.5)
    );
    m.emissiveNode = col(PAINT.cyan).mul(streak.mul(0.12));
    m.userData.noInk = false;
    return m;
}

export { sin };
