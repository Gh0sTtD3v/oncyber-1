// Quick Draw, Shadow Drop and Pump Pop played headless by scripted bots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRandom } from "../src/rng.js";
import quickDraw, {
    schedule,
    lampAt,
    roundPoints,
    POINTS,
    FAULT,
    ROUNDS,
    REACT,
} from "../src/minigames/quick-draw.js";
import shadowDrop, {
    makeDrops,
    openShare,
    SAFE_SHARE,
    REST,
    HIT,
} from "../src/minigames/shadow-drop.js";
import pumpPop, {
    wobbles,
    wobbleAt,
    PUMP,
    RED_LOSS,
    SEND_EVERY,
} from "../src/minigames/pump-pop.js";
import { playRound, replay, spawnMe } from "../src/minigames/b-bots.js";

const P4 = ["ann", "bo", "cy", "di"];
const idle = {
    moveX: 0,
    moveZ: 0,
    jump: false,
    jumpPressed: false,
    action: false,
    actionPressed: false,
};
const pressed = { ...idle, action: true, actionPressed: true };

function shuffled(n, seed) {
    const rng = createRandom(seed);
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
}
const strip = (rows) =>
    rows.map(({ id, place, score }) => ({ id, place, score }));

for (const game of [quickDraw, shadowDrop, pumpPop]) {
    test(`${game.id}: a MiniGame per the contract`, () => {
        for (const k of [
            "id",
            "title",
            "how",
            "kind",
            "seconds",
            "minPlayers",
            "maxPlayers",
            "controls",
            "build",
            "start",
        ])
            assert.ok(game[k] != null, k);
        const round = game.start({
            seed: 1,
            players: ["a", "b", "c", "d", "e", "f", "g", "h"],
        });
        const seen = new Set();
        for (let i = 0; i < 8; i++) {
            const s = round.spawn(i);
            assert.ok(Math.hypot(s.x, s.z) < 4.7, `slot ${i} on the stage`);
            assert.ok(Number.isFinite(s.h));
            seen.add(`${s.x},${s.z}`);
            assert.notEqual(round.groundAt(0, s.x, s.z), null);
        }
        assert.equal(seen.size, 8, "eight distinct spawn points");
        assert.equal(
            round.groundAt(0, 6, 0),
            null,
            "off the stage is no ground"
        );
    });

    test(`${game.id}: the same seed plays the same round`, () => {
        const styles = [
            { reactMs: 190, dodge: true, hz: 7 },
            { jumpy: 0.5, hz: 6, careful: true },
            { dodge: true, hz: 5 },
            {},
        ];
        const a = playRound(game, { seed: 42, players: P4, styles });
        const b = playRound(game, { seed: 42, players: P4, styles });
        assert.deepEqual(a.log, b.log);
        assert.deepEqual(a.rounds[0].standings(), b.rounds[0].standings());
        // Every screen agrees once the events are in.
        for (const r of a.rounds)
            assert.deepEqual(
                strip(r.standings()),
                strip(a.rounds[0].standings())
            );
        for (const { ev } of a.log)
            assert.ok(ev.type.length <= 8 && Number.isFinite(ev.t));
    });
}

// ------------------------------------------------------------ quick draw

test("quick-draw: schedule fits the round, fakes come before GO", () => {
    for (let seed = 1; seed < 60; seed++) {
        const s = schedule(seed);
        assert.equal(s.rounds.length, ROUNDS);
        assert.ok(
            s.end <= quickDraw.seconds,
            `ends by ${quickDraw.seconds}: ${s.end}`
        );
        s.rounds.forEach((r, i) => {
            assert.ok(r.go - r.start >= 1.2 && r.go - r.start <= 2.8);
            assert.equal(r.fakes.length > 0, i >= 2, "fakes from round three");
            for (const f of r.fakes) {
                assert.ok(
                    f.at > r.start && f.until <= r.go - 0.1,
                    "a fake ends before GO"
                );
                assert.equal(lampAt(s, (f.at + f.until) / 2).mode, "fake");
            }
            assert.equal(lampAt(s, r.go + 0.01).mode, "go");
            if (i) assert.ok(r.start >= s.rounds[i - 1].end);
        });
    }
    assert.notDeepEqual(schedule(1), schedule(2));
});

test("quick-draw: early and fake presses are faults; one result per round", () => {
    const seed = 9;
    const round = quickDraw.start({ seed, players: P4, self: "ann" });
    const me = spawnMe(round, 0);
    const s = round.schedule;
    // Round 0: press during the wait.
    let ev = round.step(s.rounds[0].start + 0.2, 1 / 60, me, pressed);
    assert.deepEqual(ev, [
        {
            type: "fault",
            t: Math.round((s.rounds[0].start + 0.2) * 100) / 100,
            r: 0,
        },
    ]);
    assert.deepEqual(
        round.step(s.rounds[0].go + 0.1, 1 / 60, me, pressed),
        [],
        "no second press"
    );
    // Round 1: a clean 250 ms reaction.
    ev = round.step(s.rounds[1].go + 0.25, 1 / 60, me, pressed);
    assert.equal(ev[0].type, "react");
    assert.equal(ev[0].ms, 250);
    // Round 2: press on the fake.
    const f = s.rounds[2].fakes[0];
    ev = round.step(f.at + 0.05, 1 / 60, me, pressed);
    assert.equal(ev[0].type, "fault");
    assert.equal(round.mine[2].onFake, true);
    // Between rounds and after the window nothing counts.
    assert.deepEqual(
        round.step(s.rounds[3].start - 0.05, 1 / 60, me, pressed),
        []
    );
    assert.deepEqual(
        round.step(s.rounds[3].end + 0.01, 1 / 60, me, pressed),
        []
    );
    // Alone: fault + 1st + fault = 2 * FAULT + POINTS[0].
    assert.equal(me.score, 2 * FAULT + POINTS[0]);
    assert.equal(round.standings()[0].score, 2 * FAULT + POINTS[0]);
});

test("quick-draw: points by rank among reactions; equal times share", () => {
    const e = new Map([
        ["a", { kind: "react", ms: 300 }],
        ["b", { kind: "react", ms: 210 }],
        ["c", { kind: "fault", ms: 0 }],
        ["d", { kind: "react", ms: 300 }],
        ["e", { kind: "react", ms: 500 }],
    ]);
    const p = roundPoints(e);
    assert.equal(p.get("b"), POINTS[0]);
    assert.equal(p.get("a"), POINTS[1]);
    assert.equal(p.get("d"), POINTS[1]);
    assert.equal(p.get("e"), POINTS[3]);
    assert.equal(p.get("c"), FAULT);
});

test("quick-draw: the quick, calm bot wins; the jumpy one loses", () => {
    let fastWins = 0;
    for (let seed = 1; seed <= 20; seed++) {
        const run = playRound(quickDraw, {
            seed,
            players: P4,
            styles: [
                { reactMs: 160 },
                { reactMs: 330 },
                { reactMs: 400 },
                { reactMs: 160, jumpy: 1 },
            ],
        });
        const st = run.rounds[1].standings();
        if (st[0].id === "ann") fastWins++;
        assert.equal(
            st[st.length - 1].id,
            "di",
            `seed ${seed}: the jumpy bot is last`
        );
        assert.ok(
            run.log.filter((l) => l.from === "di" && l.ev.type === "fault")
                .length >= 3
        );
    }
    assert.equal(fastWins, 20);
});

test("quick-draw: standings don't depend on event order or duplicates", () => {
    const run = playRound(quickDraw, {
        seed: 3,
        players: P4,
        styles: [
            { reactMs: 200 },
            { reactMs: 200, jumpy: 0.5 },
            { reactMs: 260 },
            {},
        ],
    });
    const want = strip(run.rounds[0].standings());
    for (let k = 0; k < 10; k++) {
        const order = shuffled(run.log.length, k + 1);
        assert.deepEqual(
            strip(
                replay(quickDraw, 3, P4, run.log, [
                    ...order,
                    ...order,
                ]).standings()
            ),
            want
        );
    }
    // A conflicting late event for a round already decided changes nothing.
    const r = replay(quickDraw, 3, P4, run.log, shuffled(run.log.length, 7));
    const first = run.log.find((l) => l.ev.type === "react");
    r.receive(first.from, {
        type: "react",
        t: first.ev.t + 1,
        r: first.ev.r,
        ms: 1,
    });
    r.receive("stranger", { type: "react", t: 1, r: 0, ms: 1 });
    r.receive(first.from, { type: "react", t: 1, r: 9, ms: 1 });
    assert.deepEqual(strip(r.standings()), want);
});

test("quick-draw: finds its own slot from the spawn point without setup.self", () => {
    const round = quickDraw.start({ seed: 5, players: P4 });
    const me = spawnMe(round, 2);
    const go = round.schedule.rounds[0].go;
    round.step(go + 0.3, 1 / 60, me, pressed);
    assert.equal(round.self.id, "cy");
    assert.equal(round.standings()[0].id, "cy");
});

// ----------------------------------------------------------- shadow drop

test("shadow-drop: drops are seeded, ramp up, and stay on the stage", () => {
    assert.deepEqual(makeDrops(11), makeDrops(11));
    assert.notDeepEqual(makeDrops(11), makeDrops(12));
    for (let seed = 1; seed <= 30; seed++) {
        const drops = makeDrops(seed);
        const early = drops.filter((d) => d.at < 15);
        const late = drops.filter((d) => d.at >= 20);
        assert.ok(
            late.length / 15 > early.length / 15,
            `seed ${seed}: busier later`
        );
        const meanR = (list) => list.reduce((s, d) => s + d.r, 0) / list.length;
        assert.ok(meanR(late) > meanR(early), "bigger later");
        for (const d of drops) {
            assert.ok(Math.hypot(d.x, d.z) < 4.6);
            assert.ok(d.at - d.warn >= 0 && d.at < shadowDrop.seconds);
            assert.ok(d.warn >= 1);
        }
    }
});

test("shadow-drop: there is always open floor when things land", () => {
    let worst = 1;
    for (let seed = 1; seed <= 40; seed++) {
        const drops = makeDrops(seed);
        for (let t = 0; t < shadowDrop.seconds; t += 0.05) {
            // Everything landing in the next 0.6 s, plus what still rests.
            const busy = drops.filter(
                (d) =>
                    (d.at >= t && d.at < t + 0.6) ||
                    (d.at < t && d.at + REST > t)
            );
            worst = Math.min(worst, openShare(busy));
        }
    }
    assert.ok(
        worst >= 0.3,
        `open share never below 30% (worst ${worst.toFixed(2)})`
    );
    assert.ok(SAFE_SHARE >= 0.3);
});

test("shadow-drop: standing under a slam puts you out, then off the stage", () => {
    const round = shadowDrop.start({ seed: 4, players: ["a"], self: "a" });
    const d = round.drops[0];
    const me = {
        x: d.x,
        y: 0,
        z: d.z,
        vx: 0,
        vy: 0,
        vz: 0,
        h: 0,
        grounded: true,
        out: false,
        outAt: null,
        score: 0,
        stun: 0,
    };
    assert.deepEqual(round.step(d.at - 0.05, 1 / 60, me, idle), []);
    const ev = round.step(d.at + HIT / 2, 1 / 60, me, idle);
    assert.equal(ev[0].type, "out");
    assert.ok(me.out && me.stun > 0);
    round.step(d.at + 1, 1 / 60, me, idle);
    assert.ok(me.vy > 0 && Math.hypot(me.vx, me.vz) > 3, "flung off");
    assert.equal(round.standings()[0].out, true);
    assert.equal(round.over(d.at + 1), true, "alone and out: over");
});

test("shadow-drop: a dodging bot outlives an idle one", () => {
    let dodgerBetter = 0;
    let dodgerTotal = 0;
    let idleTotal = 0;
    const N = 24;
    for (let seed = 1; seed <= N; seed++) {
        const run = playRound(shadowDrop, {
            seed,
            players: ["dodge", "idle", "x"],
            styles: [{ dodge: true }, {}, { dodge: true }],
            until: shadowDrop.seconds,
        });
        const outs = run.rounds[0].outs;
        const life = (id) => (outs.has(id) ? outs.get(id) : shadowDrop.seconds);
        dodgerTotal += life("dodge");
        idleTotal += life("idle");
        if (life("dodge") > life("idle")) dodgerBetter++;
    }
    assert.ok(
        dodgerBetter >= N * 0.8,
        `dodger outlived idle in ${dodgerBetter}/${N}`
    );
    assert.ok(dodgerTotal > idleTotal * 1.5);
});

test("shadow-drop: last one standing ends it; order-free standings", () => {
    const run = playRound(shadowDrop, {
        seed: 8,
        players: P4,
        styles: [{ dodge: true }, {}, {}, {}],
    });
    const st = run.rounds[0].standings();
    assert.equal(st[0].id, "ann");
    const want = strip(st);
    for (let k = 0; k < 6; k++) {
        const order = shuffled(run.log.length, k + 3);
        assert.deepEqual(
            strip(
                replay(shadowDrop, 8, P4, run.log, [
                    ...order,
                    ...order,
                ]).standings()
            ),
            want
        );
    }
});

// -------------------------------------------------------------- pump pop

test("pump-pop: light schedule is seeded; pumping on red lets air out", () => {
    assert.deepEqual(wobbles(5), wobbles(5));
    const list = wobbles(5);
    assert.ok(list.length >= 2);
    for (const w of list)
        assert.ok(w.warn < w.red && w.red < w.end && w.end < pumpPop.seconds);
    const round = pumpPop.start({ seed: 5, players: ["a"], self: "a" });
    const me = spawnMe(round, 0);
    let t = 0;
    for (let i = 0; i < 10; i++) round.step((t += 0.1), 0, me, pressed);
    assert.ok(Math.abs(round.local.air - 10 * PUMP) < 1e-9);
    const red = list[0].red + 0.1;
    assert.equal(wobbleAt(list, red), "red");
    round.step(red, 0, me, pressed);
    assert.ok(Math.abs(round.local.air - (10 * PUMP - RED_LOSS)) < 1e-9);
});

test("pump-pop: score events at most four a second", () => {
    const run = playRound(pumpPop, {
        seed: 2,
        players: P4,
        styles: [{ hz: 9 }, { hz: 8 }, { hz: 7 }, { hz: 6 }],
    });
    for (const id of P4) {
        const times = run.log
            .filter((l) => l.from === id && l.ev.type === "score")
            .map((l) => l.ev.t);
        for (let i = 1; i < times.length; i++) {
            const pop = run.log.find(
                (l) => l.from === id && l.ev.type === "pop"
            );
            if (pop && times[i] === pop.ev.t) continue; // the final score rides with the pop
            assert.ok(
                times[i] - times[i - 1] >= SEND_EVERY - 0.011,
                `${id}: ${times[i - 1]} -> ${times[i]}`
            );
        }
    }
});

test("pump-pop: first to pop wins; the rest by air, whatever the event order", () => {
    for (let seed = 1; seed <= 12; seed++) {
        const run = playRound(pumpPop, {
            seed,
            players: P4,
            styles: [
                { hz: 9, careful: true },
                { hz: 7, careful: true },
                { hz: 5 },
                { hz: 3 },
            ],
        });
        const st = run.rounds[0].standings();
        const pops = run.log
            .filter((l) => l.ev.type === "pop")
            .sort((a, b) => a.ev.t - b.ev.t || (a.from < b.from ? -1 : 1));
        assert.ok(pops.length >= 1, `seed ${seed}: someone popped`);
        assert.equal(st[0].id, pops[0].from);
        pops.forEach((p, i) =>
            assert.equal(st[i].id, p.from, "popped in pop order")
        );
        for (let i = pops.length + 1; i < st.length; i++)
            assert.ok(st[i - 1].score >= st[i].score);
        const want = strip(st);
        for (let k = 0; k < 6; k++) {
            const order = shuffled(run.log.length, seed * 10 + k);
            assert.deepEqual(
                strip(replay(pumpPop, seed, P4, run.log, order).standings()),
                want,
                `seed ${seed} order ${k}`
            );
            // Reversed (newest first) and doubled: the latest score still wins.
            const rev = order.slice().sort((a, b) => b - a);
            assert.deepEqual(
                strip(
                    replay(pumpPop, seed, P4, run.log, [
                        ...rev,
                        ...order,
                    ]).standings()
                ),
                want
            );
        }
    }
});

test("pump-pop: an old score arriving late doesn't undo a newer one", () => {
    const round = pumpPop.start({ seed: 1, players: ["a", "b"] });
    round.receive("a", { type: "score", t: 5, v: 60 });
    round.receive("a", { type: "score", t: 3, v: 40 });
    round.receive("b", { type: "score", t: 4, v: 50 });
    const st = round.standings();
    assert.deepEqual(strip(st), [
        { id: "a", place: 1, score: 60 },
        { id: "b", place: 2, score: 50 },
    ]);
    round.receive("b", { type: "pop", t: 9 });
    round.receive("a", { type: "pop", t: 8.5 });
    round.receive("a", { type: "pop", t: 8.5 });
    assert.deepEqual(
        round.standings().map((r) => r.id),
        ["a", "b"]
    );
    assert.equal(round.over(9.1), true, "everyone popped");
});
