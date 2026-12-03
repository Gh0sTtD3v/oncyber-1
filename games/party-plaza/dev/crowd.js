// Party folk preview. Scenes (?scene=):
//   hero (default)  16 varied characters close up in different states, and
//                   200 wandering further back
//   states          each state in a row, frozen at ?t= seconds (default 1.3)
//   crowd           only the 200 wanderers
// Also ?cam=x,y,z,tx,ty,tz (stage), ?t= seconds simulated before the shot,
// ?n= wanderers, ?live=1 to keep animating.
import { createStage } from "../src/dev/stage.js";
import { surface } from "@oncyber/kit-look/webgpu";
import { PAINT } from "../src/palette.js";
import { createRandom } from "../src/rng.js";
import { createCrowd, lookFromSeed, STATE_NAMES } from "../src/crowd/index.js";

const params = new URLSearchParams(location.search);
const scene = params.get("scene") || "hero";
const defaultCam = {
    hero: "0,1.35,4.3,0,0.62,0",
    states: "0,1.25,4.4,0,0.55,0",
    crowd: "0,9,14,0,0,-14",
}[scene];
if (!params.has("cam") && defaultCam) {
    params.set("cam", defaultCam);
    history.replaceState(null, "", `${location.pathname}?${params}`);
}
if (params.get("check") === "webgpu") await checkWebGPU();
const s = await createStage({
    canvas: document.getElementById("c"),
    shadowSize: 30,
});
const { THREE, camera } = s;
const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2),
    surface({ color: PAINT.grass })
);
ground.receiveShadow = true;
s.scene.add(ground);

const crowd = createCrowd({ THREE, scene: s.scene, max: 256 });
const rng = createRandom("crowd-dev");
const movers = [];

if (scene === "hero") {
    // Two staggered rows, facing the camera.
    const front = [
        "idle",
        "wave",
        "cheer",
        "walk",
        "idle",
        "action",
        "sad",
        "run",
    ];
    const back = [
        "cheer",
        "idle",
        "jump",
        "wave",
        "knocked",
        "idle",
        "walk",
        "cheer",
    ];
    front.forEach((st, i) => place(`hero-${i}`, (i - 3.5) * 0.86, 0.9, st));
    back.forEach((st, i) =>
        place(`hero-b${i}`, (i - 3.5) * 0.86 + 0.43, -0.35, st)
    );
}
if (scene === "states") {
    STATE_NAMES.forEach((st, i) => {
        place(`state-a${i}`, (i - 4) * 0.82, 0.55, st);
        place(`state-b${i}`, (i - 4) * 0.82 + 0.41, -0.7, st);
    });
}
if (scene === "hero" || scene === "crowd") {
    const n = Number(params.get("n") ?? 200);
    for (let i = 0; i < n; i++) {
        const id = `walker-${i}`;
        crowd.add(id, lookFromSeed(id));
        const m = {
            id,
            x: rng.range(-18, 18),
            z: rng.range(-34, -4),
            h: rng.range(0, Math.PI * 2),
            speed: 0,
            target: null,
            wait: rng.range(0, 3),
            r: rng.fork(id),
        };
        movers.push(m);
        crowd.set(id, {
            x: m.x,
            y: 0,
            z: m.z,
            h: m.h,
            speed: 0,
            grounded: true,
        });
    }
}

function place(id, x, z, state) {
    crowd.add(id, lookFromSeed(id));
    const airborne = state === "jump";
    crowd.set(id, {
        x,
        y: airborne ? 0.32 : 0,
        z,
        h: rng.range(-0.25, 0.25),
        speed: state === "run" ? 3.5 : state === "walk" ? 1.3 : 0,
        state,
        grounded: !airborne,
    });
}

/** A seeded random walk: pick a spot, walk or run there, pause, emote. */
function wander(dt) {
    for (const m of movers) {
        if (m.wait > 0) {
            m.wait -= dt;
            m.speed = 0;
            if (m.wait <= 0) {
                m.target = [m.r.range(-18, 18), m.r.range(-34, -4)];
                m.speed = m.r.chance(0.3) ? 3.6 : 1.3;
            }
        } else if (m.target) {
            const dx = m.target[0] - m.x,
                dz = m.target[1] - m.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.3) {
                m.target = null;
                m.wait = m.r.range(1, 4);
                m.speed = 0;
                if (m.r.chance(0.35))
                    crowd.emote(
                        m.id,
                        m.r.pick(["cheer", "wave", "sad", "action"]),
                        m.r.range(1.5, 3)
                    );
            } else {
                const want = Math.atan2(dx, dz);
                let turn =
                    ((want - m.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
                m.h += Math.max(-dt * 6, Math.min(dt * 6, turn));
                const v = m.speed * dt;
                m.x += Math.sin(m.h) * v;
                m.z += Math.cos(m.h) * v;
            }
        }
        crowd.set(m.id, {
            x: m.x,
            z: m.z,
            h: m.h,
            speed: m.speed,
            grounded: true,
        });
    }
}

// Simulate to the asked time in fixed steps (same picture every run).
const t = Number(params.get("t") ?? (scene === "states" ? 1.3 : 2.0));
const dt = 1 / 30;
for (let k = 0; k < Math.round(t / dt); k++) {
    wander(dt);
    crowd.update(dt, camera);
}
crowd.update(0, camera);
s.render();
await new Promise((r) => setTimeout(r, 150));
s.render();
window.__facts = { ...crowd.inspect(), stage: s.info() };
window.__crowd = crowd;
window.__ready = true;

if (params.get("live") === "1") {
    let last = performance.now();
    const loop = (now) => {
        const d = (now - last) / 1000;
        last = now;
        wander(d);
        crowd.update(d, camera);
        s.render();
        window.__facts = { ...crowd.inspect(), stage: s.info() };
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
}

/**
 * ?check=webgpu: draw the states lineup through WebGPU itself (not the
 * WebGL fallback) into a render target, show it on a 2D canvas, and list
 * the WGSL compile messages of each level's shaders in window.__facts.
 * Headless software WebGPU drops the device when drawing to a page canvas,
 * hence the render target. No look pass (ink, bloom) here.
 */
async function checkWebGPU() {
    const THREE = await import("three/webgpu");
    const { addLookLights } = await import("@oncyber/kit-look/webgpu");
    const renderer = new THREE.WebGPURenderer();
    await renderer.init();
    const w = 960,
        h = 540;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PAINT.horizon);
    const camera = new THREE.PerspectiveCamera(50, w / h, 0.3, 200);
    camera.position.set(0, 1.25, 4.4);
    camera.lookAt(0, 0.55, 0);
    const { sun } = addLookLights(scene);
    sun.position.set(-30, 40, 25);
    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
        surface({ color: PAINT.grass })
    );
    scene.add(ground);
    const crowd = createCrowd({ THREE, scene });
    STATE_NAMES.forEach((st, i) => {
        for (const [row, z, dx] of [
            ["a", 0.55, 0],
            ["b", -0.7, 0.41],
        ]) {
            const id = `state-${row}${i}`;
            crowd.add(id, lookFromSeed(id));
            crowd.set(id, {
                x: (i - 4) * 0.82 + dx,
                y: st === "jump" ? 0.32 : 0,
                z,
                h: 0,
                state: st,
                grounded: st !== "jump",
            });
        }
    });
    // Two far rows so all three levels are drawn.
    for (let i = 0; i < 40; i++) {
        const id = `far-${i}`;
        crowd.add(id, lookFromSeed(id));
        crowd.set(id, { x: (i % 20) - 10, z: i < 20 ? -8 : -30, h: 0 });
    }
    for (let k = 0; k < 40; k++) crowd.update(1 / 30, camera, h);
    const messages = [];
    for (const mesh of crowd.meshes) {
        if (!mesh.visible) continue;
        const src = await renderer.debug.getShaderAsync(scene, camera, mesh);
        for (const [stage, code] of [
            ["vertex", src.vertexShader],
            ["fragment", src.fragmentShader],
        ]) {
            const info = await renderer.backend.device
                .createShaderModule({ code })
                .getCompilationInfo();
            for (const m of info.messages)
                messages.push(`${mesh.name} ${stage} ${m.type}: ${m.message}`);
        }
    }
    const target = new THREE.RenderTarget(w, h, { samples: 0 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h);
    const canvas = document.getElementById("c");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
        img.data.set(
            px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4),
            y * w * 4
        );
    ctx.putImageData(img, 0, 0);
    window.__facts = {
        backend: renderer.backend.isWebGPUBackend ? "webgpu" : "webgl",
        messages,
        ...crowd.inspect(),
    };
    window.__ready = true;
    await new Promise(() => {});
}
