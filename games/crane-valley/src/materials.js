// tokens-ok-file: paint for a 3D scene.
// The few materials the whole valley is drawn with, in TSL (one code path
// for WebGPU and the WebGL2 fallback):
//   - a tiling noise texture made once, read everywhere instead of noise
//     maths per pixel (grain on the land, ripples, cloud shapes)
//   - the land and props: lit vertex colours with a painted grain
//   - the sky: gradient, sun glow and painted clouds in the background
//   - the haze: thicker low down and away from the sun, warm towards it
//   - the water: fresnel between the sky and the water's own colour, ripples
//     and a sun glint, foam where it is shallow
import * as THREE from "three/webgpu";
import {
    Fn,
    abs,
    attribute,
    cameraPosition,
    clamp,
    color,
    dot,
    exp,
    float,
    fog,
    instanceIndex,
    length,
    max,
    min,
    mix,
    normalWorld,
    normalize,
    positionGeometry,
    positionLocal,
    positionWorld,
    positionWorldDirection,
    pow,
    reflect,
    sin,
    smoothstep,
    texture,
    uniform,
    vec2,
    vec3,
    vertexColor,
} from "three/tsl";
import { PAINT, SUN_DIR } from "./paint.js";

const col = (hex) => color(new THREE.Color(hex));

/** Uniforms shared by every material: time and where the sun is. */
export const U = {
    time: uniform(0),
    sunDir: uniform(SUN_DIR.clone()),
    hero: uniform(new THREE.Vector3()),
    wind: uniform(1),
};

// ------------------------------------------------------------------ noise

/** A 256x256 tiling noise texture: R coarse, G medium, B fine, A fbm. */
export function makeNoiseTexture(size = 256) {
    const data = new Uint8Array(size * size * 4);
    let seed = 1234567;
    const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    const layer = (period) => {
        const g = new Float32Array(period * period);
        for (let i = 0; i < g.length; i++) g[i] = rand();
        const out = new Float32Array(size * size);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                const fx = (x / size) * period,
                    fy = (y / size) * period;
                const ix = Math.floor(fx),
                    iy = Math.floor(fy);
                const tx = fx - ix,
                    ty = fy - iy;
                const sx = tx * tx * (3 - 2 * tx),
                    sy = ty * ty * (3 - 2 * ty);
                const a = g[(iy % period) * period + (ix % period)];
                const b = g[(iy % period) * period + ((ix + 1) % period)];
                const c = g[((iy + 1) % period) * period + (ix % period)];
                const d = g[((iy + 1) % period) * period + ((ix + 1) % period)];
                out[y * size + x] =
                    a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
            }
        return out;
    };
    const L = [layer(4), layer(8), layer(16), layer(32), layer(64)];
    for (let i = 0; i < size * size; i++) {
        const fbm =
            (L[0][i] * 0.5 +
                L[1][i] * 0.25 +
                L[2][i] * 0.13 +
                L[3][i] * 0.08 +
                L[4][i] * 0.04) /
            1.0;
        data[i * 4] = L[1][i] * 255;
        data[i * 4 + 1] = L[2][i] * 255;
        data[i * 4 + 2] = L[4][i] * 255;
        data[i * 4 + 3] = Math.min(255, fbm * 255);
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
}
export const NOISE = makeNoiseTexture();
/** Noise at a 2D point: `scale` is metres per tile of the texture. */
export const noise2 = (p, scale = 64) => texture(NOISE, p.div(scale));

// ------------------------------------------------------------------ land and props

/**
 * Lit vertex colours with a painted grain: two scales of noise in world
 * space shift the lightness and warmth a little, as brush strokes would.
 */
export function grainColor(base, { amount = 1, scale = 1 } = {}) {
    const n = noise2(positionWorld.xz, 90 * scale);
    const fine = noise2(
        positionWorld.xz.add(positionWorld.y.mul(0.7)),
        9 * scale,
    );
    const light = n.a
        .sub(0.5)
        .mul(0.22 * amount)
        .add(fine.b.sub(0.5).mul(0.12 * amount))
        .add(1);
    const warm = n.r.sub(0.5).mul(0.12 * amount);
    return base.mul(light).mul(vec3(float(1).add(warm), 1, float(1).sub(warm)));
}

export function landMaterial() {
    const m = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    m.colorNode = grainColor(vertexColor());
    return m;
}

/**
 * Props: vertex colours times the instance's colour, with grain. `wind`
 * sways vertices with their height above the instance's base (trees).
 */
export function propMaterial({
    wind = 0,
    side = THREE.FrontSide,
    grain = 0.7,
    flatShade = false,
} = {}) {
    const m = new THREE.MeshLambertNodeMaterial({
        vertexColors: true,
        side,
        flatShading: flatShade,
    });
    m.colorNode = grainColor(vertexColor(), { amount: grain, scale: 0.4 });
    if (wind) {
        // three applies the instance's matrix before positionNode, so the
        // height above the trunk's foot comes from the raw geometry.
        m.positionNode = Fn(() => {
            const p = positionLocal.toVar();
            const h = max(positionGeometry.y, 0);
            const phase = float(instanceIndex).mul(1.37);
            const t = U.time.mul(1.6).add(phase);
            const sway = sin(t)
                .mul(0.6)
                .add(sin(t.mul(2.3).add(1.1)).mul(0.25))
                .mul(U.wind);
            const k = h.mul(h).mul(0.0035 * wind);
            p.x.addAssign(sway.mul(k));
            p.z.addAssign(sin(t.mul(0.7).add(0.5)).mul(k).mul(0.6).mul(U.wind));
            return p;
        })();
    }
    return m;
}

// ------------------------------------------------------------------ sky

const sunGlow = (d, power) => pow(max(dot(d, U.sunDir), 0), power);

/** The sky behind everything: gradient, the sun's glow, painted clouds. */
export function skyNode() {
    return Fn(() => {
        const d = positionWorldDirection;
        const h = d.y;
        const up = clamp(h, 0, 1);
        const toSun = max(dot(d, U.sunDir), 0);
        let sky = mix(
            col(PAINT.horizon),
            col(PAINT.sky),
            smoothstep(0.0, 0.22, up),
        );
        sky = mix(sky, col(PAINT.zenith), smoothstep(0.2, 0.75, up));
        // Warm towards the sun, near the horizon most.
        const warm = pow(toSun, 3).mul(float(1).sub(smoothstep(0.0, 0.5, up)));
        sky = mix(sky, col(PAINT.sunGlow), warm.mul(0.55));
        // Painted clouds on a high plane: soft fbm, lit from the sun's side.
        const plane = d.xz.div(max(h, 0.04).add(0.12)).mul(380);
        const drift = vec2(U.time.mul(1.2), U.time.mul(0.4));
        const c1 = noise2(plane.add(drift), 900).a;
        const c2 = noise2(plane.mul(1.9).add(drift.mul(1.4)), 700).g;
        const shape = smoothstep(0.5, 0.72, c1.mul(0.75).add(c2.mul(0.35)));
        const fade = smoothstep(0.02, 0.18, h).mul(
            float(1).sub(smoothstep(0.55, 0.9, h)),
        );
        const lit = mix(
            col(PAINT.cloudShade),
            col(PAINT.cloud),
            smoothstep(0.35, 0.9, c1).add(toSun.mul(0.3)),
        );
        const rim = col(PAINT.sunGlow).mul(pow(toSun, 6).mul(0.6));
        sky = mix(sky, lit.add(rim), shape.mul(fade).mul(0.85));
        // Below the horizon: the haze.
        sky = mix(
            sky,
            col(PAINT.hazeWarm),
            float(1)
                .sub(smoothstep(-0.12, 0.02, h))
                .mul(0.9),
        );
        // The sun: a soft disc and its bloom feed.
        const disc = smoothstep(0.9993, 0.99975, toSun);
        sky = sky
            .add(col(PAINT.sun).mul(disc.mul(6)))
            .add(col(PAINT.sunGlow).mul(sunGlow(d, 40).mul(0.35)));
        return sky;
    })();
}

/**
 * Aerial perspective: denser low down, coloured cool away from the sun and
 * warm towards it, so far ridges stack in layers of colour.
 */
export function hazeFog({ density = 0.00062, start = 90 } = {}) {
    const fogColor = Fn(() => {
        const d = normalize(positionWorld.sub(cameraPosition));
        const toSun = max(dot(d, U.sunDir), 0);
        const c = mix(
            col(PAINT.hazeCool),
            col(PAINT.hazeWarm),
            pow(toSun, 2).mul(0.85).add(0.15),
        );
        return c.add(col(PAINT.sunGlow).mul(pow(toSun, 12).mul(0.35)));
    })();
    const factor = Fn(() => {
        const dist = max(
            length(positionWorld.sub(cameraPosition)).sub(start),
            0,
        );
        // Height: thinner air higher up (the haze settles in the valley).
        const y = positionWorld.y.add(cameraPosition.y).mul(0.5);
        const thick = exp(y.mul(-0.0042)).mul(1.0).add(0.18);
        return float(1).sub(exp(dist.mul(density).mul(thick).negate()));
    })();
    return fog(fogColor, clamp(factor, 0, 0.96));
}

// ------------------------------------------------------------------ water

/**
 * Water: deep and shallow colours by depth (the vertex attribute `depth`),
 * sky reflected at grazing angles, ripples from the noise texture, a glint
 * where the sun reflects, and foam at the shore.
 */
export function waterMaterial() {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: false });
    m.colorNode = Fn(() => {
        const depth = attribute("depth", "float");
        const p = positionWorld.xz;
        const t = U.time;
        const a = noise2(p.add(vec2(t.mul(1.3), t.mul(0.7))), 14);
        const b = noise2(p.mul(1.7).sub(vec2(t.mul(0.9), t.mul(-1.1))), 10);
        // Ripples flatten with distance, as the eye averages them out.
        const far = smoothstep(
            60,
            600,
            length(positionWorld.sub(cameraPosition)),
        );
        const k = mix(float(0.16), float(0.05), far);
        const nx = a.g.sub(b.b).mul(k);
        const nz = a.b.sub(b.g).mul(k);
        const n = normalize(vec3(nx, 1, nz));
        const v = normalize(positionWorld.sub(cameraPosition));
        const r = reflect(v, n);
        const fres = pow(float(1).sub(max(dot(n, v.negate()), 0)), 5)
            .mul(0.7)
            .add(0.04);
        const skyR = mix(
            col(PAINT.hazeWarm),
            col(PAINT.sky),
            smoothstep(0, 0.35, r.y),
        ).mul(0.9);
        const warm = pow(max(dot(r, U.sunDir), 0), 4);
        const skyCol = mix(skyR, col(PAINT.sunGlow), warm.mul(0.5));
        const body = mix(
            col(PAINT.shallow),
            col(PAINT.deep),
            smoothstep(0.3, 6, depth),
        );
        let c = mix(body, skyCol, fres);
        const glint = pow(max(dot(r, U.sunDir), 0), 220).mul(5);
        c = c.add(col(PAINT.sun).mul(glint));
        const foamNoise = noise2(p.add(vec2(t.mul(0.5), 0)), 8).b;
        const foam = float(1).sub(
            smoothstep(0.15, 0.9, depth.add(foamNoise.mul(0.5))),
        );
        c = mix(c, col(PAINT.foam), foam.mul(0.8));
        return c;
    })();
    return m;
}

export { col, abs, min };
