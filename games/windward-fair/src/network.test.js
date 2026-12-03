import test from "node:test";
import assert from "node:assert/strict";
import { createMatchChannel, packetBytes } from "../../runtime/src/match.ts";
import { createFairNetwork } from "./network.js";

function room(count, latency = null) {
    const queue = [];
    const orderedUntil = new Map();
    function deliver(client, id, wire) {
        const packet = client.link.channel.receive(id, wire);
        if (packet) client.handlers.get("match")?.(packet);
    }
    const clients = new Map(),
        ids = Array.from({ length: count }, (_, i) => "visitor-" + (i + 1));
    const away = new Set();
    let now = 0,
        host = ids[0],
        highWater = 0;
    function roster(self) {
        return {
            self,
            host,
            online: true,
            members: ids.map((id, i) => ({
                id,
                name: "Sailor " + i,
                seat: "player",
                state: away.has(id) ? "away" : "here",
                order: i,
            })),
        };
    }
    function add(id) {
        const handlers = new Map();
        const link = {
            roster: roster(id),
            party: { size: ids.length },
            report: () => {},
            on(kind, fn) {
                handlers.set(kind, fn);
                return () => handlers.delete(kind);
            },
        };
        link.channel = createMatchChannel({
            now: () => now,
            post(wire, to) {
                highWater = Math.max(highWater, packetBytes(wire));
                if (away.has(id)) return;
                for (const [other, c] of clients)
                    if (
                        other !== id &&
                        !away.has(other) &&
                        (!to || to === other)
                    ) {
                        if (!latency) {
                            deliver(c, id, wire);
                            continue;
                        }
                        const route = id + "/" + other;
                        const time = Math.max(
                            orderedUntil.get(route) || 0,
                            now + latency(now)
                        );
                        orderedUntil.set(route, time);
                        queue.push({ time, client: c, id, wire });
                    }
            },
        });
        const net = createFairNetwork({
            link,
            seed: 122 + ids.indexOf(id),
            name: "Sailor " + id,
        });
        clients.set(id, { link, net, handlers });
        return net;
    }
    for (const id of ids) add(id);
    function sync() {
        for (const [id, c] of clients) {
            c.link.roster = roster(id);
            c.net.party({ size: ids.length, roster: c.link.roster, self: id });
        }
    }
    sync();
    return {
        ids,
        clients,
        get highWater() {
            return highWater;
        },
        add(id) {
            ids.push(id);
            add(id);
            sync();
        },
        drop(id) {
            away.add(id);
            if (id === host) host = ids.find((i) => !away.has(i));
            sync();
        },
        back(id) {
            away.delete(id);
            sync();
        },
        step(n, control = () => ({ x: 0, z: 0, action: false })) {
            for (let i = 0; i < n; i++) {
                now += 1000 / 60;
                while (queue.length && queue[0].time <= now) {
                    const packet = queue.shift();
                    deliver(packet.client, packet.id, packet.wire);
                }
                for (const [id, { net }] of clients)
                    if (!away.has(id)) {
                        net.input(control(id, i));
                        net.tick(1 / 60);
                    }
            }
        },
    };
}

for (const game of ["ribbon", "bells", "kites"])
    test(
        "native six-client " + game + " round, keyed scores and host handoff",
        () => {
            const r = room(6),
                [a, b] = r.ids;
            const leader = r.clients.get(a).net,
                next = r.clients.get(b).net;
            r.step(36);
            assert.equal(next.snapshot().players.length, 6);
            assert.ok(leader.command({ type: "start", game }));
            r.step(330, (id, i) => ({
                x: Math.sin(i / 30),
                z: -0.6,
                action: i % 35 === 0,
            }));
            assert.equal(next.snapshot().phase, "playing");
            assert.equal(next.matchId, leader.matchId);
            const time = next.snapshot().round.elapsed;
            r.drop(a);
            r.step(100);
            assert.ok(next.snapshot().round.elapsed > time);
            assert.equal(next.snapshot().hostId, b);
            assert.ok(!next.report().match.players.includes(a));
            r.back(a);
            r.step(110);
            assert.equal(leader.snapshot().hostId, b);
            assert.ok(leader.snapshot().round.elapsed > time);
            r.step(2350);
            assert.equal(next.snapshot().phase, "results");
            assert.deepEqual(
                leader.snapshot().standings,
                next.snapshot().standings
            );
            assert.ok(r.highWater <= 1200);
            for (const { link } of r.clients.values())
                assert.equal(link.channel.stats.dropped, 0);
        }
    );

test("late arrival watches then enters the next game, personal practice leaves the party running", () => {
    const r = room(2),
        first = r.clients.get(r.ids[0]).net;
    first.command({ type: "start", game: "bells" });
    r.step(325);
    r.add("late");
    r.step(60);
    const late = r.clients.get("late").net;
    assert.equal(late.report().match.role, "spectator");
    const match = first.matchId;
    assert.ok(late.command({ type: "start", game: "kites" }, { solo: true }));
    r.step(260);
    assert.equal(first.matchId, match);
    assert.equal(late.snapshot().game, "kites");
    assert.ok(late.command({ type: "lobby" }));
    assert.equal(late.snapshot().game, "bells");
    first.command({ type: "lobby" });
    first.command({ type: "start", game: "ribbon" });
    r.step(60);
    assert.equal(
        late.snapshot().players.find((p) => p.id === "late").spectating,
        false
    );
});
test("hidden native authority hands the ongoing match to the next visitor", () => {
    const room2 = room(2),
        [a, b] = [...room2.clients.values()].map((c) => c.net);
    a.command({ type: "start", game: "bells" });
    room2.step(260);
    a.away(true);
    room2.step(100);
    assert.equal(b.snapshot().hostId, b.selfId);
    const elapsed = b.snapshot().round.elapsed;
    a.away(false);
    room2.step(90);
    assert.equal(a.snapshot().hostId, b.selfId);
    assert.ok(a.snapshot().round.elapsed > elapsed);
});
test("solo checkpoint restores precisely", () => {
    const net = createFairNetwork({ seed: 82 });
    net.command({ type: "start", game: "kites" });
    for (let i = 0; i < 300; i++) net.tick(1 / 60);
    const saved = net.save(),
        fresh = createFairNetwork({ seed: 143 });
    assert.ok(fresh.restore(saved));
    assert.deepEqual(fresh.snapshot(), net.snapshot());
    fresh.tick(1 / 60);
    net.tick(1 / 60);
    assert.deepEqual(fresh.snapshot(), net.snapshot());
});

test("six clients converge with ordered one-way jitter of 45–120 ms", () => {
    const group = room(6, (t) => 82.5 + 37.5 * Math.sin(t / 830));
    const clients = [...group.clients.values()].map((c) => c.net);
    group.step(120);
    assert.ok(clients[0].command({ type: "start", game: "ribbon" }));
    group.step(2300, (_, frame) => ({
        x: 0,
        z: -0.65,
        action: frame % 47 === 0,
    }));
    const winner = clients[0].snapshot().standings;
    for (const client of clients) {
        assert.equal(client.snapshot().phase, "results");
        assert.deepEqual(
            client.snapshot().standings.map((p) => [p.id, p.score, p.rank]),
            winner.map((p) => [p.id, p.score, p.rank])
        );
    }
});
