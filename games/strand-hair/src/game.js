// Strand Hair: a figure wearing strand hair, to turn round and look at.
// Every strand of the groom is its own camera-facing ribbon, drawn in one
// instanced draw (WebGPU, or WebGL2 where there is none); the further the
// camera, the fewer strands and places along them are drawn, so the hair
// costs what it shows. The figure and its hair are the site's own
// (frontend/features/procedural-avatar/figure).
//
// The lifecycle is in the contract page (`oncyber docs contract`): the host
// prepares the game, enters it, owns the clock and passes the declared
// input in as `context.input`, `context.pressed` and `context.deltas`.
import * as THREE from "three/webgpu";
import {
    BODYSUIT,
    FIGURE_URLS,
    STAGEHAND_STYLE,
    STANCES,
    loadFigure,
    standFigure,
    styleWearing,
} from "@oncyber/figure";
import { wearStrands } from "@oncyber/strands";
import { describeArrival, mapArrivalView } from "@oncyber/game-runtime/arrival";
import {
    COLOURS,
    CUTS,
    createOrbit,
    next,
    orbitView,
    stepOrbit,
} from "./lab.js";
import { createSound } from "./sound.js";

/** What the host and the game hand each other outside the lifecycle. */
export const bridge = { config: {} };

const BACKDROP = "#e9e1e4"; // tokens-ok: the lab's own backdrop
const FIGURE_HEIGHT = 1.7;
/**
 * Strands in the groom: on a phone fewer, each drawn wider so the hair
 * covers as much (a phone's screen shows no more than that anyway).
 */
const STRANDS = { desktop: 16000, phone: 9000 };
const device = () =>
    matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";
const round = (n, places = 2) => Number(n.toFixed(places));
/**
 * A visitor from the lobby arrives crouched, as every trip ends: here the
 * figure stands in for their body, crouched in the lobby's last view, and
 * stands up when the page reveals the lab. Then the camera eases in.
 */
const CROUCH = {
    armsDown: [60, 60],
    elbows: [40, 40],
    legsForward: [100, 100],
    knees: [125, 125],
    head: [8, 0],
};
const RISE_SECONDS = 0.7;
const EASE_SECONDS = 1.4;
const smooth = (t) => {
    const x = Math.min(1, Math.max(0, t));
    return x * x * (3 - 2 * x);
};
/** A stance part way from `a` to `b`. */
function between(a, b, t) {
    const out = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const from = a[key] ?? [0, 0];
        const to = b[key] ?? [0, 0];
        out[key] = [0, 1].map((i) => from[i] + (to[i] - from[i]) * t);
    }
    return out;
}

/**
 * Whether this browser's WebGPU is drawn in software (a machine with no
 * GPU, or one blocked): there the strands' buffers fail, and WebGL2, drawn
 * in software too, draws the same picture.
 */
async function softwareGPU() {
    if (!navigator.gpu) return false;
    try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return true;
        const info = adapter.info ?? {};
        return (
            adapter.isFallbackAdapter === true ||
            info.isFallbackAdapter === true ||
            /swiftshader|llvmpipe|software/i.test(
                `${info.vendor} ${info.architecture} ${info.description}`
            )
        );
    } catch {
        return true;
    }
}

export default function createGame(context) {
    const { graphics } = context;
    const $ = (id) => document.getElementById(id);
    const listeners = new AbortController();
    const on = (id, handler) =>
        $(id)?.addEventListener("click", handler, {
            signal: listeners.signal,
        });

    let renderer = null;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BACKDROP);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.03, 60);

    const key = new THREE.DirectionalLight("#ffffff", 0.9 * Math.PI);
    key.position.set(2, 3, 2);
    const rim = new THREE.DirectionalLight("#e7edff", 0.22 * Math.PI); // tokens-ok: scene light
    rim.position.set(-1.6, 1.2, -2);
    const ambient = new THREE.AmbientLight("#ffffff", 0.42 * Math.PI);
    scene.add(key, rim, ambient);
    const floor = new THREE.Mesh(
        new THREE.CircleGeometry(0.9, 64),
        new THREE.MeshLambertMaterial({ color: "#d8ced2" }) // tokens-ok: the lab's floor
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const state = {
        booted: false,
        screen: "boot",
        cut: 0,
        colour: 0,
        growing: false,
        grownMs: 0,
        drawn: { strands: 0, points: 0, triangles: 0 },
        turned: 0,
        zoomed: 0,
        cuts: 0,
        colours: 0,
        came: "direct",
        leaving: false,
        inputPaused: false,
    };
    const orbit = createOrbit();
    let loaded = null; // { vrm, figure }
    let strands = null;
    let headMiddle = [0, 1.6, 0];
    /** Which way the figure faces on z: +1 or -1. */
    let forward = 1;
    let forwardZ = 1;
    /** A lobby arrival: the lobby's camera, how far risen, how far eased. */
    const arriving = { camera: null, crouch: 0, rising: false, ease: 1 };
    let sound = null;

    function resize() {
        if (!renderer) return;
        renderer.setPixelRatio(graphics.pixelRatio);
        renderer.setSize(graphics.width, graphics.height, false);
        camera.aspect = graphics.width / Math.max(1, graphics.height);
        camera.updateProjectionMatrix();
    }

    /** Pose the figure part way between crouched and standing, feet down. */
    function pose(crouch) {
        const { vrm } = loaded;
        standFigure(
            vrm,
            crouch > 0 ? between(STANCES.stand, CROUCH, crouch) : STANCES.stand,
            forwardZ
        );
        vrm.scene.position.y = 0;
        vrm.update(0);
        vrm.scene.updateMatrixWorld(true);
        let lowest = Infinity;
        const at = new THREE.Vector3();
        for (const name of ["leftToes", "rightToes", "leftFoot", "rightFoot"]) {
            const node = vrm.humanoid.getRawBoneNode(name);
            if (node) lowest = Math.min(lowest, node.getWorldPosition(at).y);
        }
        if (crouch > 0 && Number.isFinite(lowest))
            vrm.scene.position.y = -(lowest - feetRest);
        vrm.scene.updateMatrixWorld(true);
    }
    let feetRest = 0;

    function placeCamera() {
        const view = orbitView(orbit, headMiddle, forward);
        camera.position.set(...view.position);
        camera.fov = 40;
        if (arriving.camera && arriving.ease < 1) {
            // From the lobby's view to the lab's, eased.
            const t = smooth(arriving.ease);
            const from = arriving.camera;
            const lerp = (a, b) => a.map((v, i) => v + (b[i] - v) * t);
            camera.position.set(...lerp(from.position, view.position));
            camera.fov = from.fov + (40 - from.fov) * t;
            camera.updateProjectionMatrix();
            camera.lookAt(...lerp(from.target, view.target));
        } else {
            camera.updateProjectionMatrix();
            camera.lookAt(...view.target);
        }
        camera.updateMatrixWorld(true);
        if (strands)
            state.drawn = strands.setView(
                camera,
                graphics.height * graphics.pixelRatio
            );
    }

    function render() {
        renderer?.render(scene, camera);
    }

    function paint() {
        if (!strands) return;
        const colour = COLOURS[state.colour];
        strands.look.root.set(colour.root);
        strands.look.tip.set(colour.tip);
    }

    /** Grow the hair in the cut chosen, in place of what it wore. */
    function grow() {
        const started = performance.now();
        if (strands) {
            strands.mesh.removeFromParent();
            strands.dispose();
            strands = null;
        }
        strands = wearStrands(loaded.figure, {
            grow: { strands: STRANDS[device()], ...CUTS[state.cut].grow },
            // As much cover from fewer strands: wider by the ratio.
            look: { width: 0.00055 * (STRANDS.desktop / STRANDS[device()]) },
        });
        state.grownMs = Math.round(performance.now() - started);
        paint();
    }

    function show() {
        const cut = CUTS[state.cut];
        const colour = COLOURS[state.colour];
        $("look").textContent = `${cut.label} · ${colour.label}`;
        const d = state.drawn;
        const all = strands?.groom.count ?? 0;
        $("drawn").textContent = `${d.strands.toLocaleString(
            "en"
        )} of ${all.toLocaleString("en")} strands · ${Math.round(
            d.triangles / 1000
        ).toLocaleString("en")}k triangles`;
        document.body.classList.toggle("lab", state.screen === "arrival");
        $("hud").classList.toggle("show", state.screen === "arrival");
    }

    function changeCut() {
        state.cut = next(CUTS, state.cut);
        state.cuts++;
        grow();
        sound?.cut();
    }

    function changeColour() {
        state.colour = next(COLOURS, state.colour);
        state.colours++;
        paint();
        sound?.colour();
    }

    // ------------------------------------------------------------ leaving

    function departureShot() {
        const p = (v) => ({ x: v[0], y: v[1], z: v[2] });
        const view = orbitView(orbit, headMiddle, forward);
        return {
            camera: {
                position: p(view.position),
                target: p(view.target),
                fov: camera.fov,
            },
            avatar: {
                feet: { x: 0, y: 0, z: 0 },
                facing: { x: 0, z: forward },
                height: FIGURE_HEIGHT,
            },
        };
    }

    /** The last frame: the figure alone on black, still. */
    function stageDeparture() {
        state.leaving = true;
        state.screen = "leaving";
        scene.background = new THREE.Color("#000000"); // tokens-ok: the lobby's first frame
        floor.visible = false;
        show();
        placeCamera();
        render();
        return Promise.resolve(departureShot());
    }

    // ---------------------------------------------------------- lifecycle

    async function prepare() {
        const progress = (value, label) =>
            context.loading.progress(value, label);
        progress(0.05, "Starting the renderer…");
        renderer = new THREE.WebGPURenderer({
            canvas: graphics.canvas,
            antialias: graphics.pixelRatio >= 1,
            // WebGL2 where WebGPU would run in software (or ?renderer=webgl).
            forceWebGL:
                bridge.config.forceWebGL === true || (await softwareGPU()),
        });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        await renderer.init();
        resize();
        progress(0.2, "Loading the figure…");
        const style = {
            ...styleWearing(STAGEHAND_STYLE, null),
            suit: STAGEHAND_STYLE.suit ?? BODYSUIT,
        };
        loaded = await loadFigure(FIGURE_URLS.male, style);
        const { vrm, figure } = loaded;
        forwardZ = figure.frames.forwardZ;
        // Its front is the way its eyes look: away from +forwardZ.
        forward = -forwardZ;
        scene.add(vrm.scene);
        standFigure(vrm, STANCES.stand, forwardZ);
        vrm.update(0);
        scene.updateMatrixWorld(true);
        {
            const at = new THREE.Vector3();
            feetRest = Infinity;
            for (const name of [
                "leftToes",
                "rightToes",
                "leftFoot",
                "rightFoot",
            ]) {
                const node = vrm.humanoid.getRawBoneNode(name);
                if (node)
                    feetRest = Math.min(feetRest, node.getWorldPosition(at).y);
            }
            if (!Number.isFinite(feetRest)) feetRest = 0;
        }
        const head = vrm.humanoid.getRawBoneNode("head");
        const at = head.getWorldPosition(new THREE.Vector3());
        headMiddle = [at.x, at.y + 0.1, at.z];
        progress(0.6, "Growing the hair, strand by strand…");
        grow();
        sound = createSound(context.audio);
        progress(0.9, "Lighting the hair…");
        placeCamera();
        await renderer.compileAsync(scene, camera);
        progress(1, "Ready");
        state.booted = true;
        render();
    }

    function enter(continuity) {
        state.came = continuity?.arrival?.from === "lobby" ? "lobby" : "direct";
        state.screen = "arrival";
        const view = continuity?.arrival?.view;
        if (state.came === "lobby" && view) {
            // The lobby's last view, round the figure's front.
            const mapped = mapArrivalView(view, {
                cameraYaw: forward > 0 ? 0 : Math.PI,
                avatarHeight: FIGURE_HEIGHT,
            });
            const o = mapped.cameraOffset;
            const t = mapped.cameraTargetOffset;
            arriving.camera = {
                position: [o.x, o.y, o.z],
                target: [t.x, t.y, t.z],
                fov: mapped.fov,
            };
            arriving.crouch = 1;
            arriving.ease = 0;
            // The lab's camera starts in front, a little round.
            orbit.yaw = 0.35;
            pose(1);
        }
        $("lobby").hidden = !bridge.config.embedded;
        on("lobby", () => bridge.leave?.());
        on("cut", changeCut);
        on("colour", changeColour);
        sound?.start();
        show();
        placeCamera();
        render();
    }

    function update(seconds) {
        resize();
        if (state.leaving || !state.booted) return render();
        if (arriving.rising && arriving.crouch > 0) {
            arriving.crouch = Math.max(
                0,
                arriving.crouch - seconds / RISE_SECONDS
            );
            pose(smooth(arriving.crouch));
        } else if (arriving.rising && arriving.ease < 1)
            arriving.ease = Math.min(1, arriving.ease + seconds / EASE_SECONDS);
        // Still until the lobby lets go: the trip ends crouched.
        const still = arriving.crouch > 0;
        const { input, pressed, deltas } = context;
        if (!state.inputPaused && !still) {
            if (pressed.cut) changeCut();
            if (pressed.colour) changeColour();
            if (pressed.lobby && bridge.config.embedded) bridge.leave?.();
        }
        const held =
            state.inputPaused || still
                ? { hold: true }
                : {
                      turn:
                          (input.right ?? 0) -
                          (input.left ?? 0) +
                          (input.lookX ?? 0),
                      zoom:
                          (input.closer ?? 0) -
                          (input.further ?? 0) -
                          (input.lookY ?? 0) * 0.5,
                      dragX: deltas.lookX ?? 0,
                      dragY: deltas.lookY ?? 0,
                  };
        const before = { yaw: orbit.yaw, distance: orbit.distance };
        stepOrbit(orbit, seconds, held);
        if (orbit.idle === 0) {
            state.turned += Math.abs(
                Math.atan2(
                    Math.sin(orbit.yaw - before.yaw),
                    Math.cos(orbit.yaw - before.yaw)
                )
            );
            state.zoomed += Math.abs(
                Math.log(orbit.distance / before.distance)
            );
        }
        loaded.vrm.update(seconds);
        placeCamera();
        show();
        render();
    }

    function suspend() {
        sound?.pause(true);
        return { cut: state.cut, colour: state.colour };
    }

    function restore() {
        sound?.pause(false);
    }

    function inputPaused(paused) {
        state.inputPaused = paused;
    }

    function inspect() {
        return {
            booted: state.booted,
            screen: state.screen,
            came: state.came,
            // Where the visitor is: the camera, on the floor plan.
            position: [round(camera.position.x), round(camera.position.z)],
            // The figure stands in for the visitor's body on arrival.
            arrival:
                state.screen === "arrival"
                    ? describeArrival({
                          camera: camera.position,
                          fov: camera.fov,
                          avatar: { x: 0, y: 0, z: 0 },
                          avatarForward: { x: 0, z: forward },
                          avatarHeight: FIGURE_HEIGHT,
                          crouched: arriving.crouch > 0,
                          handsEmpty: true,
                      })
                    : null,
            cut: CUTS[state.cut].id,
            colour: COLOURS[state.colour].id,
            cutsChanged: state.cuts,
            coloursChanged: state.colours,
            strands: strands?.groom.count ?? 0,
            grown: (strands?.groom.count ?? 0) === STRANDS[device()],
            drawnStrands: state.drawn.strands,
            triangles: state.drawn.triangles,
            grownMs: state.grownMs,
            distance: round(orbit.distance),
            yaw: round(orbit.yaw),
            turned: state.turned > 0.3,
            zoomed: state.zoomed > 0.1,
            closeUp: orbit.distance < 1,
            leaving: state.leaving,
            backend: renderer?.backend?.isWebGPUBackend ? "webgpu" : "webgl2",
        };
    }

    function dispose() {
        listeners.abort();
        sound?.dispose();
        strands?.dispose();
        floor.geometry.dispose();
        floor.material.dispose();
        loaded?.vrm.scene.traverse((o) => {
            o.geometry?.dispose();
            for (const m of [].concat(o.material ?? [])) m.dispose();
        });
        renderer?.dispose();
        for (const key of ["stageDeparture", "redraw", "entered"])
            delete bridge[key];
    }

    bridge.stageDeparture = stageDeparture;
    // The page revealed the lab (`entered`): the figure stands up.
    bridge.entered = () => {
        arriving.rising = true;
    };
    bridge.redraw = () => {
        if (!state.booted) return;
        resize();
        placeCamera();
        render();
    };

    return {
        prepare,
        enter,
        update,
        suspend,
        restore,
        dispose,
        inspect,
        inputPaused,
    };
}
