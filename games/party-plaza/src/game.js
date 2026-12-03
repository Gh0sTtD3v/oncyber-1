// Party Plaza as a lifecycle game (docs/games/contract.md). A sunny party
// plaza for up to 200 people: walk under the balloon arch, step on a stage
// in front of one of six big screens, and play its mini game with whoever
// else stepped on.
//
// How the parts fit:
//   plaza/      the world (procedural; no downloads)
//   crowd/      every avatar, the visitor's included, in a few draws
//   minigames/  six games, each pure simulation + its arena's visuals
//   booth/      each booth's flow (director), the packet, the screens
//   sim/        the visitor's whole plaza without drawing (client), and
//               local bots that run the same client (`?bots=N`)
//   controller  walking, jumping, gravity
//
// The host (host.js) owns the clock and the page bridge; this file owns
// drawing, input, the camera and the HUD.
import * as THREE from "three/webgpu";
import * as tsl from "three/tsl";
import { CSMShadowNode } from "three/addons/csm/CSMShadowNode.js";
import {
    aaBand,
    aaStep,
    addLookLights,
    createLook,
    followShadow,
    inkGroup,
    splitShadow,
    surface,
} from "@oncyber/kit-look/webgpu";
import {
    GAMEPAD,
    createFollowCamera,
    dragLook,
    turnLook,
    updateCamera,
    cameraPose,
    applyCameraPose,
} from "@oncyber/kit-locomotion";
import { ACCENTS, PAINT } from "./palette.js";
import { createRandom, seedOf } from "./rng.js";
import {
    ARCH,
    ARENA_RADIUS,
    BOOTHS,
    BOUNDS,
    SPAWN,
    STAGE_HEIGHT,
    arenaToWorld,
    worldToArena,
} from "./layout.js";
import { buildPlaza } from "./plaza/index.js";
import { createCrowd, headHeight, lookFromSeed } from "./crowd/index.js";
import { GAMES } from "./minigames/index.js";
import { createScreens } from "./booth/screens.js";
import { describeArrival, mapArrivalView } from "@oncyber/game-runtime/arrival";
import { STATE, createClient, stageAt } from "./sim/client.js";
import { createBots } from "./sim/bots.js";
import { createSound } from "./sound.js";

/**
 * What the host and the game hand each other outside the lifecycle: the
 * host sets `pose`, `sendNet`, `selfId` and `config`; the game sets the rest.
 */
export const bridge = { pose: null, sendNet: null, selfId: null, config: {} };

const $ = (s) => document.querySelector(s);
const PEER_DELAY = 0.15; // others are drawn this far in the past, interpolated
const TAGS = 14; // name tags shown at once (nearest)
const CAMERA_SCALE = 0.72; // the lobby's follow camera, for a 1.1 m avatar

/** Plaza meshes the screens' cameras skip (they only show a stage). */
const SCENERY = new Set([
    "arch",
    "bell",
    "balloons",
    "pennants",
    "props",
    "horizon",
    "trunks",
    "canopies",
    "canopies-far",
    "bushes",
    "flowers",
]);
const SCENERY_LAYER = 2;

export default function createGame(context) {
    const { graphics, services } = context;
    const params = new URLSearchParams(location.search);
    const SIM_SPEED = Math.min(
        16,
        Math.max(1, Number(params.get("speed")) | 0 || 1)
    );
    const SHOT = (() => {
        const v = (params.get("shot") || "").split(",").map(Number);
        return v.length === 6 && v.every(Number.isFinite) ? v : null;
    })();
    const config = bridge.config;
    const phone = /Mobi|Android/i.test(navigator.userAgent);

    let renderer = null,
        look = null,
        shadow = null,
        plaza = null,
        crowd = null,
        screens = null,
        client = null,
        bots = null,
        sound = null,
        booted = false;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 700);
    const size = { w: 0, h: 0 };
    const arenas = [];
    const follow = createFollowCamera({ yaw: 0, scale: CAMERA_SCALE });
    const view = {
        arena: 0,
        pos: new THREE.Vector3(),
        at: new THREE.Vector3(),
    };
    const peers = new Map(); // id -> { name, samples: [{t,x,y,z,h,a}], shown }
    const state = {
        screen: "boot",
        clock: 0,
        poseAt: 0,
        walked: 0,
        steps: { walk: false, stage: false, play: false },
        noticeUntil: 0,
        hud: "",
        frames: [],
        lastTick: -1,
        inputPaused: false,
        standing: false,
    };
    const selfId = () => bridge.selfId?.() || "visitor";
    const nameOf = (id) =>
        id === client?.id
            ? services.identity?.name || "You"
            : peers.get(id)?.name || botName(id) || "Player";
    const botName = (id) => bots?.bots.find((b) => b.id === id)?.name;

    // ---------------------------------------------------------- the frame

    function resize() {
        const w = Math.max(1, Math.round(graphics.width));
        const h = Math.max(1, Math.round(graphics.height));
        if (w === size.w && h === size.h) return false;
        size.w = w;
        size.h = h;
        if (look) look.resize(w, h, phone);
        else {
            renderer.setPixelRatio(graphics.pixelRatio);
            renderer.setSize(w, h, false);
        }
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        return true;
    }

    function render() {
        if (compiling) return; // warm(): the look's target is borrowed
        if (live.on) drawLiveScreen();
        if (look) look.render();
        else renderer.render(scene, camera);
    }

    // -------------------------------------------------------------- input

    /** The stick, turned into a world-space wish by the camera. */
    function wish(input) {
        const sx = (input.right || 0) - (input.left || 0);
        const sy = (input.up || 0) - (input.down || 0);
        const f = new THREE.Vector3();
        camera.getWorldDirection(f);
        f.y = 0;
        if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
        f.normalize();
        const r = new THREE.Vector3(-f.z, 0, f.x);
        return { x: f.x * sy + r.x * sx, z: f.z * sy + r.z * sx };
    }

    // ------------------------------------------------------------- others

    /** The page's peers (about ten times a second). */
    function setPeers(list, now = state.clock) {
        const live = new Set();
        for (const p of list) {
            if (!p || typeof p.id !== "string") continue;
            live.add(p.id);
            let peer = peers.get(p.id);
            if (!peer) {
                peer = { name: p.name || "Player", samples: [], shown: null };
                peers.set(p.id, peer);
                crowd.add(p.id, lookFromSeed(p.id));
            }
            peer.name = p.name || peer.name;
            const a = Math.max(0, Math.min(8, Math.round(Number(p.a) || 0)));
            const sample = {
                t: now,
                x: +p.x || 0,
                y: +p.y || 0,
                z: +p.z || 0,
                h: +p.h || 0,
                a,
            };
            const last = peer.samples[peer.samples.length - 1];
            if (
                !last ||
                last.x !== sample.x ||
                last.y !== sample.y ||
                last.z !== sample.z ||
                last.h !== sample.h ||
                last.a !== sample.a ||
                now - last.t > 0.5
            )
                peer.samples.push(sample);
            if (peer.samples.length > 8) peer.samples.shift();
            client?.seePeer(p.id, sample);
        }
        for (const id of peers.keys())
            if (!live.has(id)) {
                peers.delete(id);
                crowd.remove(id);
                client?.forget(id);
            }
    }

    /** Where a peer is drawn now: between the two samples around now - delay. */
    function peerPose(peer, now) {
        const s = peer.samples;
        const t = now - PEER_DELAY;
        let a = s[0];
        let b = s[s.length - 1];
        for (let i = 0; i < s.length - 1; i++)
            if (s[i].t <= t && s[i + 1].t >= t) {
                a = s[i];
                b = s[i + 1];
                break;
            }
        if (t >= b.t) a = b;
        const k =
            b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
        let dh = b.h - a.h;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const speed =
            b.t > a.t ? Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t) : 0;
        return {
            x: a.x + (b.x - a.x) * k,
            y: a.y + (b.y - a.y) * k,
            z: a.z + (b.z - a.z) * k,
            h: a.h + dh * k,
            a: k < 0.5 ? a.a : b.a,
            speed: Math.min(8, speed),
        };
    }

    // ------------------------------------------------------------- camera

    const arrival = { on: false, weight: 0, camera: null, target: null };

    function placeCamera(dt) {
        const body = client.body;
        const b = client.playingBooth();
        const k = 1 - Math.exp(-dt * 3);
        view.arena += ((b >= 0 ? 1 : 0) - view.arena) * k;
        const feet = {
            x: body.x,
            y: Math.max(0, Math.min(body.y, 1.2)),
            z: body.z,
        };
        const pose = cameraPose(follow, feet, size.w || 1280);
        const p = new THREE.Vector3(
            pose.position.x,
            pose.position.y,
            pose.position.z
        );
        const t = new THREE.Vector3(
            pose.target.x,
            pose.target.y,
            pose.target.z
        );
        if (view.arena > 0.001) {
            const booth = b >= 0 ? b : view.lastBooth ?? 0;
            view.lastBooth = booth;
            // Arena framing: from the plaza side of the stage, high, looking
            // at the stage with the screen behind it; leaning toward the player.
            const l = worldToArena(booth, body.x, body.z);
            const from = arenaToWorld(booth, l.x * 0.3, ARENA_RADIUS + 6);
            const to = arenaToWorld(booth, l.x * 0.25, -1.2 + l.z * 0.2);
            const ap = new THREE.Vector3(from.x, STAGE_HEIGHT + 7.6, from.z);
            const at = new THREE.Vector3(to.x, STAGE_HEIGHT + 0.6, to.z);
            const s = view.arena * view.arena * (3 - 2 * view.arena);
            p.lerp(ap, s);
            t.lerp(at, s);
        }
        // The lobby's last view while arriving, eased out after standing.
        if (!arrival.on)
            arrival.weight = Math.max(0, arrival.weight - dt / 1.2);
        if (arrival.weight > 0 && arrival.camera) {
            const s =
                arrival.weight * arrival.weight * (3 - 2 * arrival.weight);
            p.lerp(
                new THREE.Vector3(
                    body.x + arrival.camera.x,
                    body.y + arrival.camera.y,
                    body.z + arrival.camera.z
                ),
                s
            );
            t.lerp(
                new THREE.Vector3(
                    body.x + arrival.target.x,
                    body.y + arrival.target.y,
                    body.z + arrival.target.z
                ),
                s
            );
        }
        // ?shot=x,y,z,tx,ty,tz: a fixed view, for screenshots and reviews.
        if (SHOT) {
            p.set(SHOT[0], SHOT[1], SHOT[2]);
            t.set(SHOT[3], SHOT[4], SHOT[5]);
        }
        camera.position.copy(p);
        camera.lookAt(t);
    }

    // ---------------------------------------------------------------- HUD

    function setScreen(next) {
        state.screen = next;
        document.body.dataset.screen = next;
    }

    function notice(text, seconds = 2.4) {
        const el = $("#notice");
        el.textContent = text;
        el.classList.add("show");
        state.noticeUntil = state.clock + seconds;
    }

    function step(name) {
        if (state.steps[name]) return;
        state.steps[name] = true;
        document.querySelector(`[data-step="${name}"]`)?.classList.add("done");
        if (Object.values(state.steps).every(Boolean))
            setTimeout(() => $("#checklist")?.classList.add("finished"), 2500);
    }

    function drawHud() {
        const body = client.body;
        const b = client.playingBooth();
        const on = stageAt(body.x, body.z);
        const near = b < 0 ? nearestBooth(body.x, body.z, 9) : -1;
        let prompt = "";
        if (b < 0 && near >= 0) {
            const d = client.directors[near];
            const g = GAMES[near];
            if (d.phase === "idle")
                prompt =
                    on === near
                        ? "Starting…"
                        : `Step on the stage to play ${g.title}`;
            else if (d.phase === "gather")
                prompt =
                    on === near
                        ? `${g.title} starts in ${Math.ceil(d.left())}`
                        : `${g.title}: step on to join (${Math.ceil(
                              d.left()
                          )})`;
            else if (d.phase === "intro" || d.phase === "play")
                prompt = `${g.title} is on: watch, or wait for the next round`;
            else prompt = `${g.title}: results`;
        }
        const roundBooth = b >= 0 ? b : client.me.booth;
        const d = roundBooth >= 0 ? client.directors[roundBooth] : null;
        const showRound =
            !!d &&
            ["intro", "play", "results"].includes(d.phase) &&
            d.players.includes(client.id);
        let text = `${prompt}|${showRound}`;
        if (showRound) {
            const g = GAMES[roundBooth];
            const rows = d.round ? standingsCached(roundBooth) : [];
            const mine = rows.find((r) => r.id === client.id);
            const left =
                d.phase === "intro" ? Math.ceil(-d.t()) : Math.ceil(d.left());
            const scoreLabel = g.kind === "score" ? "Score" : "Standing";
            const score =
                g.kind === "score"
                    ? mine?.score ?? client.me.score ?? 0
                    : `${rows.filter((r) => !r.out).length}/${rows.length}`;
            const phase = {
                intro: "Get ready",
                play: client.me.out ? "Out! Watch the rest" : "Go!",
                results: mine
                    ? `You placed ${mine.place} of ${rows.length}`
                    : "Results",
            }[d.phase];
            text += `|${g.title}|${phase}|${left}|${scoreLabel}|${score}`;
            if (text !== state.hud) {
                $("#round-title").textContent = g.title;
                $("#round-how").textContent = g.how;
                $("#round-phase").textContent = phase;
                $("#round-time").textContent =
                    d.phase === "results" ? "–" : String(left);
                $("#round-score-label").textContent = scoreLabel;
                $("#round-score").textContent = String(score);
                $("#key-action-verb").textContent = g.controls.action || "";
            }
            if (d.phase === "intro" && left !== state.lastTick && left > 0) {
                state.lastTick = left;
                sound.tick();
            }
        }
        if (text !== state.hud) {
            state.hud = text;
            const p = $("#prompt");
            p.textContent = prompt;
            p.classList.toggle("show", !!prompt);
            document.body.classList.toggle("in-round", showRound);
            document.body.classList.toggle(
                "has-action",
                showRound && !!GAMES[roundBooth]?.controls.action
            );
        }
        if (state.noticeUntil && state.clock > state.noticeUntil) {
            state.noticeUntil = 0;
            $("#notice").classList.remove("show");
        }
    }

    const standingsCache = BOOTHS.map(() => ({ at: -1, rows: [] }));
    function standingsCached(b) {
        const c = standingsCache[b];
        const d = client.directors[b];
        if (!d.round) return [];
        if (d.phase === "results" && d.results) return d.results;
        if (state.clock - c.at > 0.25) {
            c.at = state.clock;
            c.rows = d.round.standings();
        }
        return c.rows;
    }

    function nearestBooth(x, z, within) {
        let best = -1;
        let bestD = within;
        for (const b of BOOTHS) {
            const d = Math.hypot(x - b.arena.x, z - b.arena.z) - ARENA_RADIUS;
            if (d < bestD) {
                bestD = d;
                best = b.index;
            }
        }
        return best;
    }

    // Name tags: pooled elements over the nearest people.
    const tags = [];
    function drawTags() {
        const list = [];
        const me = client.body;
        const add = (id, x, y, z, lookOf) => {
            const d =
                (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2;
            list.push({ id, x, y, z, d, lookOf });
        };
        for (const [id, peer] of peers)
            if (peer.shown)
                add(id, peer.shown.x, peer.shown.y, peer.shown.z, id);
        list.sort((a, b) => a.d - b.d);
        const v = new THREE.Vector3();
        for (let i = 0; i < TAGS; i++) {
            let el = tags[i];
            if (!el) {
                el = document.createElement("span");
                el.className = "tag";
                $("#tags").appendChild(el);
                tags[i] = el;
            }
            const item = list[i];
            if (!item || item.d > 26 * 26) {
                el.style.display = "none";
                continue;
            }
            v.set(
                item.x,
                item.y + headHeight(lookFromSeed(item.lookOf)) + 0.32,
                item.z
            ).project(camera);
            if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) {
                el.style.display = "none";
                continue;
            }
            const name = nameOf(item.id);
            if (el.textContent !== name) el.textContent = name;
            el.style.display = "block";
            el.style.transform = `translate(-50%, -100%) translate(${
                ((v.x + 1) / 2) * size.w
            }px, ${((1 - v.y) / 2) * size.h}px)`;
        }
    }

    // ------------------------------------------------------------- update

    function update(seconds) {
        // The simulation steps at most 1/20 s at a time; a longer frame
        // (the runtime passes up to 0.1 s) is split, so a slow device keeps
        // the plaza's clock with everyone else's.
        const steps = Math.max(1, Math.ceil(seconds * 20 - 1e-6));
        const dt = seconds / steps;
        state.clock += seconds;
        resize();
        if (!booted) return render();
        const { input, pressed, deltas } = context;

        // Look: drag, or the right stick.
        if (deltas.lookX || deltas.lookY)
            dragLook(follow, deltas.lookX * 100, deltas.lookY * 100);
        if (input.lookX || input.lookY)
            turnLook(
                follow,
                -input.lookX * GAMEPAD.lookYawRate * seconds,
                input.lookY * GAMEPAD.lookPitchRate * seconds
            );

        const still = state.inputPaused || !state.standing;
        const w = still ? { x: 0, z: 0 } : wish(input);
        const auto = config.autoplay && client ? autopilot() : null;
        const move = auto ?? {
            moveX: w.x,
            moveZ: w.z,
            run: input.run > 0,
            jump: input.jump > 0,
            jumpPressed: !still && !!pressed.jump,
            action: input.interact > 0,
            actionPressed: !still && !!pressed.interact,
        };
        updateCamera(
            follow,
            seconds,
            Math.hypot(move.moveX, move.moveZ) > 0.05
        );

        const before = { x: client.body.x, z: client.body.z };
        // `?speed=N` (checks only): N simulation steps a frame, so a slow
        // headless renderer still reaches a live round in reasonable time.
        let pose;
        // A press counts once a frame, on its first step.
        const held = { ...move, jumpPressed: false, actionPressed: false };
        for (let k = 0; k < SIM_SPEED * steps; k++) {
            pose = client.update(dt, k === 0 ? move : held);
            for (const e of client.events) react(e);
            // Send the plaza's packet when there is one.
            const packet = client.packet();
            if (packet) bridge.sendNet?.(packet);
            if (bots) setPeers(bots.update(dt, client, packet));
        }
        state.walked += Math.hypot(
            client.body.x - before.x,
            client.body.z - before.z
        );
        if (client.body.z < 12) step("walk");
        if (stageAt(client.body.x, client.body.z) >= 0) step("stage");

        // Tell the room where the visitor stands, ten times a second.
        if (bridge.pose && state.clock - state.poseAt > 0.1) {
            state.poseAt = state.clock;
            bridge.pose(pose);
        }

        // Draw everyone.
        crowd.set(client.id, { ...client.body, state: client.state() });
        for (const [id, peer] of peers) {
            if (!peer.samples.length) continue;
            const p = peerPose(peer, state.clock);
            peer.shown = p;
            crowd.set(id, {
                x: p.x,
                y: p.y,
                z: p.z,
                h: p.h,
                speed: p.speed,
                state: p.a,
                grounded: p.a !== STATE.jump,
            });
        }

        // Arenas and screens.
        BOOTHS.forEach((booth, i) => {
            const d = client.directors[i];
            const t = d.t();
            const players = [];
            const rows = d.round ? standingsCached(i) : [];
            const outOf = (id) => rows.find((r) => r.id === id);
            if (d.round)
                for (const id of d.players) {
                    let x, y, z;
                    if (id === client.id) ({ x, y, z } = client.body);
                    else {
                        const p = peers.get(id)?.shown;
                        if (!p) continue;
                        ({ x, y, z } = p);
                    }
                    const l = worldToArena(i, x, z);
                    const r = outOf(id);
                    players.push({
                        id,
                        x: l.x,
                        y: y - STAGE_HEIGHT,
                        z: l.z,
                        out: !!r?.out,
                        score: r?.score ?? 0,
                        self: id === client.id,
                    });
                }
            arenas[i]?.update({
                phase: d.phase,
                t,
                now: state.clock,
                round: d.round,
                players,
            });
            const gathered = d.phase === "gather" ? onStageIds(i) : [];
            screens.update(i, {
                phase: d.phase,
                left: d.left(),
                t,
                gathered,
                standings: d.phase === "results" ? d.results || [] : rows,
                nameOf,
            });
        });

        plaza.update(seconds, state.clock);
        placeCamera(seconds * SIM_SPEED);
        crowd.update(seconds, camera);
        shadow.update(new THREE.Vector3(client.body.x, 0, client.body.z));
        sound.update(seconds);
        drawHud();
        drawTags();
        state.frames.push(seconds);
        if (state.frames.length > 120) state.frames.shift();
        render();
    }

    function onStageIds(i) {
        const ids = [];
        if (stageAt(client.body.x, client.body.z) === i) ids.push(client.id);
        for (const [id, p] of client.peers)
            if (stageAt(p.x, p.z) === i) ids.push(id);
        return ids.sort();
    }

    function react(e) {
        if (e.kind === "jumped") sound.jump();
        else if (e.kind === "landed") sound.land();
        else if (e.kind === "intro") {
            sound.join();
            notice(`${GAMES[e.booth].title}: ${GAMES[e.booth].how}`, 3);
        } else if (e.kind === "full")
            notice("That round is full: you're up next");
        else if (e.kind === "go") {
            sound.go();
            step("play");
        } else if (e.kind === "out") sound.out();
        else if (e.kind === "event" && e.event.type !== "out") sound.score();
        else if (e.kind === "results")
            (e.place === 1 ? sound.win : sound.lose)();
    }

    /** A check's own round, with nobody at the keys: walk to booth 0 and hop. */
    function autopilot() {
        const body = client.body;
        const b = client.playingBooth();
        const out = {
            moveX: 0,
            moveZ: 0,
            run: true,
            jump: false,
            jumpPressed: false,
            action: false,
            actionPressed: false,
        };
        if (b < 0) {
            // `?booth=N` picks the booth a check walks to (0 by default).
            const pick = Math.min(
                5,
                Math.max(0, Number(params.get("booth")) || 0)
            );
            const a = BOOTHS[pick].arena;
            const dx = a.x - body.x;
            const dz = a.z - body.z;
            const d = Math.hypot(dx, dz);
            if (d > 1) {
                out.moveX = dx / d;
                out.moveZ = dz / d;
            }
        } else {
            out.jumpPressed =
                Math.floor(state.clock * 2) % 3 === 0 && body.grounded;
            out.actionPressed = Math.floor(state.clock * 10) % 2 === 0;
        }
        return out;
    }

    // ---------------------------------------------------------- lifecycle

    async function prepare() {
        const progress = (value, label) => {
            context.loading.progress(value, label);
            if (params.has("timing"))
                console.log(
                    `[timing] ${Math.round(performance.now())} ${label}`
                );
            const el = $("#boot-text");
            if (el) el.textContent = label;
        };
        progress(0.05, "Blowing up balloons…");
        let webgl = params.get("renderer") === "webgl" || !navigator.gpu;
        if (!webgl) {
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
        renderer.shadowMap.enabled = true;
        const { sun } = addLookLights(scene);
        sun.position.set(-40, 55, 30); // about 45 degrees, from the side
        scene.add(camera);
        // One shadow map that follows the visitor (64 m across): the split
        // (cascaded) shadow costs every material its cascade code and the
        // first frame about a second more to compile; `?shadow=split` for it.
        shadow =
            params.get("shadow") !== "split" || phone
                ? followShadow(sun, {
                      size: phone ? 48 : 64,
                      mapSize: 2048,
                      distance: 90,
                  })
                : splitShadow(sun, camera, {
                      cascades: 2,
                      far: 140,
                      mapSize: 2048,
                      margin: 120,
                      CSMShadowNode,
                  });
        if (params.get("look") !== "off")
            look = createLook(renderer, scene, camera, {
                msaa: params.has("msaa") ? Number(params.get("msaa")) : 4,
                ink:
                    params.get("ink") === "off"
                        ? false
                        : { fadeNear: 45, fadeFar: 150 },
                bloom: params.get("bloom") === "off" ? false : {},
            });

        progress(0.2, "Raising the arch…");
        plaza = await buildPlaza({
            THREE,
            scene,
            seed: "plaza",
            quality: phone ? "low" : "high",
            openStages: GAMES.flatMap((g, i) => (g.stage === "pit" ? [i] : [])),
        });

        progress(0.45, "Setting up the booths…");
        const kit = {
            THREE,
            tsl,
            look: { surface, aaStep, aaBand, inkGroup },
            PAINT,
            ACCENTS,
            createRandom,
            ARENA_RADIUS,
        };
        GAMES.forEach((game, i) => {
            const arena = game.build(kit);
            const b = BOOTHS[i];
            arena.group.position.set(b.arena.x, STAGE_HEIGHT, b.arena.z);
            arena.group.rotation.y = b.facing;
            arena.group.updateMatrixWorld(true);
            // Added to the scene once its shaders are compiled (warmArenas).
            arenas[i] = arena;
        });
        // `?screens=cards` keeps the screens as cards (no live pass).
        live.size =
            params.get("screens") === "cards"
                ? null
                : phone
                ? { width: 384, height: 216 }
                : { width: 640, height: 360 };
        // Screens refresh at half the frame rate (a third on phones), one
        // screen at a time, and see only their stage, the crowd and the
        // ground: the scenery is on a layer only the visitor's camera sees.
        live.every = phone ? 3 : 2;
        live.sun = sun;
        liveCameras();
        camera.layers.enable(SCENERY_LAYER);
        plaza.group.traverse((o) => {
            if (o.isMesh && SCENERY.has(o.name)) o.layers.set(SCENERY_LAYER);
        });
        screens = createScreens(BOOTHS, GAMES, { live: live.size });
        screens.faces.forEach((face, i) => {
            const s = plaza.screens?.[i];
            const b = BOOTHS[i];
            if (s?.position) {
                face.mesh.position.copy(s.position);
                if (s.quaternion) face.mesh.quaternion.copy(s.quaternion);
            } else {
                face.mesh.position.set(b.screen.x, b.screen.y, b.screen.z);
                face.mesh.rotation.y = Math.atan2(
                    b.arena.x - b.screen.x,
                    b.arena.z - b.screen.z
                );
            }
            // Just in front of the frame's back panel.
            const n = new THREE.Vector3(0, 0, 1).applyQuaternion(
                face.mesh.quaternion
            );
            face.mesh.position.addScaledVector(n, 0.03);
            scene.add(face.mesh);
        });

        progress(0.6, "Inviting everyone…");
        crowd = createCrowd({
            THREE,
            scene,
            max: 256,
            quality: phone ? "low" : "high",
        });
        const bounds = {
            x: BOUNDS.centerX,
            z: BOUNDS.centerZ,
            r: BOUNDS.radius,
        };
        const pb = plaza.bounds ?? bounds;
        const id = selfId() || "visitor";
        client = createClient({
            id,
            games: GAMES,
            groundAt: plaza.groundAt,
            colliders: plaza.colliders,
            bounds: pb,
            // Arrivals stand 2.2 m either side of the path's centre (by id),
            // so people arriving together are not inside each other, and
            // straight ahead from either side is a stage.
            spawn: {
                x: SPAWN.x + (seedOf(id) % 2 ? 2.2 : -2.2),
                z: SPAWN.z,
                h: SPAWN.heading,
            },
        });
        crowd.add(id, lookFromSeed(id));
        const botCount = Math.min(
            256,
            Math.max(0, Number(params.get("bots")) || 0)
        );
        if (botCount) {
            bots = createBots({
                count: botCount,
                games: GAMES,
                groundAt: plaza.groundAt,
                colliders: plaza.colliders,
                bounds: pb,
            });
            for (const bot of bots.bots) {
                peers.set(bot.id, { name: bot.name, samples: [], shown: null });
                crowd.add(bot.id, lookFromSeed(bot.id));
            }
        }
        sound = createSound(context.audio);
        follow.yaw = follow.targetYaw = 0;

        progress(0.8, "Warming up…");
        resize();
        placeCamera(1);
        // The plaza's shaders before the first frame (hidden things
        // included), through the look's own pass so they match its targets.
        await warm(scene);
        // `?timing`: when each loading step starts, for checks.
        if (params.has("timing"))
            console.log(`[timing] ${Math.round(performance.now())} compiled`);
        booted = true;
        // A real frame: post passes and shadow casters compile too.
        update(1 / 60);
        render();
        progress(1, "Ready");
        setScreen("plaza");
        // The six arenas after the first frame, one at a time: each appears
        // on its stage when its shaders are ready, so nothing compiles
        // during play. The visitor is 20 m from the nearest stage meanwhile.
        warming = warmArenas();
        void warming;
    }

    let warming = null;
    let arenasReady = 0;

    /**
     * Compile `root`'s materials, hidden pieces included, without drawing,
     * for the objects on `view`'s layers.
     */
    async function warm(root, target = scene, into = null, view = camera) {
        // Everything compiles, hidden or out of the camera's view.
        const hidden = [];
        const culled = [];
        root.traverse((o) => {
            if (!o.visible) {
                hidden.push(o);
                o.visible = true;
            }
            if (o.frustumCulled) {
                culled.push(o);
                o.frustumCulled = false;
            }
        });
        // `into`: a plain target (the screens' live pass); otherwise the
        // look's own target and outputs.
        const pass = into ? null : look?.scenePass;
        const before = renderer.getRenderTarget();
        const beforeMRT = renderer.getMRT();
        // As PassNode.compileAsync does, for one object: compiled against the
        // look's own target and outputs, so the programs match its frames.
        // Its work runs over several ticks, so nothing is drawn meanwhile
        // (the canvas keeps its last frame); the simulation goes on.
        compiling += 1;
        try {
            if (into) {
                renderer.setRenderTarget(into);
                renderer.setMRT(null);
            } else if (pass) {
                renderer.setRenderTarget(pass.renderTarget);
                renderer.setMRT(pass._mrt ?? null);
            }
            await renderer.compileAsync(root, view, target);
        } finally {
            if (into || pass) {
                renderer.setRenderTarget(before);
                renderer.setMRT(beforeMRT);
            }
            compiling -= 1;
            for (const o of hidden) o.visible = false;
            for (const o of culled) o.frustumCulled = true;
        }
    }
    let compiling = 0;

    async function warmArenas() {
        for (const arena of arenas) {
            if (!booted) return;
            try {
                await warm(arena.group);
            } catch (error) {
                console.warn("party-plaza: arena warm-up failed", error);
            }
            scene.add(arena.group);
            arenasReady += 1;
        }
        // Then the screens' live pass, and the screens go live.
        if (!booted || !live.size) return;
        try {
            // With a screen's camera: the scenery it never sees is skipped.
            await warm(scene, scene, screens.faces[0].rt, live.cams[0]);
            live.on = true;
            screens.setLive(true);
        } catch (error) {
            console.warn("party-plaza: live screens stay cards", error);
        }
    }

    // ------------------------------------------------------ live screens
    // Each screen shows its stage from a broadcast camera above the plaza
    // side. One screen is drawn a frame, small, without the look's passes:
    // every other frame the one that matters most (the visitor's round, or
    // the nearest live one in view), the rest in turn among those in view.
    const live = {
        size: null, // { width, height }, or null for cards only
        on: false,
        cams: [],
        frame: 0,
        turn: 0,
        every: 1, // draw on every n-th frame (2 on a phone)
        frustum: new THREE.Frustum(),
        matrix: new THREE.Matrix4(),
    };

    function liveCameras() {
        live.cams = BOOTHS.map((b, i) => {
            const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 40);
            const from = arenaToWorld(i, 0, ARENA_RADIUS + 3.6);
            const to = arenaToWorld(i, 0, -0.9);
            cam.position.set(from.x, STAGE_HEIGHT + 6.6, from.z);
            cam.lookAt(to.x, STAGE_HEIGHT + 0.2, to.z);
            cam.updateMatrixWorld(true);
            return cam;
        });
    }

    function drawLiveScreen() {
        live.frame += 1;
        if (live.frame % live.every) return;
        const faces = screens.faces;
        live.matrix.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        );
        live.frustum.setFromProjectionMatrix(live.matrix);
        const seen = faces.filter((f) => live.frustum.intersectsObject(f.mesh));
        if (!seen.length) return;
        let face;
        if ((live.frame / live.every) % 2 === 0) {
            const mine = client.playingBooth();
            const busy = (f) =>
                ["play", "intro", "results"].includes(
                    client.directors[f.i].phase
                );
            const near = (f) =>
                f.mesh.position.distanceToSquared(camera.position);
            face =
                seen.find((f) => f.i === mine) ??
                seen.filter(busy).sort((a, b) => near(a) - near(b))[0] ??
                seen.slice().sort((a, b) => near(a) - near(b))[0];
        } else face = seen[live.turn++ % seen.length];
        // No screen is drawn into a screen.
        for (const f of faces) f.mesh.visible = false;
        const before = renderer.getRenderTarget();
        // Keep this frame's shadow map: shadows update once per camera, and
        // a screen does not need its own.
        const auto = live.sun.shadow.autoUpdate;
        live.sun.shadow.autoUpdate = false;
        renderer.setRenderTarget(face.rt);
        renderer.render(scene, live.cams[face.i]);
        renderer.setRenderTarget(before);
        live.sun.shadow.autoUpdate = auto;
        for (const f of faces) f.mesh.visible = true;
    }

    function enter(continuity) {
        setScreen("plaza");
        // From the lobby: its last frame is our first. The visitor crouches
        // on the path facing back toward the camera, the arch behind them;
        // on `entered` they stand, turn to the arch and the camera eases
        // into the follow view on the same side.
        const trip = continuity?.arrival;
        if (trip?.from === "lobby" && trip.view?.cameraOffset) {
            const body = client.body;
            body.h = 0; // facing +z: the camera's side
            const mapped = mapArrivalView(trip.view, {
                cameraYaw: 0,
                avatarHeight: ownHeight(),
            });
            arrival.camera = mapped.cameraOffset;
            arrival.target = mapped.cameraTargetOffset;
            arrival.weight = 1;
            arrival.on = true;
            camera.fov = mapped.fov;
            camera.updateProjectionMatrix();
            client.crouch(true);
        }
        if (!config.embedded) stand();
        resize();
        placeCamera(1);
        render();
    }

    bridge.peers = (players) => booted && !bots && setPeers(players);
    bridge.net = (from, data) => client?.hear(from, data);
    // The room says who we are (often after prepare): from then on the
    // visitor is known by that id, as everyone else knows them.
    bridge.self = (id) => {
        if (!booted || !id || id === client.id) return;
        const old = client;
        client = createClient({
            id,
            games: GAMES,
            groundAt: plaza.groundAt,
            colliders: plaza.colliders,
            bounds: plaza.bounds ?? {
                x: BOUNDS.centerX,
                z: BOUNDS.centerZ,
                r: BOUNDS.radius,
            },
            spawn: { x: old.body.x, z: old.body.z, h: old.body.h },
        });
        for (const [pid, p] of old.peers) client.seePeer(pid, p);
        crowd.remove(old.id);
        crowd.add(id, lookFromSeed(id));
        if (!state.standing) client.crouch(true);
    };
    bridge.entered = () => stand();

    /** The visitor stands up (and, after a lobby trip, turns to the arch). */
    function stand() {
        state.standing = true;
        if (!client) return;
        if (arrival.on) {
            client.body.h = SPAWN.heading;
            arrival.on = false;
        }
        client.crouch(false);
    }

    function ownHeight() {
        return headHeight(
            crowd?.lookOf?.(client.id) ?? lookFromSeed(client.id)
        );
    }
    bridge.redraw = () => {
        if (!booted) return;
        resize();
        placeCamera(1);
        render();
    };
    bridge.stageDeparture = () => {
        setScreen("leaving");
        const target = new THREE.Vector3();
        camera.getWorldDirection(target).multiplyScalar(5).add(camera.position);
        const p = (v) => ({ x: v.x, y: v.y, z: v.z });
        render();
        return Promise.resolve({
            camera: {
                position: p(camera.position),
                target: p(target),
                fov: camera.fov,
            },
            avatar: {
                feet: { x: client.body.x, y: client.body.y, z: client.body.z },
                yaw: client.body.h + Math.PI,
                height: 1.1,
            },
        });
    };
    // A round with other people never stops; alone on the plaza the host may pause.
    bridge.versus = () =>
        client?.playingBooth() >= 0 &&
        client.directors[client.playingBooth()].players.length > 1;
    bridge.soloMatch = () => client?.playingBooth() >= 0 && !bridge.versus();
    bridge.away = () => {};

    function suspend() {
        return { screen: state.screen };
    }
    function restore() {}

    function inputPaused(paused) {
        state.inputPaused = paused;
    }

    function inspect() {
        const body = client?.body;
        const frames = state.frames.slice().sort((a, b) => a - b);
        const median = frames.length ? frames[frames.length >> 1] : 0;
        // The runtime's screens: walking the plaza is the arrival (a world
        // the visitor walks), a round they are in is a match.
        const inRound = client?.playingBooth() >= 0;
        const screen = inRound
            ? "match"
            : state.screen === "plaza" || state.screen === "leaving"
            ? "arrival"
            : state.screen;
        return {
            booted,
            screen,
            place: state.screen, // the plaza's own screen (boot, plaza, leaving)
            // While arriving (until the visitor first walks): what is drawn.
            arrival:
                body && arrival.weight > 0
                    ? describeArrival({
                          camera: camera.position,
                          fov: camera.fov,
                          avatar: { x: body.x, y: body.y, z: body.z },
                          avatarForward: {
                              x: Math.sin(body.h),
                              z: Math.cos(body.h),
                          },
                          avatarHeight: ownHeight(),
                          crouched: !state.standing,
                          handsEmpty: true,
                      })
                    : null,
            position: body
                ? [
                      Math.round(body.x * 100) / 100,
                      Math.round(body.z * 100) / 100,
                  ]
                : null,
            walked: state.walked > 0.5,
            standing: state.standing,
            renderer: renderer?.backend?.isWebGLBackend ? "webgl2" : "webgpu",
            pixelRatio: renderer?.getPixelRatio?.() ?? 0,
            fps: median ? Math.round(1 / median) : 0,
            people: 1 + peers.size,
            arenas: arenasReady,
            // Where the visitor stands: on the path, in the plaza, or on a
            // booth's stage (the bot walks until it reads "stage").
            zone:
                client && stageAt(client.body.x, client.body.z) >= 0
                    ? "stage"
                    : client && client.body.z < ARCH.z
                    ? "plaza"
                    : "path",
            booths: client
                ? client.directors.map((d) => d.phase).join(",")
                : "",
            playing: client ? client.playingBooth() : -1,
            crowd: crowd?.inspect?.() ?? null,
            plaza: plaza?.inspect?.() ?? null,
            render: renderer
                ? {
                      calls: renderer.info.render.drawCalls,
                      triangles: renderer.info.render.triangles,
                  }
                : null,
        };
    }

    function dispose() {
        crowd?.dispose();
        plaza?.dispose();
        for (const a of arenas) a?.dispose();
        screens?.dispose();
        sound?.dispose();
        shadow?.dispose();
        renderer?.dispose();
        for (const key of [
            "peers",
            "net",
            "self",
            "entered",
            "redraw",
            "stageDeparture",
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
        inputPaused,
    };
}
