// The painterly frame, all in TSL so WebGPU and the WebGL2 fallback share it.
//
//   scene pass (MSAA, colour + normals)
//     -> ambient occlusion, tinted violet, not grey
//     -> sun shafts: the bright sky smeared out from the sun's screen point
//     -> bloom, from the scene's own HDR colour
//     -> exposure, a soft shoulder, warm highlights and cool shadows, gamma
//     -> paint: an 8-sector Kuwahara filter that turns small detail into
//        flat brush strokes and keeps edges (the look's main ingredient)
//     -> speed blur: a zoom from the centre, at the frame's edges only,
//        stronger on boost (the plane in the middle stays sharp)
//     -> a light sharpen, vignette and dither
//
// Every stage can be turned off from the address (?ao=off, ?shafts=off,
// ?bloom=off, ?paint=off, ?blur=off, ?look=off) to compare, and the scene
// pass's resolution can be lowered while the frame rate is short
// (`setScale`).
import * as THREE from "three/webgpu";
import {
    Fn,
    clamp,
    convertToTexture,
    dot,
    float,
    fract,
    length,
    max,
    min,
    mix,
    mrt,
    normalView,
    output,
    pass,
    pow,
    screenCoordinate,
    screenSize,
    screenUV,
    sin,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { radialBlur } from "three/addons/tsl/display/radialBlur.js";

const on = (params, key) => params.get(key) !== "off";

export function createLook(renderer, scene, camera, params) {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const lookOn = on(params, "look");
    const use = {
        ao: lookOn && on(params, "ao"),
        shafts: lookOn && on(params, "shafts"),
        bloom: lookOn && on(params, "bloom"),
        paint: lookOn && on(params, "paint"),
        blur: lookOn && on(params, "blur"),
    };
    const u = {
        exposure: uniform(1.0),
        white: uniform(0), // fade to warm white (start and finish)
        sun: uniform(new THREE.Vector2(0.5, 0.5)),
        sunVis: uniform(0),
        paintRadius: uniform(1),
        paintSharp: uniform(900),
        blur: uniform(0.3), // 0..1, the game sets it from speed
        aoTint: uniform(new THREE.Color(0.42, 0.36, 0.62)),
    };

    const scenePass = pass(scene, camera, {
        samples: Number(params.get("msaa") ?? 4),
    });
    scenePass.setMRT(
        mrt({
            output,
            normal: normalView,
        }),
    );
    const sceneColor = scenePass.getTextureNode("output");
    const depth = scenePass.getTextureNode("depth");
    const normals = scenePass.getTextureNode("normal");

    // Ambient occlusion: half resolution, a violet tint in the creases.
    let aoNode = null;
    if (use.ao) {
        aoNode = ao(depth, normals, camera);
        aoNode.resolutionScale = 0.5;
        aoNode.radius.value = 1.6;
        aoNode.thickness.value = 2.0;
        aoNode.distanceFallOff.value = 1.0;
        aoNode.samples.value = 12;
    }

    // Sun shafts: the sky's brightest part, smeared out from the sun.
    let shafts = null;
    if (use.shafts) {
        const mask = Fn(() => {
            const d = depth.sample(screenUV).r;
            const sky = smoothstep(0.9999, 1.0, d);
            const c = sceneColor.sample(screenUV).rgb;
            const lum = dot(c, vec3(0.3, 0.55, 0.15));
            const near = float(1).sub(
                smoothstep(
                    0.0,
                    0.55,
                    length(
                        screenUV
                            .sub(u.sun)
                            .mul(vec2(screenSize.x.div(screenSize.y), 1)),
                    ),
                ),
            );
            return vec4(
                c
                    .mul(smoothstep(0.75, 2.2, lum))
                    .mul(sky)
                    .mul(near),
                1,
            );
        })();
        shafts = radialBlur(mask, {
            center: u.sun,
            weight: float(0.9),
            decay: float(0.955),
            count: 28,
            exposure: float(1.6),
        });
    }

    const glow = use.bloom ? bloom(sceneColor, 0.32, 0.55, 0.82) : null;

    // Composite and grade into display colour.
    const graded = Fn(() => {
        let c = sceneColor.sample(screenUV).rgb.toVar();
        if (aoNode) {
            const a = aoNode.getTextureNode().sample(screenUV).r;
            const tint = mix(vec3(u.aoTint), vec3(1), a);
            // Bright surfaces keep more of their light.
            const lum = dot(c, vec3(0.3, 0.59, 0.11));
            c.mulAssign(mix(tint, vec3(1), smoothstep(0.9, 2.0, lum).mul(0.6)));
        }
        if (shafts)
            c.addAssign(
                shafts.rgb
                    .mul(vec3(1.0, 0.86, 0.62))
                    .mul(u.sunVis)
                    .mul(0.55),
            );
        if (glow) c.addAssign(glow.rgb.mul(0.9));
        c.mulAssign(u.exposure);
        // A soft shoulder per channel, blended with a hue-keeping one.
        const sh = (x) => {
            const k = float(0.62);
            return x
                .lessThan(k)
                .select(
                    x,
                    k.add(
                        float(0.38).mul(
                            float(1).sub(x.sub(k).div(0.38).negate().exp()),
                        ),
                    ),
                );
        };
        const m = max(c.r, max(c.g, c.b));
        const perChannel = vec3(sh(c.r), sh(c.g), sh(c.b));
        const keepHue = c.mul(sh(m).div(max(m, 1e-4)));
        c.assign(mix(perChannel, keepHue, 0.45));
        // Saturation a touch up; cool shadows, warm highlights.
        const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c.assign(mix(vec3(l), c, 1.12));
        c.assign(
            mix(
                c,
                c.mul(vec3(0.9, 0.97, 1.12)),
                float(1)
                    .sub(smoothstep(0.0, 0.35, l))
                    .mul(0.6),
            ),
        );
        c.assign(
            mix(
                c,
                c.mul(vec3(1.05, 1.0, 0.93)),
                smoothstep(0.35, 0.9, l).mul(0.8),
            ),
        );
        c.assign(mix(c, vec3(1.0, 0.96, 0.88), u.white));
        // To display colour, with a gentle S-curve.
        c.assign(pow(max(c, vec3(0)), vec3(1 / 2.2)));
        c.assign(mix(c, c.mul(c).mul(vec3(3).sub(c.mul(2))), 0.2));
        return vec4(c, 1);
    })();

    // Paint: 8-sector Kuwahara over a small disc, samples shared between
    // the sectors they fall in. Each sector's mean is weighted by how flat
    // (low variance) it is, so strokes follow edges instead of blurring them.
    let painted = graded;
    if (use.paint) {
        const src = convertToTexture(graded);
        painted = Fn(() => {
            const R = 3;
            const offsets = [];
            for (let y = -R; y <= R; y++)
                for (let x = -R; x <= R; x++)
                    if (x * x + y * y <= R * R + 1) offsets.push([x, y]);
            const px = vec2(1).div(screenSize).mul(u.paintRadius);
            const m = [],
                v = [];
            for (let k = 0; k < 8; k++) {
                m.push(vec4(0).toVar());
                v.push(vec3(0).toVar());
            }
            for (const [x, y] of offsets) {
                const c = src
                    .sample(screenUV.add(vec2(x, y).mul(px)))
                    .rgb.toVar();
                const c2 = c.mul(c);
                const ang = Math.atan2(y, x);
                const r = Math.hypot(x, y);
                const g = Math.exp(((-r * r) / (R * R)) * 1.1);
                for (let k = 0; k < 8; k++) {
                    const a = Math.abs(
                        Math.atan2(
                            Math.sin(ang - (k * Math.PI) / 4),
                            Math.cos(ang - (k * Math.PI) / 4),
                        ),
                    );
                    const w =
                        r === 0 ? 0.125 : Math.max(0, 1 - a / 0.95) ** 1.5 * g;
                    if (w > 0.02) {
                        m[k].addAssign(vec4(c.mul(w), w));
                        v[k].addAssign(c2.mul(w));
                    }
                }
            }
            const sum = vec4(0).toVar();
            for (let k = 0; k < 8; k++) {
                const mean = m[k].rgb.div(m[k].a);
                const varc = v[k].div(m[k].a).sub(mean.mul(mean)).abs();
                const s = varc.r.add(varc.g).add(varc.b).mul(u.paintSharp);
                const w = float(1)
                    .div(float(1).add(s.mul(s).mul(s).mul(s)))
                    .add(1e-6);
                sum.addAssign(vec4(mean.mul(w), w));
            }
            const base = src.sample(screenUV).rgb;
            return vec4(mix(base, sum.rgb.div(sum.a), 0.85), 1);
        })();
    }

    // Speed: a zoom blur that leaves the centre alone. A velocity buffer
    // would smear everything when the camera jumps or shakes; this reads as
    // speed and costs six taps.
    let moved = painted;
    if (use.blur) {
        const tex = convertToTexture(painted);
        moved = Fn(() => {
            const d = screenUV.sub(0.5).toVar();
            const k = smoothstep(0.02, 0.22, dot(d, d)).mul(u.blur).mul(0.045);
            const acc = vec3(0).toVar();
            for (let i = 0; i < 6; i++)
                acc.addAssign(
                    tex.sample(screenUV.sub(d.mul(k.mul(i / 5)))).rgb,
                );
            return vec4(acc.div(6), 1);
        })();
    }

    // Finish: a light unsharp, vignette and dither against banding.
    const finished = Fn(() => {
        const src = convertToTexture(moved);
        const p = vec2(1).div(screenSize);
        const c = src.sample(screenUV).rgb;
        const around = src
            .sample(screenUV.add(vec2(p.x, 0)))
            .rgb.add(src.sample(screenUV.sub(vec2(p.x, 0))).rgb)
            .add(src.sample(screenUV.add(vec2(0, p.y))).rgb)
            .add(src.sample(screenUV.sub(vec2(0, p.y))).rgb)
            .mul(0.25);
        let o = c.add(clamp(c.sub(around).mul(0.45), -0.05, 0.05)).toVar();
        const q = screenUV.sub(0.5);
        o.mulAssign(
            float(1).sub(smoothstep(0.18, 0.62, dot(q, q).mul(1.25)).mul(0.32)),
        );
        const n = fract(
            sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(
                43758.5453,
            ),
        )
            .sub(0.5)
            .div(255);
        return vec4(o.add(n), 1);
    })();

    const Pipeline = THREE.RenderPipeline ?? THREE.PostProcessing;
    const pipeline = new Pipeline(renderer, lookOn ? finished : sceneColor);
    // The grade already writes display colour.
    pipeline.outputColorTransform = !lookOn;

    let scale = 1;
    function setScale(s) {
        scale = s;
        scenePass.setResolutionScale(s);
    }
    const sunTmp = new THREE.Vector3();
    /** Where the sun is on screen, and whether shafts should show. */
    function aimSun(sunDir) {
        sunTmp
            .copy(camera.position)
            .addScaledVector(sunDir, 1000)
            .project(camera);
        u.sun.value.set(sunTmp.x * 0.5 + 0.5, sunTmp.y * 0.5 + 0.5);
        const facing = camera
            .getWorldDirection(new THREE.Vector3())
            .dot(sunDir);
        const inView =
            1 -
            THREE.MathUtils.smoothstep(
                Math.max(Math.abs(sunTmp.x), Math.abs(sunTmp.y)),
                1.0,
                1.6,
            );
        u.sunVis.value =
            facing > 0
                ? inView * THREE.MathUtils.smoothstep(facing, 0.1, 0.5)
                : 0;
    }
    return {
        pipeline,
        scenePass,
        uniforms: u,
        use,
        setScale,
        get scale() {
            return scale;
        },
        aimSun,
        render() {
            pipeline.render();
        },
    };
}

export { min, length };
