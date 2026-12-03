import * as THREE from "three";
import { describeArrival } from "@oncyber/game-runtime/arrival";
import manifest from "../game.json";
import { GAMES, STATIONS } from "./engine.js";
import { createStaging } from "./staging.js";
import { createCharacters, CHARACTER_HEIGHT } from "./characters.js";
import { createFairNetwork } from "./network.js";
import { createHUD } from "./hud.js";
import { createSound } from "./sound.js";

export const bridge = {};

function stationNear(player) {
    let closest = null;
    let radius = 2.7;
    for (const [id, point] of Object.entries(STATIONS)) {
        const distance = Math.hypot(player.x - point.x, player.z - point.z);
        if (distance < radius) {
            closest = id;
            radius = distance;
        }
    }
    return closest;
}

function resultFor(snapshot, selfId) {
    const teams = snapshot.standings.map(({ id, name, score }) => ({
        score,
        players: [{ id, name, kind: id === selfId ? "self" : "peer" }],
    }));
    if (!teams.some((team) => team.players[0].id === selfId)) return null;
    if (teams.length === 1) {
        // Solo results compete against the same par displayed in the fairground.
        const time = snapshot.round.runners?.[selfId]?.finish;
        const target =
            snapshot.game === "ribbon"
                ? time != null
                    ? teams[0].score + Math.round((time - 24) * 100)
                    : 1000
                : 8;
        teams.push({
            score: target,
            players: [
                { id: "clockwork-par", name: "Fairground par", kind: "cpu" },
            ],
        });
    }
    const best = Math.max(...teams.map((t) => t.score));
    const winners = teams.filter((t) => t.score === best);
    return {
        format: snapshot.game,
        teams,
        winner: winners.length === 1 ? teams.indexOf(winners[0]) : null,
        durationSeconds: snapshot.round.elapsed,
    };
}

export default function createGame(context) {
    const cfg = bridge.config || {};
    const stage = createStaging(THREE, context.graphics);
    const characters = createCharacters({ THREE, ...stage, context });
    const audio = createSound(context.audio);
    const seed = globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
    const net = createFairNetwork({
        link: bridge.link,
        name: context.services.identity.name,
        seed,
        partySpec: manifest.party,
    });
    let state = net.snapshot();
    let selected = Object.hasOwn(GAMES, cfg.game || "") ? cfg.game : "ribbon";
    let local = null,
        nearby = null,
        trip = null,
        came = "direct";
    let ready = false,
        entered = false,
        leaving = false,
        held = false,
        walked = 0,
        poseTime = 0;
    let plazaPose = null;
    let openMatch = null,
        recorded = null,
        lastPhase = "lobby";
    const hudElement = document.querySelector("#hud");
    const call = (cap, op, value = null) =>
        context.services
            .call(cap, op, value, context.signal)
            .catch((error) =>
                console.warn("[windward-fair]", op, error?.message ?? error)
            );

    function select(game) {
        if (!Object.hasOwn(GAMES, game)) return;
        selected = game;
        audio.select?.();
    }

    function start(game = selected, solo = false) {
        if (leaving || held || !entered || !Object.hasOwn(GAMES, game)) return;
        selected = game;
        if (net.command({ type: "start", game }, { solo }))
            state = net.snapshot();
    }

    function lobby() {
        if (leaving || !entered) return;
        if (net.command({ type: "lobby" })) state = net.snapshot();
    }

    const hud = createHUD(hudElement, {
        start,
        lobby,
        select,
        avatar: () => bridge.changeAvatar?.(),
        exit: () => call("travel", "lobby"),
    });
    const removeChoose = bridge.link?.on("choose", (option) => {
        const offered = net.report().options.find((item) => item.id === option);
        if (offered) start(selected, offered.solo);
    });

    function results() {
        const id = net.matchId;
        const entrant = state.players.some(
            (p) => p.id === net.selfId && !p.spectating
        );
        if (openMatch && (!entrant || openMatch !== id)) {
            void call("results", "abandon");
            openMatch = null;
        }
        if (!entrant || !id || recorded === id) return;
        if (openMatch !== id) {
            void call("results", "begin", { match: id });
            openMatch = id;
        }
        if (state.phase === "results") {
            const report = resultFor(state, net.selfId);
            void call("results", report ? "report" : "abandon", report);
            openMatch = null;
            recorded = id;
        }
    }

    function controls() {
        if (held || leaving) return net.input({ x: 0, z: 0, action: false });
        const { input, pressed } = context;
        if (state.phase === "lobby") {
            if (pressed.next) {
                const events = Object.keys(GAMES);
                select(events[(events.indexOf(selected) + 1) % events.length]);
            }
            if (pressed.interact)
                start(selected, trip && net.selfId !== state.hostId);
            // Social motion is published as a native room pose. The match simulation
            // owns player positions only after the group starts a round.
            return net.input({ x: 0, z: 0, action: false });
        }
        if (state.phase === "results") {
            if (pressed.interact || pressed.back) lobby();
            return;
        }
        if (
            pressed.interact &&
            !state.players.some((p) => p.id === net.selfId && !p.spectating)
        ) {
            start(state.game || selected, true);
            return;
        }
        if (pressed.back) {
            lobby();
            return;
        }
        const x = (input.right || 0) - (input.left || 0);
        const z = (input.down || 0) - (input.up || 0);
        net.input({
            x,
            z,
            action: !!(input.jump || pressed.jump || pressed.interact),
        });
    }

    // The room has six competition seats. Every visitor, including an extra
    // spectator, still has their own walkable avatar in the public plaza.
    function visitor() {
        return {
            id: net.selfId,
            name: context.services.identity.name,
            index: 0,
            color: 0xf26948,
            x: 0,
            y: 0,
            z: 3,
            vx: 0,
            vy: 0,
            vz: 0,
            facing: 0,
            action: "idle",
            actionTime: 0,
            score: 0,
            spectating: true,
        };
    }
    function present(dt, force = false) {
        const base =
            state.players.find((p) => p.id === net.selfId) ?? visitor();
        const previousLocal = local;
        if (state.phase === "lobby" && base) {
            if (lastPhase !== "lobby") stage.resetLobby(base);
            local = stage.lobbyPlayer(base, context, dt, held || !entered);
            const next = stationNear(local);
            if (next && next !== nearby) selected = next;
            nearby = next;
            if (previousLocal && lastPhase === "lobby")
                walked += Math.hypot(
                    local.x - previousLocal.x,
                    local.z - previousLocal.z
                );
        } else {
            nearby = null;
            local = base || null;
        }
        const focus =
            state.phase === "lobby" || !local?.spectating
                ? local
                : state.players.find((p) => !p.spectating) || local;
        stage.update(state, focus, dt);
        characters.update(
            state.phase === "lobby" && local ? [local] : state.players,
            net.selfId,
            dt,
            state.time,
            state.phase
        );
        poseTime += dt;
        if (
            entered &&
            state.phase === "lobby" &&
            local &&
            (force || poseTime >= 0.1)
        ) {
            poseTime = 0;
            plazaPose = characters.pose(local);
            bridge.pose?.(plazaPose);
        } else if (
            entered &&
            state.phase !== "lobby" &&
            lastPhase === "lobby" &&
            plazaPose
        ) {
            bridge.pose?.({ ...plazaPose, y: 0, a: 0 });
        }
        audio.update(state, local, dt);
        hud.update(state, net.selfId, {
            selected,
            nearby,
            partySize: trip?.size || 1,
            isHost: net.selfId === state.hostId,
            canParty: true,
            solo: net.practicing,
            embedded: cfg.embedded,
            canAvatar: !!bridge.changeAvatar,
            device: globalThis.matchMedia?.("(pointer:coarse)").matches
                ? "phone"
                : "desktop",
        });
        stage.draw();
        lastPhase = state.phase;
    }

    Object.assign(bridge, {
        peers: (records) => characters.peers(records),
        wear: (ref) => characters.wear(ref),
        entered: () => {
            characters.revealed();
            stage.released();
        },
        redraw: () => {
            if (ready) stage.draw();
        },
        versus: () => net.versus,
        soloMatch: () =>
            !net.versus && ["playing", "countdown"].includes(state.phase),
        away: (value) => net.away(value),
        stageDeparture: () => {
            leaving = true;
            hudElement.hidden = true;
            if (openMatch) {
                void call("results", "abandon");
                openMatch = null;
            }
            stage.halt();
            characters.depart();
            const shot = stage.depart(local ? { ...local, y: 0 } : visitor());
            stage.draw();
            return Promise.resolve(shot);
        },
    });

    return {
        async prepare() {
            context.loading.progress(0.15, "Opening the fairground");
            present(0);
            context.loading.progress(0.65, "Fitting your avatar");
            await characters.prepare();
            if (context.signal.aborted) return;
            ready = true;
            present(0);
            context.loading.progress(1, "Ready");
        },
        enter(continuity) {
            trip = continuity.trip;
            net.party(trip);
            state = net.snapshot();
            came = continuity.arrival?.from || "direct";
            entered = true;
            characters.enter(continuity);
            const base =
                state.players.find((p) => p.id === net.selfId) ?? visitor();
            stage.arrival(continuity.arrival?.view, base);
            if (cfg.autoplay) start(selected, true);
            present(0, true);
        },
        party(next) {
            trip = next;
            net.party(next);
        },
        update(dt) {
            if (!ready || leaving) return;
            controls();
            net.tick(dt);
            state = net.snapshot();
            results();
            present(dt);
        },
        inputPaused(value) {
            held = value;
            if (held) {
                stage.halt();
                net.input({ x: 0, z: 0, action: false });
            }
        },
        suspend() {
            return { selected };
        },
        restore(saved) {
            if (saved && Object.hasOwn(GAMES, saved.selected))
                selected = saved.selected;
        },
        inspect() {
            const actor = local;
            const body = characters.inspect();
            const network = net.report();
            return {
                ...stage.inspect(),
                ...body,
                booted: ready,
                came,
                walked: walked > 0.3,
                leaving,
                screen:
                    state.phase === "lobby"
                        ? "arrival"
                        : state.phase === "results"
                        ? "results"
                        : "match",
                phase: state.phase,
                game: state.game,
                selected,
                score: actor?.score || 0,
                remaining: state.remaining,
                position: actor ? [actor.x, actor.z] : [0, 0],
                height: actor?.y || 0,
                action: actor?.action || "idle",
                players: state.players.length,
                partySize: trip?.size || 1,
                format: network.match?.format || "solo",
                options: network.options.map((o) => o.id).join(","),
                standings: state.standings.map((p) => ({
                    id: p.id,
                    score: p.score,
                    rank: p.rank,
                })),
                arrival:
                    state.phase === "lobby" && actor
                        ? describeArrival({
                              camera: stage.camera.position,
                              fov: stage.camera.fov,
                              avatar: actor,
                              avatarHeight: CHARACTER_HEIGHT,
                              avatarForward: {
                                  x: Math.sin(actor.facing),
                                  z: Math.cos(actor.facing),
                              },
                              crouched: body.crouched,
                              handsEmpty: true,
                          })
                        : null,
            };
        },
        dispose() {
            removeChoose?.();
            if (openMatch) void call("results", "abandon");
            hud.dispose();
            audio.dispose();
            characters.dispose();
            net.dispose();
            stage.dispose();
            for (const key of [
                "peers",
                "wear",
                "entered",
                "redraw",
                "versus",
                "soloMatch",
                "away",
                "stageDeparture",
            ])
                delete bridge[key];
        },
    };
}
