// Viewer for a generated room: baked light from the lightmap, surface detail
// from the shared CC0 library, reflections from a probe captured at load.
//
// ?room=../out/sage-hall  room folder (room.glb, room.json, light.exr)
// ?library=../library     shared surface library
// ?renderer=webgl         WebGL2 backend instead of WebGPU
// ?view=entry|long|side|detail|top  fixed camera for screenshots
// ?cam=x,y,z,yaw,pitch,fov  any camera
// ?bicubic=0  ?post=0  ?detail=0  ?art=0  ?probe=0   switch parts off to compare

import * as THREE from "three/webgpu";
import {
    color,
    float,
    getParallaxCorrectNormal,
    luminance,
    mix,
    normalMap,
    normalView,
    normalWorld,
    normalWorldGeometry,
    pass,
    pmremTexture,
    positionViewDirection,
    reflectVector,
    screenUV,
    smoothstep,
    texture,
    textureBicubicLevel,
    uv,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";

const params = new URLSearchParams(location.search);
const flag = (name, fallback = true) =>
    params.has(name) ? params.get(name) !== "0" : fallback;
// A page can set window.GALLERY = { rooms: {id: url}, library } and pick the
// room by #id (artifact pages pass no query string).
const preset = window.GALLERY || {};
const hashRoom = location.hash.slice(1);
const roomUrl = (
    params.get("room") ||
    preset.rooms?.[hashRoom] ||
    Object.values(preset.rooms || {})[0] ||
    "../out/sage-hall"
).replace(/\/$/, "");
const libraryUrl = (
    params.get("library") ||
    preset.library ||
    "../library"
).replace(/\/$/, "");
addEventListener("hashchange", () => location.reload());

const renderer = new THREE.WebGPURenderer({
    antialias: false,
    forceWebGL: params.get("renderer") === "webgl",
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(
    60,
    innerWidth / innerHeight,
    0.1, // nearer than this and far walls lose depth precision
    120
);

const RGBM = 16;
async function loadRgbmPixels(url) {
    const blob = await fetch(url).then((r) => {
        if (!r.ok) throw new Error(url);
        return r.blob();
    });
    const bitmap = await createImageBitmap(blob, {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
    });
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = c.getContext("2d", { colorSpace: "srgb" });
    g.drawImage(bitmap, 0, 0);
    return g.getImageData(0, 0, bitmap.width, bitmap.height);
}
// The probe decodes to real HDR on the CPU (PMREM needs it); rows go bottom-up
// because equirect lookups put v = 0 at the floor.
async function loadProbe(url) {
    const { data, width, height } = await loadRgbmPixels(url);
    const out = new Float32Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const o = ((height - 1 - y) * width + x) * 4;
            const m = (data[i + 3] / 255) * RGBM;
            out[o] = (data[i] / 255) * m;
            out[o + 1] = (data[i + 1] / 255) * m;
            out[o + 2] = (data[i + 2] / 255) * m;
            out[o + 3] = 1;
        }
    }
    const t = new THREE.DataTexture(
        out,
        width,
        height,
        THREE.RGBAFormat,
        THREE.FloatType
    );
    t.colorSpace = THREE.LinearSRGBColorSpace;
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
}
async function loadLightmap(url) {
    // Kept as RGBM bytes on the GPU (a quarter of half-float), decoded in the shader.
    const t = await new THREE.TextureLoader().loadAsync(url);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = false;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.premultiplyAlpha = false;
    return t;
}
const [room, library, gltf, lightmap, probeMap] = await Promise.all([
    fetch(`${roomUrl}/room.json`).then((r) => r.json()),
    fetch(`${libraryUrl}/library.json`).then((r) => r.json()),
    new GLTFLoader().loadAsync(`${roomUrl}/${preset.model || "room.glb"}`),
    loadLightmap(`${roomUrl}/light.rgbm.png`),
    loadProbe(`${roomUrl}/probe.rgbm.png`).catch(() => null),
]);
// Box-projected reflections: rays hit the room's box, not infinity, so the
// floor mirrors the ceiling lights where they really are.
const box = new THREE.Box3(
    new THREE.Vector3(...room.probe.low),
    new THREE.Vector3(...room.probe.high)
);
const boxSize = box.getSize(new THREE.Vector3());
const boxCentre = box.getCenter(new THREE.Vector3());
const probeEye = new THREE.Vector3(...room.probe.eye);
renderer.toneMappingExposure = room.exposure ?? 1;

// ------------------------------------------------------------ surfaces

const textures = new Map();
const manager = new THREE.LoadingManager();
const texturesReady = new Promise((resolve) => (manager.onLoad = resolve));
const maxAnisotropy = renderer.getMaxAnisotropy?.() ?? 8;
function libraryTexture(id, kind) {
    const key = `${id}.${kind}`;
    if (!textures.has(key)) {
        const t = new THREE.TextureLoader(manager).load(
            `${libraryUrl}/${key}.jpg`
        );
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace =
            kind === "color" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = Math.min(8, maxAnisotropy);
        textures.set(key, t);
    }
    return textures.get(key);
}

function linearColor(hex) {
    return new THREE.Color(hex); // three converts sRGB hex to linear working space
}

function surface(def = {}) {
    // Physical, for its specular level: a painted wall reflects a few
    // percent of what a standard material does, and that is most of why
    // baked rooms look calm.
    const m = new THREE.MeshPhysicalNodeMaterial();
    if (def.coat) {
        m.clearcoat = def.coat;
        m.clearcoatRoughness = def.coatRoughness ?? 0.15;
    }
    const entry = flag("detail") ? library[def.layer] : null;
    const metal = def.metallic ?? 0;
    const base = def.color
        ? color(linearColor(def.color))
        : vec3(...(entry?.mean || [0.25, 0.25, 0.25]));
    let albedo = base;
    let roughness = float(def.roughness ?? entry?.roughness ?? 0.7);
    if (entry) {
        const scale = vec2(entry.tile[0], entry.tile[1]).mul(def.scale ?? 1);
        const uvDetail = uv(0).div(scale);
        const tex = texture(libraryTexture(def.layer, "color"), uvDetail).rgb;
        if (def.color) {
            // The layer only nudges brightness round the room's colour, so
            // the surface keeps the colour the light was baked with.
            const ratio = luminance(tex)
                .div(Math.max(lum(entry.mean), 1e-4))
                .clamp(0.6, 1.4);
            albedo = base.mul(
                mix(float(1), ratio, (def.contrast ?? 0.5) * 0.45)
            );
        } else {
            albedo = tex.mul(def.brightness ?? 1);
        }
        const roughRatio = texture(libraryTexture(def.layer, "rough"), uvDetail)
            .r.div(Math.max(entry.roughness, 0.05))
            .clamp(0, 3);
        roughness = roughness
            .mul(
                mix(
                    float(1),
                    roughRatio,
                    def.roughContrast ?? (def.color ? 0.1 : 1)
                )
            )
            .clamp(0.03, 1);
        const bump = def.normal ?? (def.color ? 0 : 1);
        if (bump > 0 && entry.normal) {
            m.normalNode = normalMap(
                texture(libraryTexture(def.layer, "normal"), uvDetail),
                vec2(bump)
            );
        }
    }
    const lightUv = uv(1);
    const packed = flag("bicubic")
        ? textureBicubicLevel(texture(lightmap, lightUv), float(0))
        : texture(lightmap, lightUv);
    let baked = packed.rgb.mul(packed.a).mul(RGBM);
    if (m.normalNode) {
        // A bumped surface catches a little more or less of the light from
        // above than the flat one the bake saw.
        const bend = float(0.8)
            .add(normalWorld.y.mul(0.2))
            .div(float(0.8).add(normalWorldGeometry.y.mul(0.2)))
            .clamp(0.7, 1.3);
        baked = baked.mul(bend);
    }
    // Everything below is this file's own light sum, written to emission:
    // the material itself adds nothing (but a clear coat, if there is one).
    const facing = normalView.dot(positionViewDirection).clamp(0, 1);
    const level = def.specular ?? 0.5;
    let diffuse = albedo.mul(baked).mul(1 - metal);
    let total = diffuse;
    const reflects = probeMap && flag("probe") && (level > 0 || metal > 0);
    const reflection = (blur) =>
        pmremTexture(
            probeMap,
            flag("parallax")
                ? // centre the projection box on the probe's eye
                  getParallaxCorrectNormal(
                      reflectVector,
                      vec3(boxSize.x, boxSize.y, boxSize.z),
                      vec3(boxCentre.x, boxCentre.y, boxCentre.z)
                  ).add(
                      vec3(
                          boxCentre.x - probeEye.x,
                          boxCentre.y - probeEye.y,
                          boxCentre.z - probeEye.z
                      )
                  )
                : reflectVector,
            blur
        ).rgb;
    if (reflects) {
        // A painted wall mirrors under one percent head on (`specular`,
        // 0.5 = the usual 4%), yet every surface turns into a soft mirror
        // at a glancing angle. That veil of the room's own light is what
        // keeps a one-colour room from looking flat. Paint and cloth blur
        // what they reflect; only metal is sharp.
        const f0 = mix(vec3(0.04 * level * 2), albedo, metal);
        const amount = environmentBrdf(f0, roughness, facing);
        const blur = metal ? roughness : roughness.max(0.55);
        if (!metal) diffuse = diffuse.mul(amount.g.oneMinus());
        total = diffuse.add(amount.mul(reflection(blur)));
    }
    if (def.sheen) {
        // Cloth: fibres catch light at glancing angles and glow a little
        // in the surface's own hue.
        const tint = mix(vec3(1), base.div(luminance(base).max(1e-3)), 0.55)
            .mul(base)
            .mul(2.2)
            .add(0.02);
        total = total.add(
            tint
                .mul(sheenAmount(facing, def.sheenRoughness ?? 0.5))
                .mul(baked)
                .mul(def.sheen)
        );
    }
    m.colorNode = vec3(0);
    m.metalnessNode = float(0);
    m.roughnessNode = float(1);
    m.specularIntensityNode = float(0);
    m.envNode =
        def.coat && reflects ? pmremTexture(probeMap, reflectVector) : vec3(0);
    m.emissiveNode = total;
    if (params.get("debug") === "mirror") {
        m.emissiveNode = probeMap ? reflection(float(0.02)) : vec3(0);
    } else if (params.get("debug") === "light") {
        m.emissiveNode = baked.mul(0.18);
    } else if (params.get("debug") === "uv1") {
        m.emissiveNode = vec3(lightUv.fract(), 0);
    }
    return m;
}
// How much of its surroundings a surface mirrors, for a base reflectance,
// a roughness and the cosine to the eye (Karis's fit for prefiltered light).
function environmentBrdf(f0, roughness, facing) {
    const r = roughness
        .mul(vec4(-1, -0.0275, -0.572, 0.022))
        .add(vec4(1, 0.0425, 1.04, -0.04));
    const a = r.x.mul(r.x).min(facing.mul(-9.28).exp2()).mul(r.x).add(r.y);
    const ab = vec2(-1.04, 1.04).mul(a).add(r.zw);
    return f0.mul(ab.x).add(ab.y);
}
// How much light a cloth's fibres send back, by the cosine to the eye.
function sheenAmount(facing, roughness) {
    const r2 = roughness * roughness;
    const inv = 1 / (roughness + 0.1);
    const a = -1.9362 + roughness * 1.0678 + r2 * 0.4573 - inv * 0.8469;
    const b = -0.6014 + roughness * 0.5538 - r2 * 0.467 - inv * 0.1255;
    return facing.mul(a).add(b).exp().clamp(0, 1);
}
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function lightSurface(def) {
    const m = new THREE.MeshStandardNodeMaterial();
    const [r, g, b] = def.emission || [1, 1, 1];
    m.colorNode = vec3(0);
    m.roughnessNode = float(1);
    m.emissiveNode = vec3(r, g, b).mul(def.strength ?? 8);
    return m;
}

const colliders = [];
const placeholders = [];
for (const group of gltf.scene.children) {
    const name = group.name.toLowerCase();
    group.traverse((o) => {
        if (!o.isMesh) return;
        if (name === "placeholder" || o.name.startsWith("slot_")) {
            placeholders.push(o);
            o.visible = false;
            return;
        }
        const key = o.material.name;
        const def = room.materials[key];
        o.material = def.emission ? lightSurface(def) : surface(def);
        if (name === "collision") colliders.push(o);
    });
}
scene.add(gltf.scene);

// ------------------------------------------------------------ art

function painting(seed, w, h) {
    const c = document.createElement("canvas");
    const s = 512;
    c.width = Math.round(s * Math.min(1, w / h));
    c.height = Math.round(s * Math.min(1, h / w));
    const g = c.getContext("2d");
    let x = seed * 9301 + 49297;
    const rnd = () => (x = (x * 9301 + 49297) % 233280) / 233280;
    const hue = rnd() * 360;
    g.fillStyle = `hsl(${hue} ${30 + rnd() * 40}% ${20 + rnd() * 60}%)`;
    g.fillRect(0, 0, c.width, c.height);
    const kind = Math.floor(rnd() * 3);
    for (let i = 0; i < 3 + rnd() * 5; i++) {
        g.fillStyle = `hsl(${(hue + rnd() * 140 - 70 + 360) % 360} ${
            30 + rnd() * 60
        }% ${15 + rnd() * 70}% / ${0.6 + rnd() * 0.4})`;
        if (kind === 0) {
            const y = rnd() * c.height;
            g.fillRect(
                c.width * 0.08,
                y,
                c.width * 0.84,
                c.height * (0.1 + rnd() * 0.3)
            );
        } else if (kind === 1) {
            g.beginPath();
            g.arc(
                rnd() * c.width,
                rnd() * c.height,
                c.width * (0.08 + rnd() * 0.3),
                0,
                Math.PI * 2
            );
            g.fill();
        } else {
            g.save();
            g.translate(rnd() * c.width, rnd() * c.height);
            g.rotate(rnd() * Math.PI);
            g.fillRect(
                -c.width * 0.4,
                -12 - rnd() * 40,
                c.width * 0.8,
                24 + rnd() * 80
            );
            g.restore();
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
}

const frameMaterial = new THREE.MeshStandardNodeMaterial({
    color: 0x1b1b1b,
    roughness: 0.45,
});
if (flag("art")) {
    placeholders.forEach((p, i) => {
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const size = new THREE.Vector3();
        p.getWorldPosition(pos);
        p.getWorldQuaternion(quat);
        p.getWorldScale(size);
        // vary the shapes inside each slot like real uploads do
        const aspect = [1, 0.75, 1.33, 0.8, 1.5][i % 5];
        let w = size.x;
        let h = size.y;
        if (aspect > 1) h = w / aspect;
        else w = h * aspect;
        const art = new THREE.Group();
        art.position.copy(pos);
        art.quaternion.copy(quat);
        const frame = new THREE.Mesh(
            new THREE.BoxGeometry(w + 0.05, h + 0.05, 0.035),
            frameMaterial
        );
        frame.position.z = -0.0125;
        const canvas = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshBasicNodeMaterial({ map: painting(i + 3, w, h) })
        );
        canvas.position.z = 0.0062;
        art.add(frame, canvas);
        scene.add(art);
    });
}

// a person for scale, lit only by the probe like any moving object would be
const person = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.2, 1.3, 6, 16),
    new THREE.MeshStandardNodeMaterial({ color: 0xb8b2aa, roughness: 0.6 })
);
const spawn = room.spawn;
person.position.set(spawn.x + 1.2, 0.85, spawn.z - 3.2);
if (flag("person")) scene.add(person);

// ------------------------------------------------------------ probe

if (textures.size) await texturesReady;
await renderer.compileAsync(scene, camera);
if (flag("probe") && probeMap && params.get("probe") !== "live") {
    scene.environment = probeMap;
} else if (flag("probe")) {
    const target = new THREE.CubeRenderTarget(256, {
        type: THREE.HalfFloatType,
    });
    const probe = new THREE.CubeCamera(0.05, 100, target);
    probe.position.fromArray(room.probe.eye);
    person.visible = false;
    probe.update(renderer, scene);
    person.visible = true;
    scene.environment = target.texture;
}

// ------------------------------------------------------------ camera

const eyeHeight = 1.6;
const views = {
    entry: {
        p: [spawn.x, eyeHeight, spawn.z],
        yaw: spawn.yaw ?? 0,
        pitch: -0.04,
        fov: 62,
    },
    side: {
        p: [room.probe.high[0] - 1.2, eyeHeight, room.probe.high[2] - 1.5],
        yaw: -0.55,
        pitch: -0.05,
        fov: 62,
    },
    detail: {
        p: [room.probe.low[0] + 3.2, 1.5, 2.2],
        yaw: 1.25,
        pitch: -0.03,
        fov: 50,
    },
    // from just inside the door, down the room's length
    long: {
        p: [0, 1.6, room.probe.high[2] - 1.2],
        yaw: 0,
        pitch: -0.012,
        fov: 52,
    },
    top: {
        p: [0, room.probe.high[1] - 0.3, room.probe.high[2] - 0.5],
        yaw: 0,
        pitch: -0.5,
        fov: 70,
    },
};
const look = { ...(views[params.get("view")] || views.entry) };
if (params.get("cam")) {
    // ?cam=x,y,z,yaw,pitch,fov: any camera, for comparing screenshots
    const [x, y, z, yaw = 0, pitch = 0, fov = 52] = params
        .get("cam")
        .split(",")
        .map(Number);
    Object.assign(look, { p: [x, y, z], yaw, pitch, fov });
}
camera.position.fromArray(look.p);
camera.fov = look.fov;
camera.updateProjectionMatrix();
function aim() {
    camera.rotation.set(look.pitch, look.yaw, 0, "YXZ");
}
aim();

// walk: WASD / arrows, drag to look; colliders block at 30 cm
const keys = new Set();
addEventListener("keydown", (e) => keys.add(e.key.toLowerCase()));
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
let drag = null;
renderer.domElement.addEventListener(
    "pointerdown",
    (e) => (drag = [e.clientX, e.clientY])
);
addEventListener("pointerup", () => (drag = null));
addEventListener("pointermove", (e) => {
    if (!drag) return;
    look.yaw -= (e.clientX - drag[0]) * 0.004;
    look.pitch = Math.max(
        -1.2,
        Math.min(1.2, look.pitch - (e.clientY - drag[1]) * 0.004)
    );
    drag = [e.clientX, e.clientY];
    aim();
});
const ray = new THREE.Raycaster();
function walk(dt) {
    const f =
        (keys.has("w") || keys.has("arrowup") ? 1 : 0) -
        (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
    const s =
        (keys.has("d") || keys.has("arrowright") ? 1 : 0) -
        (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
    if (!f && !s) return;
    const speed = keys.has("shift") ? 3.2 : 1.6;
    const dir = new THREE.Vector3(
        -Math.sin(look.yaw) * f + Math.cos(look.yaw) * s,
        0,
        -Math.cos(look.yaw) * f - Math.sin(look.yaw) * s
    ).normalize();
    const step = speed * dt;
    for (const y of [0.3, 1.0]) {
        ray.set(
            new THREE.Vector3(camera.position.x, y, camera.position.z),
            dir
        );
        ray.far = step + 0.3;
        if (ray.intersectObjects(colliders, false).length) return;
    }
    camera.position.addScaledVector(dir, step);
}

// ------------------------------------------------------------ post

let pipeline = null;
if (flag("post")) {
    pipeline = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera, { samples: 4 });
    const color = scenePass.getTextureNode();
    // A whisper of bloom on what is brighter than white, a soft vignette.
    const glow = bloom(color, 0.045, 1.0, 1.2);
    const vignette = float(1).sub(
        smoothstep(
            0.35,
            1.2,
            screenUV
                .sub(0.5)
                .mul(vec2(innerWidth / innerHeight, 1))
                .length()
        ).mul(0.2)
    );
    pipeline.outputNode = color.add(glow).mul(vignette);
}

addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

const info = document.getElementById("info");
let last = performance.now();
let frames = 0;
let acc = 0;
renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    walk(dt);
    if (pipeline) pipeline.render();
    else renderer.render(scene, camera);
    frames++;
    acc += dt;
    if (acc > 1) {
        info.textContent = `${room.name} · ${Math.round(frames / acc)} fps · ${
            renderer.backend.isWebGPUBackend ? "WebGPU" : "WebGL2"
        } · WASD + drag`;
        frames = 0;
        acc = 0;
    }
    window.__frames = (window.__frames || 0) + 1;
});
