import { ribbon } from "./games/ribbon.js";
import { bells } from "./games/bells.js";
import { kites } from "./games/kites.js";

export const GAMES = Object.freeze({ ribbon, bells, kites });
export const STATIONS = Object.freeze({
    ribbon: { x: -7, z: -5 },
    bells: { x: 0, z: -8 },
    kites: { x: 7, z: -5 },
});
export const ROOM_CAPACITY = 6;
export const TICK_RATE = 60;

const PALETTE = [0xf26948, 0x39aaa6, 0xf1b83b, 0xa094cf, 0x5487ca, 0xe07ba7];
const STEP = 1 / TICK_RATE;
const COUNTDOWN_FRAMES = 3 * TICK_RATE;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const neutral = () => ({ x: 0, z: 0, held: false, pending: false, seq: -1 });

function runningSeed(seed, roundNumber) {
    let n = (seed + Math.imul(roundNumber, 0x9e3779b9)) >>> 0;
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return (n ^ (n >>> 15)) >>> 0;
}

function lobbySpawn(index) {
    const x = [0, -1.9, 1.9, -3.8, 3.8, 0];
    return { x: x[index % ROOM_CAPACITY], z: index === 5 ? 5 : 3 };
}

function place(player, position, facing = 0) {
    Object.assign(player, {
        x: position.x,
        y: 0,
        z: position.z,
        vx: 0,
        vy: 0,
        vz: 0,
        facing,
        action: "idle",
        actionTime: 0,
    });
}

// Rebuild the actor at a mode boundary, so a game's own state cannot leak into a rematch.
function resetActor(player, position, facing = 0) {
    const { id, index, name, color } = player;
    const fresh = { id, index, name, color, score: 0, spectating: false };
    place(fresh, position, facing);
    return fresh;
}

function lobbyStep(player, input) {
    const speed = 6.7;
    const smoothing = input.x || input.z ? 0.26 : 0.34;
    player.vx += (input.x * speed - player.vx) * smoothing;
    player.vz += (input.z * speed - player.vz) * smoothing;
    const x = player.x + player.vx * STEP;
    const z = player.z + player.vz * STEP;
    player.x = clamp(x, -12, 12);
    player.z = clamp(z, -10, 10);
    if (x !== player.x) player.vx = 0;
    if (z !== player.z) player.vz = 0;
    if (Math.hypot(player.vx, player.vz) > 0.18) {
        const target = Math.atan2(player.vx, player.vz);
        const difference = Math.atan2(
            Math.sin(target - player.facing),
            Math.cos(target - player.facing)
        );
        player.facing += difference * 0.28;
    }
    if (input.action && player.y === 0) player.vy = 6.7;
    player.vy -= 20 * STEP;
    player.y = Math.max(0, player.y + player.vy * STEP);
    if (player.y === 0) player.vy = 0;
    const action =
        player.y > 0
            ? "jump"
            : Math.hypot(player.vx, player.vz) > 0.2
            ? "walk"
            : "idle";
    player.action = action;
    player.actionTime =
        action === "jump" ? Math.max(0, (player.vy + 6.7) / 20) : 0;
}

function ranking(players, departed) {
    const ranked = [...players, ...departed.values()]
        .filter((p) => !p.spectating)
        .sort((a, b) => b.score - a.score || a.index - b.index);
    let rank = 0;
    return ranked.map(({ id, name, index, color, score }, i) => {
        if (!i || ranked[i - 1].score !== score) rank = i + 1;
        return { id, name, index, color, score, rank, left: departed.has(id) };
    });
}

/** All inputs are applied at fixed simulation boundaries, independently of render and network rates. */
export function createEngine(seed = 1, saved) {
    const state = saved
        ? structuredClone(saved)
        : {
              phase: "lobby",
              game: null,
              players: [],
              hostId: null,
              round: { elapsed: 0 },
              remaining: 0,
              time: 0,
              frame: 0,
              phaseFrame: 0,
              roundNumber: 0,
              seed: seed >>> 0,
          };
    let carry = state.carry || 0;
    const inputs = new Map(state.controls || []);
    const departed = new Map(state.departed || []);
    // Derived/transport fields never participate in simulation.
    for (const key of ["carry", "controls", "departed", "standings"])
        delete state[key];

    function findPlayer(id) {
        return state.players.find((player) => player.id === id);
    }

    function lobby() {
        state.phase = "lobby";
        state.game = null;
        state.round = { elapsed: 0 };
        state.phaseFrame = 0;
        state.remaining = 0;
        departed.clear();
        state.players = state.players.map((player, index) => {
            player.index = index;
            return resetActor(player, lobbySpawn(index));
        });
        for (const input of inputs.values()) input.pending = false;
    }

    function join(id, name, color) {
        if (
            typeof id !== "string" ||
            !id.length ||
            id.length > 160 ||
            Object.hasOwn(Object.prototype, id)
        )
            return false;
        if (findPlayer(id)) return true;
        if (state.players.length >= ROOM_CAPACITY) return false;
        let player;
        if (departed.has(id)) {
            player = departed.get(id);
            departed.delete(id);
        } else {
            const taken = new Set(
                [...state.players, ...departed.values()].map((p) => p.index)
            );
            let index = 0;
            while (taken.has(index)) index++;
            const cleanName =
                typeof name === "string" ? name.trim().slice(0, 24) : "";
            player = resetActor(
                {
                    id,
                    index,
                    name: cleanName || "Guest " + (index + 1),
                    color: Number.isInteger(color)
                        ? clamp(color, 0, 0xffffff)
                        : PALETTE[index % PALETTE.length],
                },
                lobbySpawn(index)
            );
            player.spectating = state.phase !== "lobby";
        }
        state.players.push(player);
        inputs.set(id, neutral());
        if (state.hostId === null) state.hostId = id;
        return true;
    }

    function leave(id) {
        const player = findPlayer(id);
        if (!player) return false;
        if (!player.spectating && state.phase !== "lobby")
            departed.set(id, player);
        state.players = state.players.filter((p) => p.id !== id);
        inputs.delete(id);
        if (state.hostId === id) {
            state.hostId =
                (state.players.find((p) => !p.spectating) || state.players[0])
                    ?.id ?? null;
        }
        if (!state.players.some((p) => !p.spectating)) lobby();
        return true;
    }

    function input(id, packet) {
        const control = inputs.get(id);
        if (!control || !packet) return false;
        if (Number.isSafeInteger(packet.seq)) {
            if (packet.seq <= control.seq) return false;
            control.seq = packet.seq;
        }
        const x = Number.isFinite(packet.x) ? clamp(packet.x, -1, 1) : 0;
        const z = Number.isFinite(packet.z) ? clamp(packet.z, -1, 1) : 0;
        const divisor = Math.max(1, Math.hypot(x, z));
        control.x = x / divisor;
        control.z = z / divisor;
        const held = packet.action === true;
        if (held && !control.held) control.pending = true;
        control.held = held;
        return true;
    }

    function command(id, request) {
        if (state.hostId === null || id !== state.hostId || !request)
            return false;
        if (request.type === "lobby") {
            if (state.phase !== "lobby") lobby();
            return true;
        }
        if (request.type !== "start" || !Object.hasOwn(GAMES, request.game))
            return false;
        if (state.phase !== "lobby" && state.phase !== "results") return false;
        const game = GAMES[request.game];
        departed.clear();
        state.game = game.id;
        state.phase = "countdown";
        state.phaseFrame = 0;
        state.roundNumber++;
        state.remaining = COUNTDOWN_FRAMES / TICK_RATE;
        state.players = state.players.map((player, index) => {
            player.index = index;
            return resetActor(
                player,
                game.spawn(index),
                game.id === "ribbon" ? Math.PI : 0
            );
        });
        state.round = game.init(
            state.players,
            runningSeed(state.seed, state.roundNumber)
        );
        state.round.elapsed = 0;
        for (const control of inputs.values()) control.pending = false;
        return true;
    }

    function finish(active) {
        state.phase = "results";
        state.phaseFrame = 0;
        state.remaining = 0;
        const best = ranking(active, departed)[0]?.score;
        for (const player of active) {
            player.vx = player.vy = player.vz = player.y = 0;
            player.action = player.score === best ? "celebrate" : "idle";
            player.actionTime = 0;
        }
    }

    function step() {
        state.frame++;
        state.phaseFrame++;
        state.time = state.frame / TICK_RATE;
        const game = GAMES[state.game];
        const active = state.players.filter((p) => !p.spectating);
        const frameInputs = Object.create(null);
        for (const p of active) {
            const control = inputs.get(p.id);
            frameInputs[p.id] = {
                x: control.x,
                z: control.z,
                action: control.pending,
            };
            control.pending = false;
        }
        if (state.phase === "lobby") {
            for (const player of active)
                lobbyStep(player, frameInputs[player.id]);
        } else if (state.phase === "countdown") {
            state.remaining =
                Math.max(0, COUNTDOWN_FRAMES - state.phaseFrame) / TICK_RATE;
            if (state.phaseFrame === COUNTDOWN_FRAMES) {
                state.phase = "playing";
                state.phaseFrame = 0;
                state.remaining = game.duration;
            }
        } else if (state.phase === "playing") {
            state.round.elapsed = state.phaseFrame / TICK_RATE;
            state.remaining = Math.max(0, game.duration - state.round.elapsed);
            const complete = game.step(state.round, active, frameInputs, STEP);
            if (complete || state.remaining <= 0) finish(active);
        }
    }

    function tick(dt) {
        if (!Number.isFinite(dt) || dt <= 0) return;
        carry += dt;
        const count = Math.floor((carry + 1e-10) * TICK_RATE);
        if (!count) return;
        carry = Math.max(0, carry - count * STEP);
        for (let i = 0; i < count; i++) step();
    }

    function snapshot() {
        return structuredClone({
            ...state,
            carry,
            controls: [...inputs],
            departed: [...departed],
            standings: ranking(state.players, departed),
        });
    }

    return { join, leave, input, command, tick, snapshot };
}
