// Face Lab: the visitor's face, worn by a figure. The page tracks the face
// (docs/games/media.md, `face`: expression weights and the head's pose,
// never the picture); this draws the figure's head and shoulders and moves
// its face, eyes and neck to match. With no camera on, a demo face plays.
//
// This module is the game's live entry (docs/games/live.md): a new version
// of it swaps in without reloading. What every version reuses, the
// renderer, the loaded figure and the page's media link, is `kept`.
import * as THREE from "three/webgpu";
import {
    BODYSUIT,
    FIGURE_URLS,
    STAGEHAND_STYLE,
    STANCES,
    DEFAULT_HAIR,
    blinkAt,
    loadFigure,
    standFigure,
    wearHair,
} from "@oncyber/figure";
import { kept } from "@oncyber/game-runtime/live";
import { connectMedia } from "@oncyber/game-runtime/media";
import {
    WRITTEN,
    withRest,
    OPENING,
    REST,
    TUNING,
    conjugate,
    createFaceState,
    headTurn,
    multiply,
    torsoTurn,
    pivotOf,
    idleMotion,
    partOf,
    quatOfMatrix,
    readInto,
    restLips,
    stepFace,
} from "./face.js";
import { demoFace } from "./demo.js";
import {
    applyLips,
    buildLipShapes,
    buildLipTrack,
    lipCurves,
    morphSum,
    trackLips,
} from "./lips.js";

/**
 * How far the figure moves for each metre the visitor's head does: across
 * and up as much, toward and away more, so leaning back reads on screen.
 */
const PLACE = { across: 1, up: 1, depth: 2.5, nearest: 0.8, farthest: 1.4 };

/** The figure as it is worn here: the lobby's stagehand, in its bodysuit. */
const STYLE = { ...STAGEHAND_STYLE, suit: BODYSUIT };
/** Head and shoulders: how far the camera stands, and its lens. */
/**
 * The face fills the view: at least `tall` metres of it top to bottom and
 * `wide` across (a phone held upright is the narrow case), seen from
 * `distance`, centred `raise` above the head bone (between eyes and mouth).
 */
const FRAMING = { distance: 2.0, tall: 0.46, wide: 0.38, raise: 0.035 };

/** The figure, loaded once for the frame, with its rest pose noted. */
function keptFigure() {
    return kept("face-lab:figure", () =>
        loadFigure(FIGURE_URLS.male, STYLE, { form: "full" }).then(
            async (loaded) => {
                const { vrm, figure } = loaded;
                standFigure(vrm, STANCES.stand, figure.frames.forwardZ);
                // Where each bone the face lab turns rests: every version
                // turns from here, never from what the last one left.
                const bones = {};
                for (const name of ["chest", "neck", "head"]) {
                    const node = vrm.humanoid.getNormalizedBoneNode(name);
                    if (node)
                        bones[name] = { node, rest: node.quaternion.clone() };
                }
                return { ...loaded, bones };
            }
        )
    );
}

/**
 * The lips modelled on the face mesh: its untouched positions (kept for
 * the frame, so no version takes a moved mouth for its rest), the shapes
 * built from them and the figure's own morphs, and the live positions.
 */
function lipRigs(root) {
    // The face's skin and, apart, the inside of the mouth: both carry the
    // mouth shapes, both follow the lips.
    const meshes = [];
    root.traverse((mesh) => {
        const names = Object.keys(mesh.morphTargetDictionary ?? {});
        if (names.some((name) => name.endsWith("Fcl_MTH_A"))) meshes.push(mesh);
    });
    return meshes.map(lipRig).filter(Boolean);
}

function lipRig(face) {
    const positions = face?.geometry.attributes.position;
    if (!positions || positions.isInterleavedBufferAttribute) return null;
    const rest = kept(`face-lab:lip-rest:${face.uuid}`, () =>
        Float32Array.from(positions.array)
    );
    const dictionary = face.morphTargetDictionary;
    const morph = (name) => {
        const key = Object.keys(dictionary).find((k) =>
            k.endsWith(`Fcl_${name}`)
        );
        return key == null
            ? null
            : face.geometry.morphAttributes.position[dictionary[key]].array;
    };
    const shapes = buildLipShapes(rest, morph);
    // Each of the mesh's morphs, by its slot, for taking the mouth's back
    // out where the visitor's own lips rule; and the resting face's share.
    const all = face.geometry.morphAttributes.position.map((m) => m.array);
    const base = new Float32Array(shapes.verts.length * 3);
    morphSum(
        base,
        shapes.verts,
        Object.entries(REST)
            .filter(([name]) => name.startsWith("MTH_") && morph(name))
            .map(([name, w]) => [morph(name), w])
    );
    return {
        mesh: face,
        positions,
        rest,
        shapes,
        track: buildLipTrack(rest, morph("MTH_A"), shapes.verts),
        /** The open shape's slot: the GPU keeps it, it parts the lips. */
        openSlot: Object.entries(dictionary).find(([key]) =>
            key.endsWith("Fcl_MTH_A")
        )?.[1],
        all,
        base,
        cancel: new Float32Array(base.length),
    };
}

/** The figure's lips on the visitor's own (lips.js), this frame. */
function followLips(lips, face, mirror) {
    const influences = lips.mesh.morphTargetInfluences;
    morphSum(
        lips.cancel,
        lips.shapes.verts,
        lips.all.map((array, slot) => [
            array,
            slot === lips.openSlot ? 0 : influences[slot],
        ])
    );
    for (let i = 0; i < lips.cancel.length; i++) lips.cancel[i] -= lips.base[i];
    const curves = lipCurves(face.lipPoints, face.lipRest, {
        mirror,
        gain: TUNING.lipGain,
        depth: TUNING.lipDepth,
        opening: false,
    });
    trackLips(
        lips.positions.array,
        lips.rest,
        lips.shapes,
        lips.track,
        curves,
        lips.cancel
    );
}

/** The figure's face morphs: for each mesh, the index of each name. */
function morphSlots(root) {
    const slots = [];
    root.traverse((mesh) => {
        const dictionary = mesh.morphTargetDictionary;
        if (!dictionary || !mesh.morphTargetInfluences) return;
        const index = {};
        for (const [key, at] of Object.entries(dictionary)) {
            const found = /Fcl_(.+)$/.exec(key);
            if (found) index[found[1]] = at;
        }
        if (Object.keys(index).length) slots.push({ mesh, index });
    });
    return slots;
}

export default function createGame(context) {
    const { graphics, loading } = context;
    const listeners = new AbortController();
    const on = (target, type, handler) =>
        target?.addEventListener(type, handler, { signal: listeners.signal });
    const $ = (id) => document.getElementById(id);

    const { renderer, ready } = kept("face-lab:renderer", () => {
        const renderer = new THREE.WebGPURenderer({
            canvas: graphics.canvas,
            antialias: true,
        });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        return { renderer, ready: renderer.init() };
    });
    const media = kept("face-lab:media", () => connectMedia());
    /** For looking at one face held still (set from the console). */
    const probe = kept("face-lab:probe", () => ({ reading: null }));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f2e3cf"); // tokens-ok: the world's own backdrop
    const key = new THREE.DirectionalLight("#ffffff", 1.6);
    key.position.set(0.8, 1.6, 2.4);
    scene.add(new THREE.HemisphereLight("#ffffff", "#8a7f86", 1.4), key); // tokens-ok: scene light
    const camera = new THREE.PerspectiveCamera(12, 1, 0.05, 50);

    const face = createFaceState();
    const settings = { mirror: true, demo: true, split: true };
    /**
     * The visitor's own picture beside the figure (V), to compare the two
     * faces. It is drawn here and goes nowhere else: the game has no
     * network.
     */
    const own = kept("face-lab:own-picture", () => {
        const canvas = document.createElement("canvas");
        canvas.setAttribute("aria-hidden", "true");
        Object.assign(canvas.style, {
            position: "fixed",
            left: "0",
            top: "0",
            width: "50%",
            height: "100%",
            pointerEvents: "none",
            display: "none",
        });
        graphics.canvas.after(canvas);
        return canvas;
    });
    /** Whether the two faces are side by side now. */
    const split = () => settings.split && state.camera === "on";
    let calibration = null; // { rest: quat, baseline: shapes }
    let latest = null; // the page's last reading
    let readingAt = 0;
    let loaded = null;
    let slots = [];
    /** The lip rig of each mesh the mouth is made of (lips.js). */
    let lipRigList = [];
    let lipsFollowed = false;
    /** Where the camera looks: the head at rest, so the figure can move. */
    const aim = new THREE.Vector3();
    let forward = 1;
    let elapsed = 0;
    let state = media.state;
    let stops = [];

    function fit() {
        const { width, height } = graphics;
        renderer.setPixelRatio(graphics.pixelRatio);
        renderer.setSize(width, height, false);
        // Side by side, the figure has the right half.
        const half = split();
        const wide = half ? width / 2 : width;
        renderer.setViewport(half ? width / 2 : 0, 0, wide, height);
        renderer.setScissor(half ? width / 2 : 0, 0, wide, height);
        renderer.setScissorTest(half);
        own.style.display = half ? "block" : "none";
        camera.aspect = wide / Math.max(1, height);
        const span = Math.max(FRAMING.tall, FRAMING.wide / camera.aspect);
        camera.fov = THREE.MathUtils.radToDeg(
            2 * Math.atan(span / 2 / FRAMING.distance)
        );
        camera.updateProjectionMatrix();
    }

    function frame() {
        // The face in the middle, the shoulders' tops at the bottom edge.
        const head = loaded.bones.head.node;
        const at = aim.clone();
        at.y += FRAMING.raise;
        camera.position.set(at.x, at.y, at.z + forward * FRAMING.distance);
        camera.lookAt(at);
    }

    /** The visitor's picture, filling the left half, mirrored as set. */
    function drawOwn(frame) {
        const ratio = graphics.pixelRatio || 1;
        const w = Math.round(own.clientWidth * ratio);
        const h = Math.round(own.clientHeight * ratio);
        if (!w || !h) return;
        if (own.width !== w || own.height !== h) {
            own.width = w;
            own.height = h;
        }
        const g = own.getContext("2d");
        const scale = Math.max(w / frame.width, h / frame.height);
        const dw = frame.width * scale;
        const dh = frame.height * scale;
        g.save();
        if (settings.mirror) {
            g.translate(w, 0);
            g.scale(-1, 1);
        }
        g.drawImage(frame, (w - dw) / 2, (h - dh) / 2, dw, dh);
        g.restore();
    }

    function show() {
        const camera = state.face;
        const intro = $("intro");
        const button = $("use-camera");
        const status = $("status");
        if (intro) intro.hidden = camera === "on";
        if (button) {
            button.disabled = camera === "asking";
            button.textContent =
                camera === "asking"
                    ? "Waiting for the camera…"
                    : camera === "denied" || camera === "unavailable"
                    ? "Try the camera again"
                    : "Use my camera";
        }
        if (status)
            status.textContent =
                camera === "on"
                    ? `${
                          latest ? "Tracking" : "Looking for your face"
                      } · C calibrate · M ${
                          settings.mirror ? "mirror on" : "mirror off"
                      } · V ${
                          !settings.split
                              ? "figure only"
                              : state.camera === "on"
                              ? "side by side"
                              : "side by side (no picture: reload the page)"
                      }`
                    : camera === "denied"
                    ? "The camera is off · showing a demo face"
                    : camera === "unavailable"
                    ? "No camera here · showing a demo face"
                    : "Demo face · turn your camera on to wear it";
    }

    function calibrate() {
        if (!latest) return;
        calibration = {
            rest: conjugate(quatOfMatrix(latest.matrix)),
            baseline: { ...latest.shapes },
        };
        // Where the visitor sits now is where the figure stands, and how
        // their shoulders sit is square.
        face.placeRest = pivotOf(latest.matrix);
        restLips(face, latest.lips);
        face.torsoRest = latest.body?.shoulders
            ? conjugate(torsoTurn(latest.body.shoulders, { mirror: false }))
            : null;
    }

    /** The figure's head turn in its own frame (it may face -z). */
    const facing = (q) => (forward > 0 ? q : [-q[0], q[1], -q[2], q[3]]);

    function pose(seconds) {
        const tracking = state.face === "on";
        const reading = probe.reading
            ? probe.reading
            : tracking && latest && elapsed - readingAt < 0.5
            ? latest
            : !tracking && settings.demo
            ? demoFace(elapsed)
            : null;
        readInto(face, reading, {
            mirror: settings.mirror,
            baseline: reading === latest ? calibration?.baseline : null,
            rest: null,
        });
        // Only a real face moves the figure about; the demo stays put.
        if (reading !== latest) {
            face.placeRest = null;
            face.placeTarget = [0, 0, 0];
        }
        if (reading && reading === latest && calibration) {
            // From the calibrated rest, not the camera's straight ahead.
            face.headTarget = headTurn(latest.matrix, {
                mirror: settings.mirror,
                rest: calibration.rest,
            });
        }
        stepFace(face, seconds);
        // With no face to follow, it still blinks.
        if (!reading) {
            const blink = blinkAt(elapsed);
            face.morphs.EYE_Close_L = Math.max(face.morphs.EYE_Close_L, blink);
            face.morphs.EYE_Close_R = Math.max(face.morphs.EYE_Close_R, blink);
        }
        // The head's turn, shared from the chest up, over a breath and a
        // slow sway.
        // With the shoulders seen, the chest turns as they do and the neck
        // and head take the rest of the head's turn; without, the head's
        // turn is shared from the chest up.
        const turns = face.hasBody
            ? (() => {
                  const torso = facing(face.torso);
                  const rest = multiply(conjugate(torso), facing(face.head));
                  return {
                      chest: torso,
                      neck: partOf(rest, 0.4),
                      head: partOf(rest, 0.6),
                  };
              })()
            : Object.fromEntries(
                  Object.entries(TUNING.neck).map(([name, share]) => [
                      name,
                      partOf(facing(face.head), share),
                  ])
              );
        const idle = idleMotion(elapsed);
        for (const name of Object.keys(TUNING.neck)) {
            const bone = loaded.bones[name];
            if (!bone) continue;
            bone.node.quaternion
                .copy(bone.rest)
                .premultiply(new THREE.Quaternion(...turns[name]));
            if (idle[name])
                bone.node.quaternion.premultiply(
                    new THREE.Quaternion(...idle[name])
                );
        }
        const { vrm } = loaded;
        if (vrm.lookAt) {
            vrm.lookAt.autoUpdate = true;
            vrm.lookAt.target = null;
            // The gaze is a share of the eyes' reach; the figure takes
            // degrees up to its look-at's input range (90), its yaw to its
            // own left as ours and its pitch the other way (+ looks down).
            const reach =
                vrm.lookAt.applier?.rangeMapHorizontalOuter?.inputMaxValue ??
                90;
            vrm.lookAt.yaw = face.gaze.yaw * reach;
            vrm.lookAt.pitch = -face.gaze.pitch * reach;
        }
        // The figure's own update first: it sets its expressions' morphs,
        // which the face lab's then replace.
        vrm.update(seconds);
        lipsFollowed = !!reading?.lips && !!face.lipRest && !!face.lipPoints;
        const shown = withRest(face.morphs);
        // Following the visitor's lips, the figure's own A alone parts
        // them (with its teeth and jaw); the other open shapes would shape
        // the mouth twice. Their share of the opening goes to A.
        if (lipsFollowed) {
            shown.MTH_A = Math.min(
                1,
                OPENING.reduce((sum, name) => sum + (shown[name] ?? 0), 0)
            );
            for (const name of OPENING) if (name !== "MTH_A") shown[name] = 0;
        }
        for (const { mesh, index } of slots)
            for (const name of WRITTEN)
                if (name in index)
                    mesh.morphTargetInfluences[index[name]] = shown[name];
        // The lips, one side at a time, under the figure's own shapes.
        // With the visitor's lip outline, their own lips; otherwise the
        // shapes, one side at a time.
        for (const lips of lipRigList) {
            if (lipsFollowed) followLips(lips, face, settings.mirror);
            else
                applyLips(
                    lips.positions.array,
                    lips.rest,
                    lips.shapes,
                    face.lips
                );
            lips.positions.needsUpdate = true;
        }
        // Where the visitor sits: the figure moves as they do.
        const [x, y, z] = face.place;
        loaded.vrm.scene.position.set(
            forward * x * PLACE.across,
            y * PLACE.up,
            forward *
                Math.min(
                    PLACE.nearest,
                    Math.max(-PLACE.farthest, z * PLACE.depth)
                )
        );
    }

    return {
        async prepare() {
            loading.progress(0.1, "Waking the renderer");
            await ready;
            loading.progress(0.3, "Shaping the figure");
            loaded = await keptFigure();
            // One hair: the worn cut (wearHair, the only hair in the
            // "FigureHair" material); the figure's own is hidden under it.
            // Worn once for the frame and kept across versions.
            const isWorn = (part) => part.material?.name === "FigureHair";
            let wearing = false;
            loaded.vrm.scene.traverse((part) => {
                wearing ||= isWorn(part);
            });
            if (!wearing)
                await kept("face-lab:worn-hair", () =>
                    wearHair(
                        loaded.figure,
                        DEFAULT_HAIR,
                        STYLE.brows.colour
                    ).catch(() => null)
                );
            loaded.vrm.scene.traverse((part) => {
                if (part.name?.startsWith("Hair_")) part.visible = isWorn(part);
            });
            loading.progress(0.9, "Lighting the face");
            // Which way it faces in the world: the eyes are in front of
            // the head bone. (The figure's own forwardZ is in its mesh's
            // space, before the loader turns a VRM 0 model round.)
            loaded.vrm.scene.updateMatrixWorld(true);
            const eye = new THREE.Vector3();
            const head = new THREE.Vector3();
            loaded.vrm.humanoid
                .getRawBoneNode("leftEye")
                ?.getWorldPosition(eye);
            loaded.bones.head.node.getWorldPosition(head);
            forward = eye.z >= head.z ? 1 : -1;
            loaded.vrm.scene.position.set(0, 0, 0);
            loaded.vrm.scene.updateMatrixWorld(true);
            loaded.bones.head.node.getWorldPosition(aim);
            scene.add(loaded.vrm.scene);
            slots = morphSlots(loaded.vrm.scene);
            lipRigList = lipRigs(loaded.vrm.scene);
            fit();
            frame();
            pose(0);
            renderer.render(scene, camera);
            loading.progress(1);
        },
        enter() {
            const ask = () =>
                media.ask({
                    camera: { width: 640, fps: 30 },
                    face: { fps: 60, body: true, lips: true },
                });
            on($("use-camera"), "click", ask);
            // Sharing the face already (asked by an earlier version, or
            // before the picture was asked for): ask again for all of it,
            // once. The visitor said yes already, so the page asks no more.
            let askedAgain = false;
            const askAgain = (next) => {
                if (askedAgain || !settings.split || next.face !== "on") return;
                if (next.camera !== "off") return;
                askedAgain = true;
                ask();
            };
            stops = [
                media.onState((next) => {
                    state = next;
                    askAgain(next);
                    if (next.face !== "on") latest = null;
                    show();
                }),
                media.onCameraFrame((frame) => {
                    if (split()) drawOwn(frame);
                }),
                media.onFace((reading) => {
                    const had = !!latest;
                    latest = reading;
                    readingAt = elapsed;
                    if (had !== !!reading) show();
                }),
            ];
            on(window, "keydown", (event) => {
                if (event.code !== "KeyV" || event.repeat) return;
                settings.split = !settings.split;
                if (
                    settings.split &&
                    state.face === "on" &&
                    state.camera !== "on"
                )
                    ask();
                show();
            });
            show();
        },
        update(seconds) {
            elapsed += seconds;
            const { pressed } = context;
            if (pressed.calibrate) calibrate();
            if (pressed.mirror) {
                settings.mirror = !settings.mirror;
                show();
            }
            if (pressed.demo) settings.demo = !settings.demo;
            fit();
            frame();
            pose(seconds);
            renderer.render(scene, camera);
        },
        suspend() {
            return { settings: { ...settings }, calibration };
        },
        restore(snapshot) {
            if (snapshot?.settings) Object.assign(settings, snapshot.settings);
            if (snapshot && "calibration" in snapshot)
                calibration = snapshot.calibration;
            show();
        },
        dispose() {
            listeners.abort();
            own.style.display = "none";
            renderer.setScissorTest(false);
            for (const stop of stops) stop();
            // The figure and the renderer are the frame's: only let go,
            // its lips and place as they were.
            for (const lips of lipRigList) {
                lips.positions.array.set(lips.rest);
                lips.positions.needsUpdate = true;
            }
            if (loaded) {
                loaded.vrm.scene.position.set(0, 0, 0);
                scene.remove(loaded.vrm.scene);
            }
        },
        inspect() {
            return {
                camera: state.face,
                tracking: !!latest,
                mirror: settings.mirror,
                calibrated: !!calibration,
                morphs: slots.length,
                facing: forward,
                lips: lipsFollowed
                    ? "yours"
                    : face.lipRestCount
                    ? "learning"
                    : "shapes",
                jaw: Math.round(face.morphs.MTH_A * 100) / 100,
                blink: Math.round(face.morphs.EYE_Close_L * 100) / 100,
            };
        },
    };
}
