import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createEngine } from "./engine.js";
import { encodeCheckpoint, decodeCheckpoint } from "./network-codec.js";
import { ribbon } from "./games/ribbon.js";
import { bells, stations } from "./games/bells.js";
import { kites } from "./games/kites.js";

const dt = 1 / 60;
function visitor(index, position = { x: 0, z: 0 }) {
    return {
        id: "player" + index,
        index,
        ...position,
        y: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        facing: 0,
        score: 0,
    };
}

test("the winner keeps their finish time and rank after leaving before the other racer finishes", () => {
    let room = createEngine(17);
    room.join("swift", "Swift");
    room.join("steady", "Steady");
    room.command("swift", { type: "start", game: "ribbon" });
    room.tick(3);
    room.input("swift", { z: -1 });
    room.input("steady", { z: 1 });
    for (let i = 0; i < 2100; i++) {
        room.tick(dt);
        if (room.snapshot().round.runners.swift.finish !== null) break;
    }
    const before = room.snapshot();
    assert.ok(Number.isFinite(before.round.runners.swift.finish));
    assert.equal(before.round.runners.steady.finish, null);
    room.leave("swift");
    const checkpoint = decodeCheckpoint(encodeCheckpoint(room.snapshot()));
    assert.ok(checkpoint);
    room = createEngine(17, checkpoint);
    room.tick(ribbon.duration);
    const end = room.snapshot();
    assert.equal(end.phase, "results");
    assert.deepEqual(
        end.standings.map((p) => [p.name, p.rank, p.left]),
        [
            ["Swift", 1, true],
            ["Steady", 2, false],
        ]
    );
    assert.equal(end.players[0].action, "idle");
    assert.ok(
        Math.abs(
            end.round.runners.swift.finish - before.round.runners.swift.finish
        ) < 0.001
    );
});

test("Bell Bash turns toward the bell on windup, rings on contact and credits simultaneous swings", () => {
    const players = [visitor(0), visitor(1)];
    const round = bells.init(players, 12);
    const station = round.lit[0],
        target = stations[station];
    for (const p of players) {
        p.x = target.x;
        p.z = target.z + 1;
    }
    round.elapsed = 1;
    bells.step(
        round,
        players,
        { player0: { action: true }, player1: { action: true } },
        dt
    );
    for (const p of players) {
        assert.equal(p.action, "strike");
        assert.equal(p.score, 0);
        assert.ok(Math.cos(p.facing) < -0.99);
    }
    for (let i = 0; i < 3; i++) {
        round.elapsed += dt;
        bells.step(round, players, {}, dt);
    }
    assert.equal(round.claimed, 0);
    round.elapsed += dt;
    bells.step(round, players, {}, dt);
    assert.equal(round.claimed, 1 << station);
    assert.equal(round.hits[station], round.elapsed);
    assert.deepEqual(
        players.map((p) => p.score),
        [1, 1]
    );
});

test("Kite Catch distributes gold and ordinary ties evenly across exactly overlapping contestants", () => {
    for (const count of [2, 3, 4, 5, 6]) {
        const players = Array.from({ length: count }, (_, i) => visitor(i));
        const round = kites.init(players, 123);
        round.nextLaunch = 100;
        round.elapsed = 2;
        for (let id = 0; id < 5 * count; id++) {
            const gold = id % 5 === 4;
            round.kites = [
                {
                    id,
                    birth: 0,
                    landing: 2,
                    x: 0,
                    z: 0,
                    value: gold ? 3 : 1,
                    caughtBy: null,
                },
            ];
            kites.step(round, players, {}, dt);
            players.reverse(); // the roster iteration order can change after reconnection
        }
        assert.deepEqual(
            players.map((p) => p.score),
            Array(count).fill(7)
        );
    }
});

test("the race track retires every instancing buffer and leaves independently added children alone", () => {
    const stage = new THREE.Group();
    const extra = new THREE.Group();
    stage.add(extra);
    const track = ribbon.view(THREE, stage);
    const batches = stage.children.filter((child) => child.isInstancedMesh);
    let disposed = 0;
    for (const mesh of batches)
        mesh.addEventListener("dispose", () => disposed++);
    track.dispose();
    assert.ok(batches.length > 0);
    assert.equal(disposed, batches.length);
    assert.deepEqual(stage.children, [extra]);
});
