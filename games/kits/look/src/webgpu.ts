// The look on three.js's WebGPURenderer (and its WebGL2 fallback), in TSL:
// the same numbers as the WebGL kit (`./index.ts`), drawn with
//
// - one surface material for every prop (`surface`): a colour, a pattern
//   drawn by the shader along the surface (stripes, dots, checks, planks,
//   a grid), paint grain, and a soft two-step toon ramp;
// - ink from object IDs: every object writes its ID beside its colour
//   (MRT), and a line is drawn wherever the ID changes, plus creases and
//   self-overlaps inside one object from its normals and depth;
// - bloom, MSAA under the ink, no tone mapping, sRGB out.
//
// Shadows are behind a small interface (`LookShadow`) so the near/far
// pair can replace the single following map here without touching games.
import * as THREE from "three/webgpu";
import {
    BRDF_Lambert,
    Fn,
    abs,
    clamp,
    color,
    diffuseColor,
    dot,
    float,
    floor,
    fract,
    fwidth,
    length,
    max,
    min,
    mix,
    mrt,
    mx_noise_float,
    normalView,
    normalWorld,
    output,
    pass,
    perspectiveDepthToViewZ,
    positionLocal,
    positionWorld,
    screenSize,
    screenUV,
    select,
    sin,
    smoothstep,
    step,
    uniform,
    vec2,
    vec3,
    texture,
    vec4,
} from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import * as TSL from "three/tsl";

// Normal packing was renamed (directionToColor in r180, packNormalToRGB
// later); take whichever this three.js has.
const packNormalToRGB =
    (TSL as any).packNormalToRGB ?? (TSL as any).directionToColor;
const unpackRGBToNormal =
    (TSL as any).unpackRGBToNormal ?? (TSL as any).colorToDirection;
import { BLOOM, HAZE, INK, LIGHT, pixelRatioFor } from "./index.ts";

export { BLOOM, HAZE, INK, LIGHT, pixelRatioFor };

// ------------------------------------------------------------- lighting

/**
 * The toon ramp: lit or not, with a soft edge `soft` wide (in the cosine
 * between the normal and the light) centred on `threshold`. The sky (the
 * indirect light) fills the shadow side as the look's levels give it.
 */
class SoftToonLightingModel extends THREE.LightingModel {
    threshold: number;
    soft: number;
    constructor(threshold: number, soft: number) {
        super();
        this.threshold = threshold;
        this.soft = soft;
    }
    direct({ lightDirection, lightColor, reflectedLight }: any) {
        const nl = normalView.dot(lightDirection);
        const ramp = smoothstep(
            float(this.threshold - this.soft),
            float(this.threshold + this.soft),
            nl
        );
        reflectedLight.directDiffuse.addAssign(
            ramp
                .mul(lightColor)
                .mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb }))
        );
    }
    indirect(builder: any) {
        const { ambientOcclusion, irradiance, reflectedLight } =
            builder.context;
        reflectedLight.indirectDiffuse.addAssign(
            irradiance.mul(BRDF_Lambert({ diffuseColor }))
        );
        reflectedLight.indirectDiffuse.mulAssign(ambientOcclusion);
    }
}

/** A toon node material with the look's soft ramp. */
export class ToonSurfaceMaterial extends THREE.MeshToonNodeMaterial {
    rampThreshold = 0.05;
    rampSoft = 0.12;
    setupLightingModel() {
        return new SoftToonLightingModel(this.rampThreshold, this.rampSoft);
    }
}

/**
 * Sky and sun at the look's levels (lit = the colour as picked, the shadow
 * side a cooler version of it), as in the WebGL kit.
 */
export function addLookLights(scene: THREE.Scene, levels = LIGHT) {
    const sky = new THREE.HemisphereLight();
    sky.color.setRGB(...levels.sky);
    sky.groundColor.setRGB(...levels.ground);
    sky.intensity = levels.intensity;
    const sun = new THREE.DirectionalLight();
    sun.color.setRGB(...levels.sun);
    sun.intensity = levels.intensity;
    scene.add(sky, sun, sun.target);
    return { sky, sun };
}

// -------------------------------------------------------------- surface

export type Pattern =
    | "none"
    | "stripes"
    | "dots"
    | "checker"
    | "planks"
    | "grid"
    | "ribs";

export interface SurfaceParams {
    color: THREE.ColorRepresentation;
    /** Drawn along the surface by the shader; no texture. */
    pattern?: Pattern;
    patternColor?: THREE.ColorRepresentation;
    /** Pattern repeats per metre. */
    scale?: number;
    /** Paint grain, 0 (flat) to 1 (rough brush). Default 0.35. */
    grain?: number;
    /** Glows by itself (a bulb, a screen): multiplies the colour. */
    glow?: number;
    /** A texture instead of a flat colour (posters, screens). */
    map?: THREE.Texture | null;
    /** Pattern in the object's own space (things that move) or the world's. */
    space?: "local" | "world";
    side?: THREE.Side;
    transparent?: boolean;
    opacity?: number;
    /** The ramp's soft edge; 0 is a hard cut. */
    soft?: number;
    /** Leave out of the ink (glass, glow cards). */
    noInk?: boolean;
}

/** The planar coordinate on whichever axis the surface faces most. */
const planar = Fn(([p, n]: any[]) => {
    const a = abs(n);
    const onX = step(a.y, a.x).mul(step(a.z, a.x));
    const onY = step(a.x, a.y).mul(step(a.z, a.y)).mul(float(1).sub(onX));
    const onZ = float(1).sub(onX).sub(onY);
    return vec2(p.z, p.y)
        .mul(onX)
        .add(vec2(p.x, p.z).mul(onY))
        .add(vec2(p.x, p.y).mul(onZ));
});

/**
 * One material for every surface. The colour is what the surface shows
 * where the sun hits it; patterns and grain are drawn by the shader.
 */
export function surface(params: SurfaceParams) {
    const material = new ToonSurfaceMaterial({
        side: params.side ?? THREE.FrontSide,
        transparent: params.transparent ?? false,
        opacity: params.opacity ?? 1,
    });
    if (params.soft != null) material.rampSoft = params.soft;
    const base = color(new THREE.Color(params.color));
    const ink = color(
        new THREE.Color(params.patternColor ?? params.color).multiplyScalar(
            params.patternColor ? 1 : 0.8
        )
    );
    const scale = float(params.scale ?? 4);
    const grain = float(params.grain ?? 0.35);
    const local = params.space === "local";
    const p = local ? positionLocal : positionWorld;
    const n = local ? normalWorld : normalWorld; // dominant axis either way
    const pattern = params.pattern ?? "none";
    const body = Fn(() => {
        const uv = planar(p, n).mul(scale);
        let amount: any = float(0);
        if (pattern === "stripes")
            amount = step(0.5, fract(uv.x.add(uv.y.mul(0.0))));
        else if (pattern === "ribs")
            amount = smoothstep(0.35, 0.5, abs(fract(uv.y).sub(0.5))).mul(0.6);
        else if (pattern === "dots")
            amount = float(1).sub(
                smoothstep(0.22, 0.26, length(fract(uv).sub(0.5)))
            );
        else if (pattern === "checker")
            amount = abs(floor(uv.x).add(floor(uv.y)).mod(2));
        else if (pattern === "planks") {
            const row = floor(uv.y);
            const shade = fract(sin(row.mul(12.9898)).mul(43758.5)).mul(0.5);
            const seam = float(1).sub(
                smoothstep(0.0, 0.04, abs(fract(uv.y).sub(0.5)).sub(0.46))
            );
            amount = max(shade, seam.mul(0.0)).add(
                step(0.96, fract(uv.y)).mul(0.8)
            );
        } else if (pattern === "grid")
            amount = max(step(0.92, fract(uv.x)), step(0.92, fract(uv.y)));
        let c: any = params.map ? texture(params.map).rgb.mul(base) : base;
        c = mix(c, ink, clamp(amount, 0, 1));
        // Paint grain: a broad wash and a fine tooth, both small.
        const q = p.mul(3.1);
        const broad = mx_noise_float(p.mul(0.7));
        const fine = mx_noise_float(q.mul(9.0));
        c = c.mul(
            float(1).add(
                broad.mul(0.07).add(fine.mul(0.05)).mul(grain.mul(2.0))
            )
        );
        return c;
    })();
    material.colorNode = body;
    if (params.glow)
        material.emissiveNode = (body as any).mul(float(params.glow));
    if (params.noInk) material.userData.noInk = true;
    return material;
}

// ---------------------------------------------------------------- shadow

/** What makes the look's shadows; the near/far pair implements it too. */
export interface LookShadow {
    /** Once a frame, with where the player (or camera focus) is. */
    update(focus: THREE.Vector3): void;
    dispose(): void;
}

/**
 * The simple shadow: one map `size` metres across that follows the focus,
 * snapped to whole shadow pixels so its edges stay still as it moves.
 */
export function followShadow(
    sun: THREE.DirectionalLight,
    { size = 24, mapSize = 2048, distance = 40 } = {}
): LookShadow {
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    const cam = sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = cam.bottom = -size / 2;
    cam.right = cam.top = size / 2;
    cam.near = 0.5;
    cam.far = distance * 2;
    cam.updateProjectionMatrix();
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.04;
    const direction = new THREE.Vector3();
    const texel = size / mapSize;
    return {
        update(focus) {
            direction.copy(sun.position).sub(sun.target.position).normalize();
            const x = Math.round(focus.x / texel) * texel;
            const z = Math.round(focus.z / texel) * texel;
            sun.target.position.set(x, focus.y, z);
            sun.position
                .copy(sun.target.position)
                .addScaledVector(direction, distance);
            sun.target.updateMatrixWorld();
        },
        dispose() {
            sun.shadow.dispose();
        },
    };
}

/**
 * The near/far pair: one sun, its shadow split along the camera's view into
 * `cascades` maps (practical splits out to `far` metres), so what is near
 * the camera gets a sharp map and the rest of the world a wider one. Each
 * map is fitted to its slice and snapped to its own texels, so edges stay
 * still as the camera moves. WebGPU and its WebGL2 fallback alike (three's
 * CSMShadowNode).
 */
export function splitShadow(
    sun: THREE.DirectionalLight,
    camera: THREE.PerspectiveCamera,
    {
        cascades = 3,
        far = 600,
        mapSize = 2048,
        margin = 200,
        CSMShadowNode,
    }: {
        cascades?: number;
        far?: number;
        mapSize?: number;
        margin?: number;
        /** `CSMShadowNode` from three/addons/csm/CSMShadowNode.js. */
        CSMShadowNode: any;
    }
): LookShadow & { node: any } {
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = far * 2 + margin;
    const node = new CSMShadowNode(sun, {
        cascades,
        maxFar: far,
        mode: "practical",
        lightMargin: margin,
    });
    node.fade = true;
    // The node takes the camera it is first drawn with (setting it here
    // would skip its own setup).
    (sun.shadow as any).shadowNode = node;
    const direction = new THREE.Vector3();
    return {
        node,
        update(focus) {
            // The cascades follow the camera; the sun only keeps its
            // direction, centred on the focus.
            direction.copy(sun.position).sub(sun.target.position).normalize();
            sun.target.position.copy(focus);
            sun.position.copy(focus).addScaledVector(direction, 100);
            sun.target.updateMatrixWorld();
        },
        dispose() {
            node.dispose?.();
            sun.shadow.dispose();
        },
    };
}

// ------------------------------------------------------------------ ink

const inkIds = new WeakMap<THREE.Object3D, number>();
let nextInk = 1;
/**
 * Give objects (and everything in them) one ink ID: no lines between their
 * own parts, only creases and overlaps.
 */
export function inkGroup(...objects: THREE.Object3D[]) {
    const id = (nextInk++ % 2000) + 1;
    for (const object of objects) object.traverse((o) => inkIds.set(o, id));
    return id;
}
function inkIdOf(object: THREE.Object3D) {
    let id = inkIds.get(object);
    if (id == null) {
        id = (nextInk++ % 2000) + 1;
        inkIds.set(object, id);
    }
    const m = (object as THREE.Mesh).material as THREE.Material;
    if (m && !Array.isArray(m) && m.userData?.noInk) return 0;
    return id;
}

export interface WebGPULookOptions {
    /** Optional drawing-buffer budget, in pixels, for high-density displays. */
    pixelBudget?: number;
    ink?: Partial<typeof INK> | false;
    bloom?: Partial<typeof BLOOM> | false;
    /** MSAA samples under the ink. Default 4. */
    msaa?: number;
    /** Lines take the surface's own hue, darkened, instead of one ink. */
    tintedInk?: number;
}

/**
 * The look on a WebGPURenderer: call `render()` each frame instead of
 * `renderer.render`, and `resize()` when the canvas changes size.
 */
export function createLook(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    options: WebGPULookOptions = {}
) {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const inkSet = options.ink === false ? null : { ...INK, ...options.ink };
    const bloomSet =
        options.bloom === false ? null : { ...BLOOM, ...options.bloom };

    const objectId = uniform(0).onObjectUpdate(({ object }: any) =>
        inkIdOf(object)
    );
    // See-through light (underglow, flames) blends into every target of
    // the pass: it writes no normal, so it adds nothing to the one below
    // and the ink doesn't outline the quad it is drawn on.
    const normalWeight = uniform(1).onObjectUpdate(({ object }: any) => {
        const m = object?.material;
        return m && !Array.isArray(m) && m.transparent && m.userData?.noInk
            ? 0
            : 1;
    });
    const scenePass = pass(scene, camera, {
        samples: options.msaa ?? 4,
    } as any);
    scenePass.setMRT(
        mrt({
            output,
            normal: packNormalToRGB(normalView).mul(normalWeight),
            ink: vec4(objectId, 0, 0, 1),
        })
    );
    const colorNode = scenePass.getTextureNode("output");
    const normalTex = scenePass.getTextureNode("normal");
    const idTex = scenePass.getTextureNode("ink");
    const depthTex = scenePass.getTextureNode("depth");

    const near = uniform(camera.near);
    const far = uniform(camera.far);
    const width = uniform(1);
    const u = {
        color: uniform(new THREE.Color(inkSet?.color ?? INK.color)),
        strength: uniform(inkSet?.strength ?? 0),
        fadeNear: uniform(inkSet?.fadeNear ?? 35),
        fadeFar: uniform(inkSet?.fadeFar ?? 120),
        wobble: uniform(inkSet?.wobble ?? 0),
        depthEdge: uniform(inkSet?.depthEdge ?? 0.015),
        normalEdge: uniform(inkSet?.normalEdge ?? 0.35),
        tint: uniform(options.tintedInk ?? 0),
    };

    const inked = Fn(() => {
        const uv = screenUV;
        const texel = vec2(1).div(screenSize);
        // A pen that varies a little in width along the line.
        const pen = float(1).add(
            u.wobble
                .mul(mx_noise_float(vec3(uv.mul(screenSize).div(48), 0)))
                .mul(2)
        );
        const o = texel.mul(max(width.mul(pen), 0.5));
        const L = uv.sub(vec2(o.x, 0)),
            R = uv.add(vec2(o.x, 0)),
            D = uv.sub(vec2(0, o.y)),
            U = uv.add(vec2(0, o.y));
        const dist = (at: any) =>
            perspectiveDepthToViewZ(depthTex.sample(at).r, near, far).negate();
        const zc = dist(uv),
            zl = dist(L),
            zr = dist(R),
            zd = dist(D),
            zu = dist(U);
        const nearest = min(zc, min(min(zl, zr), min(zd, zu)));
        // Objects: a line wherever the ID changes.
        const id = (at: any) => idTex.sample(at).r;
        const ic = id(uv);
        const idEdge = max(
            max(step(0.5, abs(id(L).sub(ic))), step(0.5, abs(id(R).sub(ic)))),
            max(step(0.5, abs(id(D).sub(ic))), step(0.5, abs(id(U).sub(ic))))
        );
        // Inside one object: folds (normals) and overlaps (depth).
        const nrm = (at: any) => unpackRGBToNormal(normalTex.sample(at).rgb);
        const turn = max(
            float(1).sub(dot(nrm(L), nrm(R))),
            float(1).sub(dot(nrm(D), nrm(U)))
        );
        const crease = smoothstep(u.normalEdge, u.normalEdge.mul(2), turn);
        const bend = max(
            abs(zl.add(zr).sub(zc.mul(2))),
            abs(zd.add(zu).sub(zc.mul(2)))
        );
        const overlap = smoothstep(
            u.depthEdge,
            u.depthEdge.mul(3),
            bend.div(max(nearest, 0.001))
        );
        // Nothing drawn (the sky) and glass take no line from inside.
        const sky = step(far.mul(0.999), nearest);
        const glass = step(ic, 0.5);
        let line: any = max(idEdge, max(crease, overlap));
        line = line
            .mul(float(1).sub(smoothstep(u.fadeNear, u.fadeFar, nearest)))
            .mul(float(1).sub(sky))
            .mul(float(1).sub(glass.mul(float(1).sub(idEdge))));
        const c = colorNode.sample(uv);
        const pen2 = mix(u.color, c.rgb.mul(0.22), u.tint);
        return vec4(mix(c.rgb, pen2, line.mul(u.strength)), c.a);
    })();

    let outputNode: any = inkSet ? inked : colorNode;
    if (bloomSet) {
        const glow = bloom(
            colorNode,
            bloomSet.strength,
            bloomSet.radius,
            bloomSet.threshold
        );
        outputNode = outputNode.add(glow);
    }
    // three.js renamed PostProcessing to RenderPipeline (r18x); take the
    // new name where it exists.
    const Pipeline =
        (THREE as any).RenderPipeline ?? (THREE as any).PostProcessing;
    const pipeline = new Pipeline(renderer, outputNode);

    /**
     * Size the drawing buffer at the screen's density (up to 2, 1.75 on a
     * phone). The page owns the canvas's CSS size, so it is left alone.
     */
    function resize(
        w: number,
        h: number,
        phone = /Mobi|Android/i.test(navigator.userAgent)
    ) {
        const ratio = pixelRatioFor({
            devicePixelRatio: window.devicePixelRatio,
            pixelBudget: options.pixelBudget,
            width: w,
            height: h,
            phone,
        });
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        width.value = (inkSet?.width ?? 1) * ratio;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }
    return {
        pipeline,
        scenePass,
        uniforms: u,
        resize,
        render() {
            near.value = camera.near;
            far.value = camera.far;
            pipeline.render();
        },
    };
}

/**
 * Antialiased steps for patterns drawn by a shader: the edge is blurred
 * over one pixel's footprint (fwidth), so stripes, windows and dashes stay
 * crisp up close and turn to their average far away instead of shimmering.
 */
export const aaStep = (edge: any, x: any) => {
    const w = max(fwidth(x), float(1e-4)).mul(0.75);
    return smoothstep(float(edge).sub(w), float(edge).add(w), x);
};
/** 1 inside [a, b], antialiased. */
export const aaBand = (a: any, b: any, x: any) =>
    aaStep(a, x).mul(float(1).sub(aaStep(b, x)));

/** Haze as a TSL-friendly fog. */
export function lookFog(c = HAZE.color, nearM = HAZE.near, farM = HAZE.far) {
    return new THREE.Fog(c, nearM, farM);
}

export { select };
