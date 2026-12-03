import { createKiteHarbour } from "./kites-harbour.js";

const HALF_X = 6.75;
const HALF_Z = 4.65;
const DURATION = 32;
const DASH_TIME = 0.23;
const DASH_RECHARGE = 0.82;
const TAU = Math.PI * 2;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// A shuffled itinerary spreads landings across the boardwalk. Small gusts move
// each landing inside its cell, so the ring is still an exact promise of contact.
const berths = [
    [-4.55, -3.05],
    [0, -3.1],
    [4.55, -3.05],
    [-4.8, 0],
    [0, 0],
    [4.8, 0],
    [-4.55, 3.05],
    [0, 3.1],
    [4.55, 3.05],
];

function hash(value) {
    let result = 2166136261;
    for (const character of String(value))
        result = Math.imul(result ^ character.charCodeAt(0), 16777619);
    return result >>> 0;
}
function random(round) {
    round.seed = (Math.imul(round.seed, 1664525) + 1013904223) >>> 0;
    return round.seed / 4294967296;
}
function nextBerth(round) {
    if (!round.berths.length) {
        round.berths = berths.map((_, i) => i);
        for (let i = round.berths.length - 1; i > 0; i--) {
            const j = Math.floor(random(round) * (i + 1));
            [round.berths[i], round.berths[j]] = [
                round.berths[j],
                round.berths[i],
            ];
        }
        if (round.berths.at(-1) === round.lastBerth)
            [round.berths[0], round.berths[8]] = [
                round.berths[8],
                round.berths[0],
            ];
    }
    round.lastBerth = round.berths.pop();
    return berths[round.lastBerth];
}
function launch(round, at, first = false) {
    const [x, z] = first ? [0, 0] : nextBerth(round);
    const life = first ? 2.05 : 2.2 + random(round) * 0.85;
    const id = round.nextId++;
    round.kites.push({
        id,
        x: x + (first ? 0 : (random(round) - 0.5) * 0.85),
        z: z + (first ? 0 : (random(round) - 0.5) * 0.7),
        birth: at,
        landing: at + life,
        wind: random(round) * TAU,
        color: id % 5 === 4 ? 3 : id % 3,
        value: id % 5 === 4 ? 3 : 1,
        caughtBy: null,
        caughtAt: -1,
    });
}

function spawn(index) {
    const angle = ((index % 6) * Math.PI) / 3;
    return { x: Math.sin(angle) * 2.6, z: Math.cos(angle) * 2.6 };
}
function init(players, seed) {
    const round = {
        elapsed: 0,
        seed: hash(seed ?? "fair"),
        berths: [],
        lastBerth: -1,
        kites: [],
        motion: {},
        nextId: 0,
        nextLaunch: 0.68,
    };
    launch(round, 0, true);
    return round;
}
function move(round, player, input, dt) {
    const state = (round.motion[player.id] ??= {
        dash: 0,
        rest: 0,
        dx: 0,
        dz: 0,
    });
    const ix = clamp(Number(input?.x) || 0, -1, 1);
    const iz = clamp(Number(input?.z) || 0, -1, 1);
    const mag = Math.hypot(ix, iz);
    const nx = ix / Math.max(1, mag);
    const nz = iz / Math.max(1, mag);
    const moving = mag > 0.075;
    state.rest = Math.max(0, state.rest - dt);
    if (input?.action && state.rest === 0) {
        const heading = moving ? Math.atan2(nx, nz) : player.facing || 0;
        state.dx = Math.sin(heading);
        state.dz = Math.cos(heading);
        state.dash = DASH_TIME;
        state.rest = DASH_RECHARGE;
        player.facing = heading;
    }

    if (state.dash > 0) {
        const dashSpeed = 7.8 + (5 * state.dash) / DASH_TIME;
        player.vx = state.dx * dashSpeed;
        player.vz = state.dz * dashSpeed;
        player.y = Math.sin((Math.PI * state.dash) / DASH_TIME) * 0.17;
        player.action = "dash";
        player.actionTime = state.dash;
        state.dash = Math.max(0, state.dash - dt);
    } else {
        const follow = 1 - Math.exp(-dt * (moving ? 20 : 25));
        player.vx = (player.vx || 0) + (nx * 5.65 - (player.vx || 0)) * follow;
        player.vz = (player.vz || 0) + (nz * 5.65 - (player.vz || 0)) * follow;
        if (moving) player.facing = Math.atan2(nx, nz);
        player.y = 0;
        if (player.action === "catch" && player.actionTime > dt)
            player.actionTime -= dt;
        else {
            player.action = "";
            player.actionTime = 0;
        }
    }
    const x = player.x + player.vx * dt;
    const z = player.z + player.vz * dt;
    player.x = clamp(x, -HALF_X, HALF_X);
    player.z = clamp(z, -HALF_Z, HALF_Z);
    if (player.x !== x) player.vx = 0;
    if (player.z !== z) player.vz = 0;
}

function step(round, players, inputs, dt) {
    const now = round.elapsed;
    const flightRate = Math.max(0.66, 1.26 - Math.min(6, players.length) * 0.1);
    while (now >= round.nextLaunch && round.nextLaunch < DURATION - 3.05) {
        launch(round, round.nextLaunch);
        round.nextLaunch += flightRate + random(round) * 0.17;
    }
    for (const player of players) move(round, player, inputs[player.id], dt);
    const retained = [];
    for (const kite of round.kites) {
        if (
            kite.caughtBy === null &&
            now >= kite.landing - 0.22 &&
            now <= kite.landing + 0.36
        ) {
            let best = Infinity;
            const tied = [];
            for (const player of players) {
                const d = (player.x - kite.x) ** 2 + (player.z - kite.z) ** 2;
                if (d > 1.06 ** 2) continue;
                if (d < best - 1e-6) {
                    best = d;
                    tied.length = 0;
                }
                if (Math.abs(d - best) <= 1e-6) tied.push(player);
            }
            // Exact ties rotate across the tied seats, including after authority
            // migration or when the room lists the same visitors in a new order.
            if (tied.length > 1) tied.sort((a, b) => a.index - b.index);
            // Gold and ordinary kites rotate separately so every fifth gold also
            // stays fair when exactly five contenders occupy the same landing.
            const ordinal =
                kite.value === 3
                    ? Math.floor(kite.id / 5)
                    : kite.id - Math.floor((kite.id + 1) / 5);
            const winner = tied.length ? tied[ordinal % tied.length] : null;
            if (winner) {
                winner.score = (winner.score || 0) + kite.value;
                if (winner.action !== "dash") {
                    winner.action = "catch";
                    winner.actionTime = 0.31;
                }
                kite.caughtBy = winner.id;
                kite.caughtAt = now;
            }
        }
        const expireAt =
            kite.caughtBy === null ? kite.landing + 0.66 : kite.caughtAt + 0.48;
        if (now < expireAt) retained.push(kite);
    }
    round.kites = retained;
    return now >= DURATION;
}

export const kites = {
    id: "kites",
    title: "Kite Catch",
    duration: DURATION,
    instruction: "Catch kites on their rings. Dash to gold kites for 3 points.",
    spawn,
    init,
    step,
    view: createKiteHarbour,
    camera() {
        return { target: [0, 0.6, -0.2], offset: [0, 12.9, 14.7] };
    },
};
