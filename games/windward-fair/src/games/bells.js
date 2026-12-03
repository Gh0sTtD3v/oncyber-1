import { createBellTheatre } from "./bells-stage.js";

const TAU = Math.PI * 2;
const PLAYER_RADIUS = 6.65;
const REACH = 1.78;
const SWING = 0.36;
const CONTACT = 0.065;
const WARMUP = 0.7;
const LENGTH = 36;

export const stations = [
    { x: 0, z: 0 },
    ...Array.from({ length: 6 }, (_, i) => ({
        x: 4.12 * Math.sin((i * TAU) / 6 + Math.PI / 6),
        z: 4.12 * Math.cos((i * TAU) / 6 + Math.PI / 6),
    })),
];

function nextInt(round) {
    round.rng = (Math.imul(round.rng, 1664525) + 1013904223) >>> 0;
    return round.rng;
}

function wave(round, count) {
    const old = round.lit;
    const candidates = stations.map((_, i) => i);
    for (let i = candidates.length - 1; i > 0; i--) {
        const j = nextInt(round) % (i + 1);
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    // Prefer fresh stations. A full room still gets enough open notes to share.
    const fresh = candidates.filter((i) => !old.includes(i));
    const repeats = candidates.filter((i) => old.includes(i));
    const num = Math.min(5, 2 + Math.ceil(count / 2));
    round.lit = [...fresh, ...repeats].slice(0, num);
    round.beat++;
    round.gold = round.beat % 3 === 0 ? round.lit[0] : -1;
    round.claimed = 0;
    round.waveStart = round.waveEnd;
    round.opens = round.waveStart + WARMUP;
    round.waveEnd = round.waveStart + (round.waveStart < 20 ? 3.0 : 2.55);
}

function spawn(index) {
    const a = ((index % 6) * TAU) / 6;
    return { x: 5.45 * Math.sin(a), z: 5.45 * Math.cos(a) };
}

function init(players, seed) {
    const round = {
        elapsed: 0,
        rng: Number(seed) >>> 0,
        beat: 0,
        lit: [],
        gold: -1,
        claimed: 0,
        waveStart: 0,
        opens: 0,
        waveEnd: 0,
        hits: Array(7).fill(-10),
        players: {},
    };
    wave(round, players.length);
    return round;
}

function playerMotion(player, input, dt) {
    const ix = Number(input?.x) || 0;
    const iz = Number(input?.z) || 0;
    const divisor = Math.max(1, Math.hypot(ix, iz));
    const gain = 1 - Math.exp(-(ix || iz ? 18 : 23) * dt);
    player.vx += ((ix / divisor) * 7.15 - player.vx) * gain;
    player.vz += ((iz / divisor) * 7.15 - player.vz) * gain;
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    const dist = Math.hypot(player.x, player.z);
    if (dist > PLAYER_RADIUS) {
        const nx = player.x / dist,
            nz = player.z / dist;
        const out = Math.max(0, nx * player.vx + nz * player.vz);
        player.vx -= out * nx;
        player.vz -= out * nz;
        player.x = nx * PLAYER_RADIUS;
        player.z = nz * PLAYER_RADIUS;
    }
    if (Math.hypot(player.vx, player.vz) > 0.3)
        player.facing = Math.atan2(player.vx, player.vz);
    player.y = 0;
}

function nearestOpen(round, player) {
    let nearest = -1;
    let best = REACH * REACH;
    for (const id of round.lit) {
        if (round.claimed & (1 << id)) continue;
        const spot = stations[id];
        const d = (player.x - spot.x) ** 2 + (player.z - spot.z) ** 2;
        if (d <= best) {
            nearest = id;
            best = d;
        }
    }
    return nearest;
}

function step(round, players, inputs, dt) {
    while (round.elapsed >= round.waveEnd) wave(round, players.length);
    const claims = [];
    for (const player of players) {
        const input = inputs[player.id];
        const state = (round.players[player.id] ??= {
            ready: 0,
            buffered: -1,
            combo: 0,
            lastBeat: -2,
        });
        playerMotion(player, input, dt);
        if (input?.action && round.elapsed >= state.ready) {
            state.ready = round.elapsed + SWING;
            state.buffered = round.elapsed + 0.14;
        }
        player.actionTime = Math.max(0, state.ready - round.elapsed);
        player.action = player.actionTime > 0 ? "strike" : "";
        // The mallet reaches its accent just after windup. The short contact
        // window also forgives an input made a few frames before a bell lights.
        if (round.elapsed > state.buffered) continue;
        const id = nearestOpen(round, player);
        if (id < 0) continue;
        const spot = stations[id];
        if (Math.hypot(spot.x - player.x, spot.z - player.z) > 0.04) {
            player.facing = Math.atan2(spot.x - player.x, spot.z - player.z);
        }
        if (player.actionTime > SWING - CONTACT || round.elapsed < round.opens)
            continue;
        state.buffered = -1;
        claims.push({ id, player, state });
    }
    // A shared strike within one server tick awards both players.
    for (const { id, player, state } of claims) {
        round.claimed |= 1 << id;
        round.hits[id] = round.elapsed;
        if (state.lastBeat !== round.beat) {
            state.combo =
                state.lastBeat === round.beat - 1
                    ? Math.min(3, state.combo + 1)
                    : 1;
        }
        state.lastBeat = round.beat;
        const gain = (round.gold === id ? 3 : 1) + (state.combo === 3 ? 1 : 0);
        player.score += gain;
    }
}

export const bells = {
    id: "bells",
    title: "Bell Bash",
    instruction: "Run to a glowing bell and swing. Pink bells score triple!",
    duration: LENGTH,
    spawn,
    init,
    step,
    camera() {
        return { target: [0, 0.3, -0.75], offset: [0, 13.2, 15.8] };
    },
    view(THREE, stage) {
        return createBellTheatre(THREE, stage, stations);
    },
};
