// Lantern Tag as a lifecycle game (docs/games/contract.md): the host
// prepares it, enters it with how the visitor arrived and who came along,
// and owns the clock. Input is the actions declared in game.json. The
// visitor walks with the locomotion kit and is drawn (with everyone else
// in the party's room) by the avatar kit. Everything the visitor reads or
// presses is the interface (ui.js): the game tells it what is true and
// never touches the page itself.
import * as THREE from "three";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { createKTX2Loader } from "@oncyber/kit-models";
import {
    createAvatarKit,
    createPoseSender,
    loadVRM,
} from "@oncyber/avatar-kit";
import {
    CAMERA,
    GAMEPAD,
    applyCameraPose,
    arrival,
    cameraPose,
    createFollowCamera,
    phoneView,
    createJumpInput,
    createWalker,
    dragLook,
    exposeLocomotionProbe,
    turnLook,
    updateCamera,
} from "@oncyber/kit-locomotion";
import { describeArrival } from "@oncyber/game-runtime/arrival";
import { kept } from "@oncyber/game-runtime/live";
import { matchAuthority } from "@oncyber/game-runtime/roster";
import manifest from "../game.json";
import { createMatch } from "./match.js";
import { createMotion } from "./motion.js";
import { createRenderer } from "./renderer.js";
import {
    POSTS,
    ROUND_SECONDS,
    autopilot,
    keepInYard,
    roundResult,
    savedBest,
    seedFrom,
    standings,
} from "./round.js";
import { createSound } from "./sound.js";
import { createUi } from "./ui.js";
import { LAMP_HEIGHT, createBearer, createWorld } from "./world.js";

/**
 * What the host and the game hand each other outside the lifecycle, as Ace
 * does: the host sets `link` (the party link), `pose` (send the visitor's
 * pose to the room) and `config` before the game is made; the game sets
 * the rest. Kept for the frame (`kept`), so a live draft of this file
 * (`oncyber live`, docs/games/live.md) talks to the same host.
 */
export const bridge = kept("bridge", () => ({
    link: null,
    pose: null,
    config: {},
}));

/**
 * The visitor's best round, kept between visits (docs/games/saved-data.md):
 * the key `best` under `saved` in game.json. Held for the frame, like the
 * bridge, so a live draft neither reads it again nor forgets it.
 */
const best = kept("best", () => ({ caught: 0, read: false, asked: false }));

const HEIGHT = 1.75;
// Where a visitor stands on arrival: beside the well, with the camera in
// front of them and inside the walls, and clear ground ahead (down -z).
const SPAWN = { x: -2.6, z: 3.4 };
const FACING = 0;
const FADE_SECONDS = 0.4;
const AVATAR_LAYER = 1;

const round2 = (value) => Math.round(value * 100) / 100;

export default function createGame(context) {
    const { graphics, services, signal } = context;
    const config = bridge.config;
    const link = bridge.link;

    const renderer = createRenderer(graphics);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070b18);
    scene.fog = new THREE.Fog(0x070b18, 26, 92);
    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 220);
    const size = { w: 0, h: 0 };

    let world = null,
        bearer = null,
        kit = null,
        sound = null,
        ktx = null,
        booted = false,
        trip = null,
        follow = createFollowCamera({
            yaw: FACING,
            scale: HEIGHT / 1.8,
            phone: phoneView(),
        });
    const player = new THREE.Group();
    const walker = createWalker(
        { ...SPAWN, rotation: FACING },
        { scale: HEIGHT / 1.8, constrain: keepInYard }
    );
    const jump = createJumpInput();
    const sendPose = createPoseSender((pose) => bridge.pose?.(pose));
    const state = {
        screen: "boot",
        came: "direct",
        walked: 0,
        lift: 0,
        focus: 0,
        options: [],
        autopilot: false,
        inputPaused: false,
        clock: 0,
        lastSecond: -1,
    };
    const leaving = { active: false, t: 0, done: null, marked: false };

    // The interface: what its buttons do, and the keys game.json binds, so
    // a key cap never names a key of its own.
    const ui = createUi({
        signal,
        name: manifest.name,
        keys: Object.fromEntries(
            Object.entries(manifest.runtime.input).map(([action, binding]) => [
                action,
                [binding.keyboard ?? []].flat()[0] ?? "",
            ])
        ),
        actions: {
            enter: () => goArrival(null),
            menu: () => state.screen === "arrival" && openMenu(),
            choose(id, index) {
                state.focus = index;
                start(id);
            },
            start: () =>
                state.options.length && start(state.options[state.focus].id),
            back: () => setScreen("arrival"),
            leave: () => state.screen === "match" && leaveRound(),
            done() {
                match.clear();
                setScreen("arrival");
            },
            lobby: () =>
                services.call("travel", "lobby", null, signal).catch(() => {}),
            avatar: () => bridge.changeAvatar?.(),
            sound: (name, step) => sound?.[name]?.(step),
        },
    });

    // ------------------------------------------------------------- the round

    const selfId = () => link?.roster.self || trip?.self || "self";
    const nameOf = (id) =>
        id === selfId()
            ? services.identity.name || "You"
            : link?.roster.members.find((m) => m.id === id)?.name ||
              kit?.others.get(id)?.name ||
              "Player";
    const results = (operation, value = null) =>
        services.call("results", operation, value, signal).catch((error) => {
            console.warn("[lantern-tag] result", error?.message ?? error);
            return null;
        });
    // Saved data goes through the host: the frame has no storage, the page
    // keeps the value (the "saved" capability in game.json).
    /** Read once, when the game is entered. What comes back is input. */
    async function readBest() {
        if (best.asked) return;
        best.asked = true;
        const answer = await services
            .call("saved", "get", { key: "best" }, signal)
            .catch(() => null);
        Object.assign(best, savedBest(answer));
    }
    /** True when this round beat it; the new best is saved once, here. */
    function keepBest(caught) {
        if (!best.read || caught <= best.caught) return false;
        best.caught = caught;
        void services
            .call("saved", "set", { key: "best", value: { caught } }, signal)
            .catch(() => {});
        return true;
    }
    const match = createMatch({
        link: link ?? {
            roster: { self: "", host: "", members: [] },
            channel: { state() {}, event() {}, pump() {}, flush() {} },
            on: () => () => {},
        },
        authorityOf: matchAuthority,
        self: selfId,
        onEvent(event) {
            if (event.type === "lit") sound?.lit();
            else if (event.type === "faded") sound?.faded();
            else if (event.type === "caught" && event.mine) {
                sound?.caught();
                // Its light flies from the lantern to the count.
                ui.caught(lanternOnScreen());
            } else if (event.type === "joined")
                ui.notice(`${nameOf(event.id)} joined the round`);
            else if (event.type === "merged") {
                // Two rounds started at once: this one follows the other.
                void results("abandon");
                void results("begin", { match: event.id });
            } else if (event.type === "over") finishRound();
        },
    });

    /** The formats game.json offers a party of this size, in its order. */
    function options() {
        const count = trip ? Math.max(1, Math.min(8, trip.size)) : 1;
        return manifest.party.formats.filter((f) => f.sizes.includes(count));
    }

    function start(format, auto = false) {
        if (leaving.active || !booted) return;
        if (state.screen === "match") leaveRound();
        if (state.screen === "results") match.clear();
        const duration = config.round || ROUND_SECONDS;
        const seed = seedFrom(`${trip?.id ?? ""}${Date.now()}${Math.random()}`);
        const id =
            format === manifest.party.solo
                ? match.startSolo({ seed, duration })
                : match.startParty({ format, seed, duration });
        void results("begin", { match: id });
        state.autopilot = auto;
        state.lastSecond = -1;
        kit.arrival.enter();
        setScreen("match");
        sound.start();
    }

    function finishRound() {
        const round = match.round;
        if (!round || state.screen !== "match") return;
        const report = roundResult(round, {
            format: match.format,
            self: selfId(),
            name: nameOf,
        });
        // Exactly one result for a finished round (docs/games/results.md).
        void results(report ? "report" : "abandon", report);
        showResults(round, report);
        walker.place({});
        setScreen("results");
        sound.end();
    }

    /** Out of a round before it ends: nothing is reported. */
    function leaveRound() {
        match.leave();
        void results("abandon");
        setScreen("arrival");
    }

    // ----------------------------------------------------------- the screens

    function setScreen(next) {
        state.screen = next;
        ui.screen(next, { party: match.format !== manifest.party.solo });
    }

    /**
     * Where the lantern the visitor stands at is on the screen, in CSS
     * pixels: the nearest post's lamp. Null when it is out of view.
     */
    function lanternOnScreen() {
        const { x, z } = walker.state;
        let nearest = POSTS[0];
        for (const post of POSTS)
            if (
                Math.hypot(post[0] - x, post[1] - z) <
                Math.hypot(nearest[0] - x, nearest[1] - z)
            )
                nearest = post;
        const at = new THREE.Vector3(
            nearest[0],
            LAMP_HEIGHT,
            nearest[1]
        ).project(camera);
        if (at.z > 1 || Math.abs(at.x) > 1 || Math.abs(at.y) > 1) return null;
        return {
            x: (at.x * 0.5 + 0.5) * graphics.width,
            y: (0.5 - at.y * 0.5) * graphics.height,
        };
    }

    /** The walkable arrival: from the lobby's view, or the follow camera. */
    function goArrival(view) {
        const arrived = arrival(view, {
            at: SPAWN,
            facing: FACING,
            avatarHeight: HEIGHT,
            phone: phoneView(),
        });
        follow = arrived.camera;
        walker.scale = arrived.scale;
        walker.place({
            ...SPAWN,
            y: 0,
            rotation: arrived.avatarRotation,
        });
        jump.clear();
        state.lift = 0;
        // Crouched as the lobby left them (when it sent its view), facing
        // its camera, hands empty; they stand up on `entered`.
        kit.arrival.stage(view);
        kit.self.motion = {};
        setScreen("arrival");
        placeCamera();
    }

    function openMenu() {
        state.options = options();
        state.focus = 0;
        const open = match.joinable();
        ui.menu({
            text: `A round lasts ${
                config.round || ROUND_SECONDS
            } seconds. Lanterns caught is your score.`,
            options: state.options.map((format) => ({
                id: format.id,
                label: format.label,
                note:
                    format.id === manifest.party.solo
                        ? "You against the night"
                        : open
                        ? "Join the round in progress"
                        : "Your party, the same lanterns",
            })),
            focus: state.focus,
        });
        walker.place({});
        setScreen("menu");
    }

    /** The round's board, as rows for the interface. */
    function board(round, withNight) {
        const rows = standings(round).map((entry, index) => ({
            rank: index + 1,
            name: nameOf(entry.id),
            value: entry.score,
            current: entry.id === selfId(),
            gone: entry.gone,
        }));
        if (withNight)
            rows.push({ rank: "", name: "The night", value: round.missed });
        return rows;
    }

    function showResults(round, report) {
        const mine = round.scores[selfId()] ?? 0;
        const won =
            report &&
            report.winner !== null &&
            report.teams[report.winner].players[0].kind === "self";
        // Their best round on this account (or in this browser, for a
        // guest), beaten or not.
        const beat = keepBest(mine);
        ui.results({
            title: !report
                ? "The round is over"
                : won
                ? `You won with ${mine} lantern${mine === 1 ? "" : "s"}`
                : report.winner === null
                ? `A tie on ${mine}`
                : `You caught ${mine} lantern${mine === 1 ? "" : "s"}`,
            count: mine,
            rows: board(round, Object.keys(round.scores).length < 2),
            best: beat
                ? `A new best: ${mine}`
                : best.caught
                ? `Your best: ${best.caught}`
                : "",
            beat,
        });
    }

    // The interface is told every frame; it redraws only what changed.
    let boardText = "";
    function drawHud() {
        const round = match.round;
        if (state.screen !== "match" || !round) return;
        const remaining = Math.max(0, round.duration - round.elapsed);
        ui.score(round.scores[selfId()] ?? 0);
        ui.time(remaining, round.duration);
        if (match.format !== manifest.party.solo) {
            const text = `${JSON.stringify(round.scores)}|${round.gone.length}`;
            if (text !== boardText) {
                boardText = text;
                ui.board(board(round, false));
            }
        }
        const left = Math.ceil(remaining);
        if (left <= 5 && left !== state.lastSecond && left > 0) {
            state.lastSecond = left;
            sound.tick();
        }
    }

    // -------------------------------------------------------------- the frame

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
        return true;
    }

    function placeCamera() {
        // The pose being drawn, as the avatar is: aimed at `walker.state`
        // (whole steps) the avatar shakes against the view at 120 Hz.
        const feet = walker.shown;
        // The camera follows the ground under the visitor, not a jump.
        applyCameraPose(
            camera,
            cameraPose(follow, { x: feet.x, y: 0, z: feet.z }, size.w || 1280)
        );
    }

    function placePlayer(pose) {
        player.position.set(pose.x, pose.y, pose.z);
        // The walker's heading has 0 facing -z; the bodies face +z.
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
            // Lights only reach objects on a layer they share.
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
            fog: false,
        })
    );
    veil.frustumCulled = false;
    const veilScene = new THREE.Scene();
    veilScene.add(veil);
    const veilCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    /** Feet to the top of what is drawn of the visitor, in metres. */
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

    /**
     * Leaving: back to the arrival state wherever the visitor was (a round
     * left this way reports nothing), standing still in third person with
     * the lobby's follow camera, the interface hidden, the world fading to
     * black around the avatar.
     */
    function stageDeparture() {
        if (leaving.active)
            return new Promise((resolve) => resolve(departureShot()));
        if (state.screen === "match") {
            match.leave();
            void results("abandon");
        } else match.clear();
        setScreen("arrival");
        walker.place({ y: 0 });
        jump.clear();
        state.lift = 0;
        if (kit.arrival.phase !== "standing") kit.arrival.stage(null);
        kit.self.motion = {};
        follow = createFollowCamera({
            yaw: follow.yaw,
            scale: walker.scale,
            phone: phoneView(),
        });
        resize();
        placePlayer(walker.state);
        placeCamera();
        // One step of the body so it stands at rest, then it holds still.
        kit.update(0.3, camera);
        bearer.crouch(0);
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
        // Stay put until standing (the kit stands the avatar up on `entered`).
        const still = kit.arrival.crouch > 0 || state.inputPaused;
        const walking = (screen === "arrival" || screen === "match") && !still;

        if (screen === "title") {
            if (pressed.interact) goArrival(null);
        } else if (screen === "arrival") {
            if (pressed.interact && !still) openMenu();
        } else if (screen === "menu") {
            const count = state.options.length;
            if (pressed.down) state.focus = (state.focus + 1) % count;
            if (pressed.up) state.focus = (state.focus + count - 1) % count;
            if (pressed.up || pressed.down) ui.focus(state.focus);
            if (pressed.back) setScreen("arrival");
            else if (pressed.interact && count)
                start(state.options[state.focus].id);
        } else if (screen === "results") {
            if (pressed.interact) {
                match.clear();
                setScreen("arrival");
            }
        }

        // Walk, run, jump and look, as in the lobby (docs/games/locomotion.md).
        let strafe = 0,
            forward = 0,
            running = false;
        // Nobody at the controls (a check): head for the nearest lantern.
        const auto =
            walking && screen === "match" && state.autopilot && match.round;
        if (auto) {
            const way = autopilot(match.round, [
                walker.state.x,
                walker.state.z,
            ]);
            strafe = way.strafe;
            forward = way.forward;
            running = true;
        } else if (walking) {
            const keys = (input.turnLeft ?? 0) - (input.turnRight ?? 0);
            turnLook(
                follow,
                keys * CAMERA.keyTurnRate * seconds +
                    (bridge.touchTurn?.(seconds) ?? 0)
            );
            if (deltas.lookX || deltas.lookY)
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
        updateCamera(follow, seconds, moving);
        // The autopilot steers in the yard's own axes: a camera at yaw 0.
        const yaw = auto ? 0 : follow.yaw;
        const from = { x: walker.state.x, z: walker.state.z };
        const pose = walker.advance(seconds, {
            strafe,
            forward,
            yaw,
            running,
            jump: walking && jump.read(seconds),
        });
        if (screen === "arrival")
            state.walked += Math.hypot(
                walker.state.x - from.x,
                walker.state.z - from.z
            );
        state.lift = pose.y;
        placePlayer(pose);
        const pace = walker.speed();
        kit.self.motion = pose.floor
            ? { speed: pace }
            : {
                  air: true,
                  speed: pace,
                  // The second jump flips and a long drop falls, as in the lobby.
                  jumps: walker.state.jumpCount,
                  vy: walker.state.vy,
              };

        if (state.screen === "match")
            match.update(seconds, [walker.state.x, walker.state.z]);
        drawHud();

        placeCamera();
        kit.update(seconds, camera);
        bearer.root.visible = kit.self.kind !== "vrm";
        bearer.crouch(kit.arrival.crouch);
        const round = state.screen === "match" ? match.round : null;
        world.update(seconds, round?.lit ?? null, round?.elapsed ?? 0);

        sendPose(kit.pose(pose, pose.rotation));
        render();
    }

    // `pnpm games:check` walks here and compares the pace with the lobby's.
    exposeLocomotionProbe(
        () =>
            state.screen === "arrival" && !leaving.active && booted
                ? walker
                : null,
        () => {
            if (!booted || leaving.active || state.screen === "arrival") return;
            if (state.screen === "match") leaveRound();
            goArrival(null);
        }
    );

    // -------------------------------------------------------------- lifecycle

    async function prepare() {
        // The backend must be ready before model decoders ask about texture formats.
        await renderer.init();
        // The page shows it, in the game's words.
        const progress = (value, label) =>
            context.loading.progress(value, label);
        progress(0.1, "Laying the flagstones…");
        world = createWorld();
        scene.add(world.group);
        bearer = createBearer(HEIGHT);
        kit = createAvatarKit({
            services,
            // The batched name tags use a WebGL-only shader.
            nameTagMode: "sprite",
            // Preview the fitted body without moving the camera.
            onWear() {
                if (!booted || leaving.active) return;
                bearer.root.visible = false;
                render();
            },
            // Avatars move with the lobby's own clips, which the page
            // hands over (`services.motion`, wired in host.js). These made
            // in code (motion.js) only stand in where a page hands none.
            motion: async () => createMotion(),
            // Oncyber avatars may carry compressed textures.
            load: (bytes) => {
                // The same loader reads your own models' KTX2 textures:
                // createModelLoader(renderer) in @oncyber/kit-models.
                ktx ??= createKTX2Loader(renderer);
                return loadVRM(bytes, {
                    ktx2: ktx,
                    mtoonMaterialType: MToonNodeMaterial,
                });
            },
            height: HEIGHT,
            // This game's forward is -z; the kit's avatars face +z.
            heading: Math.PI,
            // A visitor with no avatar is the cloaked bearer, not the kit's stand-in.
            standIn: false,
            signal,
        });
        player.add(kit.self.root, bearer.root);
        scene.add(player, kit.group);
        sound = createSound(context.audio);
        progress(0.4, "Lighting the lanterns…");
        setScreen("boot");
        resize();
        placePlayer(walker.state);
        placeCamera();
        await renderer.compileAsync(scene, camera);
        progress(0.7, "Finding your avatar…");
        // The visitor's own avatar; the bearer is the fallback.
        await Promise.race([
            kit.loadSelf(),
            new Promise((r) => setTimeout(() => r(false), 15000)),
        ]);
        progress(1, "Ready");
        booted = true;
        // The first frame: the courtyard is on the canvas before the host
        // says `first-frame` and `ready`.
        bearer.root.visible = kit.self.kind !== "vrm";
        world.update(0, null, 0);
        render();
    }

    function enter(continuity) {
        trip = continuity.trip ?? null;
        state.came = continuity.arrival?.from === "lobby" ? "lobby" : "direct";
        ui.lobby(config.embedded);
        // Changing avatar: the page's picker (the host's `connectAvatar`).
        // No page, no picker, no button.
        ui.avatar(!!bridge.changeAvatar);
        // Nothing waits for it: the best is shown when a round ends.
        void readBest();

        if (state.came === "lobby") goArrival(continuity.arrival.view);
        else if (config.autoplay) {
            // A check's own match (game.json "results"): straight in.
            goArrival(null);
            start(manifest.party.solo, true);
        } else {
            // A direct visit: the title card over the courtyard.
            goArrival(null);
            setScreen("title");
        }
        resize();
        render();
    }

    /** A member arrived in the party's room or left it. */
    function party(next) {
        trip = next;
        if (state.screen === "menu") openMenu();
    }

    // The party stage of the check asks what is offered and what is being
    // played, and picks an option with nobody at the keyboard.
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
        match: state.screen === "match" ? match.report() : null,
    }));
    link?.on("choose", (option) => {
        if (options().some((format) => format.id === option))
            start(option, true);
    });
    link?.on("arrived", ({ member, late }) => {
        if (late && match.versus)
            ui.notice(`${member.name} arrived: they can join this round`);
    });

    bridge.peers = (players) => kit?.setPeers(players);
    // The visitor chose another avatar in the page's picker: wear it in
    // place (the cloaked bearer steps aside once an avatar is on).
    bridge.wear = (ref) => kit?.wear(ref);
    bridge.entered = () => kit?.arrival.enter();
    bridge.stageDeparture = stageDeparture;
    bridge.redraw = () => {
        if (!booted) return;
        resize();
        placeCamera();
        render();
    };
    bridge.versus = () => match.versus;
    bridge.soloMatch = () => state.screen === "match" && !match.versus;
    bridge.away = (hidden) => match.away(hidden);

    // What a pause keeps, and what a live draft (docs/games/live.md) is
    // handed from the version before it: where the visitor stands and
    // looks. A draft starts the round over; the visitor keeps their place.
    function suspend() {
        const { x, z, rotation } = walker.state;
        return {
            screen: state.screen,
            at: { x, z, rotation },
            yaw: follow.yaw,
        };
    }
    function restore(saved, how) {
        // A pause: the round, the walker and the camera are all still in
        // memory, as they were.
        const at = saved?.at;
        if (!how?.handed || !at) return;
        // A new version of the game, made from a draft: past the title the
        // visitor had already left, standing where they stood, looking
        // where they looked. They may not have taken a step yet, so this
        // goes by who saved the state, never by whether anything moved.
        if (state.screen === "title" && saved.screen !== "title")
            goArrival(null);
        if (state.screen !== "arrival") return;
        walker.place({ x: at.x, z: at.z, rotation: at.rotation });
        follow = createFollowCamera({
            yaw: Number.isFinite(saved.yaw) ? saved.yaw : follow.yaw,
            scale: walker.scale,
            phone: phoneView(),
        });
        placePlayer(walker.state);
        placeCamera();
    }

    function inputPaused(paused) {
        state.inputPaused = paused;
        // A walker keeps gliding after its keys are let go: stop it dead.
        if (paused) walker.place({});
    }

    function inspect() {
        const facts = kit ? kit.inspect() : {};
        const round = match.round;
        const feet = walker.state;
        const middle = new THREE.Vector3(feet.x, HEIGHT * 0.5, feet.z).project(
            camera
        );
        return {
            booted,
            backend: renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2",
            screen: state.screen,
            position: [round2(feet.x), round2(feet.z)],
            // While arriving: the handoff as it is drawn this frame.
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
            options: options()
                .map((format) => format.id)
                .join(","),
            format: match.format,
            role: match.role,
            phase: round ? (round.over ? "over" : "playing") : "idle",
            score: round ? round.scores[selfId()] ?? 0 : 0,
            missed: round ? round.missed : 0,
            left: round ? Math.ceil(round.duration - round.elapsed) : 0,
            lanterns: round ? Object.keys(round.lit).length : 0,
            lanternsLit: round ? Object.keys(round.lit).length > 0 : false,
            players: round ? Object.keys(round.scores).length : 0,
            best: best.caught,
            leaving: leaving.active,
            ...facts,
            // The bearer stands in until (or unless) the avatar loads.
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
        match.dispose();
        ui.dispose();
        sound?.dispose();
        kit?.dispose();
        bearer?.dispose();
        world?.dispose();
        ktx?.dispose();
        veil.geometry.dispose();
        veil.material.dispose();
        renderer.dispose();
        for (const key of [
            "peers",
            "entered",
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
