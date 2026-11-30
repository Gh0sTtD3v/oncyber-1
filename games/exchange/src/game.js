// Exchange as a lifecycle game (docs/games/contract.md), in the world
// format: a trading floor to walk with other people, whose screens carry
// Jack Butcher's exchange live (jack.art/exchange) and are used together.
// The host prepares it, enters it with how the visitor arrived, and owns
// the clock. The visitor walks with the locomotion kit, everyone in the
// room is drawn by the avatar kit, and the menus are the UI kit's.
// tokens-ok-file: 3D scene paint.
import * as THREE from "three";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import basisScript from "three/addons/libs/basis/basis_transcoder.js?url";
import basisWasm from "three/addons/libs/basis/basis_transcoder.wasm?url";
import { createAvatarKit, loadVRM } from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import emotesUrl from "@oncyber/avatar-kit/motion/emotes.json?url";
import {
    GAMEPAD,
    applyCameraPose,
    arrival,
    cameraPose,
    createFollowCamera,
    createJumpInput,
    createWalker,
    dragLook,
    exposeLocomotionProbe,
    turnLook,
    updateCamera,
} from "@oncyber/kit-locomotion";
import { describeArrival } from "@oncyber/game-runtime/arrival";
import { createArt } from "./art.js";
import { createFeed, sampleFeed } from "./feed.js";
import { createHall } from "./hall.js";
import { FACING, SCREENS, SPAWN, keepInHall } from "./layout.js";
import { DRAW, tickerItems } from "./screens.js";
import { createShared } from "./shared.js";
import { createSound } from "./sound.js";
import { createScreen } from "./ui.js";

/**
 * What the host and the game hand each other outside the lifecycle: the
 * host sets `pose` (the visitor's pose to the room), `net` (a packet to
 * the room) and `config` before the game is made; the game sets the rest.
 */
export const bridge = { pose: null, net: null, config: {} };

const HEIGHT = 1.75;
const FADE_SECONDS = 0.4;
const AVATAR_LAYER = 1;
/** How near a screen has to be for E to look at it. */
const REACH = 9;

const $ = (selector) => document.querySelector(selector);
const round2 = (value) => Math.round(value * 100) / 100;

export default function createGame(context) {
    const { graphics, services, signal } = context;
    const config = bridge.config;

    const renderer = new THREE.WebGLRenderer({
        canvas: graphics.canvas,
        antialias: graphics.pixelRatio >= 1,
        powerPreference: "high-performance",
    });
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 0.8;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf2f2f4);
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 120);
    const size = { w: 0, h: 0 };

    let hall = null,
        art = null,
        kit = null,
        sound = null,
        ktx = null,
        feedReader = null,
        booted = false,
        trip = null,
        follow = createFollowCamera({ yaw: FACING, scale: HEIGHT / 1.8 });
    const screens = new Map();
    const player = new THREE.Group();
    const walker = createWalker(
        { ...SPAWN, rotation: FACING },
        { scale: HEIGHT / 1.8, constrain: keepInHall }
    );
    const jump = createJumpInput();
    const state = {
        screen: "boot",
        came: "direct",
        walked: 0,
        inputPaused: false,
        noticeUntil: 0,
        clock: 0,
        poseAt: 0,
        redrawAt: 0,
        feed: null,
        live: false,
        clicks: 0,
        // Looking closely at one screen: its name, and how far the camera has come.
        focus: null,
        focusBlend: 0,
    };
    const leaving = { active: false, t: 0, done: null, marked: false };

    // ------------------------------------------------------- shared state

    const shared = createShared({
        send: (data) => bridge.net?.(data),
        onChange(ui, mine) {
            redrawAll();
            if (!mine && ui.note && ui.by) notice(`${ui.by} ${ui.note}`);
        },
    });
    const myName = () => services.identity.name || "Someone";
    const act = (patch, note) => {
        state.clicks++;
        sound?.click();
        shared.act(patch, note, myName());
    };
    /** Open one of the exchange's pages for this visitor: only the page can. */
    const link = (href, label) => {
        sound?.click();
        if (bridge.openLink?.(href, label)) return;
        notice(
            `Open ${
                href.replace(/^https:\/\//, "").split("?")[0]
            } in your browser`
        );
    };

    function model() {
        return {
            feed: state.feed,
            ui: shared.state,
            now: Date.now(),
            act,
            link,
        };
    }

    function redrawAll() {
        if (!booted && !screens.size) return;
        const m = model();
        for (const screen of screens.values()) screen.redraw(m);
        renderActions();
        if (!art) return;
        const feed = state.feed;
        const picked = shared.state.selected ?? feed?.credits.listings[0]?.id;
        art.showCredit(feed?.art?.[picked] ?? null);
        if (feed)
            art.setColumns([
                feed.supply.credits,
                feed.supply.statements,
                feed.supply.released,
            ]);
        art.writeTicker(tickerItems(feed, m.now));
    }

    // ------------------------------------------------------- the screens

    function setScreen(next) {
        state.screen = next;
        document.body.dataset.screen = next;
        for (const id of ["boot", "title"])
            $(`#${id}`).classList.toggle("show", id === next);
        $("#hud").classList.toggle("show", next === "arrival");
    }

    function notice(text) {
        const element = $("#notice");
        element.textContent = text;
        element.classList.add("show");
        state.noticeUntil = state.clock + 4;
    }

    /**
     * The screen being looked at, as the UI kit's buttons over it: each
     * labelled control the screen draws (its tabs and buttons), doing the
     * same as a click on it. Rows and pictures stay clicks on the screen.
     */
    function renderActions() {
        const bar = $("#actions");
        if (!bar) return;
        const screen = state.focus ? screens.get(state.focus) : null;
        const controls = (screen?.regions ?? []).filter((r) => r.label);
        bar.hidden = !controls.length;
        bar.replaceChildren(
            ...controls.map((r) => {
                const button = document.createElement("button");
                button.className =
                    "oui-button" + (r.active ? " oui-button--white" : "");
                button.textContent = r.label;
                button.setAttribute("aria-pressed", String(!!r.active));
                button.addEventListener("click", () => r.action());
                return button;
            })
        );
    }

    function hint() {
        renderActions();
        $("#hint").textContent = state.focus
            ? "Click the screen to use it. Walk or press E to step back."
            : "Walk up to a screen and press E to look closer. Click a screen to use it.";
    }

    /** The walkable arrival: from the lobby's view, or the follow camera. */
    function goArrival(view) {
        const arrived = arrival(view, {
            at: SPAWN,
            facing: FACING,
            avatarHeight: HEIGHT,
        });
        follow = arrived.camera;
        walker.scale = arrived.scale;
        walker.place({ ...SPAWN, y: 0, rotation: arrived.avatarRotation });
        jump.clear();
        kit.arrival.stage(view);
        kit.self.motion = {};
        state.focus = null;
        state.focusBlend = 0;
        setScreen("arrival");
        hint();
        placeCamera();
    }

    // ------------------------------------------- looking at and clicking

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    function screenAt(clientX, clientY) {
        const rect = graphics.canvas.getBoundingClientRect();
        pointer.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObjects(
            [...screens.values()].map((s) => s.mesh),
            false
        )[0];
        if (!hit || hit.distance > 30) return null;
        const screen = screens.get(hit.object.userData.screen);
        return { screen, region: screen.hit(hit.uv) };
    }
    function bindPointer() {
        const canvas = graphics.canvas;
        let down = null;
        const on = (type, fn) => canvas.addEventListener(type, fn, { signal });
        on("pointerdown", (e) => {
            down = { x: e.clientX, y: e.clientY, t: performance.now() };
        });
        on("pointerup", (e) => {
            if (!down || state.screen !== "arrival" || leaving.active) return;
            const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
            const quick = performance.now() - down.t < 450;
            down = null;
            if (moved > 8 || !quick) return;
            const at = screenAt(e.clientX, e.clientY);
            if (at?.region?.action) at.region.action();
            else if (at && !state.focus) lookAt(at.screen.name);
        });
        on("pointermove", (e) => {
            if (e.buttons) return;
            const at =
                state.screen === "arrival"
                    ? screenAt(e.clientX, e.clientY)
                    : null;
            canvas.style.cursor = at?.region?.action ? "pointer" : "";
        });
    }

    /** The screen in front of the visitor, near enough to look at. */
    function nearestScreen() {
        const feet = walker.state;
        let best = null,
            score = Infinity;
        for (const [name, s] of Object.entries(SCREENS)) {
            const dx = feet.x - s.x,
                dz = feet.z - s.z;
            const distance = Math.hypot(dx, dz);
            // In front of it, not behind.
            const facing =
                (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / (distance || 1);
            if (distance > REACH * (s.w > 10 ? 2 : 1) || facing < 0.2) continue;
            // The way the camera looks counts as much as distance.
            const yaw = Math.atan2(s.x - feet.x, s.z - feet.z);
            const camYaw = follow.yaw + Math.PI;
            const off = Math.abs(
                Math.atan2(Math.sin(yaw - camYaw), Math.cos(yaw - camYaw))
            );
            const value = distance / (s.w > 10 ? 2 : 1) + off * 4;
            if (value < score) {
                score = value;
                best = name;
            }
        }
        return best;
    }

    function lookAt(name) {
        state.focus = name;
        sound?.focus();
        hint();
    }

    /** The camera framing a screen, filling most of the view. */
    function focusPose(name) {
        const s = SCREENS[name];
        const aspect = camera.aspect || 16 / 9;
        const half = THREE.MathUtils.degToRad(camera.fov / 2);
        const fit = Math.max(s.h / 2, s.w / 2 / aspect) / Math.tan(half);
        const distance = fit * 1.12;
        const normal = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
        return {
            position: new THREE.Vector3(s.x, s.y, s.z).addScaledVector(
                normal,
                distance
            ),
            target: new THREE.Vector3(s.x, s.y, s.z),
        };
    }

    // ------------------------------------------------------------ frame

    function resize() {
        const w = Math.max(1, Math.round(graphics.width));
        const h = Math.max(1, Math.round(graphics.height));
        if (w === size.w && h === size.h) return false;
        size.w = w;
        size.h = h;
        renderer.setPixelRatio(graphics.pixelRatio);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        hall?.resize(w * graphics.pixelRatio, h * graphics.pixelRatio);
        return true;
    }

    const followed = {
        position: new THREE.Vector3(),
        target: new THREE.Vector3(),
    };
    function placeCamera() {
        const feet = walker.state;
        applyCameraPose(
            camera,
            cameraPose(follow, { x: feet.x, y: 0, z: feet.z }, size.w || 1280)
        );
        if (!state.focus && state.focusBlend <= 0) return;
        // Ease between following the visitor and framing the screen.
        followed.position.copy(camera.position);
        camera
            .getWorldDirection(followed.target)
            .multiplyScalar(6)
            .add(camera.position);
        const t =
            state.focusBlend * state.focusBlend * (3 - 2 * state.focusBlend);
        const pose = focusPose(state.focus ?? state.lastFocus);
        camera.position.lerpVectors(followed.position, pose.position, t);
        camera.lookAt(followed.target.lerp(pose.target, t));
    }

    function placePlayer(pose) {
        player.position.set(pose.x, pose.y, pose.z);
        player.rotation.y = pose.rotation + Math.PI;
    }

    /** The scene; while leaving, the world under a black veil and the avatar alone on top. */
    function render() {
        if (!leaving.active) return renderer.render(scene, camera);
        const t = Math.max(0, Math.min(1, leaving.t / FADE_SECONDS));
        const fade = t * t * (3 - 2 * t);
        if (!leaving.marked) {
            leaving.marked = true;
            player.traverse((o) => o.layers.enable(AVATAR_LAYER));
            scene.traverse((o) => o.isLight && o.layers.enable(AVATAR_LAYER));
        }
        const { background } = scene;
        renderer.autoClear = true;
        if (fade < 1) {
            renderer.render(scene, camera);
            renderer.autoClear = false;
            veil.material.opacity = fade;
            renderer.render(veilScene, veilCamera);
            renderer.clearDepth();
        } else renderer.setClearColor(0x000000, 1);
        scene.background = null;
        camera.layers.set(AVATAR_LAYER);
        renderer.render(scene, camera);
        camera.layers.set(0);
        scene.background = background;
        renderer.autoClear = true;
        if (fade >= 1 && leaving.done) {
            const done = leaving.done;
            leaving.done = null;
            done(departureShot());
        }
    }
    const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            depthTest: false,
            depthWrite: false,
        })
    );
    veil.frustumCulled = false;
    const veilScene = new THREE.Scene();
    veilScene.add(veil);
    const veilCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    function visibleHeight() {
        if (kit.self.kind !== "vrm") return HEIGHT;
        const box = new THREE.Box3().setFromObject(kit.self.root);
        const height = box.max.y - player.position.y;
        return height >= 0.5 && height <= 4 ? height : HEIGHT;
    }

    /** What is on screen in the arrival state, for the page (docs/games/departure.md). */
    function departureShot() {
        const target = new THREE.Vector3();
        camera.getWorldDirection(target).multiplyScalar(5).add(camera.position);
        const p = (v) => ({ x: v.x, y: v.y, z: v.z });
        return {
            camera: {
                position: p(camera.position),
                target: p(target),
                fov: camera.fov,
            },
            avatar: {
                feet: { x: player.position.x, y: 0, z: player.position.z },
                yaw: walker.state.rotation,
                height: visibleHeight(),
            },
        };
    }

    /** Leaving: standing still in third person, the hall fading to black around the avatar. */
    function stageDeparture() {
        if (leaving.active) return Promise.resolve(departureShot());
        setScreen("arrival");
        state.focus = null;
        state.focusBlend = 0;
        document.body.classList.add("leaving");
        walker.place({ y: 0 });
        jump.clear();
        if (kit.arrival.phase !== "standing") kit.arrival.stage(null);
        kit.self.motion = {};
        follow = createFollowCamera({ yaw: follow.yaw, scale: walker.scale });
        resize();
        placePlayer(walker.state);
        placeCamera();
        kit.update(0.3, camera);
        leaving.active = true;
        leaving.t = 0;
        return new Promise((resolve) => {
            leaving.done = resolve;
            render();
        });
    }

    function update(seconds) {
        state.clock += seconds;
        resize();
        if (leaving.active) {
            leaving.t += seconds;
            return render();
        }
        const { input, pressed, deltas } = context;
        const screen = state.screen;
        const still = kit.arrival.crouch > 0 || state.inputPaused;
        const walking = screen === "arrival" && !still;

        if (screen === "title") {
            if (pressed.interact) goArrival(null);
        } else if (screen === "arrival" && !still) {
            if (pressed.interact) {
                if (state.focus) {
                    state.focus = null;
                    hint();
                } else {
                    const near = nearestScreen();
                    if (near) lookAt(near);
                    else notice("Walk up to a screen to look at it");
                }
            }
            if (pressed.back && state.focus) {
                state.focus = null;
                hint();
            }
        }

        let strafe = 0,
            forward = 0,
            running = false;
        if (walking) {
            if (!state.focus && (deltas.lookX || deltas.lookY))
                dragLook(follow, deltas.lookX * 100, deltas.lookY * 100);
            if (input.lookX || input.lookY)
                turnLook(
                    follow,
                    -input.lookX * GAMEPAD.lookYawRate * seconds,
                    input.lookY * GAMEPAD.lookPitchRate * seconds
                );
            if (pressed.jump) jump.queue();
            strafe = input.right - input.left;
            forward = input.down - input.up;
            running = input.run > 0;
        }
        const moving = Math.abs(strafe) + Math.abs(forward) > 0.05;
        // Walking off steps back from a screen.
        if (moving && state.focus) {
            state.focus = null;
            hint();
        }
        if (state.focus) state.lastFocus = state.focus;
        state.focusBlend = Math.max(
            0,
            Math.min(
                1,
                state.focusBlend + (state.focus ? seconds : -seconds) * 2.2
            )
        );
        updateCamera(follow, seconds, moving);
        const from = { x: walker.state.x, z: walker.state.z };
        const pose = walker.advance(seconds, {
            strafe,
            forward,
            yaw: follow.yaw,
            running,
            jump: walking && jump.read(seconds),
        });
        if (screen === "arrival")
            state.walked += Math.hypot(
                walker.state.x - from.x,
                walker.state.z - from.z
            );
        placePlayer(pose);
        // The lobby's motion: walk and run by speed, in the air during a
        // jump; G waves, B dances, V sits, and moving ends an emote.
        const pace = walker.speed();
        if (walking && !moving) {
            if (pressed.wave) kit.self.motion = { wave: true };
            else if (pressed.dance) kit.emote("HIPHOP");
            else if (pressed.sit) kit.emote("SITTING");
            if (kit.self.motion.wave && !(context.input.wave > 0))
                kit.self.motion = {};
        }
        if (!pose.floor) kit.self.motion = { air: true, speed: pace };
        else if (moving || !(kit.self.motion.emote || kit.self.motion.wave))
            kit.self.motion = { speed: pace };

        // The market, the shared screens, the clock on the board.
        feedReader?.update(seconds);
        shared.update(seconds);
        state.redrawAt += seconds;
        if (state.redrawAt > 20) {
            state.redrawAt = 0;
            redrawAll();
        }
        if (state.noticeUntil && state.clock > state.noticeUntil) {
            state.noticeUntil = 0;
            $("#notice").classList.remove("show");
        }

        placeCamera();
        kit.update(seconds, camera);
        art.update(seconds);

        const at = performance.now();
        if (bridge.pose && at - state.poseAt > 100) {
            state.poseAt = at;
            bridge.pose(
                kit.pose({ x: pose.x, y: pose.y, z: pose.z }, pose.rotation)
            );
        }
        render();
    }

    exposeLocomotionProbe(
        () =>
            state.screen === "arrival" && !leaving.active && booted
                ? walker
                : null,
        () => {
            if (!booted || leaving.active || state.screen === "arrival") return;
            goArrival(null);
        }
    );

    // ---------------------------------------------------------- lifecycle

    async function prepare() {
        const progress = (value, label) => {
            context.loading.progress(value, label);
            $("#boot-text").textContent = label;
        };
        progress(0.1, "Opening the floor…");
        resize();
        // The UI kit's fonts, before anything is drawn on a screen.
        await Promise.race([
            Promise.all([
                document.fonts.load('500 32px "Space Grotesk"'),
                document.fonts.load('400 32px "Space Grotesk"'),
                document.fonts.load('400 32px "Space Mono"'),
            ]).catch(() => {}),
            new Promise((r) => setTimeout(r, 3000)),
        ]);
        hall = await createHall({
            width: size.w * graphics.pixelRatio,
            height: size.h * graphics.pixelRatio,
            quality: graphics.pixelRatio < 1 ? 0.5 : 1,
        });
        scene.add(hall.group);
        art = createArt();
        scene.add(art.group);
        for (const [name, spec] of Object.entries(SCREENS)) {
            const screen = createScreen(name, spec, DRAW[name]);
            screens.set(name, screen);
            scene.add(screen.mesh);
        }
        progress(0.3, "Reading the exchange…");
        let arrived;
        const firstLive = new Promise((r) => (arrived = r));
        feedReader = createFeed({
            url: config.feed || null,
            sample: () => sampleFeed(),
            onFeed(feed, live) {
                state.feed = feed;
                state.live = live;
                $("#sample").hidden = live;
                if (live) arrived();
                redrawAll();
            },
        });
        if (bridge.lastData) feedReader.push(bridge.lastData);
        // In the site the page passes the feed on; give it a moment.
        await Promise.race([
            Promise.all([feedReader.start(), firstLive]),
            new Promise((r) =>
                setTimeout(r, config.feed || config.embedded ? 800 : 0)
            ),
        ]);
        feedReader.fallback();
        redrawAll();
        // The lobby's own walk, run, jump and emotes.
        const json = (url) => () =>
            fetch(url, { signal }).then((r) => r.json());
        kit = createAvatarKit({
            services,
            motion: json(locomotionUrl),
            emotes: json(emotesUrl),
            load: (bytes) => {
                if (!ktx) {
                    const manager = new THREE.LoadingManager();
                    manager.setURLModifier((resource) =>
                        resource.endsWith("basis_transcoder.js")
                            ? basisScript
                            : resource.endsWith("basis_transcoder.wasm")
                            ? basisWasm
                            : resource
                    );
                    ktx = new KTX2Loader(manager)
                        .setTranscoderPath("/")
                        .setWorkerLimit(1);
                    ktx.detectSupport(renderer);
                }
                return loadVRM(bytes, { ktx2: ktx });
            },
            height: HEIGHT,
            heading: Math.PI,
            // The kit's stand-in, with the visitor's name, until it loads.
            standIn: true,
            signal,
        });
        player.add(kit.self.root);
        scene.add(player, kit.group);
        sound = createSound(context.audio);
        progress(0.6, "Finding your avatar…");
        setScreen("boot");
        placePlayer(walker.state);
        placeCamera();
        renderer.compile(scene, camera);
        await Promise.race([
            kit.loadSelf(),
            new Promise((r) => setTimeout(() => r(false), 15000)),
        ]);
        progress(1, "Ready");
        booted = true;
        bindPointer();
        render();
    }

    function enter(continuity) {
        trip = continuity.trip ?? null;
        state.came = continuity.arrival?.from === "lobby" ? "lobby" : "direct";
        $("#title-lobby").hidden = !config.embedded;
        $("#title-go").addEventListener("click", () => goArrival(null));
        const lobby = () =>
            services.call("travel", "lobby", null, signal).catch(() => {});
        $("#title-lobby").addEventListener("click", lobby);

        goArrival(state.came === "lobby" ? continuity.arrival.view : null);
        if (state.came !== "lobby" && !config.check && !config.look)
            setScreen("title");
        // ?look=<screen>: arrive looking at one screen (a shared link).
        if (SCREENS[config.look]) {
            const s = SCREENS[config.look];
            const at = keepInHall({
                x: s.x + Math.sin(s.yaw) * 4,
                z: s.z + Math.cos(s.yaw) * 4,
            });
            walker.place({ ...at, y: 0, rotation: s.yaw });
            lookAt(config.look);
            state.focusBlend = 1;
        }
        resize();
        render();
    }

    /** A member arrived in the party's room or left it. */
    function party(next) {
        trip = next;
    }

    bridge.peers = (players) => {
        const before = kit?.others.size ?? 0;
        kit?.setPeers(players);
        if ((kit?.others.size ?? 0) > before) shared.greet();
    };
    bridge.receive = (from, data) => shared.receive(data);
    bridge.data = (data) => feedReader?.push(data);
    bridge.wear = (ref) => kit?.wear(ref);
    bridge.entered = () => kit?.arrival.enter();
    bridge.stageDeparture = stageDeparture;
    bridge.redraw = () => {
        if (!booted) return;
        resize();
        placeCamera();
        render();
    };

    function suspend() {
        return { screen: state.screen };
    }
    function restore() {}

    function inputPaused(paused) {
        state.inputPaused = paused;
        if (paused) walker.place({});
    }

    function inspect() {
        const facts = kit ? kit.inspect() : {};
        const feet = walker.state;
        const middle = new THREE.Vector3(feet.x, HEIGHT * 0.5, feet.z).project(
            camera
        );
        const ui = shared.state;
        return {
            booted,
            screen: state.screen,
            position: [round2(feet.x), round2(feet.z)],
            arrival:
                state.screen === "arrival" && kit
                    ? describeArrival({
                          camera: camera.position,
                          fov: camera.fov,
                          avatar: { x: feet.x, y: 0, z: feet.z },
                          avatarForward: {
                              x: -Math.sin(feet.rotation),
                              z: -Math.cos(feet.rotation),
                          },
                          avatarHeight: HEIGHT,
                          crouched: kit.arrival.crouch > 0,
                          handsEmpty: kit.arrival.handsEmpty,
                      })
                    : null,
            came: state.came,
            standing: kit ? kit.arrival.crouch === 0 : false,
            walked: state.walked > 0.5,
            partySize: trip ? trip.size : 1,
            feed: state.feed ? (state.live ? "live" : "sample") : "none",
            screens: screens.size,
            focus: state.focus ?? "",
            looking: Boolean(state.focus),
            near: state.screen === "arrival" ? nearestScreen() ?? "" : "",
            tab: ui.tab,
            basket: ui.basket.length,
            clicks: state.clicks,
            leaving: leaving.active,
            ...facts,
            avatarSelf:
                facts.avatarSelf === "none" ? "stand-in" : facts.avatarSelf,
            avatarSelfInFrame:
                facts.avatarSelf === "none"
                    ? Math.abs(middle.x) <= 1 &&
                      Math.abs(middle.y) <= 1 &&
                      middle.z < 1
                    : facts.avatarSelfInFrame,
        };
    }

    function dispose() {
        feedReader?.dispose();
        sound?.dispose();
        kit?.dispose();
        art?.dispose();
        hall?.dispose();
        for (const screen of screens.values()) screen.dispose();
        ktx?.dispose();
        veil.geometry.dispose();
        veil.material.dispose();
        renderer.dispose();
        for (const key of [
            "peers",
            "receive",
            "entered",
            "stageDeparture",
            "redraw",
            "wear",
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
