// A tiny stand-in for the booth director, for tests and the A games' dev
// page: it moves each player (walk 4 m/s, jump 7 m/s, gravity 20 m/s²)
// against groundAt, calls step for each player on that player's own
// screen (one Round per player), and relays every event to every screen
// (the sender's included) after `latency` seconds. Pure: no three.js.
import { wireTime } from "./contract.js";

export const MOVE = { walk: 4, jump: 7, gravity: 20 };

const NO_INPUT = {
    moveX: 0,
    moveZ: 0,
    jump: false,
    jumpPressed: false,
    action: false,
    actionPressed: false,
};

export function newMe(spawn, id) {
    return {
        id,
        x: spawn.x,
        y: 0,
        z: spawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        h: spawn.h,
        grounded: true,
        out: false,
        outAt: null,
        score: 0,
        stun: 0,
    };
}

/** One director frame for one player (input, gravity, step, move, land). */
export function moveOne(round, t, dt, me, input = NO_INPUT) {
    const free = !me.out && !(me.stun > 0);
    if (free) {
        let mx = input.moveX || 0;
        let mz = input.moveZ || 0;
        const l = Math.hypot(mx, mz);
        if (l > 1) {
            mx /= l;
            mz /= l;
        }
        me.vx = mx * MOVE.walk;
        me.vz = mz * MOVE.walk;
        if (l > 0.05) me.h = Math.atan2(mx, mz);
        if (input.jumpPressed && me.grounded) {
            me.vy = MOVE.jump;
            me.grounded = false;
        }
    } else if (!me.out) {
        me.vx = 0;
        me.vz = 0;
    }
    me.vy -= MOVE.gravity * dt;
    const events = round.step(t, dt, me, input) || [];
    me.x += me.vx * dt;
    me.y += me.vy * dt;
    me.z += me.vz * dt;
    const g = round.groundAt(t, me.x, me.z);
    if (g !== null && me.y <= g && me.y > g - 0.6 && me.vy <= 0) {
        me.y = g;
        me.vy = 0;
        me.grounded = true;
    } else {
        me.grounded = false;
    }
    if (me.y < -30) me.y = -30;
    return events;
}

/**
 * A match being played: one Round per player (each player's own screen),
 * events relayed to every screen after `latency` (the sender's included).
 * bots[i]({ t, dt, me, round, slot, id }) -> input. Call frame() to advance.
 */
export function createMatch(
    game,
    { seed, players, bots, dt = 1 / 60, latency = 0.25 }
) {
    const rounds = players.map(() => game.start({ seed, players }));
    const mes = players.map((id, i) => newMe(rounds[i].spawn(i), id));
    const queue = []; // { at, from, event }
    const log = [];
    const match = { rounds, mes, players, log, queue, t: 0, f: 0, dt };
    match.frame = () => {
        const t = match.f * dt;
        match.t = t;
        for (let q = 0; q < queue.length; ) {
            if (queue[q].at <= t + 1e-9) {
                const { from, event } = queue[q];
                for (const r of rounds) r.receive(from, event);
                queue.splice(q, 1);
            } else q++;
        }
        players.forEach((id, i) => {
            const me = mes[i];
            const bot = bots[i];
            const input = bot
                ? bot({ t, dt, me, round: rounds[i], slot: i, id })
                : NO_INPUT;
            const events = moveOne(rounds[i], t, dt, me, input);
            for (const event of events) {
                log.push({ from: id, event });
                queue.push({
                    at: t + latency * (1 + (i % 3) * 0.3),
                    from: id,
                    event,
                });
            }
        });
        match.f++;
        return t;
    };
    match.flush = () => {
        for (const { from, event } of queue.splice(0))
            for (const r of rounds) r.receive(from, event);
    };
    match.over = () =>
        rounds.every((r) => r.over(match.t)) && queue.length === 0;
    return match;
}

/** Play a round headless to `until` (or until every screen says over). */
export function playRound(
    game,
    { until = game.seconds, onFrame, stopWhenOver = true, ...opts }
) {
    const match = createMatch(game, opts);
    const steps = Math.round(until / match.dt);
    for (let f = 0; f <= steps; f++) {
        match.frame();
        if (onFrame)
            onFrame({
                t: match.t,
                mes: match.mes,
                rounds: match.rounds,
                players: match.players,
            });
        if (stopWhenOver && match.over()) break;
    }
    match.flush();
    return {
        rounds: match.rounds,
        mes: match.mes,
        log: match.log,
        t: wireTime(match.t),
    };
}

export const idleBot = () => NO_INPUT;

/** Walk toward (x, z); stops within `tol`. */
export function seek(me, x, z, tol = 0.08) {
    const dx = x - me.x;
    const dz = z - me.z;
    const d = Math.hypot(dx, dz);
    if (d < tol) return { moveX: 0, moveZ: 0 };
    const k = Math.min(1, d / 0.5);
    return { moveX: (dx / d) * k, moveZ: (dz / d) * k };
}

// ------------------------------------------------------------- the bots

/**
 * Spin Sweep, perfect: tries a few plans (stay, jump, sidestep, and both)
 * a second ahead against the round's pure hazard and takes the safest.
 */
export function sweepBot() {
    let home = null; // the spawn spot: drift back to it when it is safe
    return ({ t, dt, me, round, slot }) => {
        if (me.out) return NO_INPUT;
        home ??= round.spawn(slot ?? 0);
        const r = Math.hypot(me.x, me.z) || 1;
        const ux = me.x / r;
        const uz = me.z / r;
        const tx = -uz;
        const tz = ux;
        const plans = [
            { mx: 0, mz: 0, jump: false },
            { mx: 0, mz: 0, jump: true },
            { mx: tx, mz: tz, jump: false },
            { mx: -tx, mz: -tz, jump: false },
            { mx: tx, mz: tz, jump: true },
            { mx: -tx, mz: -tz, jump: true },
            { mx: ux, mz: uz, jump: true },
            { mx: -ux, mz: -uz, jump: true },
        ];
        let best = null;
        let bestScore = -Infinity;
        plans.forEach((p, i) => {
            if (p.jump && !me.grounded) return;
            const hitAt = simulate(round, t, dt, me, p, 1.1);
            const score = hitAt - i * 0.001 - (p.mx || p.mz ? 0.002 : 0);
            if (score > bestScore) {
                bestScore = score;
                best = p;
            }
        });
        let mx = best.mx;
        let mz = best.mz;
        if (bestScore > 1.09 && !best.mx && !best.mz && !best.jump) {
            // Free to walk home if that is safe too.
            const go = seek(me, home.x, home.z, 0.3);
            const drift = { mx: go.moveX, mz: go.moveZ, jump: false };
            if (
                (go.moveX || go.moveZ) &&
                simulate(round, t, dt, me, drift, 1.1) > 1.09
            ) {
                mx = drift.mx;
                mz = drift.mz;
            }
        }
        return {
            moveX: mx,
            moveZ: mz,
            jump: best.jump,
            jumpPressed: best.jump,
            action: false,
            actionPressed: false,
        };
    };
}

/** Spin Sweep, human-ish: the perfect bot with seeded moments of not looking. */
export function clumsySweepBot(rng, { lapse = 0.12 } = {}) {
    const inner = sweepBot();
    let blindUntil = -1;
    let lastCheck = -1;
    return (ctx) => {
        const { t } = ctx;
        if (Math.floor(t * 2) !== lastCheck) {
            lastCheck = Math.floor(t * 2);
            if (rng.next() < lapse) blindUntil = t + rng.range(0.4, 0.9);
        }
        if (t < blindUntil) return NO_INPUT;
        return inner(ctx);
    };
}

function simulate(round, t0, dt, me, plan, horizon) {
    let x = me.x;
    let y = me.y;
    let z = me.z;
    let vy = plan.jump && me.grounded ? MOVE.jump : me.vy;
    const vx = plan.mx * MOVE.walk;
    const vz = plan.mz * MOVE.walk;
    const step = 1 / 60;
    for (let s = 0; s * step < horizon; s++) {
        const t = t0 + s * step;
        if (round.hazardAt(t, x, y, z, step)) return s * step;
        vy -= MOVE.gravity * step;
        x += vx * step;
        z += vz * step;
        y += vy * step;
        if (y <= 0) {
            y = 0;
            vy = 0;
        }
        const r = Math.hypot(x, z);
        if (r > 4.6 || r < 1.2) return s * step + 0.5; // leaving the safe ring
    }
    return horizon;
}

/** Tile Tumble: when a colour is called, walk to the nearest tile of it. */
export function tileBot({ delay = 0 } = {}) {
    let target = null;
    let wave = -1;
    return ({ t, me, round }) => {
        if (me.out) return NO_INPUT;
        const w = round.waveAt(t);
        if (!w || t < w.warnAt + delay)
            return target ? seek(me, target.x, target.z) : NO_INPUT;
        if (w.index !== wave) {
            wave = w.index;
            let best = Infinity;
            for (const tile of round.tiles) {
                if (tile.color !== w.color) continue;
                const d = Math.hypot(tile.x - me.x, tile.z - me.z);
                if (d < best) {
                    best = d;
                    target = tile;
                }
            }
        }
        return target ? seek(me, target.x, target.z) : NO_INPUT;
    };
}

/**
 * Gem Shower: walk to the best gem landing soon, dodge spiky balls.
 * `speed` scales the walk; `home` (x, z) is where this bot likes to stay.
 */
export function gemBot({ greedy = 1, speed = 1, home = null } = {}) {
    return ({ t, me, round }) => {
        let best = null;
        let bestD = Infinity;
        for (const g of round.gems) {
            if (g.spiky || round.taken(g.index)) continue;
            if (t < g.landAt - 1.0 || t > g.landAt + g.life - 0.2) continue;
            let d = Math.hypot(g.x - me.x, g.z - me.z);
            if (home) d += 0.6 * Math.hypot(g.x - home.x, g.z - home.z);
            d /= g.value * greedy;
            if (d < bestD) {
                bestD = d;
                best = g;
            }
        }
        let input = best
            ? seek(me, best.x, best.z, 0.05)
            : home
            ? seek(me, home.x, home.z, 0.3)
            : seek(me, 0, 0, 1);
        // Dodge: step away from a ball that is close.
        for (const g of round.gems) {
            if (!g.spiky) continue;
            const b = round.ballAt(g.index, t + 0.3);
            if (!b) continue;
            const dx = me.x - b.x;
            const dz = me.z - b.z;
            const d = Math.hypot(dx, dz);
            if (d < 1.6 && d > 1e-3) input = { moveX: dx / d, moveZ: dz / d };
        }
        return {
            ...NO_INPUT,
            moveX: input.moveX * speed,
            moveZ: input.moveZ * speed,
        };
    };
}
