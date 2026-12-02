// tokens-ok-file: paint for a 3D scene (track, cars, city colours).
// Toon materials with procedural surface patterns: the road's dashes and
// boost chevrons, the buildings' windows, the streets, the cars' stripes.
// Each is the look kit's two-step toon material with a few lines of GLSL
// that change the surface colour from a per-vertex `pattern` attribute (or
// the world position), so nothing needs a texture and every line stays
// sharp at any distance (edges are antialiased with fwidth).
import * as THREE from "three";
import { toonGradient } from "@oncyber/kit-look/three";

/** The palette: picked as they should be seen (the look has no tone mapping). */
export const PAINT = {
    track: 0xff6a14,
    trackSide: 0xf25a0a,
    trackUnder: 0xc2440c,
    trackLane: 0x5a2412,
    white: 0xfff8ec,
    cream: 0xf6ead2,
    boost: 0x35f0ff,
    support: 0xf1ecf4,
    supportCap: 0x2f6bff,
    asphalt: 0x8c93a8,
    sidewalk: 0xe9dfcb,
    grass: 0x9bd36a,
    plaza: 0xe7d6b8,
    glass: 0x2a3d66,
    glassLit: 0x9fd3ff,
    frame: 0xfff4e0,
    skyTop: 0x2f7fe0,
    skyHorizon: 0xbfe3ff,
};

const ANTIALIAS = /* glsl */ `
    float aaStep(float edge, float x) {
        float w = max(fwidth(x), 1e-4) * 0.75;
        return smoothstep(edge - w, edge + w, x);
    }
    // 1 inside [a, b], antialiased.
    float aaBand(float a, float b, float x) {
        return aaStep(a, x) * (1.0 - aaStep(b, x));
    }
`;

/**
 * A toon material whose colour a GLSL snippet changes. The snippet runs
 * after the base colour (and vertex colour) is set, can read `vPat` (the
 * vertex's `pattern` attribute, a vec4), `vWorld` (world position) and
 * `vLocal` (object position), its own uniforms, and writes
 * `diffuseColor.rgb`. `emissive` lets it make a part glow:
 * `patternGlow` (vec3) is added after lighting.
 */
export function patternMaterial({
    name,
    color = 0xffffff,
    uniforms = {},
    functions = "",
    fragment = "",
    vertexColors = false,
    side = THREE.FrontSide,
    fog = true,
} = {}) {
    const material = new THREE.MeshToonMaterial({
        color,
        gradientMap: toonGradient(),
        vertexColors,
        side,
        fog,
    });
    material.name = name;
    material.userData.uniforms = uniforms;
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
            .replace(
                "#include <common>",
                `#include <common>
                attribute vec4 pattern;
                varying vec4 vPat;
                varying vec3 vWorld;
                varying vec3 vLocal;`,
            )
            .replace(
                "#include <begin_vertex>",
                `#include <begin_vertex>
                vPat = pattern;
                vLocal = position;
                {
                    vec4 w = vec4(transformed, 1.0);
                    #ifdef USE_INSTANCING
                    w = instanceMatrix * w;
                    #endif
                    vWorld = (modelMatrix * w).xyz;
                }`,
            );
        const declared = Object.keys(uniforms)
            .map((key) => {
                const v = uniforms[key].value;
                const type =
                    v instanceof THREE.Color
                        ? "vec3"
                        : v instanceof THREE.Vector2
                          ? "vec2"
                          : v instanceof THREE.Vector3
                            ? "vec3"
                            : v instanceof THREE.Vector4
                              ? "vec4"
                              : "float";
                return `uniform ${type} ${key};`;
            })
            .join("\n");
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                `#include <common>
                varying vec4 vPat;
                varying vec3 vWorld;
                varying vec3 vLocal;
                ${declared}
                ${ANTIALIAS}
                ${functions}`,
            )
            .replace(
                "#include <color_fragment>",
                `#include <color_fragment>
                vec3 patternGlow = vec3(0.0);
                ${fragment}`,
            )
            .replace(
                "#include <opaque_fragment>",
                `outgoingLight += patternGlow;
                #include <opaque_fragment>`,
            );
    };
    material.customProgramCacheKey = () => `loop-rally:${name}`;
    return material;
}

/** Plain toon colour, for parts with no pattern. */
export function toon(color, options = {}) {
    return new THREE.MeshToonMaterial({
        color,
        gradientMap: toonGradient(),
        ...options,
    });
}

const c = (hex) => new THREE.Color(hex);

/**
 * The road: orange plastic with a dashed centre line, darker lanes along
 * the walls with their own dashes, a joint every few metres like toy track
 * pieces, and chevrons on boost pads. vPat = (across in m, along in m,
 * boost 0/1, half width).
 */
export function roadMaterial() {
    return patternMaterial({
        name: "road",
        color: PAINT.track,
        uniforms: {
            laneColor: { value: c(PAINT.trackLane) },
            lineColor: { value: c(PAINT.white) },
            boostColor: { value: c(PAINT.boost) },
            time: { value: 0 },
            trackLength: { value: 1000 },
        },
        fragment: /* glsl */ `
            float x = vPat.x;
            float s = vPat.y;
            float half_ = vPat.w;
            float ax = abs(x);
            vec3 col = diffuseColor.rgb;
            // A slight sheen band down the middle of each lane, like moulded plastic.
            col *= 1.0 + 0.05 * (1.0 - aaStep(0.5, abs(fract(ax / half_ * 1.5) - 0.5) * 2.0));
            // Joints between pieces, every 12 m.
            float joint = aaBand(0.0, 0.12, fract(s / 12.0) * 12.0);
            col *= 1.0 - 0.18 * joint;
            // Dark lanes along the walls, with white dashes.
            float lane = aaStep(half_ - 1.9, ax);
            col = mix(col, laneColor, lane);
            float laneDash = aaBand(half_ - 1.1, half_ - 0.8, ax) * aaBand(0.0, 0.42, fract(s / 6.0));
            col = mix(col, lineColor, laneDash);
            // Centre dashes.
            float dash = (1.0 - aaStep(0.17, ax)) * aaBand(0.0, 0.45, fract(s / 8.0));
            col = mix(col, lineColor, dash);
            // The start line: a checkered band across the road.
            float fromStart = min(s, trackLength - s);
            if (fromStart < 1.6) {
                float cellX = floor(x / 0.8);
                float cellS = floor((s + 0.8) / 0.8);
                float checker = mod(cellX + cellS, 2.0);
                col = mix(laneColor * 0.6, lineColor, checker);
            }
            // Boost chevrons, scrolling forward.
            if (vPat.z > 0.5) {
                float chev = fract((s - ax * 0.9) / 2.2 - time * 1.6);
                float m = aaBand(0.0, 0.45, chev) * (1.0 - aaStep(half_ - 2.4, ax));
                col = mix(col, boostColor, m);
                patternGlow += boostColor * m * 0.35;
            }
            diffuseColor.rgb = col;
        `,
    });
}

/**
 * Building walls: windows from vPat = (bay, floor, style, 0). Style 0 is a
 * plain wall; 1 punched windows, 2 ribbon windows, 3 tall windows with
 * sills, 4 a glass curtain wall. The ground floor gets shop windows.
 */
export function facadeMaterial() {
    return patternMaterial({
        name: "facade",
        vertexColors: true,
        uniforms: {
            glass: { value: c(PAINT.glass) },
            glassLit: { value: c(PAINT.glassLit) },
            frameColor: { value: c(PAINT.frame) },
        },
        fragment: /* glsl */ `
            float style = floor(vPat.z + 0.5);
            if (style > 0.5) {
                vec2 cell = fract(vPat.xy);
                float floorIndex = floor(vPat.y);
                vec2 size = vec2(0.5, 0.55);
                if (style > 1.5) size = vec2(0.86, 0.42);
                if (style > 2.5) size = vec2(0.34, 0.66);
                if (style > 3.5) size = vec2(0.94, 0.86);
                if (floorIndex < 0.5) size = vec2(0.82, 0.68);
                vec2 lo = vec2(0.5 - size.x * 0.5, 0.18);
                vec2 hi = lo + size;
                float win = aaBand(lo.x, hi.x, cell.x) * aaBand(lo.y, hi.y, cell.y);
                float frameW = 0.06;
                float frame_ = aaBand(lo.x - frameW, hi.x + frameW, cell.x)
                    * aaBand(lo.y - frameW, hi.y + frameW, cell.y) - win;
                // The sky in the glass: lighter at the top, with a diagonal glint.
                float t = (cell.y - lo.y) / size.y;
                float glint = aaBand(0.0, 0.18, fract((cell.x - cell.y) * 1.4 + floorIndex * 0.37));
                vec3 g = mix(glass, glassLit, 0.25 + 0.5 * t + 0.25 * glint);
                // A few lit or curtained windows, so a facade is not a grid.
                float pick = fract(sin(dot(floor(vPat.xy), vec2(12.9898, 78.233))) * 43758.5453);
                if (pick > 0.86) g = mix(g, vec3(1.0, 0.93, 0.75), 0.6);
                vec3 col = diffuseColor.rgb;
                col = mix(col, frameColor, clamp(frame_, 0.0, 1.0) * (style > 3.5 ? 0.0 : 0.85));
                col = mix(col, g, win);
                // Sills under tall windows.
                if (style > 2.5 && style < 3.5)
                    col *= 1.0 - 0.25 * aaBand(lo.y - 0.12, lo.y - 0.05, cell.y) * aaBand(lo.x - 0.05, hi.x + 0.05, cell.x);
                diffuseColor.rgb = col;
            }
        `,
    });
}

/**
 * The ground: a street grid from world position. `block` is the spacing of
 * the grid, `street` the street's width. Lots between are grass or plaza.
 */
export function groundMaterial({ block, street, origin }) {
    return patternMaterial({
        name: "ground",
        color: PAINT.grass,
        uniforms: {
            block: { value: block },
            street: { value: street },
            gridOrigin: { value: new THREE.Vector2(origin.x, origin.y) },
            asphalt: { value: c(PAINT.asphalt) },
            sidewalk: { value: c(PAINT.sidewalk) },
            plaza: { value: c(PAINT.plaza) },
            lineColor: { value: c(PAINT.white) },
        },
        fragment: /* glsl */ `
            vec2 p = vWorld.xz - gridOrigin;
            vec2 cell = mod(p, block);
            vec2 id = floor(p / block);
            // Distance into the street, from the lot's edge.
            vec2 d = min(cell, block - cell);
            float halfStreet = street * 0.5;
            float inStreet = max(1.0 - aaStep(halfStreet, d.x), 1.0 - aaStep(halfStreet, d.y));
            float inWalk = max(1.0 - aaStep(halfStreet + 2.5, d.x), 1.0 - aaStep(halfStreet + 2.5, d.y));
            float lotPick = fract(sin(dot(id, vec2(41.3, 289.1))) * 15731.743);
            vec3 col = lotPick > 0.55 ? plaza : diffuseColor.rgb;
            // Plaza tiles.
            if (lotPick > 0.55) {
                vec2 tile = fract(p / 3.0);
                col *= 1.0 - 0.07 * max(aaBand(0.0, 0.04, tile.x), aaBand(0.0, 0.04, tile.y));
            } else {
                // Mown stripes on the grass.
                col *= 1.0 - 0.06 * aaBand(0.0, 0.5, fract((p.x + p.y) / 6.0));
            }
            col = mix(col, sidewalk, inWalk);
            col = mix(col, asphalt, inStreet);
            // Lane dashes down the middle of each street, not in crossings.
            float alongX = 1.0 - aaStep(halfStreet + 2.5, d.y); // a street running along x
            float alongZ = 1.0 - aaStep(halfStreet + 2.5, d.x);
            float dashX = (1.0 - aaStep(0.15, abs(cell.y - (cell.y > block * 0.5 ? block : 0.0))))
                * aaBand(0.0, 0.5, fract(p.x / 6.0)) * (1.0 - alongZ);
            float dashZ = (1.0 - aaStep(0.15, abs(cell.x - (cell.x > block * 0.5 ? block : 0.0))))
                * aaBand(0.0, 0.5, fract(p.y / 6.0)) * (1.0 - alongX);
            // Zebra crossings at each corner.
            float zebraX = alongZ * alongX * 0.0;
            float nearCorner = (1.0 - aaStep(halfStreet + 6.0, d.x)) * (1.0 - aaStep(halfStreet + 6.0, d.y));
            float zebra = nearCorner * (1.0 - max(1.0 - aaStep(halfStreet, d.x), 0.0) * (1.0 - aaStep(halfStreet, d.y)))
                * aaBand(0.0, 0.5, fract((d.x < halfStreet ? p.x : p.y) / 1.2));
            zebra *= inStreet * step(halfStreet + 2.6, max(d.x, d.y));
            col = mix(col, lineColor, max(max(dashX, dashZ), zebra + zebraX) * 0.9);
            diffuseColor.rgb = col;
        `,
    });
}

/**
 * The cars' paint: a base colour with up to two racing stripes along the
 * car (object x) and a band round the sides, from uniforms.
 */
export function paintMaterial({ base, stripe, accent, stripeWidth, band }) {
    return patternMaterial({
        name: "paint",
        color: base,
        uniforms: {
            stripeColor: { value: c(stripe) },
            accentColor: { value: c(accent) },
            stripeWidth: { value: stripeWidth },
            bandY: { value: band },
        },
        fragment: /* glsl */ `
            vec3 col = diffuseColor.rgb;
            float ax = abs(vLocal.x);
            // Twin stripes over the top, a gap between them.
            float stripes = aaBand(stripeWidth * 0.18, stripeWidth, ax) * aaStep(0.0, vLocal.y - bandY * 0.6);
            col = mix(col, stripeColor, stripes * step(0.001, stripeWidth));
            // A band along the sides.
            float band = aaBand(bandY - 0.05, bandY + 0.05, vLocal.y) * step(0.001, bandY);
            col = mix(col, accentColor, band);
            diffuseColor.rgb = col;
        `,
    });
}
