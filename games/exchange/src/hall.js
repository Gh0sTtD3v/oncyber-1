// The hall in three.js: the still parts built and lit in Blender
// (scripts/hall.py: src/assets/hall.glb, one mesh with a paint per part,
// and src/assets/lightmap.jpg, the light Cycles traced onto it). Each paint
// is its albedo times that light, with a faint surface grain so no wall is
// a flat colour; the floor is polished: the room, softly blurred, on top.
// tokens-ok-file: paint for the 3D hall.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { HALL } from "./layout.js";
import hallUrl from "./assets/hall.glb?url";
import lightmapUrl from "./assets/lightmap.jpg?url";

/** scripts/hall.py stores light over this. */
const SCALE = 2;

/** Albedo (linear, as in hall.py) and how much grain each paint has. */
const PAINTS = {
    floor: { color: [0.17, 0.17, 0.175], grain: 0.22, scale: 1.4 },
    wall: { color: [0.8, 0.8, 0.81], grain: 0.05, scale: 0.6 },
    ceiling: { color: [0.82, 0.82, 0.83], grain: 0.04, scale: 0.6 },
    white: { color: [0.86, 0.86, 0.86], grain: 0.03, scale: 2 },
    graphite: { color: [0.045, 0.045, 0.05], grain: 0.15, scale: 3 },
};

const NOISE = /* glsl */ `
varying vec3 vHallWorld;
float hallHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float hallNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hallHash(i), hallHash(i + vec3(1, 0, 0)), f.x),
                   mix(hallHash(i + vec3(0, 1, 0)), hallHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hallHash(i + vec3(0, 0, 1)), hallHash(i + vec3(1, 0, 1)), f.x),
                   mix(hallHash(i + vec3(0, 1, 1)), hallHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float hallGrain(vec3 p) {
    return 0.5 * hallNoise(p) + 0.3 * hallNoise(p * 3.1) + 0.2 * hallNoise(p * 9.7);
}
`;

/** A paint: albedo times the baked light, with grain. */
function paintMaterial(paint, lightmap) {
    const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(...paint.color),
        lightMap: lightmap,
        lightMapIntensity: Math.PI * SCALE,
        dithering: true,
    });
    material.onBeforeCompile = (shader) => {
        shader.uniforms.grain = { value: paint.grain };
        shader.uniforms.grainScale = { value: paint.scale };
        shader.vertexShader = shader.vertexShader
            .replace(
                "#include <common>",
                "#include <common>\nvarying vec3 vHallWorld;"
            )
            .replace(
                "#include <project_vertex>",
                "#include <project_vertex>\nvHallWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;"
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                "#include <common>",
                `#include <common>\nuniform float grain;\nuniform float grainScale;\n${NOISE}`
            )
            .replace(
                "#include <color_fragment>",
                "#include <color_fragment>\ndiffuseColor.rgb *= 1.0 + grain * (hallGrain(vHallWorld * grainScale) - 0.5) * 2.0;"
            );
    };
    material.customProgramCacheKey = () => `hall-${paint.grain}-${paint.scale}`;
    return material;
}

/**
 * The floor's sheen: the room seen in it, blurred more where the polish is
 * worn, stronger at a glancing angle. Drawn over the floor, added to it.
 */
function sheenMaterial(mirror) {
    const uniforms = mirror.material.uniforms;
    return new THREE.ShaderMaterial({
        uniforms: {
            tDiffuse: uniforms.tDiffuse,
            textureMatrix: uniforms.textureMatrix,
            strength: { value: 0.22 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: true,
        vertexShader: /* glsl */ `
            uniform mat4 textureMatrix;
            varying vec4 vMirror;
            varying vec3 vHallWorld;
            void main() {
                vMirror = textureMatrix * vec4(position, 1.0);
                vHallWorld = (modelMatrix * vec4(position, 1.0)).xyz;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            #include <common>
            uniform sampler2D tDiffuse;
            uniform float strength;
            varying vec4 vMirror;
            ${NOISE}
            void main() {
                vec2 uv = vMirror.xy / vMirror.w;
                float wear = hallGrain(vHallWorld * vec3(0.9, 0.9, 0.9));
                float radius = 0.003 + 0.009 * wear;
                vec3 sum = vec3(0.0);
                // A small disc of taps, each from a blurred level.
                for (int i = 0; i < 12; i++) {
                    float a = float(i) * 2.39996;
                    float r = sqrt((float(i) + 0.5) / 12.0);
                    vec2 o = vec2(cos(a), sin(a)) * r * radius;
                    sum += texture2D(tDiffuse, uv + o, 2.0).rgb;
                }
                vec3 view = normalize(cameraPosition - vHallWorld);
                float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(view.y, 0.0, 1.0), 5.0);
                float k = strength * (0.25 + 0.75 * fresnel) * (0.75 + 0.5 * wear);
                gl_FragColor = vec4(sum / 12.0 * k, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }
        `,
    });
}

export async function createHall({ width, height, quality = 1 }) {
    const group = new THREE.Group();
    group.name = "hall";
    const owned = [];
    const keep = (thing) => (owned.push(thing), thing);

    const [gltf, lightmap] = await Promise.all([
        new GLTFLoader().loadAsync(hallUrl),
        new THREE.TextureLoader().loadAsync(lightmapUrl),
    ]);
    keep(lightmap);
    lightmap.colorSpace = THREE.SRGBColorSpace;
    lightmap.channel = 0;
    lightmap.flipY = false;
    lightmap.anisotropy = 4;

    const materials = {};
    for (const [name, paint] of Object.entries(PAINTS))
        materials[name] = keep(paintMaterial(paint, lightmap));
    // The light boxes: brighter than white, so they glow.
    materials.panel = keep(
        new THREE.MeshBasicMaterial({
            color: new THREE.Color(1.35, 1.35, 1.32),
            toneMapped: false,
        })
    );
    gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        keep(node.geometry);
        const name = node.material?.name ?? "";
        node.material.dispose?.();
        node.material = materials[name] ?? materials.wall;
        node.matrixAutoUpdate = false;
        node.updateMatrix();
    });
    gltf.scene.updateMatrixWorld(true);
    group.add(gltf.scene);

    // The room seen in the floor: drawn again, mirrored, at half size.
    const mirror = new Reflector(
        keep(new THREE.PlaneGeometry(2 * HALL.x, 2 * HALL.z)),
        {
            textureWidth: Math.round(width * 0.5 * quality),
            textureHeight: Math.round(height * 0.5 * quality),
            clipBias: 0.003,
            multisample: 0,
        }
    );
    const target = mirror.getRenderTarget();
    target.texture.generateMipmaps = true;
    target.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const sheen = keep(sheenMaterial(mirror));
    mirror.material.dispose();
    mirror.material = sheen;
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = 0.003;
    mirror.name = "reflection";
    group.add(mirror);

    // People and the sculptures are lit; the hall is baked.
    const sky = new THREE.HemisphereLight(0xffffff, 0xb8b8bc, 1.9);
    const key = new THREE.DirectionalLight(0xffffff, 1.3);
    key.position.set(4, 10, 6);
    group.add(sky, key);

    return {
        group,
        mirror,
        resize(w, h) {
            target.setSize(
                Math.max(2, Math.round(w * 0.5 * quality)),
                Math.max(2, Math.round(h * 0.5 * quality))
            );
        },
        dispose() {
            target.dispose();
            owned.forEach((thing) => thing.dispose());
        },
    };
}
