// A preview stage for dev pages (dev/*.html): the game's renderer, the look
// (MSAA, ink, bloom), its lights and haze, and an orbit-free fixed camera.
// Dev pages build one part of the plaza on it and are screenshot headless
// by tools/shot.mjs. Query switches: ?renderer=webgl, ?look=off, ?ink=off,
// ?bloom=off, ?msaa=N, ?cam=x,y,z,tx,ty,tz.
import * as THREE from "three/webgpu";
import {
    addLookLights,
    createLook,
    followShadow,
} from "@oncyber/kit-look/webgpu";
import { PAINT } from "../palette.js";

export async function createStage({
    canvas,
    shadowSize = 40,
    background = PAINT.horizon,
} = {}) {
    const params = new URLSearchParams(location.search);
    let webgl = params.get("renderer") === "webgl";
    if (!webgl && navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter().catch(() => null);
        webgl = !adapter || Boolean(adapter.info?.isFallbackAdapter);
    }
    if (!navigator.gpu) webgl = true;
    const renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: false,
        powerPreference: "high-performance",
        forceWebGL: webgl,
    });
    await renderer.init();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(background);
    scene.fog = new THREE.Fog(PAINT.horizon, 40, 260);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.3, 600);
    const cam = (params.get("cam") || "0,6,18,0,1,0").split(",").map(Number);
    camera.position.set(cam[0], cam[1], cam[2]);
    camera.lookAt(cam[3], cam[4], cam[5]);
    const { sun } = addLookLights(scene);
    sun.position.set(-30, 40, 25); // about 45 degrees, from the side
    const shadow = followShadow(sun, {
        size: shadowSize,
        mapSize: 2048,
        distance: 80,
    });
    const lookOff = params.get("look") === "off";
    const msaa = params.has("msaa") ? Number(params.get("msaa")) : 4;
    const look = lookOff
        ? null
        : createLook(renderer, scene, camera, {
              msaa,
              ink: params.get("ink") === "off" ? false : {},
              bloom: params.get("bloom") === "off" ? false : {},
          });
    function resize() {
        const w = canvas.clientWidth || innerWidth;
        const h = canvas.clientHeight || innerHeight;
        if (look) look.resize(w, h);
        else {
            renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        }
    }
    resize();
    addEventListener("resize", resize);
    const focus = new THREE.Vector3(cam[3], 0, cam[5]);
    return {
        THREE,
        renderer,
        scene,
        camera,
        sun,
        look,
        webgl,
        render() {
            shadow.update(focus);
            if (look) look.render();
            else renderer.render(scene, camera);
        },
        /** Triangles and draws of the last frame (WebGPU backend only counts draws). */
        info: () => ({ ...renderer.info.render }),
    };
}
