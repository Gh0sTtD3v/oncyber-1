import assert from "node:assert/strict";
import test from "node:test";
import * as tumble from "tumble.js";
import {
    BODY_FLOATS,
    buildScene,
    checkScene,
    createPhysicsWorld,
    unitQuat,
} from "../src/world.ts";
import { compose, createBodySync } from "../src/three.ts";
import { followServer, readState } from "../src/follow.ts";
import { PILE, PILE_HASH_AFTER_240 } from "./pile.mjs";

await tumble.init();

const pile = () => {
    const physics = createPhysicsWorld(tumble);
    buildScene(physics, PILE);
    return physics;
};

test("a box dropped on a floor comes to rest on it", () => {
    const physics = createPhysicsWorld(tumble);
    physics.add({
        shape: "box",
        size: [40, 1, 40],
        motion: "static",
        position: [0, -0.5, 0],
    });
    const crate = physics.add({
        id: "crate",
        shape: "box",
        size: [1, 1, 1],
        position: [0, 4, 0],
    });
    for (let i = 0; i < 240; i++) physics.step();
    const [, y] = physics.position(crate);
    assert.ok(Math.abs(y - 0.5) < 0.05, `rests at ${y}`);
    assert.equal(physics.find("crate"), crate);
    physics.dispose();
});

test("advance takes fixed steps and catches up at most four", () => {
    const physics = pile();
    assert.equal(physics.advance(1 / 60), 1);
    assert.equal(physics.advance(1 / 120), 0);
    assert.equal(physics.advance(1 / 120), 1);
    assert.equal(physics.advance(5), 4);
    assert.equal(physics.tick, 6);
    physics.dispose();
});

test("two worlds built and stepped the same are the same bit for bit", () => {
    const a = pile();
    const b = pile();
    for (let i = 0; i < 240; i++) {
        a.step();
        b.step();
    }
    assert.equal(a.hash(), b.hash());
    assert.deepEqual(a.snapshot().state, b.snapshot().state);
    a.dispose();
    b.dispose();
});

test("the pile's hash is the one recorded: the engine did not change under us", () => {
    const physics = pile();
    for (let i = 0; i < 240; i++) physics.step();
    assert.equal(physics.hash(), PILE_HASH_AFTER_240);
    physics.dispose();
});

test("a push changes the outcome, and the hash says so", () => {
    const a = pile();
    const b = pile();
    for (let i = 0; i < 60; i++) {
        a.step();
        b.step();
    }
    b.push(b.find("ball"), [0, 0, 40]);
    for (let i = 0; i < 60; i++) {
        a.step();
        b.step();
    }
    assert.notEqual(a.hash(), b.hash());
    a.dispose();
    b.dispose();
});

test("contacts name the bodies that met and how hard", () => {
    const physics = createPhysicsWorld(tumble);
    physics.add({
        id: "floor",
        shape: "box",
        size: [10, 1, 10],
        motion: "static",
        position: [0, -0.5, 0],
    });
    physics.add({
        id: "ball",
        shape: "sphere",
        radius: 0.25,
        position: [0, 3, 0],
    });
    const heard = [];
    physics.onContact((c) => heard.push(c));
    for (let i = 0; i < 90; i++) physics.step();
    const first = heard[0];
    assert.ok(first, "a contact");
    assert.deepEqual([first.idA, first.idB].sort(), ["ball", "floor"]);
    assert.ok(first.speed > 5, `met at ${first.speed} m/s`);
    physics.dispose();
});

test("a ray finds the nearest body", () => {
    const physics = createPhysicsWorld(tumble);
    physics.add({
        id: "near",
        shape: "box",
        size: [1, 1, 1],
        motion: "static",
        position: [0, 0, 5],
    });
    physics.add({
        id: "far",
        shape: "box",
        size: [1, 1, 1],
        motion: "static",
        position: [0, 0, 9],
    });
    physics.step();
    const hit = physics.ray([0, 0, 0], [0, 0, 1], 20);
    assert.equal(hit.id, "near");
    assert.ok(Math.abs(hit.distance - 4.5) < 0.01);
    assert.equal(physics.ray([0, 0, 0], [0, 1, 0], 20), null);
    physics.dispose();
});

test("a removed body is gone and its handle names nothing", () => {
    const physics = pile();
    const ball = physics.find("ball");
    physics.remove(ball);
    assert.equal(physics.has(ball), false);
    assert.equal(physics.find("ball"), -1);
    assert.ok(!physics.handles().includes(ball));
    physics.step();
    physics.dispose();
});

test("a snapshot put back puts every body back", () => {
    const physics = pile();
    for (let i = 0; i < 30; i++) physics.step();
    const then = physics.snapshot();
    for (let i = 0; i < 30; i++) physics.step();
    physics.restore(then);
    assert.deepEqual(physics.snapshot().state, then.state);
    assert.equal(physics.tick, 30);
    physics.dispose();
});

test("a copy following the server ends where the server is", () => {
    const server = pile();
    const copy = pile();
    const follow = followServer(copy);
    // The server hears a push the copy never does.
    for (let i = 0; i < 20; i++) server.step();
    server.push(server.find("ball"), [0, 0, 60]);
    for (let tick = 20; tick < 200; tick++) {
        server.step();
        copy.step();
        if (tick % 3 === 0) {
            const { handles, state, tick: at } = server.snapshot();
            // As it travels: bytes.
            assert.ok(
                follow.apply({
                    tick: at,
                    handles,
                    state: new Uint8Array(state.buffer),
                    contacts: [],
                })
            );
        }
    }
    // Copies apart by at most the steps since the last state.
    const a = server.position(server.find("ball"));
    const b = copy.position(copy.find("ball"));
    assert.ok(
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.05,
        `${a} vs ${b}`
    );
    assert.equal(
        follow.apply({ tick: 3, handles: [], state: [], contacts: [] }),
        false
    );
    server.dispose();
    copy.dispose();
});

test("readState refuses what is not a state", () => {
    assert.equal(readState(null), null);
    assert.equal(readState({ tick: 1, handles: [0], state: [1, 2] }), null);
    const ok = readState({
        tick: 1,
        handles: [0],
        state: new Array(BODY_FLOATS).fill(0),
    });
    assert.equal(ok.state.length, BODY_FLOATS);
});

test("checkScene says what is wrong and passes a good scene", () => {
    assert.deepEqual(checkScene(PILE), []);
    assert.ok(checkScene(null).length);
    const bad = checkScene({
        bodies: [
            { shape: "box", size: [1, -1, 1] },
            { shape: "teapot" },
            { shape: "sphere", radius: 1, position: [1e9, 0, 0] },
            { shape: "mesh", triangles: [0, 0, 0], motion: "dynamic" },
            { shape: "sphere", radius: 1, mass: -2, bounce: 3 },
        ],
    });
    for (const word of [
        "size",
        "shape is",
        "position",
        "triangles",
        "a mesh is static",
        "mass",
        "bounce",
    ])
        assert.ok(
            bad.some((line) => line.includes(word)),
            `${word}: ${bad.join("; ")}`
        );
    assert.ok(
        checkScene({
            bodies: new Array(401).fill({ shape: "sphere", radius: 1 }),
        }).some((l) => l.includes("at most"))
    );
});

test("a rotation is about a unit quaternion or refused, and made one", () => {
    const box = (rotation) => ({
        bodies: [{ shape: "box", size: [1, 1, 1], rotation }],
    });
    for (const bad of [
        [0, 0, 0, 0],
        [0, 0, 0, 0.1],
        [0, 0, 0, 5],
    ])
        assert.ok(checkScene(box(bad)).some((l) => l.includes("rotation")));
    assert.deepEqual(checkScene(box([0, 0, 0, 1.5])), []);
    assert.deepEqual(unitQuat([0, 0, 0, 1.5]), [0, 0, 0, 1]);
    // One already about 1 is kept bit for bit, so recorded worlds still match.
    const ramp = PILE.bodies.find((b) => b.id === "ramp").rotation;
    assert.deepEqual(unitQuat(ramp), ramp);
    const physics = createPhysicsWorld(tumble);
    buildScene(physics, box([0, 0, 0.6, 1.2]));
    const q = physics.rotation(0);
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-5);
    assert.ok(q.every(Number.isFinite));
    physics.dispose();
});

test("a mesh floor holds a sphere", () => {
    const physics = createPhysicsWorld(tumble);
    const s = 10;
    physics.add({
        shape: "mesh",
        triangles: [-s, 0, -s, -s, 0, s, s, 0, s, -s, 0, -s, s, 0, s, s, 0, -s],
    });
    const ball = physics.add({
        shape: "sphere",
        radius: 0.5,
        position: [1, 3, 1],
    });
    for (let i = 0; i < 180; i++) physics.step();
    assert.ok(Math.abs(physics.position(ball)[1] - 0.5) < 0.05);
    physics.dispose();
});

test("bodies drive objects and instances", () => {
    const physics = pile();
    for (let i = 0; i < 10; i++) physics.step();
    const sync = createBodySync(physics);
    const seen = {};
    const object = {
        position: { set: (x, y, z) => (seen.p = [x, y, z]) },
        quaternion: { set: (x, y, z, w) => (seen.q = [x, y, z, w]) },
    };
    const ball = physics.find("ball");
    sync.link(ball, object);
    const mesh = {
        instanceMatrix: { array: new Float32Array(32), needsUpdate: false },
        count: 0,
    };
    sync.instances([ball, 999], mesh);
    sync.update();
    const p = physics.position(ball);
    assert.deepEqual(seen.p, p);
    assert.deepEqual(
        [...mesh.instanceMatrix.array.slice(12, 15)],
        p.map(Math.fround)
    );
    assert.equal(mesh.instanceMatrix.array[16], 0); // the gone one has no size
    assert.equal(mesh.count, 2);
    assert.ok(mesh.instanceMatrix.needsUpdate);
    physics.dispose();
});

test("compose writes three.js's matrix for a turn", () => {
    const out = new Array(16).fill(0);
    const half = Math.SQRT1_2;
    compose(out, 0, [1, 2, 3], [0, half, 0, half], [2, 2, 2]);
    const r = out.map((v) => Math.round(v * 1e6) / 1e6 + 0);
    assert.deepEqual(r, [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 1, 2, 3, 1]);
});

test("the multiplayer server steps a byte-for-byte copy of world.ts", async () => {
    const { readFile } = await import("node:fs/promises");
    const kit = await readFile(
        new URL("../src/world.ts", import.meta.url),
        "utf8"
    );
    const server = await readFile(
        new URL(
            "../../../../multiplayer/src/physics/world.ts",
            import.meta.url
        ),
        "utf8"
    );
    assert.equal(
        server,
        kit,
        "cp games/kits/physics/src/world.ts multiplayer/src/physics/world.ts"
    );
});

test("the link speaks the games contract's prefix", async () => {
    const { GAME_MESSAGE_PREFIX } = await import(
        "../../../runtime/src/contract.ts"
    );
    const link = await import("../src/link.ts");
    assert.equal(link.GAME_MESSAGE_PREFIX, GAME_MESSAGE_PREFIX);
});

test("party followers catch up, ignore stale events, and release on stop or disposal", async () => {
    const { followPartyPhysics } = await import("../src/index.ts");
    const server = pile();
    const packet = (op, version) => ({
        op,
        version,
        ...server.snapshot(),
        scene: PILE,
        contacts: [["ball", "floor", 1]],
    });
    const listeners = new Set();
    const receive = (m) => {
        for (const f of listeners) f(m);
    };
    const link = {
        on(f) {
            listeners.add(f);
            return () => listeners.delete(f);
        },
        sync() {
            receive(packet("scene", 1));
        },
    };
    const contacts = [],
        errors = [];
    const start = () =>
        followPartyPhysics(tumble, link, {
            contacts: (hits, tick) => {
                assert.deepEqual(hits, [["ball", "floor", 1]]);
                contacts.push(tick);
            },
            onError: (why) => errors.push(why),
        });
    const a = start();
    for (let i = 0; i < 30; i++) server.step();
    const b = start();
    try {
        assert.equal(b.serverTick, 30);
        assert.equal(a.serverTick, 30);
        assert.deepEqual(contacts, []);
        for (let i = 0; i < 3; i++) server.step();
        const next = packet("state", 1);
        next.contacts.push([1, 2, 3], ["ball", "floor", NaN]);
        receive(next);
        receive(next);
        assert.deepEqual(contacts, [33, 33]);
        assert.deepEqual(
            a.world.position(a.world.find("ball")),
            b.world.position(b.world.find("ball"))
        );
        const copy = a.world;
        receive({ op: "refused", why: "busy" });
        assert.equal(a.world, copy);
        assert.deepEqual(errors, ["busy", "busy"]);
        receive(packet("scene", 2));
        assert.notEqual(a.world, copy);
        receive({ ...next, tick: 60 });
        receive({ ...next, op: "other", version: 2, tick: 61 });
        receive({ op: "stop", version: 1 });
        assert.equal(a.serverTick, 33);
        receive({ op: "stop", version: 3 });
        assert.equal(a.world, null);
        assert.equal(b.world, null);
        receive(next);
        assert.equal(a.serverTick, -1);
    } finally {
        a.dispose();
        b.dispose();
        server.dispose();
    }
    assert.equal(listeners.size, 0);
});

test("malformed body bytes or handles cannot advance the last good tick", () => {
    const world = pile();
    try {
        const follow = followServer(world);
        const snapshot = { ...world.snapshot(), tick: 1 };
        for (const state of [
            new Uint8Array(3),
            new ArrayBuffer(5),
            Array(snapshot.state.length).fill(Infinity),
        ]) {
            assert.equal(follow.apply({ ...snapshot, state }), false);
        }
        assert.equal(
            follow.apply({
                ...snapshot,
                handles: [-1],
                state: new Float32Array(BODY_FLOATS),
            }),
            false
        );
        assert.equal(follow.serverTick, -1);
        assert.equal(follow.apply(snapshot), true);
    } finally {
        world.dispose();
    }
});
