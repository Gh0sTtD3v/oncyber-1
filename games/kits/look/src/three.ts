// tokens-ok-file: paint for a 3D scene (light and ink colours).
// The look, drawn with three.js's WebGLRenderer: one scene pass with a depth
// texture, ink lines found from depth alone (so no second scene pass), a
// light bloom, the colour conversion with no tone mapping, then SMAA.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import {
    LIGHT,
    lookSettings,
    pixelRatioFor,
    type LookOptions,
} from "./index.ts";

/** Options for `new THREE.WebGLRenderer(...)`: SMAA replaces MSAA. */
export const LOOK_RENDERER_OPTIONS = {
    antialias: false,
    powerPreference: "high-performance" as const,
};

/**
 * A two-step toon ramp: lit or not, with a hard edge. Pass it as
 * `gradientMap` to `MeshToonMaterial`; the shadow side then takes the sky's
 * colour from `addLookLights`, so it is a cooler version of the surface
 * instead of a grey one.
 */
let gradient: THREE.DataTexture | null = null;
export function toonGradient() {
    if (gradient) return gradient;
    gradient = new THREE.DataTexture(
        new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]),
        2,
        1,
        THREE.RGBAFormat
    );
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
    return gradient;
}

/** A toon material in the look: the colour as given where the sun hits. */
export function toonMaterial(
    color: THREE.ColorRepresentation,
    options: THREE.MeshToonMaterialParameters = {}
) {
    return new THREE.MeshToonMaterial({
        color,
        gradientMap: toonGradient(),
        ...options,
    });
}

/**
 * Put the look's levels on a game's own sun and sky (a DirectionalLight and
 * a HemisphereLight), keeping where they point.
 */
export function applyLookLights(
    sun: THREE.DirectionalLight,
    sky: THREE.HemisphereLight,
    levels = LIGHT
) {
    sun.color.setRGB(...levels.sun);
    sun.intensity = levels.intensity;
    sky.color.setRGB(...levels.sky);
    sky.groundColor.setRGB(...levels.ground);
    sky.intensity = levels.intensity;
}

/**
 * Sky and sun at the look's levels. Returns both so the game can aim the
 * sun and set up its shadow. Remove other lights, or lower them, or the
 * colours wash out: the look has no tone mapping to hide an excess.
 */
export function addLookLights(scene: THREE.Scene, levels = LIGHT) {
    const sky = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    applyLookLights(sun, sky, levels);
    scene.add(sky, sun, sun.target);
    return { sky, sun };
}

const inkShader = {
    uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        texel: { value: new THREE.Vector2() },
        cameraNear: { value: 0.1 },
        cameraFar: { value: 1000 },
        projectionInverse: { value: new THREE.Matrix4() },
        inkColor: { value: new THREE.Color() },
        width: { value: 1 },
        strength: { value: 1 },
        fadeNear: { value: 18 },
        fadeFar: { value: 70 },
        wobble: { value: 0.35 },
        depthEdge: { value: 0.012 },
        normalEdge: { value: 0.25 },
    },
    vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
    fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 texel;
        uniform float cameraNear;
        uniform float cameraFar;
        uniform mat4 projectionInverse;
        uniform vec3 inkColor;
        uniform float width;
        uniform float strength;
        uniform float fadeNear;
        uniform float fadeFar;
        uniform float wobble;
        uniform float depthEdge;
        uniform float normalEdge;
        varying vec2 vUv;

        float depthAt(vec2 uv) { return texture2D(tDepth, uv).x; }
        // Distance in front of the camera, in metres.
        float distanceAt(vec2 uv) {
            return -perspectiveDepthToViewZ(depthAt(uv), cameraNear, cameraFar);
        }
        vec3 viewAt(vec2 uv) {
            vec4 clip = vec4(uv * 2.0 - 1.0, depthAt(uv) * 2.0 - 1.0, 1.0);
            vec4 view = projectionInverse * clip;
            return view.xyz / view.w;
        }
        // The surface's facing, rebuilt from depth next door.
        vec3 normalAt(vec2 uv) {
            vec3 p = viewAt(uv);
            vec3 dx = viewAt(uv + vec2(texel.x, 0.0)) - p;
            vec3 dy = viewAt(uv + vec2(0.0, texel.y)) - p;
            return normalize(cross(dx, dy));
        }
        float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
                mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
                f.y
            );
        }

        void main() {
            vec4 color = texture2D(tDiffuse, vUv);
            // The line's width wanders a little along the screen, like a pen.
            float pen = 1.0 + wobble * (noise(vUv / texel / 48.0) - 0.5) * 2.0;
            vec2 o = texel * max(width * pen, 0.5);

            float zc = distanceAt(vUv);
            float zl = distanceAt(vUv - vec2(o.x, 0.0));
            float zr = distanceAt(vUv + vec2(o.x, 0.0));
            float zd = distanceAt(vUv - vec2(0.0, o.y));
            float zu = distanceAt(vUv + vec2(0.0, o.y));
            float near = min(zc, min(min(zl, zr), min(zd, zu)));

            // Silhouettes: depth that bends, not depth that slopes.
            float bend = max(abs(zl + zr - 2.0 * zc), abs(zd + zu - 2.0 * zc));
            float silhouette = smoothstep(depthEdge, depthEdge * 3.0, bend / max(near, 0.001));

            // Creases: facing that turns between neighbours.
            float turn = max(
                1.0 - dot(normalAt(vUv - vec2(o.x, 0.0)), normalAt(vUv + vec2(o.x, 0.0))),
                1.0 - dot(normalAt(vUv - vec2(0.0, o.y)), normalAt(vUv + vec2(0.0, o.y)))
            );
            float crease = smoothstep(normalEdge, normalEdge * 2.0, turn);

            float ink = max(silhouette, crease);
            // Far away, lines would turn to noise: fade them out.
            ink *= 1.0 - smoothstep(fadeNear, fadeFar, near);
            // Nothing drawn here (sky on every side).
            if (near >= cameraFar * 0.999) ink = 0.0;

            gl_FragColor = vec4(mix(color.rgb, inkColor, ink * strength), color.a);
        }`,
};

/** The ink pass: reads the scene pass's colour and depth. */
class InkPass extends Pass {
    material: THREE.ShaderMaterial;
    quad: FullScreenQuad;
    camera: THREE.PerspectiveCamera;
    pixelRatio = 1;
    cssWidth: number;

    constructor(camera: THREE.PerspectiveCamera, ink: Record<string, any>) {
        super();
        this.camera = camera;
        this.material = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.clone(inkShader.uniforms),
            vertexShader: inkShader.vertexShader,
            fragmentShader: inkShader.fragmentShader,
        });
        this.quad = new FullScreenQuad(this.material);
        this.set(ink);
    }

    set(ink: Record<string, any>) {
        const u = this.material.uniforms;
        u.inkColor.value.set(ink.color);
        this.cssWidth = ink.width;
        for (const key of [
            "strength",
            "fadeNear",
            "fadeFar",
            "wobble",
            "depthEdge",
            "normalEdge",
        ])
            u[key].value = ink[key];
    }

    setSize(width: number, height: number) {
        this.material.uniforms.texel.value.set(1 / width, 1 / height);
    }

    render(
        renderer: THREE.WebGLRenderer,
        writeBuffer: THREE.WebGLRenderTarget,
        readBuffer: THREE.WebGLRenderTarget
    ) {
        const u = this.material.uniforms;
        const camera = this.camera;
        u.tDiffuse.value = readBuffer.texture;
        u.tDepth.value = readBuffer.depthTexture;
        u.cameraNear.value = camera.near;
        u.cameraFar.value = camera.far;
        u.projectionInverse.value.copy(camera.projectionMatrixInverse);
        u.width.value = this.cssWidth * this.pixelRatio;
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
        this.quad.render(renderer);
    }

    dispose() {
        this.material.dispose();
        this.quad.dispose();
    }
}

export interface Look {
    /** Draw a frame. Use in place of `renderer.render(scene, camera)`. */
    render(): void;
    /** Call where the game resizes the canvas, with its CSS size. */
    setSize(width: number, height: number, phone?: boolean): void;
    /** The pixel ratio in force. */
    readonly pixelRatio: number;
    /** Change the ink or bloom while running (the editor, a setting). */
    setInk(ink: Parameters<typeof lookSettings>[0]["ink"]): void;
    dispose(): void;
}

/**
 * Put the look on a game's renderer. Sets no tone mapping and sRGB output,
 * and from then on `look.render()` draws the frame. The renderer should be
 * made with `LOOK_RENDERER_OPTIONS` (SMAA replaces MSAA).
 */
export function createLook({
    renderer,
    scene,
    camera,
    options = {},
}: {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    options?: LookOptions;
}): Look {
    const settings = lookSettings(options);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    // MSAA on the scene pass smooths geometry edges at the source; SMAA at
    // the end smooths the ink. Both are needed for clean edges.
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: settings.msaa,
        depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    const ink = settings.ink ? new InkPass(camera, settings.ink) : null;
    if (ink) composer.addPass(ink);
    const bloom = settings.bloom
        ? new UnrealBloomPass(
              new THREE.Vector2(1, 1),
              settings.bloom.strength,
              settings.bloom.radius,
              settings.bloom.threshold
          )
        : null;
    if (bloom) composer.addPass(bloom);
    composer.addPass(new OutputPass());
    if (settings.smaa) composer.addPass(new SMAAPass());

    let ratio = 1;
    return {
        render: () => composer.render(),
        setSize(width, height, phone = false) {
            ratio = pixelRatioFor({
                devicePixelRatio: globalThis.devicePixelRatio || 1,
                width,
                height,
                phone,
            });
            renderer.setPixelRatio(ratio);
            renderer.setSize(width, height, false);
            composer.setPixelRatio(ratio);
            composer.setSize(width, height);
            if (ink) ink.pixelRatio = ratio;
        },
        get pixelRatio() {
            return ratio;
        },
        setInk(next) {
            if (ink && next) ink.set({ ...lookSettings({ ink: next }).ink });
        },
        dispose() {
            composer.dispose();
            ink?.dispose();
            target.depthTexture?.dispose();
            target.dispose();
        },
    };
}
