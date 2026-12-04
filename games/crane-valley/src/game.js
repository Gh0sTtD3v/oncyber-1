// Crane Valley as a lifecycle game (docs/games/contract.md). The host
// prepares it, enters it with how the visitor arrived, and owns the clock;
// input is the actions declared in game.json.
//
// One flight up an autumn valley at golden hour: take off from the lake,
// follow the river through the gorge, over the rice terraces and the village,
// along the shrine's gate path, through the bamboo and over the pass. Catch
// paper cranes on the way. The route is fixed (route.js); the land, the
// village and the forests are built around it from a seed (world.js).
import * as THREE from "three/webgpu";
import { describeArrival } from "@oncyber/game-runtime/arrival";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import { splitShadow } from "@oncyber/kit-look/webgpu";
import manifest from "../game.json";
import { createFlight } from "./flight.js";
import { createLand } from "./land.js";
import { createLook } from "./look.js";
import { U, hazeFog, skyNode } from "./materials.js";
import { PAINT, SUN_DIR } from "./paint.js";
import { buildPlane } from "./plane.js";
import {
    FINISH_BEFORE,
    START_AT,
    WATER,
    buildRoute,
    buildRouteField,
    clamp,
    smooth,
} from "./route.js";
import { createSound } from "./sound.js";
import { buildWorld } from "./world.js";

/** What the host and the game hand each other outside the lifecycle. */
export const bridge = { link: null, pose: null, config: {} };

const $ = (selector) => document.querySelector(selector);
const round2 = (v) => Math.round(v * 100) / 100;
const clock = (seconds) => {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const SEED = "crane-valley";

export default function createGame(context) {
    const { graphics, services, signal } = context;
    const config = bridge.config;
    const link = bridge.link;
    const params = new URLSearchParams(location.search);

    const renderer = new THREE.WebGPURenderer({
        canvas: graphics.canvas,
        antialias: false,
        powerPreference: "high-performance",
        forceWebGL: Boolean(config.webgl) || params.get("renderer") === "webgl",
    });
    const scene = new THREE.Scene();
    scene.backgroundNode = skyNode();
    scene.fogNode = hazeFog();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 9000);
    const look = createLook(renderer, scene, camera, params);

    // Light: a warm low sun and a cool sky fill; together about 1, so a
    // lit surface shows its colour and the shadow side a cooler version.
    const sun = new THREE.DirectionalLight(0xffdcae, 2.35);
    sun.position.copy(SUN_DIR).multiplyScalar(200);
    scene.add(sun, sun.target);
    const fill = new THREE.HemisphereLight(0x9fb4e6, 0xb88a62, 1.25);
    scene.add(fill);
    const shadow = splitShadow(sun, camera, {
        cascades: Number(params.get("cascades") ?? 3),
        far: 700,
        mapSize: 2048,
        margin: 400,
        CSMShadowNode,
    });

    const state = {
        screen: "boot",
        phase: "idle",
        clock: 0,
        came: "direct",
        inputPaused: false,
        cameraMode: 0,
        flights: 0,
        reported: false,
        resultsAt: 0,
        autopilot: false,
        caught: 0,
        lookDrag: 0,
        idleClock: 0,
        arrive: null,
        // Taxiing on the lake at the jetty: along the route and across it.
        taxi: { s: 0, x: 0, v: 0 },
    };
    let booted = false;
    let route = null,
        land = null,
        world = null,
        flight = null,
        plane = null,
        sound = null;
    const leaving = { active: false };
    let trip = null;

    // ------------------------------------------------------------ screens

    function setScreen(name) {
        state.screen = name;
        for (const id of ["boot", "title", "results"])
            $(`#${id}`)?.classList.toggle("show", id === name);
        document.body.dataset.screen = name;
        $("#hud")?.classList.toggle(
            "show",
            name === "match" || name === "arrival",
        );
    }

    // ------------------------------------------------------------ results

    const results = (operation, value = null) =>
        services.call("results", operation, value, signal).catch((error) => {
            console.warn("[crane-valley] result", error?.message ?? error);
            return null;
        });

    // ------------------------------------------------------------ flight

    /** Back on the lake at the jetty, engine idling, waiting to go. */
    function toJetty() {
        if (state.phase === "flying" && !state.reported)
            void results("abandon");
        state.taxi.s = START_AT;
        state.taxi.x = 0;
        state.taxi.v = 0;
        placeOnWater();
        state.phase = "idle";
        world.cranes.reset();
        state.caught = 0;
        rig.reset = true;
        setScreen("arrival");
        sound?.start();
    }

    function placeOnWater() {
        const t = state.taxi;
        flight.reset(t.s);
        flight.state.x = t.x;
        flight.state.y = WATER + 1.85 - route.at(t.s).y;
        flight.place();
    }

    /** At the jetty the plane taxis on the water: Up and Down, Left and Right. */
    function taxi(dt) {
        const { input } = context;
        const t = state.taxi;
        const go = state.inputPaused ? 0 : (input.up ?? 0) - (input.down ?? 0);
        const side = state.inputPaused
            ? 0
            : (input.right ?? 0) - (input.left ?? 0);
        t.v += (go * 6 - t.v) * ease(2.5, dt);
        t.s = Math.min(START_AT + 30, Math.max(START_AT - 25, t.s + t.v * dt));
        t.x = Math.min(16, Math.max(-8, t.x + side * 4 * dt));
        placeOnWater();
    }

    function startFlight(auto = false) {
        if (!booted || leaving.active) return;
        if (state.phase === "flying" && !state.reported)
            void results("abandon");
        // A check's short round starts near the end of the route.
        const short = config.round
            ? route.length - FINISH_BEFORE - config.round * 36
            : START_AT;
        const from = Math.max(START_AT, short);
        if (from === START_AT) {
            // Take off from wherever the plane has taxied to.
            if (state.phase !== "idle") {
                state.taxi.s = START_AT;
                state.taxi.x = 0;
            }
            placeOnWater();
            state.takeoff = 1;
        } else {
            flight.reset(from);
            flight.place();
            state.takeoff = 0;
        }
        world.cranes.reset();
        state.caught = 0;
        state.phase = "flying";
        state.autopilot = auto;
        state.flights += 1;
        state.reported = false;
        state.resultsAt = 0;
        rig.reset = true;
        void results("begin", {
            match: `flight-${state.flights}-${Date.now()}`,
        });
        setScreen("match");
        sound?.start();
        notice("Catch the paper cranes");
    }

    function finishReport() {
        return {
            format: manifest.party.solo,
            teams: [
                {
                    score: state.caught,
                    players: [
                        {
                            id: "self",
                            name: services.identity?.name || "You",
                            kind: "self",
                        },
                    ],
                },
            ],
            winner: 0,
            score: state.caught,
            time: round2(flight.state.time),
        };
    }

    function showResults() {
        const total = world.cranes.total;
        $("#results-title").textContent =
            state.caught === total
                ? "Every crane!"
                : `${state.caught} of ${total} cranes`;
        $("#results-time").textContent = clock(flight.state.time);
        setScreen("results");
    }

    let noticeTimer = 0;
    function notice(text) {
        const el = $("#notice");
        if (!el) return;
        el.textContent = text;
        el.classList.add("show");
        noticeTimer = 3;
    }

    // ------------------------------------------------------------ input

    function readInput() {
        const { input } = context;
        if (state.inputPaused) return { steer: 0, climb: 0, boost: false };
        if (state.autopilot) return autopilot();
        return {
            steer: (input.right ?? 0) - (input.left ?? 0),
            climb: (input.up ?? 0) - (input.down ?? 0),
            boost: (input.boost ?? 0) > 0,
        };
    }

    /** The bot's stick: aim at the next crane ahead. */
    function autopilot() {
        const st = flight.state;
        const next = world.cranes.nextAhead(st.s);
        if (!next) return { steer: 0, climb: 0, boost: false };
        const dx = next.x - st.x,
            dy = next.y - st.y;
        return {
            steer: clamp(dx * 0.25, -1, 1),
            climb: clamp(dy * 0.3, -1, 1),
            boost: next.s - st.s > 160,
        };
    }

    // ------------------------------------------------------------ camera

    const rig = {
        reset: true,
        pos: new THREE.Vector3(),
        look: new THREE.Vector3(),
        roll: 0,
        fov: 60,
        shake: 0,
    };
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    const CAMERAS = [
        { dist: 10.5, height: 3.1, ahead: 14, lift: 1.4 },
        { dist: 6.5, height: 1.7, ahead: 10, lift: 1.2 },
        { dist: 18, height: 6.5, ahead: 22, lift: 0.5 },
    ];

    function placeCamera(dt) {
        const st = flight.state;
        const mode = CAMERAS[state.cameraMode];
        const boost = st.boost;
        const fwd = tmp.set(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
        const pos = st.pos;
        let dist = mode.dist + boost * 2.2;
        let height = mode.height;
        if (state.phase === "idle") {
            // At the jetty: a slow look round the plane, starting in front.
            const front = Math.atan2(fwd.x, fwd.z);
            const a = front + state.idleClock * 0.12 + state.lookDrag;
            tmp2.set(
                pos.x + Math.sin(a) * 13,
                pos.y + 3.2,
                pos.z + Math.cos(a) * 13,
            );
            rig.pos.copy(tmp2);
            rig.look.set(pos.x, pos.y + 1.2, pos.z);
            rig.roll = 0;
            rig.fov = 52;
            const arrive = state.arrive;
            if (arrive && arrive.t < 1) {
                // Arriving from the lobby: the first frame is the lobby's
                // last (its distance, height and lens, in front of the
                // pilot), then the camera eases out to the jetty view.
                const k = smooth(0, 1, arrive.t);
                const near = tmp2
                    .copy(pos)
                    .addScaledVector(fwd, arrive.distance)
                    .setY(pos.y + arrive.height);
                rig.pos.lerp(near, 1 - k);
                rig.look.y += (pos.y + arrive.target - rig.look.y) * (1 - k);
                rig.fov += (arrive.fov - rig.fov) * (1 - k);
                arrive.t += dt / 3;
            }
        } else {
            const want = tmp2
                .copy(pos)
                .addScaledVector(fwd, -dist)
                .add(new THREE.Vector3(0, height + st.vy * 0.06, 0));
            // Keep the camera above the ground and the water.
            const ground =
                Math.max(land.height(want.x, want.z), land.waterLevel(st.s)) +
                2;
            want.y = Math.max(want.y, ground);
            const k = rig.reset ? 1 : ease(5.5, dt);
            rig.pos.lerp(want, k);
            // Never fall too far behind at speed.
            const back = rig.pos.distanceTo(pos);
            if (back > dist * 1.6) rig.pos.lerp(want, 1 - (dist * 1.6) / back);
            const look = tmp2
                .copy(pos)
                .addScaledVector(fwd, mode.ahead)
                .add(new THREE.Vector3(0, mode.lift + st.vy * 0.05, 0));
            rig.look.lerp(look, rig.reset ? 1 : ease(9, dt));
            rig.roll += (st.roll * 0.32 - rig.roll) * ease(4, dt);
            rig.fov +=
                (58 + boost * 12 + (st.speed - 34) * 0.15 - rig.fov) *
                ease(3, dt);
        }
        rig.reset = false;
        rig.shake = Math.max(rig.shake * Math.exp(-dt * 6), st.bump);
        camera.position.copy(rig.pos);
        if (rig.shake > 0.01) {
            const s = rig.shake * 0.25;
            camera.position.x += (Math.random() - 0.5) * s;
            camera.position.y += (Math.random() - 0.5) * s;
        }
        camera.up.set(0, 1, 0);
        camera.lookAt(rig.look);
        camera.rotateZ(-rig.roll);
        camera.fov = rig.fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
    }

    // ------------------------------------------------------------ the frame

    const planeQ = new THREE.Quaternion();
    const euler = new THREE.Euler();
    function drawPlane(dt, input) {
        const st = flight.state;
        plane.position.set(st.pos.x, st.pos.y, st.pos.z);
        let bob = 0;
        if (state.phase === "idle") bob = Math.sin(state.clock * 1.4) * 0.06;
        plane.position.y += bob;
        euler.set(st.pitch, st.yaw, -st.roll, "YXZ");
        planeQ.setFromEuler(euler);
        plane.quaternion.slerp(
            planeQ,
            state.phase === "idle" ? 1 : ease(14, dt),
        );
        plane.updateMatrixWorld();
        plane.userData.animate(dt, {
            roll: input.steer,
            climb: input.climb,
            turn: input.steer,
            throttle: state.phase === "idle" ? 0.15 : 0.6 + st.boost * 0.4,
        });
    }

    let lastInput = { steer: 0, climb: 0, boost: false };
    const burstAt = new THREE.Vector3();
    function update(seconds) {
        const dt = Math.min(seconds, 1 / 20);
        state.clock += seconds;
        if (state.phase === "idle") state.idleClock += seconds;
        U.time.value = state.clock;
        if (!booted) return;
        resize();
        if (leaving.active) return render();
        const { pressed, deltas } = context;
        const screen = state.screen;
        if (screen === "title") {
            if (pressed.confirm) toJetty();
        } else if (screen === "arrival") {
            if (!state.inputPaused) {
                if (pressed.confirm) startFlight();
                if (deltas.lookX) state.lookDrag += deltas.lookX * 1.5;
            }
            if (state.phase === "idle") taxi(dt);
        } else if (screen === "results") {
            if (pressed.confirm) startFlight(state.autopilot);
            else if (pressed.back) toJetty();
        } else if (screen === "match") {
            if (pressed.camera)
                state.cameraMode = (state.cameraMode + 1) % CAMERAS.length;
            if (pressed.restart) startFlight(state.autopilot);
        }

        const flying = state.phase === "flying";
        const input = flying
            ? readInput()
            : { steer: 0, climb: 0, boost: false };
        lastInput = input;
        if (flying) {
            if (state.takeoff > 0) {
                // The take-off run: off the water, then up to the route.
                const st = flight.state;
                state.takeoff = Math.max(0, state.takeoff - dt / 4.5);
                const lift = smooth(0.75, 0.0, state.takeoff);
                const floatY = WATER + 1.85 - route.at(st.s).y;
                flight.step(dt, {
                    steer: input.steer * lift,
                    climb: 0,
                    boost: false,
                });
                st.y = floatY + (0 - floatY) * smooth(0, 1, lift);
                st.vy = 0;
                st.speed = Math.max(st.speed * (0.55 + 0.45 * lift), 14);
                st.pitch +=
                    (0.12 * (1 - state.takeoff) * (1 - lift) - st.pitch) *
                    ease(5, dt);
                flight.place();
            } else flight.step(dt, input, true);
            const caught = world.cranes.catchNear(flight.state, dt);
            if (caught) {
                state.caught += caught;
                sound?.chime(state.caught);
                burstAt
                    .copy(flight.state.pos)
                    .addScaledVector(flight.state.forward, 4);
                world.fx.burst(burstAt);
                if (state.caught === world.cranes.total)
                    notice("Every crane in the valley!");
            }
            if (flight.state.done && !state.reported) {
                state.reported = true;
                state.phase = "done";
                void results("report", finishReport());
                sound?.finish();
                state.resultsAt = state.clock + 3.2;
            }
        } else if (state.phase === "done") {
            flight.step(dt, { steer: 0, climb: 0, boost: false }, false);
            world.cranes.catchNear(flight.state, dt);
        }
        if (
            state.resultsAt &&
            state.clock > state.resultsAt &&
            state.screen === "match"
        ) {
            state.resultsAt = 0;
            showResults();
        }

        drawPlane(dt, input);
        placeCamera(dt);
        const st = flight.state;
        world.update(dt, camera, st);
        shadow.update(st.pos);
        sun.position.copy(st.pos).addScaledVector(SUN_DIR, 300);
        sun.target.position.copy(st.pos);
        look.aimSun(SUN_DIR);
        // Fade in from warm white at the start, out at the very end.
        const end = route.length - FINISH_BEFORE;
        look.uniforms.white.value = Math.max(
            smooth(end + 60, end + 150, st.s) * 0.85,
            state.phase === "idle" ? 0 : 0,
        );
        U.wind.value = 1 + st.speed / 40;
        look.uniforms.blur.value =
            state.phase === "flying" ? 0.25 + st.boost * 0.75 : 0;
        sound?.engine({
            speed: st.speed,
            boost: st.boost,
            flying: state.phase !== "idle",
            ground: st.ground,
        });
        noticeTimer -= dt;
        if (noticeTimer <= 0) $("#notice")?.classList.remove("show");
        drawHud();
        render();
    }

    function drawHud() {
        const total = world.cranes.total;
        const caught = $("#cranes");
        if (caught) caught.textContent = `${state.caught}`;
        const of = $("#cranes-of");
        if (of) of.textContent = `/ ${total}`;
        const charge = $("#charge");
        if (charge)
            charge.style.transform = `scaleX(${flight.state.charge.toFixed(3)})`;
        const time = $("#time");
        if (time) time.textContent = clock(flight.state.time);
        document.body.classList.toggle("boosting", flight.state.boost > 0.3);
    }

    // ------------------------------------------------------------ size and frame

    let size = { w: 0, h: 0 };
    function resize() {
        const w =
            graphics.canvas.clientWidth || graphics.width || window.innerWidth;
        const h =
            graphics.canvas.clientHeight ||
            graphics.height ||
            window.innerHeight;
        const ratio = Math.min(
            graphics.pixelRatio ?? window.devicePixelRatio ?? 1,
            2,
        );
        if (w === size.w && h === size.h && ratio === size.ratio) return;
        size = { w, h, ratio };
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        // The paint's brush grows with the drawn size, as on a canvas.
        look.uniforms.paintRadius.value = Math.max(
            1,
            (h * ratio * look.scale) / 1080,
        );
    }

    // Adaptive resolution: frames over budget lower the scene's scale.
    const perf = { frames: 0, slow: 0, last: 0 };
    function adapt() {
        if (config.check) return;
        const now = performance.now();
        const ms = now - (perf.last || now);
        perf.last = now;
        if (ms > 200 || document.hidden) return;
        perf.frames++;
        if (ms > 21) perf.slow++;
        if (perf.frames >= 90) {
            if (perf.slow > 40 && look.scale > 0.55) {
                look.setScale(Math.round((look.scale - 0.1) * 100) / 100);
                size = { w: 0, h: 0 };
            } else if (perf.slow < 4 && look.scale < 1) {
                look.setScale(
                    Math.min(1, Math.round((look.scale + 0.05) * 100) / 100),
                );
                size = { w: 0, h: 0 };
            }
            perf.frames = perf.slow = 0;
        }
    }

    function render() {
        adapt();
        look.render();
    }

    // ------------------------------------------------------------ lifecycle

    async function prepare() {
        const progress = (value, label) => {
            context.loading.progress(value, label);
            const el = $("#boot-text");
            if (el) el.textContent = label;
        };
        progress(0.05, "Tracing the river…");
        await renderer.init();
        route = buildRoute();
        const field = buildRouteField(route);
        land = createLand(route, field, SEED);
        await tick();
        progress(0.15, "Raising the hills…");
        world = await buildWorld({
            scene,
            route,
            field,
            land,
            seed: SEED,
            progress: (v, label) => progress(0.15 + v * 0.7, label),
        });
        plane = buildPlane();
        scene.add(plane);
        flight = createFlight(route, land);
        sound = createSound(context.audio);
        progress(0.9, "Warming up the engine…");
        toJetty();
        setScreen("boot");
        resize();
        update(0);
        placeCamera(1);
        // Compile everything that can appear, so play never stalls.
        const hidden = [];
        scene.traverse((o) => {
            if (!o.visible) {
                hidden.push(o);
                o.visible = true;
            }
        });
        try {
            await renderer.compileAsync(scene, camera);
        } finally {
            for (const o of hidden) o.visible = false;
        }
        progress(1, "Ready");
        booted = true;
        render();
    }

    const tick = () => new Promise((r) => setTimeout(r, 0));

    function enter(continuity) {
        trip = continuity.trip ?? null;
        state.came = continuity.arrival?.from === "lobby" ? "lobby" : "direct";
        if (state.came === "lobby") {
            // The lobby's travel camera (its own view, else its defaults).
            const view = continuity.arrival?.view;
            const off = view?.cameraOffset;
            state.arrive = {
                t: 0,
                distance: off ? Math.hypot(off.x, off.z) : 5.04,
                height: off ? off.y : 2,
                target: view?.cameraTargetOffset?.y ?? 1.05,
                fov: view?.fov ?? 58,
                avatarHeight: view?.avatarHeight ?? 1.7,
            };
        }
        $("#title-lobby").hidden = !config.embedded;
        $("#title-go").addEventListener("click", () => toJetty());
        $("#start").addEventListener(
            "click",
            () => state.screen === "arrival" && startFlight(),
        );
        $("#leave-flight").addEventListener(
            "click",
            () => state.screen === "match" && toJetty(),
        );
        $("#results-again").addEventListener("click", () => startFlight());
        $("#results-jetty").addEventListener("click", () => toJetty());
        const lobby = () =>
            services.call("travel", "lobby", null, signal).catch(() => {});
        for (const id of ["lobby", "title-lobby", "results-lobby"])
            $(`#${id}`)?.addEventListener("click", lobby);
        if (config.autoplay) startFlight(true);
        else if (state.came === "lobby") toJetty();
        else setScreen("title");
        resize();
        update(0);
    }

    function party(next) {
        trip = next;
    }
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
        if (options().some((format) => format.id === option)) startFlight(true);
    });

    function departureShot() {
        const target = new THREE.Vector3();
        camera.getWorldDirection(target).multiplyScalar(5).add(camera.position);
        const p = (v) => ({ x: v.x, y: v.y, z: v.z });
        const at = flight?.state.pos ?? { x: 0, y: 0, z: 0 };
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
    function stageDeparture() {
        if (!leaving.active) {
            toJetty();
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
    function restore() {}
    function inputPaused(paused) {
        state.inputPaused = paused;
    }

    function inspect() {
        const st = flight?.state;
        return {
            booted,
            screen: state.screen,
            phase: state.phase,
            came: state.came,
            arrival:
                state.screen === "arrival" && st
                    ? describeArrival({
                          camera: camera.position,
                          fov: camera.fov,
                          avatar: st.pos,
                          avatarForward: {
                              x: -Math.sin(st.yaw),
                              z: -Math.cos(st.yaw),
                          },
                          // The plane stands in for the avatar, at the
                          // lobby's avatar height; it has no crouch.
                          avatarHeight: state.arrive?.avatarHeight ?? 1.7,
                          crouched: false,
                          handsEmpty: true,
                      })
                    : null,
            partySize: trip ? trip.size : 1,
            options: options()
                .map((f) => f.id)
                .join(","),
            distance: st ? Math.round(st.s) : 0,
            routeLength: route ? Math.round(route.length) : 0,
            progress:
                st && route ? round2(st.s / (route.length - FINISH_BEFORE)) : 0,
            zone: st && route ? route.at(st.s).zone : "",
            position: st ? [round2(st.pos.x), round2(st.pos.z)] : [0, 0],
            altitude: st ? round2(st.pos.y) : 0,
            offset: st ? [round2(st.x), round2(st.y)] : [0, 0],
            speed: st ? Math.round(st.speed) : 0,
            boost: st ? round2(st.boost) : 0,
            charge: st ? round2(st.charge) : 0,
            ground: st ? round2(st.ground) : 0,
            cranes: state.caught,
            cranesTotal: world ? world.cranes.total : 0,
            time: st ? round2(st.time) : 0,
            finished: st ? st.done : false,
            camera: state.cameraMode,
            scale: look.scale,
            pixelRatio: size.ratio ?? 1,
            ...(world ? world.stats() : {}),
            drawCalls: renderer.info.render.drawCalls ?? 0,
            triangles: renderer.info.render.triangles ?? 0,
            look: Object.entries(look.use)
                .filter(([, v]) => v)
                .map(([k]) => k)
                .join(","),
            backend: renderer.backend?.isWebGPUBackend ? "webgpu" : "webgl",
            leaving: leaving.active,
        };
    }

    function dispose() {
        world?.dispose();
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

    // For tools and the bot: the flight and the frame.
    bridge.debug = {
        get state() {
            return flight?.state;
        },
        render,
        update,
        camera,
        scene,
        renderer,
        look,
        setCamera: (m) => (state.cameraMode = m),
        /** Jump the flight to `s` metres along the route (tools only). */
        jump(s, x = 0, y = 0) {
            if (state.phase !== "flying") startFlight(true);
            state.takeoff = 0;
            flight.reset(s);
            flight.state.x = x;
            flight.state.y = y;
            flight.place();
            rig.reset = true;
        },
        start: (auto = true) => startFlight(auto),
        jetty: () => toJetty(),
        /** Where each crane hangs: route distance and offset. */
        cranes: () =>
            world.cranes.items.map((c) => ({
                s: c.s,
                x: c.x,
                y: c.y,
                caught: c.caught,
            })),
    };
    if (params.has("debug")) window.__cv = bridge.debug;
    void PAINT;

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
