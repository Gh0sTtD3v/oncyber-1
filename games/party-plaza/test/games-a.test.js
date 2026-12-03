// Spin Sweep, Tile Tumble and Gem Shower played headless: whole rounds with
// scripted bots through the stand-in director (src/minigames/a-sim.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import spinSweep from "../src/minigames/spin-sweep.js";
import tileTumble, {
    tumbleBoard,
    TUMBLE,
} from "../src/minigames/tile-tumble.js";
import gemShower, { showerPlan } from "../src/minigames/gem-shower.js";
import {
    playRound,
    sweepBot,
    tileBot,
    gemBot,
    idleBot,
    newMe,
    moveOne,
} from "../src/minigames/a-sim.js";
import { EVENT_TYPES } from "../src/minigames/contract.js";

const GAMES = [spinSweep, tileTumble, gemShower];
const P4 = ["ann", "bo", "cy", "dee"];

function checkStandings(rows, players, kind) {
    assert.equal(rows.length, players.length);
    assert.deepEqual([...rows.map((r) => r.id)].sort(), [...players].sort());
    let prev = null;
    rows.forEach((r, i) => {
        for (const k of ["id", "place", "score", "out", "outAt"])
            assert.ok(k in r, `standing has ${k}`);
        assert.ok(
            Number.isInteger(r.place) && r.place >= 1 && r.place <= i + 1
        );
        if (prev) {
            if (kind === "score") assert.ok(prev.score >= r.score);
            else assert.ok(prev.outAt >= r.outAt);
            if (r.place === prev.place)
                assert.equal(
                    kind === "score" ? r.score : r.outAt,
                    kind === "score" ? prev.score : prev.outAt
                );
        }
        prev = r;
    });
    assert.equal(rows[0].place, 1);
}

test("every game has the MiniGame shape", () => {
    for (const g of GAMES) {
        assert.match(g.id, /^[a-z]+(-[a-z]+)*$/);
        assert.equal(typeof g.title, "string");
        assert.equal(typeof g.how, "string");
        assert.ok(["survival", "score"].includes(g.kind));
        assert.ok(
            g.seconds > 0 && g.minPlayers >= 1 && g.maxPlayers >= g.minPlayers
        );
        assert.equal(typeof g.build, "function");
        assert.equal(typeof g.start, "function");
        const r = g.start({ seed: 1, players: P4 });
        for (const k of [
            "spawn",
            "step",
            "groundAt",
            "receive",
            "over",
            "standings",
        ])
            assert.equal(typeof r[k], "function", `${g.id}.${k}`);
        // Spawns sit on the stage, apart, with ground under them.
        const spots = P4.map((_, i) => r.spawn(i));
        for (const s of spots) {
            assert.ok(Math.hypot(s.x, s.z) < 4.8);
            assert.equal(r.groundAt(0, s.x, s.z), 0);
        }
        for (let i = 0; i < spots.length; i++)
            for (let j = i + 1; j < spots.length; j++)
                assert.ok(
                    Math.hypot(
                        spots[i].x - spots[j].x,
                        spots[i].z - spots[j].z
                    ) > 1
                );
        assert.equal(r.groundAt(0, 6, 0), null, "no ground off the stage");
    }
});

test("events are small and well-formed", () => {
    for (const [g, bots] of [
        [spinSweep, [sweepBot(), idleBot, idleBot, idleBot]],
        [tileTumble, [tileBot(), idleBot, tileBot({ delay: 1 }), idleBot]],
        [gemShower, P4.map(() => gemBot())],
    ]) {
        const { log } = playRound(g, {
            seed: 11,
            players: P4,
            bots,
            stopWhenOver: false,
        });
        assert.ok(log.length > 0, g.id);
        for (const { event } of log) {
            assert.ok(event.type.length <= 8);
            assert.equal(event.t, Math.round(event.t * 100) / 100);
            if (g.kind === "survival")
                assert.equal(event.type, EVENT_TYPES.out);
            else assert.ok(["claim", "stun"].includes(event.type));
            assert.ok(JSON.stringify(event).length < 40);
        }
    }
});

test("same seed, same round; another seed, another", () => {
    const sample = (g, seed) => {
        const r = g.start({ seed, players: P4 });
        const out = [];
        for (let t = 0; t < g.seconds; t += 0.37) {
            for (const [x, z] of [
                [2, 1],
                [-3, 0.5],
                [0.5, -2.5],
                [1.1, 3.3],
            ]) {
                out.push(r.groundAt(t, x, z));
                if (r.hazardAt)
                    out.push(r.hazardAt(t, x, 0, z), r.hazardAt(t, x, 0.8, z));
            }
            if (r.angle) out.push(r.angle(t).toFixed(9), r.reach(t).toFixed(9));
        }
        if (r.gems) out.push(JSON.stringify(r.gems));
        return JSON.stringify(out);
    };
    for (const g of GAMES) {
        assert.equal(sample(g, 1234), sample(g, 1234), g.id);
        assert.notEqual(sample(g, 1234), sample(g, 99), g.id);
    }
    // Whole rounds with bots repeat exactly.
    for (const [g, mk] of [
        [spinSweep, () => [sweepBot(), idleBot, sweepBot(), idleBot]],
        [
            tileTumble,
            () => [
                tileBot(),
                tileBot({ delay: 0.8 }),
                idleBot,
                tileBot({ delay: 1.5 }),
            ],
        ],
        [gemShower, () => P4.map((_, i) => gemBot({ speed: 0.7 + 0.1 * i }))],
    ]) {
        const a = playRound(g, { seed: 77, players: P4, bots: mk() });
        const b = playRound(g, { seed: 77, players: P4, bots: mk() });
        assert.deepEqual(
            a.rounds[0].standings(),
            b.rounds[0].standings(),
            g.id
        );
        assert.deepEqual(a.log, b.log, g.id);
    }
});

test("every screen agrees on the standings once events arrive", () => {
    for (const [g, bots] of [
        [spinSweep, [sweepBot(), idleBot, sweepBot(), idleBot]],
        [
            tileTumble,
            [
                tileBot(),
                tileBot({ delay: 1.2 }),
                idleBot,
                tileBot({ delay: 2 }),
            ],
        ],
        [
            gemShower,
            P4.map((_, i) =>
                gemBot({ speed: 0.75 + 0.08 * i, home: { x: i - 1.5, z: 0 } })
            ),
        ],
    ]) {
        const { rounds } = playRound(g, {
            seed: 5,
            players: P4,
            bots,
            latency: 0.4,
            stopWhenOver: false,
        });
        const first = JSON.stringify(rounds[0].standings());
        for (const r of rounds)
            assert.equal(JSON.stringify(r.standings()), first, g.id);
        checkStandings(rounds[0].standings(), P4, g.kind);
    }
});

test("spin sweep: a perfect bot outlasts an idle one", () => {
    for (const seed of [1, 2, 3, 42, 777, 2024]) {
        const { rounds } = playRound(spinSweep, {
            seed,
            players: ["perfect", "idle"],
            bots: [sweepBot(), idleBot],
            stopWhenOver: false,
        });
        const rows = rounds[0].standings();
        const perfect = rows.find((r) => r.id === "perfect");
        const idle = rows.find((r) => r.id === "idle");
        assert.ok(
            idle.out && idle.outAt < 8,
            `idle is swept early (seed ${seed})`
        );
        assert.ok(perfect.outAt > idle.outAt);
        assert.ok(
            perfect.outAt >= 25,
            `perfect lasts (seed ${seed}: ${perfect.outAt})`
        );
        assert.equal(perfect.place, 1);
    }
});

test("spin sweep: the low bar must be jumped, the high bar must not", () => {
    const r = spinSweep.start({ seed: 3, players: ["a"] });
    const [h0, h1] = r.plan.high[0];
    const t = (h0 + h1) / 2; // high bar fully out
    const a = r.angle(t);
    const at = (ang, rad) => [Math.cos(ang) * rad, Math.sin(ang) * rad];
    const [lx, lz] = at(a, 3);
    assert.equal(
        r.hazardAt(t, lx, 0, lz),
        "low",
        "standing on the low bar's line"
    );
    assert.equal(r.hazardAt(t, lx, 0.8, lz), null, "jumping over it");
    const [hx, hz] = at(a + Math.PI, 3);
    assert.equal(r.hazardAt(t, hx, 0, hz), null, "standing under the high bar");
    assert.equal(r.hazardAt(t, hx, 0.8, hz), "high", "jumping into it");
    // Knockback flings the player off the stage; they are out with the time.
    const me = newMe({ x: lx, z: lz, h: 0 }, "a");
    const ev = r.step(t, 1 / 60, me, {});
    assert.deepEqual(ev, [{ type: "out", t: Math.round(t * 100) / 100 }]);
    assert.ok(me.out && Math.hypot(me.vx, me.vz) > 8 && me.vy > 0);
    for (let f = 0; f < 90; f++) moveOne(r, t + f / 60, 1 / 60, me, {});
    assert.ok(
        Math.hypot(me.x, me.z) > 5 && me.y < 0,
        "off the stage and falling"
    );
});

test("spin sweep: the speed ramps up and turns back at seeded times", () => {
    const r = spinSweep.start({ seed: 8, players: P4 });
    assert.ok(Math.abs(r.omega(28)) > Math.abs(r.omega(2)) * 2);
    const f = r.plan.flips[0];
    assert.equal(Math.sign(r.omega(f - 1)), -Math.sign(r.omega(f + 1)));
    // Smooth: no jump in angle between nearby times.
    for (let t = 0; t < 30; t += 0.05)
        assert.ok(Math.abs(r.angle(t + 0.01) - r.angle(t)) < 0.05);
});

test("tile tumble: groundAt is null on dropped tiles and back when they rise", () => {
    const r = tileTumble.start({ seed: 9, players: P4 });
    const w = r.waves[0];
    const mid = (w.downAt + w.upAt) / 2;
    let dropped = 0;
    for (const tile of r.tiles) {
        assert.equal(
            r.groundAt(w.warnAt + 0.1, tile.x, tile.z),
            0,
            "all up during the warning"
        );
        const g = r.groundAt(mid, tile.x, tile.z);
        if (tile.color === w.color)
            assert.equal(g, 0, "the called colour stays");
        else {
            assert.equal(g, null, "the others are down");
            dropped++;
        }
        assert.equal(
            r.groundAt(w.endAt + 0.01, tile.x, tile.z),
            0,
            "back up after the wave"
        );
    }
    assert.ok(dropped > r.tiles.length * 0.7);
    assert.equal(r.groundAt(mid, 0, 4.95), null, "the pit's edge has no tile");
});

test("tile tumble: waves get faster, every colour is near, standing still loses", () => {
    const r = tileTumble.start({ seed: 3, players: ["a"] });
    const warns = r.waves.map((w) => w.dropAt - w.warnAt);
    assert.ok(warns.length >= 7);
    assert.ok(warns[warns.length - 1] < warns[0] * 0.6);
    for (let i = 1; i < r.waves.length; i++)
        assert.notEqual(r.waves[i].color, r.waves[i - 1].color);
    // From anywhere on the board, a tile of each colour within 2.6 m.
    const { tiles } = tumbleBoard(3);
    for (const a of tiles)
        for (let c = 0; c < TUMBLE.colors; c++) {
            const d = Math.min(
                ...tiles
                    .filter((t) => t.color === c)
                    .map((t) => Math.hypot(t.x - a.x, t.z - a.z))
            );
            assert.ok(d < 2.6, `colour ${c} near tile ${a.index}`);
        }
    const { rounds } = playRound(tileTumble, {
        seed: 3,
        players: ["runner", "idle"],
        bots: [tileBot(), idleBot],
        stopWhenOver: false,
    });
    const rows = rounds[0].standings();
    assert.equal(rows[0].id, "runner");
    assert.ok(!rows[0].out, "the runner survives the whole round");
    assert.ok(rows[1].out && rows[1].outAt < 12);
});

test("gem shower: two claims on one gem, the earlier wins, whatever the order", () => {
    const players = ["zed", "amy"];
    const plan = showerPlan(21, 2);
    const g = plan.gems.find((x) => !x.spiky);
    const t0 = Math.round((g.landAt + 0.5) * 100) / 100;
    const early = ["zed", { type: "claim", t: t0, g: g.index }];
    const late = ["amy", { type: "claim", t: t0 + 0.04, g: g.index }];
    const orders = [
        [early, late],
        [late, early],
    ];
    const results = orders.map((order) => {
        const r = gemShower.start({ seed: 21, players });
        for (const [from, ev] of order) r.receive(from, ev);
        r.receive(...early); // duplicates are ignored
        assert.ok(r.taken(g.index));
        assert.equal(r.owner(g.index), "zed");
        return JSON.stringify(r.standings());
    });
    assert.equal(results[0], results[1]);
    const rows = JSON.parse(results[0]);
    assert.equal(rows[0].id, "zed");
    assert.equal(rows[0].score, g.value);
    assert.equal(rows[1].score, 0);
    // A tie on t goes to the smaller id.
    for (const order of [
        ["zed", "amy"],
        ["amy", "zed"],
    ]) {
        const r = gemShower.start({ seed: 21, players });
        for (const id of order)
            r.receive(id, { type: "claim", t: t0, g: g.index });
        assert.equal(r.owner(g.index), "amy");
    }
    // A claim outside the gem's time on the ground is ignored.
    const r = gemShower.start({ seed: 21, players });
    r.receive("zed", { type: "claim", t: g.landAt - 1, g: g.index });
    assert.ok(!r.taken(g.index));
});

test("gem shower: the local claim is optimistic and gives way to an earlier one", () => {
    const players = ["amy", "zed"];
    const plan = showerPlan(21, 2);
    const g = plan.gems.find((x) => !x.spiky && x.landAt > 2);
    const r = gemShower.start({ seed: 21, players }); // zed's screen, no id given
    const me = newMe({ x: g.x, z: g.z, h: 0 }, undefined);
    delete me.id;
    const t = g.landAt + 0.3;
    const ev = r.step(t, 1 / 60, me, {});
    assert.deepEqual(ev, [
        { type: "claim", t: Math.round(t * 100) / 100, g: g.index },
    ]);
    assert.ok(r.taken(g.index), "hidden at once here");
    assert.equal(me.score, g.value);
    assert.deepEqual(r.step(t + 0.02, 1 / 60, me, {}), [], "claimed once");
    // amy's earlier claim arrives, then our own echo.
    r.receive("amy", {
        type: "claim",
        t: Math.round((t - 0.1) * 100) / 100,
        g: g.index,
    });
    r.receive("zed", ev[0]);
    r.step(t + 0.05, 1 / 60, me, {});
    assert.equal(me.score, 0);
    assert.equal(r.owner(g.index), "amy");
    assert.equal(r.standings()[0].id, "amy");
});

test("gem shower: spiky balls stun and cost a gem", () => {
    const players = ["a"];
    const plan = showerPlan(4, 1);
    const ball = plan.gems.find((x) => x.spiky);
    assert.ok(ball, "the plan has a spiky ball");
    const r = gemShower.start({ seed: 4, players });
    const gem = plan.gems.find((x) => !x.spiky && x.landAt < ball.landAt);
    r.receive("a", {
        type: "claim",
        t: Math.round((gem.landAt + 0.1) * 100) / 100,
        g: gem.index,
    });
    const me = newMe({ x: ball.x, z: ball.z, h: 0 }, "a");
    const ev = r.step(ball.landAt + 0.05, 1 / 60, me, {});
    assert.equal(ev.length, 1);
    assert.equal(ev[0].type, "stun");
    assert.ok(me.stun > 1);
    r.receive("a", ev[0]);
    assert.equal(r.standings()[0].score, Math.max(0, gem.value - 1));
    // Stunned: no new claims and no second stun right away.
    assert.deepEqual(r.step(ball.landAt + 0.2, 1 / 60, me, {}), []);
});

test("gem shower: bots score, idle scores nothing, scores sum to gems won", () => {
    const players = ["busy", "idle"];
    const { rounds, mes } = playRound(gemShower, {
        seed: 12,
        players,
        bots: [gemBot(), idleBot],
        stopWhenOver: false,
    });
    const rows = rounds[0].standings();
    checkStandings(rows, players, "score");
    assert.equal(rows[0].id, "busy");
    assert.ok(rows[0].score >= 8);
    assert.equal(
        mes[0].score,
        rows[0].score,
        "the local score matches the standings"
    );
    assert.ok(rounds[0].over(gemShower.seconds));
});

test("over: survival ends when one is left, or at the time", () => {
    const r = spinSweep.start({ seed: 1, players: ["a", "b", "c"] });
    assert.ok(!r.over(5));
    r.receive("a", { type: "out", t: 3 });
    assert.ok(!r.over(5));
    r.receive("b", { type: "out", t: 4 });
    assert.ok(r.over(5));
    r.receive("b", { type: "out", t: 4.5 }); // later duplicate ignored
    const rows = r.standings();
    assert.deepEqual(
        rows.map((x) => [x.id, x.place]),
        [
            ["c", 1],
            ["b", 2],
            ["a", 3],
        ]
    );
    assert.equal(rows[1].outAt, 4);
    const solo = tileTumble.start({ seed: 1, players: ["a"] });
    assert.ok(!solo.over(10));
    assert.ok(solo.over(tileTumble.seconds));
    r.receive("mallory", { type: "out", t: 1 }); // not a player
    assert.equal(r.standings().length, 3);
});
