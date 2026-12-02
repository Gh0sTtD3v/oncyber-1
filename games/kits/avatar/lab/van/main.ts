// tokens-ok-file: paint for a 3D scene and a lab page, not product UI.
/**
 * The van: a toon test scene for the look kit's WebGPU version and the
 * avatar kit's faces and hands. Inside, three people round a table and a
 * computer under a swinging lamp; outside, a roadside camp.
 *
 * `npm run lab` in games/kits/avatar, then /van.html.
 * ?view=inside|outside, ?renderer=webgl (the WebGL2 fallback),
 * ?look=off (plain render, to compare), ?form=basic (light faces).
 */
import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { lobbyMotionSource } from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import emotesUrl from "@oncyber/avatar-kit/motion/emotes.json?url";
import coreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import airUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
import {
    addLookLights,
    createLook,
    followShadow,
    HAZE,
} from "@oncyber/kit-look/webgpu";
import { buildVan } from "./world.ts";
import { PAINT } from "./paint.ts";
import { conversations, createPerson, type Person } from "./people.ts";

const params = new URLSearchParams(location.search);

const renderer = new THREE.WebGPURenderer({
    antialias: false,
    forceWebGL: params.get("renderer") === "webgl",
});
await renderer.init();
document.body.prepend(renderer.domElement);
renderer.domElement.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;display:block";
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HAZE.color, 40, 260);
const camera = new THREE.PerspectiveCamera(68, 1, 0.05, 700);

const { sun } = addLookLights(scene);
sun.position.set(14, 22, 10);
const shadow = followShadow(sun, { size: 26, mapSize: 2048, distance: 40 });

const van = buildVan(scene);

const look =
    params.get("look") === "off"
        ? null
        : createLook(renderer, scene, camera, {
              ink: { width: 0.8, strength: 0.7, fadeNear: 30, fadeFar: 90 },
              tintedInk: 0.55,
          });
function resize() {
    const w = innerWidth,
        h = innerHeight;
    if (look) look.resize(w, h);
    else {
        renderer.setPixelRatio(Math.min(2, devicePixelRatio));
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }
}
addEventListener("resize", resize);
resize();

// ------------------------------------------------------------- people
const clips = await lobbyMotionSource({
    basic: locomotionUrl,
    packs: [coreUrl, airUrl],
})();
const emotes = await fetch(emotesUrl).then((r) => r.json());
Object.assign(clips, emotes);

const s = van.spots;
const people: Person[] = [
    createPerson(
        scene,
        {
            name: "Ines",
            lean: 0.32,
            shirt: PAINT.yellow,
            seed: 3,
            hair: "bob",
            outfit: "stagehand",
            at: s.seatLeft,
            heading: 0,
            pose: "SITTING",
            seat: s.seatLeft.y,
            hat: "beanie",
            hands: "table",
            keys: new THREE.Vector3(-0.6, 1.36, 0),
            chatty: 1,
            group: "inside",
        },
        clips,
    ),
    createPerson(
        scene,
        {
            name: "Theo",
            lean: 0.3,
            shirt: 0xffffff,
            seed: 8,
            hair: "short",
            outfit: "stagehand",
            at: s.seatRight,
            heading: 0,
            pose: "SITTING",
            seat: s.seatRight.y,
            hat: "headphones",
            hands: "mug",
            mug: van.props.mugA,
            chatty: 0.9,
            group: "inside",
        },
        clips,
    ),
    createPerson(
        scene,
        {
            name: "Sam",
            lean: 0.4,
            shirt: PAINT.teal,
            seed: 5,
            hair: "sakurada",
            outfit: "stagehand",
            at: s.stool,
            heading: Math.PI / 2,
            pose: "SITTING",
            seat: s.stool.y,
            hat: null,
            hands: "typing",
            keys: s.keys,
            screen: s.screen,
            chatty: 0.3,
            group: "inside",
        },
        clips,
    ),
    createPerson(
        scene,
        {
            name: "Ari",
            shirt: PAINT.orange,
            seed: 12,
            hair: "short",
            outfit: "stagehand",
            at: s.chairA,
            heading: s.chairAHeading.x,
            lean: 0.12,
            pose: "SITTING",
            seat: s.chairA.y,
            hat: "cap",
            hands: null,
            chatty: 1,
            group: "camp",
        },
        clips,
    ),
    createPerson(
        scene,
        {
            name: "Noor",
            shirt: 0xff9fb0,
            seed: 21,
            hair: "bob",
            outfit: "stagehand",
            at: s.door,
            heading: Math.PI / 2 + 0.3,
            pose: null,
            hat: null,
            hands: "mug",
            mug: van.props.mugB,
            chatty: 0.8,
            group: "camp",
        },
        clips,
    ),
];
const talk = conversations(people);

// ------------------------------------------------------------- camera
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const VIEWS = {
    inside: {
        position: new THREE.Vector3(-0.28, 1.38, 1.2),
        target: new THREE.Vector3(-0.3, 1.5, -0.9),
        fov: 66,
    },
    outside: {
        position: new THREE.Vector3(8.2, 2.4, 6.4),
        target: new THREE.Vector3(1.4, 1.1, 0.2),
        fov: 50,
    },
    door: {
        position: new THREE.Vector3(3.2, 1.6, 0.35),
        target: new THREE.Vector3(0, 1.3, 0.2),
        fov: 62,
    },
} as const;
function go(name: keyof typeof VIEWS) {
    const v = VIEWS[name];
    camera.position.copy(v.position);
    controls.target.copy(v.target);
    camera.fov = v.fov;
    camera.updateProjectionMatrix();
    controls.update();
    for (const b of buttons) b.dataset.on = String(b.dataset.view === name);
}

const bar = document.createElement("div");
bar.style.cssText =
    "position:fixed;left:16px;top:16px;display:flex;gap:8px;font:600 13px system-ui,sans-serif;z-index:2";
const buttons: HTMLButtonElement[] = [];
(["inside", "door", "outside"] as const).forEach((name, i) => {
    const b = document.createElement("button");
    b.textContent = `${i + 1} ${name[0].toUpperCase()}${name.slice(1)}`;
    b.dataset.view = name;
    b.style.cssText =
        "border:0;border-radius:10px;padding:8px 12px;color:#f2f3f5;background:rgba(16,18,22,.72);cursor:pointer";
    b.onclick = () => go(name);
    buttons.push(b);
    bar.append(b);
});
const hint = document.createElement("span");
hint.textContent = "Drag to orbit, scroll to zoom";
hint.style.cssText =
    "color:#f2f3f5;opacity:.8;align-self:center;text-shadow:0 1px 2px #0008";
bar.append(hint);
document.body.append(bar);
const style = document.createElement("style");
style.textContent =
    'button[data-on="true"]{background:rgba(242,243,245,.92)!important;color:#101216!important}';
document.head.append(style);
addEventListener("keydown", (e) => {
    if (e.key === "1") go("inside");
    if (e.key === "2") go("door");
    if (e.key === "3") go("outside");
});
go((params.get("view") as keyof typeof VIEWS) || "inside");

// --------------------------------------------------------------- loop
const timer = new THREE.Timer();
let t = 0;
const focus = new THREE.Vector3();
(window as any).van = { scene, camera, people, van, go, controls };
renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(0.05, timer.getDelta());
    t += dt;
    van.update(t);
    talk.update(t);
    const world = { people, camera, speaker: talk.speaker };
    for (const p of people) p.update(t, dt, world);
    controls.update();
    focus.copy(controls.target);
    shadow.update(focus);
    if (look) look.render();
    else renderer.render(scene, camera);
});
