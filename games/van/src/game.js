// Road Van as a lifecycle game (docs/games/contract.md), a world: the
// visitor walks round a camper van at a roadside camp with their party,
// looks in through its open doors and talks over the page's voice and
// chat. Five residents live there: procedural figures whose mouths follow
// their speech, who blink, look at whoever talks and use their hands
// (src/people.ts). Drawn with WebGPU (WebGL2 where the browser has no
// WebGPU) in the look kit's toon look.
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { createAvatarKit, lobbyMotionSource } from "@oncyber/avatar-kit";
import locomotionUrl from "@oncyber/avatar-kit/motion/locomotion.json?url";
import emotesUrl from "@oncyber/avatar-kit/motion/emotes.json?url";
import coreUrl from "@oncyber/avatar-kit/motion/lobby-core.lcp?url";
import airUrl from "@oncyber/avatar-kit/motion/lobby-air.lcp?url";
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
import {
    addLookLights,
    createLook,
    followShadow,
    HAZE,
} from "@oncyber/kit-look/webgpu";
import * as worldModule from "./world.ts";
import * as peopleModule from "./people.ts";
import * as residentsModule from "./residents.js";
import { createSound } from "./sound.js";

/**
 * What the host and the game hand each other outside the lifecycle: the
 * host sets `pose` (the visitor's pose to the room) and `config` before the
 * game is made; the game sets the rest.
 */
export const bridge = { pose: null, config: {} };

const HEIGHT = 1.75;
const FADE_SECONDS = 0.4;
const AVATAR_LAYER = 1;
/** On the road side, behind the van, its open back doors ahead (down -z). */
const SPAWN = { x: 0.6, z: 7.2 };
const FACING = 0;
/** The camp's edge, from the van. */
const CAMP_RADIUS = 40;
const BODY = 0.35;
/** What the visitor can't walk through: [x0, z0, x1, z1]. */
const SOLIDS = [
    [-1.3, -2.85, 1.3, 2.7], // the van
    [-2.25, 2.4, -1.0, 3.5], // its left back door, swung open
    [1.0, 2.4, 2.25, 3.5], // its right back door
    [3.05, 0.05, 4.15, 1.15], // the fire
    [4.5, 0.7, 5.25, 1.45], // a chair
    [3.35, 1.65, 4.05, 2.35], // the other chair
    [4.1, -0.85, 4.9, -0.15], // the cooler
];
/** The doors to look in at: where to stand, and the camera inside. */
const DOORS = {
    back: {
        at: { x: 0, z: 3.7 },
        position: new THREE.Vector3(-0.28, 1.38, 1.2),
        target: new THREE.Vector3(-0.3, 1.5, -0.9),
        fov: 66,
    },
    side: {
        at: { x: 2.0, z: 0.3 },
        position: new THREE.Vector3(1.75, 1.55, 0.35),
        target: new THREE.Vector3(-0.6, 1.25, -0.25),
        fov: 62,
    },
};
const REACH = 4;

const $ = (selector) => document.querySelector(selector);
const round2 = (value) => Math.round(value * 100) / 100;

/** Keep a point on the camp's ground and out of the van and the props. */
export function keepInCamp(p) {
    const r = Math.hypot(p.x, p.z);
    if (r > CAMP_RADIUS) {
        p.x *= CAMP_RADIUS / r;
        p.z *= CAMP_RADIUS / r;
    }
    for (const [x0, z0, x1, z1] of SOLIDS) {
        const ax = x0 - BODY,
            az = z0 - BODY,
            bx = x1 + BODY,
            bz = z1 + BODY;
        if (p.x <= ax || p.x >= bx || p.z <= az || p.z >= bz) continue;
        const out = [
            [p.x - ax, "x", ax],
            [bx - p.x, "x", bx],
            [p.z - az, "z", az],
            [bz - p.z, "z", bz],
        ].sort((a, b) => a[0] - b[0])[0];
        p[out[1]] = out[2];
    }
    return p;
}

/**
 * A visitor's avatar for WebGPU: the glTF materials it carries, not
 * three-vrm's MToon (a WebGL shader), as the lobby draws it.
 */
async function loadAvatar(bytes) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.register((parser) => {
        const plugin = new VRMLoaderPlugin(parser);
        plugin.mtoonMaterialPlugin.getMaterialType = () => null;
        plugin.mtoonMaterialPlugin.extendMaterialParams = async () => {};
        return plugin;
    });
    const gltf = await loader.parseAsync(bytes, "");
    const vrm = gltf.userData.vrm;
    if (!vrm?.humanoid?.getNormalizedBoneNode("hips")) {
        VRMUtils.deepDispose(gltf.scene);
        throw new Error("NOT_A_VRM");
    }
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
    });
    vrm.dispose = () => VRMUtils.deepDispose(vrm.scene);
    return vrm;
}

/**
 * The modules an edit can swap while the game runs: the van and camp, the
 * people, and who sits where. Served by the game's dev server
 * (`npm run dev`, then /games/van?live=14760 on the site in development),
 * an edit to one of them is put in place between two frames; anything
 * else (this file, the kits) reloads the frame.
 */
const live = {
    world: worldModule,
    people: peopleModule,
    residents: residentsModule,
    swap: null,
};
if (import.meta.hot)
    import.meta.hot.accept(
        ["./world.ts", "./people.ts", "./residents.js"],
        ([world, people, residents]) => {
            if (!live.swap) return import.meta.hot.invalidate();
            live.swap({ world, people, residents });
        }
    );

export default function createGame(context) {
    const { graphics, services, signal } = context;
    const config = bridge.config;

    // The residents' files are bundled beside the game (public/models), and
    // the figure asks for them where the site serves them: /models/...
    THREE.DefaultLoadingManager.setURLModifier((url) =>
        url.startsWith("/models/") ? `.${url}` : url
    );

    /** The renderer, made in prepare once we know whether WebGPU is real. */
    let renderer = null;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(HAZE.color, 40, 260);
    const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 700);
    const size = { w: 0, h: 0 };
    let look = null;

    let van = null,
        kit = null,
        sound = null,
        shadow = null,
        talk = null,
        booted = false,
        trip = null,
        follow = createFollowCamera({ yaw: FACING, scale: HEIGHT / 1.8 });
    const people = [];
    let clips = null;

    /** The residents, made again from the current modules. */
    function makePeople() {
        for (const person of people) person.dispose();
        people.length = 0;
        for (const spec of live.residents.residents(van))
            people.push(
                live.people.createPerson(
                    scene,
                    { outfit: "stagehand", ...spec },
                    clips
                )
            );
        talk = live.people.conversations(people);
    }

    /** Points the residents at the current van's seats and mugs. */
    function rebindPeople() {
        const specs = live.residents.residents(van);
        for (const person of people) {
            const next = specs.find((spec) => spec.name === person.spec.name);
            if (!next) continue;
            const mug = person.spec.mug;
            Object.assign(person.spec, next);
            if (next.mug && next.mug !== mug && person.avatar.vrm)
                person.avatar.hold("right", next.mug, {
                    grip: "handle",
                    radius: 0.012,
                });
        }
    }

    /** An edit from the dev server, put in place between two frames. */
    function swap(changed) {
        const started = performance.now();
        try {
            if (changed.people) live.people = changed.people;
            if (changed.residents) live.residents = changed.residents;
            if (changed.world) {
                const next = changed.world.buildVan(scene);
                van.dispose();
                van = next;
                live.world = changed.world;
                state.lampDrawn = false;
            }
            if (changed.people || changed.residents) makePeople();
            else if (changed.world) rebindPeople();
            const what = [
                changed.world && "the van",
                changed.people && "the people",
                changed.residents && "who sits where",
            ].filter(Boolean);
            const ms = Math.round(performance.now() - started);
            console.info(`[van] swapped ${what.join(", ")} in ${ms} ms`);
            notice(`Updated ${what.join(" and ")} live`);
        } catch (error) {
            // A broken edit leaves the game as it was; the next save tries again.
            console.error("[van] live edit failed", error);
            notice("That edit didn't apply; the last version keeps running");
        }
    }
    const phone = /Mobi|Android/i.test(navigator.userAgent);
    const player = new THREE.Group();
    const visitorHead = new THREE.Object3D();
    const walker = createWalker(
        { ...SPAWN, rotation: FACING },
        { scale: HEIGHT / 1.8, constrain: keepInCamp }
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
        // Looking in through a door: which, and how far the camera has come.
        focus: null,
        lastFocus: null,
        lampDrawn: false,
        focusBlend: 0,
    };
    const leaving = { active: false, t: 0, done: null, marked: false };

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

    function hint() {
        const near = nearestDoor();
        $("#hint").textContent = state.focus
            ? "Walk or press E to step back"
            : near
            ? "Press E to look in"
            : "Walk round the van and look in through the doors";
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

    /** The door the visitor stands at, if any. */
    function nearestDoor() {
        const feet = walker.state;
        let best = null,
            distance = REACH;
        for (const [name, door] of Object.entries(DOORS)) {
            const d = Math.hypot(feet.x - door.at.x, feet.z - door.at.z);
            if (d < distance) {
                distance = d;
                best = name;
            }
        }
        return best;
    }

    function lookIn(name) {
        state.focus = name;
        sound?.focus();
        hint();
    }

    // ------------------------------------------------------------ frame

    function resize() {
        const w = Math.max(1, Math.round(graphics.width));
        const h = Math.max(1, Math.round(graphics.height));
        if (!renderer || (w === size.w && h === size.h)) return false;
        size.w = w;
        size.h = h;
        if (look) look.resize(w, h, graphics.pixelRatio);
        else {
            renderer.setPixelRatio(graphics.pixelRatio);
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        }
        return true;
    }

    const followed = {
        position: new THREE.Vector3(),
        target: new THREE.Vector3(),
        fov: 58,
    };
    function placeCamera() {
        const feet = walker.state;
        applyCameraPose(
            camera,
            cameraPose(follow, { x: feet.x, y: 0, z: feet.z }, size.w || 1280)
        );
        followed.fov = camera.fov;
        if (!state.focus && state.focusBlend <= 0) return;
        // Ease between following the visitor and looking in.
        followed.position.copy(camera.position);
        camera
            .getWorldDirection(followed.target)
            .multiplyScalar(6)
            .add(camera.position);
        const t =
            state.focusBlend * state.focusBlend * (3 - 2 * state.focusBlend);
        const door = DOORS[state.focus ?? state.lastFocus];
        camera.position.lerpVectors(followed.position, door.position, t);
        camera.lookAt(followed.target.lerp(door.target, t));
        camera.fov = THREE.MathUtils.lerp(followed.fov, door.fov, t);
        camera.updateProjectionMatrix();
    }

    function placePlayer(pose) {
        player.position.set(pose.x, pose.y, pose.z);
        player.rotation.y = pose.rotation + Math.PI;
    }

    /** The scene; while leaving, the camp under a black veil and the avatar alone on top. */
    function render() {
        if (!leaving.active) {
            if (look) look.render();
            else renderer.render(scene, camera);
            return;
        }
        const t = Math.max(0, Math.min(1, leaving.t / FADE_SECONDS));
        const fade = t * t * (3 - 2 * t);
        if (!leaving.marked) {
            leaving.marked = true;
            player.traverse((o) => o.layers.enable(AVATAR_LAYER));
            scene.traverse((o) => o.isLight && o.layers.enable(AVATAR_LAYER));
        }
        renderer.autoClear = true;
        if (fade < 1) {
            renderer.render(scene, camera);
            renderer.autoClear = false;
            veil.material.opacity = fade;
            renderer.render(veilScene, veilCamera);
            renderer.clearDepth();
        } else renderer.setClearColor(0x000000, 1);
        const sky = van?.sky;
        if (sky) sky.visible = false;
        camera.layers.set(AVATAR_LAYER);
        renderer.render(scene, camera);
        camera.layers.set(0);
        if (sky) sky.visible = true;
        renderer.autoClear = true;
        if (fade >= 1 && leaving.done) {
            const done = leaving.done;
            leaving.done = null;
            done(departureShot());
        }
    }
    const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicNodeMaterial({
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

    /** Leaving: standing still in third person, the camp fading to black around the avatar. */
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
                    const near = nearestDoor();
                    if (near) lookIn(near);
                    else notice("Walk up to an open door to look in");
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
        // Walking off steps back from the door.
        if (moving && state.focus) {
            state.focus = null;
            hint();
        }
        if (state.focus) state.lastFocus = state.focus;
        state.focusBlend = Math.max(
            0,
            Math.min(
                1,
                state.focusBlend + (state.focus ? seconds : -seconds) * 1.6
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
        if (screen === "arrival") {
            state.walked += Math.hypot(
                walker.state.x - from.x,
                walker.state.z - from.z
            );
            if (moving) hint();
        }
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

        if (state.noticeUntil && state.clock > state.noticeUntil) {
            state.noticeUntil = 0;
            $("#notice").classList.remove("show");
        }

        placeCamera();
        kit.update(seconds, camera);

        // The residents: who talks, then each face, gaze and pair of hands.
        // They notice the visitor's head, not the camera, when close.
        visitorHead.position.set(pose.x, pose.y + HEIGHT * 0.93, pose.z);
        van.update(state.clock);
        talk.update(state.clock);
        const world = {
            people,
            camera: visitorHead,
            speaker: talk.speaker,
        };
        for (const person of people) person.update(state.clock, seconds, world);
        shadow.update(player.position);
        // The lamp's shadow is six more drawings of the scene: only while
        // the camera is close enough to see inside.
        const close =
            state.focusBlend > 0 ||
            Math.hypot(camera.position.x, camera.position.z - 0.5) < 6;
        const lampShadow = van.lampLight.shadow;
        lampShadow.autoUpdate = close && !phone;
        // Drawn once regardless, so it is never an empty map.
        if (!state.lampDrawn) lampShadow.needsUpdate = state.lampDrawn = true;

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
        progress(0.05, "Parking the van…");
        // A software WebGPU adapter (a browser with no GPU for it) is slower
        // than WebGL2 and loses its device: draw with WebGL2 there.
        let webgl = Boolean(config.webgl);
        if (!webgl && navigator.gpu) {
            const adapter = await navigator.gpu
                .requestAdapter()
                .catch(() => null);
            webgl = !adapter || Boolean(adapter.info?.isFallbackAdapter);
        }
        renderer = new THREE.WebGPURenderer({
            canvas: graphics.canvas,
            antialias: false,
            powerPreference: "high-performance",
            forceWebGL: webgl,
        });
        await renderer.init();
        look = createLook(renderer, scene, camera, {
            ink: { width: 0.8, strength: 0.7, fadeNear: 30, fadeFar: 90 },
            tintedInk: 0.55,
            // A small canvas (a check's visit) skips the multisampling.
            msaa: graphics.pixelRatio < 0.5 ? 0 : 4,
        });
        resize();
        const { sun } = addLookLights(scene);
        sun.position.set(14, 22, 10);
        shadow = followShadow(sun, {
            size: 30,
            mapSize: graphics.pixelRatio < 0.5 ? 1024 : 2048,
            distance: 40,
        });
        van = live.world.buildVan(scene);
        progress(0.25, "Lighting the fire…");

        // The lobby's own walk, run, jump and emotes, for the visitor, the
        // party and the residents.
        const json = (url) => () =>
            fetch(url, { signal }).then((r) => r.json());
        const residentClips = await lobbyMotionSource({
            basic: locomotionUrl,
            packs: [coreUrl, airUrl],
            signal,
        })();
        Object.assign(residentClips, await json(emotesUrl)());
        kit = createAvatarKit({
            services,
            motion: json(locomotionUrl),
            emotes: json(emotesUrl),
            load: (bytes) => loadAvatar(bytes),
            height: HEIGHT,
            heading: Math.PI,
            standIn: true,
            signal,
        });
        player.add(kit.self.root);
        scene.add(player, kit.group, visitorHead);
        sound = createSound(context.audio);

        progress(0.45, "Waking the people up…");
        clips = residentClips;
        makePeople();

        progress(0.6, "Finding your avatar…");
        setScreen("boot");
        placePlayer(walker.state);
        placeCamera();
        await Promise.race([
            Promise.all([
                kit.loadSelf(),
                // The residents, so nobody pops in after the first frame.
                new Promise((resolve) => {
                    const wait = () =>
                        people.every((p) => p.avatar.vrm)
                            ? resolve()
                            : setTimeout(wait, 100);
                    wait();
                }),
            ]),
            new Promise((r) => setTimeout(() => r(false), 15000)),
        ]);
        progress(0.9, "Ready");
        await renderer.compileAsync(scene, camera).catch(() => {});
        booted = true;
        live.swap = swap;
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
        // ?look=back|side: arrive looking in at that door (a shared link).
        if (DOORS[config.look]) {
            const door = DOORS[config.look];
            walker.place({
                ...door.at,
                y: 0,
                rotation: config.look === "back" ? 0 : -Math.PI / 2,
            });
            lookIn(config.look);
            state.focusBlend = 1;
        }
        resize();
        render();
    }

    /** A member arrived in the party's room or left it. */
    function party(next) {
        trip = next;
    }

    bridge.peers = (players) => kit?.setPeers(players);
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
            looking: Boolean(state.focus),
            near: state.screen === "arrival" ? nearestDoor() ?? "" : "",
            people: people.filter((p) => p.ready).length,
            talking: people.filter((p) => p.talking > 0.05).length,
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
        live.swap = null;
        sound?.dispose();
        kit?.dispose();
        for (const person of people) person.avatar.dispose();
        shadow?.dispose();
        veil.geometry.dispose();
        veil.material.dispose();
        renderer?.dispose();
        for (const key of [
            "peers",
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
