// Scripted bots and a tiny headless director for the "b" games (Quick
// Draw, Shadow Drop, Pump Pop), shared by dev/games-b.js and the tests.
// Pure: no three.js, no clocks, seeded randomness only.
import { createRandom } from "../rng.js";
import { ARENA_RADIUS } from "../layout.js";

const WALK = 4;
const GRAVITY = 20;
const JUMP = 7;

/** A fresh `me` at a slot's spawn point. */
export function spawnMe(round, slot) {
    const s = round.spawn(slot);
    const y = round.groundAt(0, s.x, s.z) ?? 0;
    return {
        x: s.x,
        y,
        z: s.z,
        vx: 0,
        vy: 0,
        vz: 0,
        h: s.h,
        grounded: true,
        out: false,
        outAt: null,
        score: 0,
        stun: 0,
    };
}

/**
 * A bot for one player. style: quick-draw { reactMs, jumpy }, shadow-drop
 * { dodge }, pump-pop { hz, careful }. Returns { input(t, dt, me, round) }.
 */
export function createBot(gameId, seed, slot, style = {}) {
    const rng = createRandom(
        ((seed >>> 0) ^ Math.imul(slot + 1, 2654435761)) >>> 0
    );
    if (gameId === "quick-draw") {
        const reactMs = Array.from(
            { length: 5 },
            () => (style.reactMs ?? 200) + rng.range(0, 160)
        );
        const jumpy = Array.from(
            { length: 5 },
            () => rng.next() < (style.jumpy ?? 0)
        );
        const done = new Set();
        return {
            input(t, dt, me, round) {
                const sched = round.schedule;
                for (const r of sched.rounds) {
                    if (done.has(r.r) || t < r.start || t >= r.end) continue;
                    const onFake = r.fakes.some(
                        (f) => t >= f.at + 0.15 && t < f.until
                    );
                    if (
                        (onFake && jumpy[r.r]) ||
                        t >= r.go + reactMs[r.r] / 1000
                    ) {
                        done.add(r.r);
                        return press();
                    }
                }
                return idle();
            },
        };
    }
    if (gameId === "pump-pop") {
        const hz = style.hz ?? 5 + rng.range(0, 3);
        const phase = rng.next();
        let last = -1;
        return {
            input(t, dt, me, round) {
                const k = Math.floor(t * hz + phase);
                if (k === last) return idle();
                last = k;
                if (style.careful) {
                    const w = round.wobbleAt(t);
                    if (w !== "calm") return idle();
                }
                return press();
            },
        };
    }
    if (gameId === "shadow-drop") {
        let target = null;
        let next = 0;
        return {
            input(t, dt, me, round) {
                if (!style.dodge || me.out) return idle();
                if (t >= next) {
                    next = t + 0.1;
                    target = dodgeTarget(round, t, me);
                }
                if (!target) return idle();
                const dx = target.x - me.x;
                const dz = target.z - me.z;
                const d = Math.hypot(dx, dz);
                if (d < 0.08) return idle();
                const k = Math.min(1, d / 0.3);
                return { ...idle(), moveX: (dx / d) * k, moveZ: (dz / d) * k };
            },
        };
    }
    return { input: () => idle() };
}

const idle = () => ({
    moveX: 0,
    moveZ: 0,
    jump: false,
    jumpPressed: false,
    action: false,
    actionPressed: false,
});
const press = () => ({ ...idle(), action: true, actionPressed: true });

/** Where a dodging bot heads: the nearest spot no visible shadow covers. */
function dodgeTarget(round, t, me) {
    const threats = round.threats(t);
    const covered = (x, z, margin) =>
        threats.some(
            (d) => (x - d.x) ** 2 + (z - d.z) ** 2 < (d.r + margin) ** 2
        );
    if (!covered(me.x, me.z, 0.55)) return null;
    let best = null;
    let bestD = Infinity;
    for (let gx = -4.4; gx <= 4.4; gx += 0.4) {
        for (let gz = -4.4; gz <= 4.4; gz += 0.4) {
            if (gx * gx + gz * gz > 4.3 * 4.3) continue;
            if (covered(gx, gz, 0.6)) continue;
            const d = (gx - me.x) ** 2 + (gz - me.z) ** 2;
            if (d < bestD) {
                bestD = d;
                best = { x: gx, z: gz };
            }
        }
    }
    return best;
}

/**
 * Play one whole round headless, one Round per player (each screen) plus
 * the director's physics. Events go to every round after `delay` seconds
 * (own events echo back too). Returns { rounds, mes, log, t }.
 */
export function playRound(
    game,
    {
        seed,
        players,
        styles = [],
        dt = 1 / 60,
        delay = 0.3,
        until,
        onFrame,
    } = {}
) {
    const rounds = players.map((id) => game.start({ seed, players, self: id }));
    const mes = players.map((id, i) => spawnMe(rounds[i], i));
    const bots = players.map((id, i) =>
        createBot(game.id, seed, i, styles[i] ?? {})
    );
    const log = [];
    const queue = [];
    const end = until ?? game.seconds;
    let t = 0;
    for (let frame = 0; t < end; frame++) {
        t = frame * dt;
        for (let i = 0; i < players.length; i++) {
            const me = mes[i];
            const round = rounds[i];
            const input =
                me.out || me.stun > 0
                    ? idle()
                    : bots[i].input(t, dt, me, round);
            move(game, round, t, dt, me, input);
            const events = round.step(t, dt, me, input);
            for (const ev of events) {
                log.push({ from: players[i], ev });
                queue.push({ at: t + delay, from: players[i], ev });
            }
        }
        while (queue.length && queue[0].at <= t) {
            const q = queue.shift();
            for (const r of rounds) r.receive(q.from, q.ev);
        }
        onFrame?.(t, rounds, mes);
        if (rounds[0].over(t)) break;
    }
    for (const q of queue) for (const r of rounds) r.receive(q.from, q.ev);
    return { rounds, mes, log, t };
}

/** The director's part of a frame: input, gravity, ground. */
export function move(game, round, t, dt, me, input) {
    if (me.stun > 0) me.stun = Math.max(0, me.stun - dt);
    if (game.controls.move && !me.out && me.stun <= 0) {
        me.vx = input.moveX * WALK;
        me.vz = input.moveZ * WALK;
        if (input.moveX || input.moveZ)
            me.h = Math.atan2(input.moveX, input.moveZ);
    } else if (me.grounded) {
        me.vx = 0;
        me.vz = 0;
    }
    if (game.controls.jump && input.jumpPressed && me.grounded) {
        me.vy = JUMP;
        me.grounded = false;
    }
    me.vy -= GRAVITY * dt;
    me.x += me.vx * dt;
    me.z += me.vz * dt;
    me.y += me.vy * dt;
    const g = round.groundAt(t, me.x, me.z);
    if (g != null && me.y <= g && me.y > g - 0.6) {
        me.y = g;
        me.vy = 0;
        me.grounded = true;
    } else me.grounded = false;
    if (Math.hypot(me.x, me.z) > ARENA_RADIUS + 3) me.vx = me.vz = 0;
}

/** Events fed to a fresh observer round in a given order. */
export function replay(game, seed, players, log, order) {
    const round = game.start({ seed, players });
    for (const i of order) round.receive(log[i].from, log[i].ev);
    return round;
}
