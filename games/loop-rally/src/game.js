// tokens-ok-file: paint for a 3D scene (sun, haze and HUD map colours).
// Loop Rally as a lifecycle game (docs/games/contract.md). The host
// prepares it, enters it with how the visitor arrived, and owns the clock;
// input is the actions declared in game.json. Everything in the world is
// made from seeds: the track (track.js), the city around it (city.js) and
// the cars (car.js). The look is the look kit's toon look on three.js's
// WebGPURenderer (WebGL2 with ?renderer=webgl, or where WebGPU is missing).
import * as THREE from "three/webgpu";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import {
    addLookLights,
    createLook,
    splitShadow,
} from "@oncyber/kit-look/webgpu";
import manifest from "../game.json";
import { buildCar, designCar } from "./car.js";
import { buildCity, loadKit } from "./city.js";
import { DRIVE, carQuaternion, placeOnTrack } from "./drive.js";
import { createFx } from "./fx.js";
import {
    COUNTDOWN,
    LAPS,
    cpuInput,
    createRace,
    disposeRace,
    gridSlot,
    lapOf,
    pickCpuNames,
    standings,
    stepRace,
} from "./race.js";
import { createSound } from "./sound.js";
import * as tumble from "tumble.js";
import tumbleWasm from "tumble.js/tumble.wasm?url";
import { respawn as sendBack } from "./physics.js";
import { PAINT, skyNode } from "./materials.js";
import { FLAG_LOOP, generateTrack, makeFrame } from "./track.js";
import { buildRoad, buildStartGate, buildSupports } from "./trackMesh.js";

/**
 * What the host and the game hand each other outside the lifecycle: the
 * host sets `link`, `pose` and `config` before the game is made; the game
 * sets the rest.
 */
export const bridge = { link: null, pose: null, config: {} };

const CPU_COUNT = 5;
const DEFAULT_TRACK = 7;
const HAZE = { color: PAINT.haze, near: 160, far: 1300 };
const $ = (selector) => document.querySelector(selector);
const round2 = (value) => Math.round(value * 100) / 100;
const ordinal = (n) =>
    `${n}${
        n % 10 === 1 && n % 100 !== 11
            ? "st"
            : n % 10 === 2 && n % 100 !== 12
            ? "nd"
            : n % 10 === 3 && n % 100 !== 13
            ? "rd"
            : "th"
    }`;
const clock = (seconds) => {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
const FAMILY_LABEL = {
    blade: "Blade",
    interceptor: "Interceptor",
    hover: "Hover",
    runner: "Runner",
    pod: "Pod",
};

/** The first car seed of a body family, so a first visit starts in a racer. */
function firstSeedOf(family) {
    for (let seed = 1; seed < 200; seed++)
        if (designCar(seed).family === family) return seed;
    return 1;
}

export default function createGame(context) {
    const { graphics, services, signal } = context;
    const config = bridge.config;
    const link = bridge.link;
    const params = new URLSearchParams(location.search);

    const renderer = new THREE.WebGPURenderer({
        canvas: graphics.canvas,
        antialias: false, // the look's scene pass is multisampled
        forceWebGL: params.get("renderer") === "webgl",
    });
    const scene = new THREE.Scene();
    scene.backgroundNode = skyNode();
    scene.fog = new THREE.Fog(HAZE.color, HAZE.near, HAZE.far);
    const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4000);
    const lookOff = params.get("look") === "off";
    const look = lookOff
        ? null
        : createLook(renderer, scene, camera, {
              msaa: Number(params.get("msaa") ?? 4),
              ink:
                  params.get("ink") === "off"
                      ? false
                      : { fadeNear: 70, fadeFar: 320, width: 0.8 },
              // Night: the neon blooms, the dark panels don't.
              bloom:
                  params.get("bloom") === "off"
                      ? false
                      : { strength: 0.55, threshold: 0.62, radius: 0.35 },
          });
    if (!look) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    // Night levels: a violet sky fill and a cool moon for the shadows.
    const { sun } = addLookLights(scene, {
        // sky + sun sum to a little under 1: lit faces show their colour
        // a touch dimmed; the shadow side keeps a violet third of it.
        sky: [0.32, 0.28, 0.55],
        ground: [0.18, 0.12, 0.3],
        sun: [0.6, 0.66, 0.45],
        intensity: Math.PI * 0.85,
    });
    // The moon from the side, so the track throws a long shadow on the city.
    const SUN_DIR = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();
    sun.position.copy(SUN_DIR).multiplyScalar(100);
    // Shadows in two reaches: a sharp map round the camera and the car,
    // wider ones out over the track and the city.
    const shadow = splitShadow(sun, camera, {
        cascades: 3,
        far: 700,
        mapSize: 2048,
        margin: 220,
        CSMShadowNode,
    });
    const size = { w: 0, h: 0 };
    const simSteps = Math.max(1, Math.min(16, Number(params.get("sim")) || 1));
    const freezeAt = Number(params.get("freeze")) || 0;
    const aerial = params.get("cam") === "top";
    const beside = params.get("cam") === "side";

    const state = {
        screen: "boot",
        came: "direct",
        trackSeed: Number(params.get("track")) || DEFAULT_TRACK,
        carSeed: Number(params.get("car")) || firstSeedOf("blade"),
        inputPaused: false,
        clock: 0,
        noticeUntil: 0,
        orbit: 0,
        orbitDrag: 0,
        races: 0,
        autopilot: false,
        resultsAt: 0,
        reported: false,
        camMode: 0,
        lastBeep: 99,
    };
    let world = null; // { track, group, city, road }
    let kit = null; // the city's kit, once loaded
    let race = null;
    let fx = null;
    let sound = null;
    let booted = false;
    let trip = null;
    const cars = new Map(); // racer id -> { model, flame }
    let garageCar = null;
    const leaving = { active: false };

    // ------------------------------------------------------------ the world

    function buildWorld(seed) {
        if (world) {
            scene.remove(world.group);
            // The city frees its own (the kit's parts are shared).
            world.city.dispose();
            world.group.remove(world.city.group);
            world.group.traverse((o) => {
                if (o.isMesh) {
                    o.geometry.dispose();
                    o.material.dispose?.();
                }
            });
        }
        const track = generateTrack({ seed });
        const group = new THREE.Group();
        group.name = "world";
        const road = buildRoad(track, { kit });
        const gate = buildStartGate(track);
        group.add(
            road.road,
            road.shell,
            buildSupports(track, { kit }),
            gate.group
        );
        const city = buildCity(track, { kit });
        group.add(city.group);
        scene.add(group);
        world = { track, group, city, road, gate };
        drawMap();
        $("#garage-track").textContent = `Track ${seed} · ${Math.round(
            track.length
        )} m · ${track.loops.length} loop${
            track.loops.length === 1 ? "" : "s"
        }`;
        return world;
    }

    function carModel(design) {
        const model = buildCar(design);
        scene.add(model.group);
        const flame = fx.flame();
        flame.position.set(0, 0.45, -design.length / 2 - 0.05);
        model.group.add(flame);
        return { model, flame };
    }

    function clearCars() {
        for (const { model } of cars.values()) {
            scene.remove(model.group);
            model.dispose();
        }
        cars.clear();
    }

    function setGarageCar() {
        if (garageCar) {
            scene.remove(garageCar.model.group);
            garageCar.model.dispose();
        }
        const design = designCar(state.carSeed);
        garageCar = carModel(design);
        const slot = gridSlot(world.track, 0);
        const st = {
            s: slot.s,
            x: 0,
            yaw: 0,
            slip: 0,
            pos: new THREE.Vector3(),
            forward: new THREE.Vector3(),
            up: new THREE.Vector3(),
        };
        placeOnTrack(world.track, st);
        garageCar.model.group.position.copy(st.pos);
        garageCar.model.group.quaternion.copy(carQuaternion(st));
        garageCar.state = st;
        $("#garage-car").textContent = `${FAMILY_LABEL[design.family]} No. ${
            design.number
        }`;
    }

    // ----------------------------------------------------------- the minimap

    const map = { scale: 1, ox: 0, oz: 0, dots: [] };
    function drawMap() {
        const svg = $("#map");
        const d = world.track.data;
        let minX = Infinity,
            maxX = -Infinity,
            minZ = Infinity,
            maxZ = -Infinity;
        for (let i = 0; i < world.track.count; i++) {
            minX = Math.min(minX, d.p[i * 3]);
            maxX = Math.max(maxX, d.p[i * 3]);
            minZ = Math.min(minZ, d.p[i * 3 + 2]);
            maxZ = Math.max(maxZ, d.p[i * 3 + 2]);
        }
        map.scale = Math.min(148 / (maxX - minX), 108 / (maxZ - minZ));
        map.ox = 80 - ((minX + maxX) / 2) * map.scale;
        map.oz = 60 - ((minZ + maxZ) / 2) * map.scale;
        let path = "";
        for (let i = 0; i < world.track.count; i += 8)
            path += `${i ? "L" : "M"}${(
                d.p[i * 3] * map.scale +
                map.ox
            ).toFixed(1)} ${(d.p[i * 3 + 2] * map.scale + map.oz).toFixed(1)}`;
        path += "Z";
        const ns = "http://www.w3.org/2000/svg";
        const under = document.createElementNS(ns, "path");
        under.setAttribute("d", path);
        under.setAttribute("fill", "none");
        under.setAttribute("stroke", "rgba(29,26,46,0.55)");
        under.setAttribute("stroke-width", "7");
        under.setAttribute("stroke-linejoin", "round");
        const line = under.cloneNode();
        line.setAttribute("stroke", "#ff6a14");
        line.setAttribute("stroke-width", "4");
        svg.replaceChildren(under, line);
        map.dots = [];
    }
    function drawMapDots() {
        if (!race) return;
        const svg = $("#map");
        const ns = "http://www.w3.org/2000/svg";
        while (map.dots.length < race.cars.length) {
            const c = document.createElementNS(ns, "circle");
            c.setAttribute("r", "3.2");
            c.setAttribute("stroke", "#1d1a2e");
            c.setAttribute("stroke-width", "1");
            svg.append(c);
            map.dots.push(c);
        }
        race.cars.forEach((car, i) => {
            const dot = map.dots[i];
            const p = car.state.pos;
            dot.setAttribute("cx", (p.x * map.scale + map.ox).toFixed(1));
            dot.setAttribute("cy", (p.z * map.scale + map.oz).toFixed(1));
            const mine = car.kind === "player";
            dot.setAttribute(
                "fill",
                mine
                    ? "#ffffff"
                    : `#${new THREE.Color(car.design.body).getHexString()}`
            );
            dot.setAttribute("r", mine ? "4.4" : "3");
            if (mine) svg.append(dot);
        });
    }

    // -------------------------------------------------------------- the race

    const results = (operation, value = null) =>
        services.call("results", operation, value, signal).catch((error) => {
            console.warn("[loop-rally] result", error?.message ?? error);
            return null;
        });

    function startRace(auto = false) {
        if (!booted || leaving.active) return;
        if (state.screen === "match") abandonRace();
        clearCars();
        if (garageCar) garageCar.model.group.visible = false;
        const names = pickCpuNames(
            `${state.trackSeed}:${state.races}`,
            CPU_COUNT
        );
        const racers = [
            {
                id: "self",
                name: services.identity.name || "You",
                kind: "player",
                design: designCar(state.carSeed),
            },
            ...names.map((name, i) => ({
                id: `cpu-${i}`,
                name,
                kind: "cpu",
                skill: 0.9 + i * 0.022,
                design: designCar(`${state.trackSeed}:${state.races}:${i}`),
            })),
        ];
        // The player starts mid-pack.
        const player = racers.shift();
        racers.splice(Math.min(racers.length, 3), 0, player);
        for (const r of racers) {
            r.width = r.design.width;
            r.length = r.design.length;
        }
        const laps = config.round ? 1 : LAPS;
        disposeRace(race);
        race = createRace(world.track, racers, {
            laps,
            seed: `${state.trackSeed}:${state.races}`,
            tumble,
        });
        race.leaderGap = (car) => {
            const me = race.cars.find((c) => c.kind === "player");
            return me ? car.state.distance - me.state.distance : 0;
        };
        for (const car of race.cars) cars.set(car.id, carModel(car.design));
        state.races += 1;
        state.autopilot = auto;
        state.reported = false;
        state.resultsAt = 0;
        state.lastBeep = 99;
        state.camMode = 0;
        camRig.reset = true;
        world.gate.setLamps(0);
        void results("begin", {
            match: `race-${state.trackSeed}-${state.races}-${Date.now()}`,
        });
        document.body.classList.toggle("first-race", state.races <= 1);
        setScreen("match");
        sound.start();
    }

    function abandonRace() {
        if (race && !state.reported) void results("abandon");
        disposeRace(race);
        race = null;
        clearCars();
    }

    function playerCar() {
        return race?.cars.find((c) => c.kind === "player") ?? null;
    }

    function finishReport() {
        const order = standings(race);
        const me = playerCar();
        const teams = order.map((car, i) => ({
            score: order.length - i,
            players: [
                {
                    id: car.id,
                    name: car.name,
                    kind: car.kind === "player" ? "self" : "cpu",
                },
            ],
        }));
        return {
            format: manifest.party.solo,
            teams,
            winner: 0,
            place: me?.place ?? null,
        };
    }

    function showResults() {
        const order = standings(race);
        const me = playerCar();
        $("#results-title").textContent =
            me.place === 1 ? "You won!" : `You finished ${ordinal(me.place)}`;
        const rows = order.map((car, i) => {
            const line = document.createElement("div");
            line.className = "oui-score";
            if (car.kind === "player")
                line.setAttribute("aria-current", "true");
            const time = car.finished ? clock(car.finishTime) : "racing";
            for (const [part, text] of [
                ["rank", i + 1],
                ["name", car.name],
                [
                    "value",
                    car.best != null
                        ? `${time} · best ${clock(car.best)}`
                        : time,
                ],
            ]) {
                const span = document.createElement("span");
                span.className = `oui-score__${part}`;
                span.textContent = String(text);
                line.append(span);
            }
            return line;
        });
        $("#results-board").replaceChildren(...rows);
        setScreen("results");
    }

    // ----------------------------------------------------------- the screens

    function setScreen(next) {
        state.screen = next;
        document.body.dataset.screen = next;
        for (const id of ["boot", "title", "results"])
            $(`#${id}`).classList.toggle("show", id === next);
        $("#hud").classList.toggle(
            "show",
            next === "arrival" || next === "match"
        );
        if (next === "arrival") {
            if (!garageCar) setGarageCar();
            garageCar.model.group.visible = true;
        }
        if (next !== "match") $("#countdown").classList.remove("show");
    }

    function goGarage() {
        if (state.screen === "match") abandonRace();
        else if (state.screen === "results") {
            disposeRace(race);
            race = null;
            clearCars();
        }
        setScreen("arrival");
    }

    function notice(text, seconds = 2.2) {
        const element = $("#notice");
        element.textContent = text;
        element.classList.add("show");
        state.noticeUntil = state.clock + seconds;
    }

    function showCount(text) {
        const el = $("#countdown");
        el.textContent = text;
        el.classList.remove("pop");
        void el.offsetWidth;
        el.classList.add("show", "pop");
    }

    let hudText = "";
    function drawHud() {
        if (state.noticeUntil && state.clock > state.noticeUntil) {
            state.noticeUntil = 0;
            $("#notice").classList.remove("show");
        }
        if (state.screen !== "match" || !race) return;
        const me = playerCar();
        const st = me.state;
        const kmh = Math.round(Math.abs(st.speed) * 3.6);
        const lapTime =
            race.phase === "countdown" ? 0 : race.clock - me.lapStart;
        const text = `${me.place}|${lapOf(race, me)}|${kmh}|${lapTime.toFixed(
            1
        )}`;
        if (text !== hudText) {
            hudText = text;
            $("#place").textContent = ordinal(me.place);
            $("#place-of").textContent = `/ ${race.cars.length}`;
            $("#lap").textContent = `${lapOf(race, me)}/${race.laps}`;
            $("#time").textContent = clock(
                me.finished ? me.lapTimes.at(-1) ?? 0 : lapTime
            );
            $("#speed").textContent = String(kmh);
        }
        const charge = st.boost > 0 ? 1 : Math.min(1, st.driftCharge / 1.6);
        const bar = $("#charge");
        bar.style.width = `${Math.round(charge * 100)}%`;
        bar.classList.toggle("hot", st.boost > 0 || st.driftCharge > 1.6);
        drawMapDots();
    }

    // -------------------------------------------------------------- the camera

    const camRig = {
        fwd: new THREE.Vector3(0, 0, 1),
        up: new THREE.Vector3(0, 1, 0),
        pos: new THREE.Vector3(),
        fov: 62,
        reset: true,
    };
    const tmpV = new THREE.Vector3();
    const tmpW = new THREE.Vector3();
    const flatFwd = new THREE.Vector3();

    function chaseCamera(car, dt) {
        const st = car.state;
        const k = 1 - Math.exp(-dt * 7);
        const ku = 1 - Math.exp(-dt * (st.air ? 1.5 : 5));
        // Follow the heading without the drift's slip, so drifts read.
        tmpV.copy(st.forward);
        if (st.slip) tmpV.applyAxisAngle(st.up, st.slip * 0.75);
        if (camRig.reset) {
            camRig.fwd.copy(tmpV);
            camRig.up.copy(st.up);
            camRig.reset = false;
        }
        camRig.fwd.lerp(tmpV, k).normalize();
        camRig.up.lerp(st.up, ku).normalize();
        const far = state.camMode === 1;
        const back = far ? 12 : 7.4;
        const high = far ? 4.2 : 2.5;
        camera.position
            .copy(st.pos)
            .addScaledVector(camRig.fwd, -back)
            .addScaledVector(camRig.up, high);
        tmpW.copy(st.pos)
            .addScaledVector(camRig.fwd, 6)
            .addScaledVector(camRig.up, 1.1);
        camera.up.copy(camRig.up);
        camera.lookAt(tmpW);
        if (beside) {
            // ?cam=side: off the road's edge, low, to see the road's side.
            camera.position
                .copy(st.pos)
                .addScaledVector(tmpV.crossVectors(camRig.fwd, camRig.up), 22)
                .addScaledVector(camRig.fwd, 14)
                .add(tmpW.set(0, -4, 0));
            camera.up.set(0, 1, 0);
            camera.lookAt(st.pos);
        } else if (aerial) {
            // ?cam=top: high over the car, for looking at the city.
            camera.position
                .copy(st.pos)
                .addScaledVector(camRig.fwd, -140)
                .add(tmpW.set(0, 150, 0));
            camera.up.set(0, 1, 0);
            camera.lookAt(st.pos);
        }
        const speedFov =
            60 +
            Math.min(1, Math.abs(st.speed) / DRIVE.boostSpeed) * 16 +
            (st.boost > 0 ? 5 : 0);
        camRig.fov += (speedFov - camRig.fov) * (1 - Math.exp(-dt * 3));
        camera.fov = camRig.fov;
        camera.updateProjectionMatrix();
    }

    /** Orbit a point on the track: the garage, the countdown, the results. */
    function orbitCamera(target, up, forward, angle, distance, height) {
        flatFwd.copy(forward).normalize();
        const right = tmpV.crossVectors(flatFwd, up).normalize();
        camera.position
            .copy(target)
            .addScaledVector(flatFwd, Math.cos(angle) * distance)
            .addScaledVector(right, Math.sin(angle) * distance)
            .addScaledVector(up, height);
        camera.up.copy(up);
        camera.lookAt(tmpW.copy(target).addScaledVector(up, 0.8));
        camera.fov = 50;
        camera.updateProjectionMatrix();
    }

    // -------------------------------------------------------------- the frame

    function resize() {
        const w = Math.max(1, Math.round(graphics.width));
        const h = Math.max(1, Math.round(graphics.height));
        if (w === size.w && h === size.h) return false;
        size.w = w;
        size.h = h;
        const phone = matchMedia?.("(pointer: coarse)").matches ?? false;
        // A check's small visits (pixel ratio under 1) draw plainly.
        if (look && graphics.pixelRatio >= 1) look.resize(w, h, phone);
        else {
            renderer.setPixelRatio(graphics.pixelRatio);
            renderer.setSize(w, h, false);
        }
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        return true;
    }

    function render() {
        if (look && graphics.pixelRatio >= 1) look.render();
        else renderer.render(scene, camera);
    }

    function placeSun(focus) {
        shadow.update(focus);
    }

    const roll = new THREE.Quaternion();
    const rollAxis = new THREE.Vector3(0, 0, 1);
    function drawCars(dt) {
        if (!race) return;
        for (const car of race.cars) {
            const view = cars.get(car.id);
            if (!view) continue;
            const st = car.state;
            const g = view.model.group;
            g.position.copy(st.pos);
            g.quaternion.copy(st.quaternion);
            // Lean out of turns and drifts, a toy's wobble.
            roll.setFromAxisAngle(
                rollAxis,
                -st.steerShown * 0.05 - st.slip * 0.12
            );
            g.quaternion.multiply(roll);
            g.visible =
                st.respawn <= 0 || Math.floor(st.respawn * 10) % 2 === 0;
            for (const w of view.model.wheels) {
                w.spin.rotation.x = st.wheelTurn * (0.36 / w.radius);
                if (w.front) w.pivot.rotation.y = -st.steerShown * 0.45;
            }
            view.flame.visible = st.boost > 0;
            if (st.boost > 0) {
                const f = 0.8 + Math.random() * 0.5;
                view.flame.scale.set(f, f, 0.45 + Math.random() * 0.35);
            }
            view.model.setBrake(
                car.kind === "player" && (lastInput.brake > 0 || st.speed < 0)
            );
            // Effects from this step's events.
            for (const e of st.events) {
                if (e.type === "land" && e.strength > 0.2) {
                    for (let k = 0; k < 6; k++)
                        fx.puff(st.pos, { size: 0.8 + e.strength, life: 0.7 });
                    if (car.kind === "player") sound.land(e.strength);
                } else if (e.type === "wall") {
                    fx.spark(
                        tmpV
                            .copy(st.pos)
                            .addScaledVector(
                                placeFrame(st).right,
                                e.side * car.state.width * 0.5
                            ),
                        placeFrame(st).right.multiplyScalar(-e.side)
                    );
                    if (car.kind === "player") sound.wall(e.strength);
                } else if (e.type === "boost" || e.type === "drift-boost") {
                    if (car.kind === "player") {
                        sound.boost();
                        if (e.type === "drift-boost")
                            notice(e.level > 1 ? "Super boost!" : "Boost!", 1);
                    }
                } else if (e.type === "respawn" && car.kind === "player")
                    notice("Back on the track", 1.5);
            }
            if (st.drifting && !st.air && Math.random() < dt * 30) {
                const back = tmpV
                    .copy(st.pos)
                    .addScaledVector(st.forward, -car.length * 0.4);
                fx.puff(back, {
                    size: 0.7,
                    life: 0.9,
                    vel: tmpW
                        .copy(st.up)
                        .multiplyScalar(1.5)
                        .addScaledVector(st.forward, -3),
                });
            }
        }
    }
    const placeFrameOut = makeFrame();
    function placeFrame(st) {
        return world.track.frame(st.s, placeFrameOut);
    }

    // ------------------------------------------------------------- input

    let lastInput = { throttle: 0, brake: 0, steer: 0, drift: false };
    function readInput() {
        const { input } = context;
        if (state.inputPaused)
            return { throttle: 0, brake: 0, steer: 0, drift: false };
        return {
            throttle: Math.max(input.gas ?? 0, input.up ?? 0),
            brake: Math.max(input.brake ?? 0, input.down ?? 0),
            steer: (input.right ?? 0) - (input.left ?? 0),
            drift: (input.drift ?? 0) > 0,
        };
    }

    // ------------------------------------------------------------- update

    function update(seconds) {
        const dt = Math.min(seconds, 1 / 20);
        state.clock += seconds;
        resize();
        if (leaving.active) return render();
        const { pressed, deltas } = context;
        const screen = state.screen;
        if (screen === "title") {
            if (pressed.confirm) goGarage();
        } else if (screen === "arrival") {
            if (!state.inputPaused) {
                if (pressed.confirm) startRace();
                if (pressed.right) cycleCar(1);
                if (pressed.left) cycleCar(-1);
                if (pressed.newTrack) newTrack();
                if (deltas.lookX) state.orbitDrag += deltas.lookX * 2.5;
            }
        } else if (screen === "results") {
            if (pressed.confirm) startRace(state.autopilot);
            else if (pressed.back) goGarage();
        } else if (screen === "match") {
            if (pressed.camera) state.camMode = (state.camMode + 1) % 2;
            if (pressed.reset && race) {
                const me = playerCar();
                if (me) {
                    me.state.lastGround = me.state.s + 25;
                    sendBack(race.physics, me.state);
                }
            }
        }

        if (race) {
            lastInput = readInput();
            const before = race.phase;
            // ?sim=N (development) runs N steps a frame, to watch a whole
            // race on a slow machine.
            // ?freeze=<metres> (development) stops the race when your car
            // first passes that distance, to look at one spot.
            const me0 = playerCar();
            const frozen =
                freezeAt > 0 && me0 && me0.state.distance >= freezeAt;
            for (let k = 0; k < (frozen ? 0 : simSteps); k++)
                stepRace(race, dt, (car) => {
                    if (car.kind !== "player") return null;
                    if (state.autopilot || car.finished)
                        return cpuInput(race, car, dt);
                    return lastInput;
                });
            for (const e of race.events) {
                if (e.type === "go") {
                    showCount("GO!");
                    world.gate.setLamps(0, true);
                    sound.go();
                } else if (e.type === "lap" && e.id === "self") {
                    notice(e.lap === race.laps ? "Final lap!" : `Lap ${e.lap}`);
                    sound.lap();
                } else if (e.type === "finish" && e.id === "self") {
                    const me = playerCar();
                    standings(race);
                    notice(
                        me.place === 1
                            ? "You won!"
                            : `${ordinal(me.place)} place`,
                        3
                    );
                    sound.finish(me.place === 1);
                    fx.confetti(me.state.pos, me.state.up);
                    if (!state.reported) {
                        state.reported = true;
                        void results("report", finishReport());
                    }
                    state.resultsAt = state.clock + 2.6;
                }
            }
            if (before === "countdown" && race.phase === "countdown") {
                const left = Math.ceil(-race.clock);
                if (left !== state.lastBeep && left <= COUNTDOWN && left > 0) {
                    state.lastBeep = left;
                    world.gate.setLamps(COUNTDOWN - left + 1);
                    showCount(String(left));
                    sound.beep();
                }
            }
            if (
                state.resultsAt &&
                state.clock > state.resultsAt &&
                state.screen === "match"
            ) {
                state.resultsAt = 0;
                showResults();
            }
            const me = playerCar();
            if (me) {
                const st = me.state;
                sound.engine({
                    speed: st.speed,
                    throttle:
                        race.phase === "countdown"
                            ? lastInput.throttle * 0.6
                            : lastInput.throttle,
                    drifting: st.drifting,
                    boosting: st.boost > 0,
                    air: st.air,
                });
            }
        } else sound?.engine({ on: false });

        // The camera.
        const me = playerCar();
        if (screen === "match" && me && race.phase === "countdown") {
            const t = Math.min(1, (race.clock + COUNTDOWN) / COUNTDOWN);
            const e = t * t * (3 - 2 * t);
            orbitCamera(
                me.state.pos,
                me.state.up,
                me.state.forward,
                Math.PI * (1 - e) * 0.85 + Math.PI,
                7.4 + (1 - e) * 4,
                2.5 + (1 - e) * 1.5
            );
            camRig.fov = 60;
            camRig.reset = true;
        } else if (screen === "match" && me) chaseCamera(me, dt);
        else if (screen === "results" && me) {
            state.orbit += dt * 0.25;
            orbitCamera(
                me.state.pos,
                me.state.up,
                me.state.forward,
                state.orbit,
                11,
                3.5
            );
        } else if (garageCar) {
            state.orbit += dt * 0.18;
            state.orbitDrag *= 1 - Math.min(1, dt * 4);
            state.orbit += state.orbitDrag * dt;
            const st = garageCar.state;
            orbitCamera(st.pos, st.up, st.forward, state.orbit + 0.6, 8.5, 2.4);
            if (garageCar.model.wheels)
                for (const w of garageCar.model.wheels)
                    w.pivot.rotation.y =
                        Math.sin(state.clock * 0.6) * 0.3 * (w.front ? 1 : 0);
        }

        drawCars(dt);
        fx?.update(dt);
        world.city.update(dt, camera.position);
        world.road.material.userData.uniforms.time.value = state.clock;
        placeSun(
            me && screen !== "arrival"
                ? me.state.pos
                : garageCar?.state.pos ?? camera.position
        );
        drawHud();
        render();
    }

    function cycleCar(step) {
        state.carSeed = Math.max(1, state.carSeed + step);
        setGarageCar();
    }
    function newCar() {
        state.carSeed = 1 + Math.floor(Math.random() * 9999);
        setGarageCar();
    }
    function newTrack() {
        state.trackSeed = 1 + Math.floor(Math.random() * 9999);
        if (garageCar) {
            scene.remove(garageCar.model.group);
            garageCar.model.dispose();
            garageCar = null;
        }
        buildWorld(state.trackSeed);
        setGarageCar();
        notice(`Track ${state.trackSeed}`);
    }

    // -------------------------------------------------------------- lifecycle

    async function prepare() {
        const progress = (value, label) => {
            context.loading.progress(value, label);
            $("#boot-text").textContent = label;
        };
        progress(0.1, "Laying the track…");
        fx = createFx(scene);
        // The physics engine (tumble, about 1.4 MB with its wasm), the
        // renderer, and the city's kit (about 5 MB), side by side.
        [, , kit] = await Promise.all([
            tumble.init({ wasm: tumbleWasm }),
            renderer.init(),
            loadKit(),
        ]);
        sound = createSound(context.audio);
        await new Promise((r) => setTimeout(r, 0));
        buildWorld(state.trackSeed);
        progress(0.6, "Building the city…");
        setGarageCar();
        setScreen("boot");
        resize();
        const st = garageCar.state;
        orbitCamera(st.pos, st.up, st.forward, 0.6, 8.5, 2.4);
        placeSun(st.pos);
        await renderer.compileAsync(scene, camera);
        progress(1, "Ready");
        booted = true;
        render();
    }

    function enter(continuity) {
        trip = continuity.trip ?? null;
        state.came = continuity.arrival?.from === "lobby" ? "lobby" : "direct";
        $("#title-lobby").hidden = !config.embedded;
        $("#title-go").addEventListener("click", () => goGarage());
        $("#start").addEventListener(
            "click",
            () => state.screen === "arrival" && startRace()
        );
        $("#car-prev").addEventListener("click", () => cycleCar(-1));
        $("#car-next").addEventListener("click", () => cycleCar(1));
        $("#car-new").addEventListener("click", newCar);
        $("#track-new").addEventListener("click", newTrack);
        $("#leave-round").addEventListener(
            "click",
            () => state.screen === "match" && goGarage()
        );
        $("#results-again").addEventListener("click", () => startRace());
        $("#results-garage").addEventListener("click", goGarage);
        const lobby = () =>
            services.call("travel", "lobby", null, signal).catch(() => {});
        for (const id of ["lobby", "title-lobby", "results-lobby"])
            $(`#${id}`).addEventListener("click", lobby);

        if (config.autoplay) startRace(true);
        else if (state.came === "lobby") goGarage();
        else setScreen("title");
        resize();
        update(0);
    }

    /** A member arrived in the party's room or left it. */
    function party(next) {
        trip = next;
    }

    // The party stage of the check asks what is offered and what is played.
    const options = () => {
        const count = trip ? Math.max(1, Math.min(8, trip.size)) : 1;
        return manifest.party.formats.filter((f) => f.sizes.includes(count));
    };
    link?.report(() => ({
        options: options().map((format) => ({
            id: format.id,
            solo: format.id === manifest.party.solo,
        })),
        phase:
            state.screen === "match"
                ? "match"
                : state.screen === "results"
                ? "results"
                : "menu",
        match: null,
    }));
    link?.on("choose", (option) => {
        if (options().some((format) => format.id === option)) startRace(true);
    });

    /** What is on screen in the garage, for the page (docs/games/departure.md). */
    function departureShot() {
        const target = new THREE.Vector3();
        camera.getWorldDirection(target).multiplyScalar(5).add(camera.position);
        const p = (v) => ({ x: v.x, y: v.y, z: v.z });
        const at = garageCar?.state.pos ?? new THREE.Vector3();
        return {
            camera: {
                position: p(camera.position),
                target: p(target),
                fov: camera.fov,
            },
            avatar: {
                feet: { x: at.x, y: at.y, z: at.z },
                yaw: 0,
                height: 1.2,
            },
        };
    }
    /** Leaving: back to the garage, the interface hidden. */
    function stageDeparture() {
        if (!leaving.active) {
            goGarage();
            document.body.classList.add("leaving");
            update(0);
            leaving.active = true;
        }
        render();
        return Promise.resolve(departureShot());
    }

    bridge.stageDeparture = stageDeparture;
    bridge.redraw = () => {
        if (!booted) return;
        resize();
        render();
    };
    bridge.versus = () => false;
    bridge.soloMatch = () => state.screen === "match";
    bridge.away = () => {};

    function suspend() {
        return { screen: state.screen };
    }
    function restore() {
        // Nothing moved while suspended: the race is in memory.
    }
    function inputPaused(paused) {
        state.inputPaused = paused;
    }

    function inspect() {
        const me = playerCar();
        const st = me?.state ?? garageCar?.state;
        const pos = st?.pos ?? new THREE.Vector3();
        return {
            booted,
            screen: state.screen,
            position: [round2(pos.x), round2(pos.z)],
            arrival: null,
            came: state.came,
            partySize: trip ? trip.size : 1,
            options: options()
                .map((f) => f.id)
                .join(","),
            phase: race ? race.phase : "idle",
            track: state.trackSeed,
            trackLength: world ? Math.round(world.track.length) : 0,
            loops: world ? world.track.loops.length : 0,
            loopsAt: world
                ? world.track.loops.map((l) => Math.round(l.enter)).join(",")
                : "",
            distance: me ? Math.round(me.state.distance) : 0,
            car: garageCar?.model.design.family ?? "",
            racers: race ? race.cars.length : 0,
            place: me ? me.place : 0,
            lap: me && race ? lapOf(race, me) : 0,
            laps: race ? race.laps : 0,
            speed: me ? Math.round(Math.abs(me.state.speed) * 3.6) : 0,
            airborne: me ? me.state.air : false,
            inLoop: me ? Boolean(placeFrame(me.state).flag & FLAG_LOOP) : false,
            finished: me ? me.finished : false,
            leaving: leaving.active,
        };
    }

    function dispose() {
        disposeRace(race);
        clearCars();
        garageCar?.model.dispose();
        world?.city.dispose();
        fx?.dispose();
        sound?.dispose();
        shadow.dispose();
        renderer.dispose();
        for (const key of [
            "stageDeparture",
            "redraw",
            "versus",
            "soloMatch",
            "away",
        ])
            delete bridge[key];
    }

    return {
        prepare,
        enter,
        update,
        suspend,
        restore,
        dispose,
        inspect,
        party,
        inputPaused,
    };
}
