import test from "node:test";
import assert from "node:assert/strict";
import { createEngine, GAMES, ROOM_CAPACITY, TICK_RATE } from "./engine.js";

function solo() {
    const room = createEngine(93);
    room.join("first", "Pip");
    return room;
}

test("assigns seats once, enforces capacity, and only the host starts a round", () => {
    const room = solo();
    assert.equal(room.join("first", "Different"), true);
    for (let i = 1; i < ROOM_CAPACITY; i++)
        assert.equal(room.join(String(i), "Sailor"), true);
    assert.equal(room.join("overflow", "Gull"), false);
    assert.equal(room.snapshot().players.length, ROOM_CAPACITY);
    assert.equal(room.snapshot().players[0].name, "Pip");
    assert.equal(room.command("1", { type: "start", game: "ribbon" }), false);
    assert.equal(
        room.command("first", { type: "start", game: "toString" }),
        false
    );
    assert.equal(
        room.command("first", { type: "start", game: "ribbon" }),
        true
    );
    assert.equal(
        room.command("first", { type: "start", game: "ribbon" }),
        false
    );
    assert.equal(room.snapshot().phase, "countdown");
    const detached = room.snapshot();
    detached.players[0].name = "Changed";
    assert.equal(room.snapshot().players[0].name, "Pip");
});

test("buffers a quick button tap, suppresses held repeats, and contains lobby movement", () => {
    const room = solo();
    room.input("first", { x: 1, z: 1, action: true, seq: 0 });
    room.input("first", { x: 1, z: 1, action: false, seq: 1 });
    assert.equal(
        room.input("first", { x: -1, z: -1, action: true, seq: 0 }),
        false
    );
    room.tick(1 / TICK_RATE);
    assert.ok(room.snapshot().players[0].y > 0);
    room.input("first", { x: 1, z: 1, action: true, seq: 2 });
    room.tick(0.1);
    const moving = room.snapshot().players[0];
    assert.ok(Math.hypot(moving.vx, moving.vz) <= 6.7);
    room.tick(3);
    room.input("first", { x: 1, z: 1, action: true, seq: 3 });
    room.tick(1 / TICK_RATE);
    const atEdge = room.snapshot().players[0];
    assert.deepEqual([atEdge.x, atEdge.y, atEdge.z], [12, 0, 10]);
});

test("is independent of frame batching and restores an in-flight room from JSON", () => {
    const one = solo();
    const two = solo();
    for (const engine of [one, two]) {
        engine.command("first", { type: "start", game: "kites" });
        engine.tick(3);
        engine.input("first", { x: 0.7, z: 0.3, action: true, seq: 3 });
    }
    one.tick(1);
    for (let i = 0; i < TICK_RATE; i++) two.tick(1 / TICK_RATE);
    assert.deepEqual(one.snapshot(), two.snapshot());
    one.tick(0.005);
    const restored = createEngine(
        999,
        JSON.parse(JSON.stringify(one.snapshot()))
    );
    for (const engine of [one, restored]) {
        engine.input("first", { x: 1, z: 0, action: false, seq: 4 });
        engine.tick(2.31);
    }
    assert.deepEqual(restored.snapshot(), one.snapshot());
});

test("a joining spectator cannot score, a returning racer gets their seat, and host moves on departure", () => {
    const room = solo();
    room.join("second", "Fin");
    room.command("first", { type: "start", game: "ribbon" });
    room.tick(4);
    const seat = room.snapshot().players[0];
    room.leave("first");
    assert.equal(room.snapshot().hostId, "second");
    room.join("late", "Late guest");
    assert.equal(
        room.snapshot().players.find((p) => p.id === "late").spectating,
        true
    );
    assert.ok(!room.snapshot().standings.some((p) => p.id === "late"));
    room.join("first", "Pip");
    const rejoined = room.snapshot().players.find((p) => p.id === "first");
    assert.deepEqual(rejoined, seat);
    assert.equal(room.command("first", { type: "lobby" }), false);
    room.leave("first");
    room.leave("second");
    const lobby = room.snapshot();
    assert.equal(lobby.phase, "lobby");
    assert.equal(lobby.hostId, "late");
    assert.equal(lobby.players[0].spectating, false);
});

for (const [id, game] of Object.entries(GAMES)) {
    test(
        id + " completes a solo round and seats spectators for the rematch",
        () => {
            const room = solo();
            room.command("first", { type: "start", game: id });
            room.tick(3);
            assert.equal(room.snapshot().phase, "playing");
            room.join("second", "Fin");
            room.tick(game.duration);
            const result = room.snapshot();
            assert.equal(result.phase, "results");
            assert.equal(result.remaining, 0);
            assert.equal(result.standings.length, 1);
            assert.equal(result.standings[0].rank, 1);
            assert.ok(Number.isFinite(result.standings[0].score));
            room.command("first", { type: "start", game: id });
            const next = room.snapshot();
            assert.equal(next.roundNumber, 2);
            assert.equal(next.players[1].spectating, false);
            assert.ok(next.players.every((player) => player.score === 0));
            room.command("first", { type: "lobby" });
            assert.equal(room.snapshot().game, null);
            assert.deepEqual(
                room.snapshot().players.map((p) => p.z),
                [3, 3]
            );
        }
    );
}
