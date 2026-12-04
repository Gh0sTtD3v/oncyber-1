import { test } from "node:test";
import assert from "node:assert/strict";
import { createDirector } from "../src/booth/director.js";
import { survivalStandings } from "../src/minigames/contract.js";

// A tiny survival game: player "x" goes out at T = 2 + index.
const game = {
    id: "toy",
    seconds: 10,
    minPlayers: 1,
    maxPlayers: 4,
    start({ seed, players }) {
        const outs = new Map();
        return {
            seed,
            players,
            receive(from, e) {
                if (
                    e.type === "out" &&
                    players.includes(from) &&
                    !outs.has(from)
                )
                    outs.set(from, e.t);
            },
            over: () => outs.size >= players.length,
            standings: () => survivalStandings(players, outs),
        };
    },
};

/** n screens on one booth, a relay with delay and loss, one step per 1/30 s. */
function world(ids, { delay = 0.15, loss = 0, seedBase = 7 } = {}) {
    const screens = new Map(
        ids.map((id, k) => [
            id,
            createDirector({
                index: 0,
                game,
                self: id,
                seedFor: (n) => seedBase * 1000 + n * 10 + k,
            }),
        ])
    );
    const queue = [];
    let now = 0;
    let rand = 1;
    const rnd = () => (rand = (rand * 16807) % 2147483647) / 2147483647;
    return {
        screens,
        get now() {
            return now;
        },
        run(seconds, onStage, gone = new Set()) {
            const end = now + seconds;
            while (now < end) {
                now += 1 / 30;
                for (const [id, d] of screens) {
                    if (gone.has(id)) continue;
                    d.tick(
                        now,
                        onStage(id).filter((x) => !gone.has(x))
                    );
                    for (const a of d.take())
                        for (const to of screens.keys())
                            if (to !== id && rnd() >= loss)
                                queue.push({
                                    at: now + delay,
                                    to,
                                    from: id,
                                    a,
                                });
                }
                for (let i = queue.length - 1; i >= 0; i--) {
                    const m = queue[i];
                    if (m.at <= now) {
                        queue.splice(i, 1);
                        if (!gone.has(m.to))
                            screens.get(m.to).hear(m.from, m.a, now);
                    }
                }
            }
        },
    };
}

test("three screens agree on host, seed and players", () => {
    const ids = ["c", "a", "b"];
    const w = world(ids);
    w.run(4, () => ids);
    const all = [...w.screens.values()];
    assert.ok(
        all.every((d) => d.host === "a"),
        "smallest id hosts"
    );
    assert.ok(all.every((d) => d.phase === "gather"));
    w.run(6, () => ids); // gather ends at 8 s, intro 3 s
    const seeds = new Set(all.map((d) => d.seed));
    assert.equal(seeds.size, 1, "one seed");
    assert.ok(all.every((d) => d.players.join() === "a,b,c"));
    assert.ok(all.every((d) => d.phase === "intro" || d.phase === "play"));
});

test("everyone reaches the same results; events decide", () => {
    const ids = ["a", "b", "c"];
    const w = world(ids, { loss: 0.1 });
    w.run(11.5, () => ids); // into play
    for (const d of w.screens.values()) assert.equal(d.phase, "play");
    // b out at 2, c out at 3, a at 4, told to every screen.
    for (const d of w.screens.values()) {
        d.round.receive("b", { type: "out", t: 2 });
        d.round.receive("c", { type: "out", t: 3 });
        d.round.receive("a", { type: "out", t: 4 });
    }
    w.run(2, () => ids);
    const results = [...w.screens.values()].map((d) => [
        d.phase,
        d.results?.map((r) => r.id).join(),
    ]);
    for (const r of results) assert.deepEqual(r, ["results", "a,c,b"]);
    w.run(8, () => []);
    for (const d of w.screens.values()) assert.equal(d.phase, "idle");
});

test("the host leaving mid-round hands over without stopping it", () => {
    const ids = ["a", "b", "c"];
    const w = world(ids);
    w.run(13, () => ids); // play has begun
    const gone = new Set(["a"]);
    w.run(4, () => ["b", "c"], gone);
    const b = w.screens.get("b");
    const c = w.screens.get("c");
    assert.equal(b.host, "b");
    assert.equal(c.host, "b");
    assert.equal(b.phase, "play");
    assert.equal(b.seed, c.seed);
    assert.ok(Math.abs(b.t() - c.t()) < 0.3, "clocks agree");
});

test("a screen that arrives mid-round catches up", () => {
    const ids = ["a", "b"];
    const w = world(ids);
    w.run(14, () => ["a"], new Set(["b"]));
    const a = w.screens.get("a");
    assert.equal(a.phase, "play");
    // b turns up watching from the side.
    w.run(1.5, () => ["a"]);
    const b = w.screens.get("b");
    assert.equal(b.phase, "play");
    assert.equal(b.seed, a.seed);
    assert.ok(b.round, "b draws the round");
    assert.ok(Math.abs(b.t() - a.t()) < 0.3);
});

test("alone, a visitor hosts and plays", () => {
    const w = world(["solo"]);
    w.run(12, () => ["solo"]);
    assert.equal(w.screens.get("solo").phase, "play");
});

test("a crowded booth seats first arrivals, then takes turns", () => {
    // Six on the stage for a four-seat game, arriving f first, a last.
    const ids = ["f", "e", "d", "c", "b", "a"];
    const w = world(ids);
    const onStage = () => ids.filter((_, k) => w.now >= k * 0.5);
    const rounds = [];
    let last = 0;
    for (let i = 0; i < 2 * 30 * 30; i++) {
        w.run(1 / 30, onStage);
        const d = w.screens.get("a");
        if (d.phase === "intro" && d.n !== last) {
            last = d.n;
            rounds.push(d.players.join(""));
        }
        if (rounds.length === 2) break;
    }
    assert.deepEqual(rounds[0].split("").sort(), ["c", "d", "e", "f"]);
    const played = new Set(rounds.join("").split(""));
    assert.equal(played.size, 6, `everyone plays within two rounds: ${rounds}`);
    w.run(1, onStage); // the host's word reaches everyone
    for (const d of w.screens.values())
        assert.equal(d.players.join(""), rounds[1], "all screens agree");
});
