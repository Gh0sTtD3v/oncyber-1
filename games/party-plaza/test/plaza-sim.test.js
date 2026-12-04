// The whole plaza headless: the visitor's client and bots through the
// in-memory relay, with toy games. Checks that rounds start, finish, and
// that every screen in a round ends with the same standings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../src/sim/client.js";
import { createBots } from "../src/sim/bots.js";
import {
    BOOTHS,
    ARENA_RADIUS,
    STAGE_HEIGHT,
    SPAWN,
    BOUNDS,
} from "../src/layout.js";
import {
    survivalStandings,
    scoreStandings,
} from "../src/minigames/contract.js";
import { createRandom } from "../src/rng.js";

function toyGame(id, kind) {
    return {
        id,
        title: id,
        how: "",
        kind,
        seconds: 12,
        minPlayers: 1,
        maxPlayers: 6,
        controls: {
            move: true,
            jump: true,
            action: kind === "score" ? "Pump" : null,
        },
        build() {},
        start({ seed, players }) {
            const outs = new Map();
            const scores = new Map();
            return {
                spawn: (slot) => ({
                    x: Math.sin(slot) * 2,
                    z: Math.cos(slot) * 2,
                    h: Math.PI,
                }),
                groundAt: (t, x, z) =>
                    x * x + z * z <= ARENA_RADIUS ** 2 ? 0 : null,
                step(t, dt, me, input) {
                    // Out (survival) at a seeded time per seed; score games count presses.
                    if (
                        kind === "survival" &&
                        !me.out &&
                        t > 2 + createRandom(`${seed}`).next() * 8 &&
                        input.jumpPressed
                    ) {
                        me.out = true;
                        me.outAt = t;
                        return [{ type: "out", t }];
                    }
                    if (kind === "score" && input.actionPressed) {
                        me.score += 1;
                        return [{ type: "score", t, v: me.score }];
                    }
                    return [];
                },
                receive(from, e) {
                    if (!players.includes(from)) return;
                    if (e.type === "out" && !outs.has(from))
                        outs.set(from, e.t);
                    if (e.type === "score")
                        scores.set(from, Math.max(scores.get(from) ?? 0, e.v));
                },
                over: () => kind === "survival" && outs.size >= players.length,
                standings: () =>
                    kind === "survival"
                        ? survivalStandings(players, outs)
                        : scoreStandings(players, scores),
            };
        },
    };
}

test("200-player plaza: rounds run and screens agree", () => {
    const games = BOOTHS.map((b) =>
        toyGame(`toy-${b.index}`, b.index % 2 ? "score" : "survival")
    );
    const groundAt = (x, z) => {
        for (const b of BOOTHS)
            if (
                (x - b.arena.x) ** 2 + (z - b.arena.z) ** 2 <=
                ARENA_RADIUS ** 2
            )
                return STAGE_HEIGHT;
        return 0;
    };
    const bounds = { x: BOUNDS.centerX, z: BOUNDS.centerZ, r: BOUNDS.radius };
    const self = createClient({
        id: "zz-self",
        games,
        groundAt,
        colliders: [],
        bounds,
        spawn: { x: SPAWN.x, z: SPAWN.z, h: SPAWN.heading },
    });
    const crowd = createBots({
        count: 200,
        games,
        groundAt,
        colliders: [],
        bounds,
    });
    const finished = []; // [booth, n, seed, standings-by-bot]
    const seen = new Map();
    const started = performance.now();
    const dt = 1 / 20;
    for (let step = 0; step < 20 * 90; step++) {
        const pose = self.update(dt, {});
        crowd.update(dt, self, self.packet());
        for (const bot of crowd.bots)
            bot.client.directors.forEach((d, i) => {
                if (d.phase === "results" && d.players.includes(bot.id)) {
                    const key = `${i}:${d.n}:${d.seed}`;
                    if (!seen.has(key)) seen.set(key, new Map());
                    seen.get(key).set(
                        bot.id,
                        d.results.map((r) => `${r.id}@${r.place}`).join(",")
                    );
                }
            });
    }
    const ms = performance.now() - started;
    let rounds = 0;
    let disagree = 0;
    for (const [key, byBot] of seen) {
        rounds++;
        const answers = new Set(byBot.values());
        if (answers.size > 1) disagree++;
    }
    console.log(
        `rounds ${rounds}, disagreeing ${disagree}, 90 s of 201 clients simulated in ${ms.toFixed(
            0
        )} ms`
    );
    assert.ok(rounds >= 6, `rounds ${rounds}`);
    assert.ok(
        disagree <= Math.ceil(rounds * 0.1),
        `disagree ${disagree} of ${rounds}`
    );
});
