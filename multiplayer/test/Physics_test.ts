import assert from "assert";
import { readFileSync } from "fs";
import { join } from "path";
import { ColyseusTestServer } from "@colyseus/testing";
import { Server } from "colyseus";

import { CyberRoom } from "../src/rooms/cyber";
import { setWorldAccessLookup } from "../src/identity/worldAccess";
import { loadEngine, physicsWorldsLive, ServerPhysics, PHYSICS_MAX_PUSH, PHYSICS_SLOW_FRAMES } from "../src/physics/serverPhysics";
import * as worldModule from "../src/physics/world";
import { buildScene, checkScene, createPhysicsWorld, unitQuat, BODY_FLOATS } from "../src/physics/world";

// The scene the physics kit's own tests and the browser check step.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PILE, PILE_HASH_AFTER_240 } = require("../../games/kits/physics/test/pile.mjs");

setWorldAccessLookup(async () => ({ exists: false }));

const PARTY = "oncyber-physics-party-dev-party-2-preview";
const key = (name: string) => `${name}-key-0123456789abcdef`;
const joinOpts = (userId: string) => ({
    userId,
    username: encodeURIComponent(`Player ${userId}`),
    avatar: "a",
    currentSpace: PARTY,
    position: { x: 0, y: 0, z: 0 },
    rotationY: 0,
    VRM: "",
    token: "",
    label: PARTY,
    matchKey: key(userId),
});
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
function collect(room: any, type: string): any[] {
    const out: any[] = [];
    room.onMessage(type, (m: any) => out.push(m));
    return out;
}

describe("physics on the server", () => {
    it("steps the same world.ts as the browsers: the two files are the same", () => {
        const here = readFileSync(join(__dirname, "../src/physics/world.ts"), "utf8");
        const kit = readFileSync(join(__dirname, "../../games/kits/physics/src/world.ts"), "utf8");
        assert.strictEqual(here, kit, "copy games/kits/physics/src/world.ts to multiplayer/src/physics/world.ts");
    });

    it("gets the pile's recorded hash after 240 steps, as the kit and the browser do", async () => {
        const tumble = await loadEngine();
        const world = createPhysicsWorld(tumble);
        buildScene(world, PILE);
        for (let i = 0; i < 240; i++) world.step();
        assert.strictEqual(world.hash(), PILE_HASH_AFTER_240);
        world.dispose();
    });

    it("a room steps by real time, sends states at 20 Hz and a copy given them matches", async () => {
        let now = 0;
        const sent: any[] = [];
        const client: any = { sessionId: "s1", send: (type: string, m: any) => sent.push([type, m]) };
        let beat: () => void = () => {};
        const room = { clients: [client], clock: { setInterval: (fn: () => void) => ((beat = fn), { clear() {} }) } };
        const physics = new ServerPhysics(room, { isHost: () => true, isPlayer: () => true }, () => now);
        await physics.receive(client, { op: "scene", scene: PILE });
        assert.strictEqual(sent[0][1].op, "scene");
        for (let i = 0; i < 240; i++) {
            now += 1000 / 60;
            beat();
        }
        assert.strictEqual(physics.world.tick, 240);
        const states = sent.filter(([, m]) => m.op === "state");
        assert.ok(states.length >= 70 && states.length <= 80, `${states.length} states`);
        const last = states.at(-1)[1];
        assert.strictEqual(last.tick, 240);
        assert.ok(!last.handles.includes(0), "the floor never moves and is never sent");
        assert.strictEqual(last.state.length, last.handles.length * BODY_FLOATS * 4);
        // A world stepped on its own agrees bit for bit.
        const tumble = await loadEngine();
        const alone = createPhysicsWorld(tumble);
        buildScene(alone, PILE);
        for (let i = 0; i < 240; i++) alone.step();
        const mine = alone.snapshot(last.handles).state;
        assert.ok(Buffer.from(mine.buffer).equals(last.state));
        assert.strictEqual(physics.world.hash(), PILE_HASH_AFTER_240);
        alone.dispose();
        physics.dispose();
    });

    it("caps a push at a change of speed, and moves only kinematic bodies", async () => {
        let now = 0;
        const client: any = { sessionId: "s1", send() {} };
        let beat: () => void = () => {};
        const room = { clients: [client], clock: { setInterval: (fn: () => void) => ((beat = fn), { clear() {} }) } };
        const physics = new ServerPhysics(room, { isHost: () => true, isPlayer: () => true }, () => now);
        await physics.receive(client, {
            op: "scene",
            scene: {
                gravity: [0, 0, 0],
                bodies: [
                    { id: "ball", shape: "sphere", radius: 0.5, mass: 2 },
                    { id: "paddle", shape: "box", size: [1, 1, 0.2], motion: "kinematic", position: [5, 0, 0] },
                    { id: "wall", shape: "box", size: [1, 1, 1], motion: "static", position: [-9, 0, 0] },
                ],
            },
        });
        await physics.receive(client, { op: "push", id: "ball", impulse: [0, 0, 1e6] });
        await physics.receive(client, { op: "move", id: "paddle", position: [5, 0.5, 0] });
        await physics.receive(client, { op: "move", id: "wall", position: [0, 0, 0] });
        now += 1000 / 60;
        beat();
        const v = physics.world.velocity(physics.world.find("ball"));
        // The default damping takes a little off within the step.
        assert.ok(Math.abs(v[2] - PHYSICS_MAX_PUSH) < 0.1, `speed ${v[2]}`);
        assert.ok(Math.abs(physics.world.position(physics.world.find("paddle"))[1] - 0.5) < 1e-4);
        assert.deepStrictEqual(physics.world.position(physics.world.find("wall")), [-9, 0, 0]);
        physics.dispose();
    });
});

/** A ServerPhysics over a fake room whose clock beats when told. */
function fakeRoom(options: { cpu?: () => number; isHost?: boolean } = {}) {
    const clock = { now: 0 };
    const sent: any[] = [];
    const client: any = { sessionId: "s1", send: (type: string, m: any) => sent.push(m) };
    let beat: () => void = () => {};
    const room = { clients: [client], clock: { setInterval: (fn: () => void) => ((beat = fn), { clear: () => (beat = () => {}) }) } };
    const seats = { isHost: () => options.isHost ?? true, isPlayer: () => true };
    const physics = new ServerPhysics(room, seats, () => clock.now, options.cpu);
    const frames = (n: number) => {
        for (let i = 0; i < n; i++) {
            clock.now += 1000 / 60;
            beat();
        }
    };
    return { physics, client, sent, clock, frames, room, seats };
}

const BALL = { bodies: [{ id: "ball", shape: "sphere", radius: 0.5 }] };

describe("party physics snapshots and scene changes", () => {
    it("shares the opening snapshot and preserves unsent collisions across a late join", async () => {
        const { physics, client, room, sent, frames } = fakeRoom();
        const other: any[] = [];
        room.clients.push({ sessionId: "s2", send: (_: string, m: any) => other.push(m) });
        try {
            await physics.receive(client, {
                op: "scene",
                scene: {
                    bodies: [
                        { id: "floor", shape: "box", motion: "static", size: [10, 1, 10], position: [0, -0.5, 0] },
                        { id: "ball", shape: "sphere", radius: 0.5, position: [0, 0.48, 0], velocity: [0, -1, 0] },
                    ],
                },
            });
            assert.strictEqual(sent[0].op, "scene");
            assert.strictEqual(other[0], sent[0], "one snapshot for the room");
            let hits = 0;
            physics.world.onContact(() => hits++);
            frames(1);
            assert.strictEqual(hits, 1, "contact before the first broadcast");
            const late: any[] = [];
            physics.join({ sessionId: "s3", send: (_: string, m: any) => late.push(m) } as any);
            assert.strictEqual(late[0].tick, 1);
            assert.deepStrictEqual(late[0].contacts, []);
            frames(5);
            for (const list of [sent, other]) {
                assert.deepStrictEqual(list[1].contacts[0].slice(0, 2).sort(), ["ball", "floor"]);
                assert.strictEqual(list[1].contacts.length, 1);
                assert.deepStrictEqual(list[2].contacts, []);
            }
        } finally {
            physics.dispose();
        }
    });

    it("keeps the current scene and version when its host loses authority during replacement", async () => {
        const { physics, client, seats, sent, frames } = fakeRoom();
        try {
            await physics.receive(client, { op: "scene", scene: BALL });
            const original = physics.world;
            const pending = physics.receive(client, { op: "scene", scene: PILE });
            frames(3);
            seats.isHost = () => false;
            await pending;
            assert.strictEqual(physics.world, original);
            assert.strictEqual(sent[1].op, "state");
            assert.strictEqual(sent[1].version, sent[0].version);
            assert.strictEqual(physics.version, sent[0].version);
        } finally {
            physics.dispose();
        }
    });

    it("ignores superseded scenes and cancels pending starts on departure, stop or disposal", async () => {
        for (const action of ["replace", "leave", "stop", "dispose"]) {
            const { physics, client, sent } = fakeRoom();
            try {
                const pending = physics.receive(client, { op: "scene", scene: PILE });
                if (action === "replace") await physics.receive(client, { op: "scene", scene: BALL });
                if (action === "leave") physics.leave(client);
                if (action === "stop") await physics.receive(client, { op: "stop" });
                if (action === "dispose") physics.dispose();
                await pending;
                assert.deepStrictEqual(
                    sent.map((m) => m.op),
                    action === "replace" ? ["scene"] : action === "stop" ? ["stop"] : [],
                    action
                );
                assert.deepStrictEqual(physics.scene, action === "replace" ? BALL : null);
            } finally {
                physics.dispose();
            }
        }
    });

    it("keeps stepping the old world and version when a replacement fails to build", async () => {
        const { physics, client, sent, frames } = fakeRoom();
        const live = physicsWorldsLive();
        const real = worldModule.buildScene;
        try {
            await physics.receive(client, { op: "scene", scene: BALL });
            frames(3);
            (worldModule as any).buildScene = () => {
                throw new Error("failed replacement");
            };
            await physics.receive(client, { op: "scene", scene: PILE });
            frames(3);
            assert.deepStrictEqual(
                sent.map((m) => m.op),
                ["scene", "state", "refused", "state"]
            );
            assert.strictEqual(sent[3].version, sent[0].version);
            assert.strictEqual(sent[3].tick, 6);
            assert.strictEqual(physicsWorldsLive(), live + 1);
        } finally {
            (worldModule as any).buildScene = real;
            physics.dispose();
        }
        assert.strictEqual(physicsWorldsLive(), live);
    });
});

function withMaxWorlds(value: string | undefined, run: () => Promise<void>) {
    return async () => {
        const before = process.env.ARENA_PHYSICS_MAX_WORLDS;
        if (value === undefined) delete process.env.ARENA_PHYSICS_MAX_WORLDS;
        else process.env.ARENA_PHYSICS_MAX_WORLDS = value;
        try {
            await run();
        } finally {
            if (before === undefined) delete process.env.ARENA_PHYSICS_MAX_WORLDS;
            else process.env.ARENA_PHYSICS_MAX_WORLDS = before;
        }
    };
}

describe("physics on the server: limits", () => {
    it(
        "steps at most ARENA_PHYSICS_MAX_WORLDS worlds in the process and refuses the next host",
        withMaxWorlds("1", async () => {
            const live = physicsWorldsLive();
            const one = fakeRoom();
            const two = fakeRoom();
            await one.physics.receive(one.client, { op: "scene", scene: BALL });
            assert.strictEqual(one.sent.at(-1).op, "scene");
            assert.strictEqual(physicsWorldsLive(), live + 1);
            await two.physics.receive(two.client, { op: "scene", scene: BALL });
            assert.strictEqual(two.sent.at(-1).op, "refused");
            assert.match(two.sent.at(-1).why, /as many physics worlds as it can \(1\)/);
            assert.strictEqual(two.physics.world, null);
            // The first room may still replace its own scene.
            one.clock.now += 5000;
            await one.physics.receive(one.client, { op: "scene", scene: BALL });
            assert.strictEqual(one.sent.at(-1).op, "scene");
            one.physics.dispose();
            assert.strictEqual(physicsWorldsLive(), live);
            await two.physics.receive(two.client, { op: "scene", scene: BALL });
            assert.strictEqual(two.sent.at(-1).op, "scene");
            two.physics.dispose();
            assert.strictEqual(physicsWorldsLive(), live);
        })
    );

    it(
        "ARENA_PHYSICS_MAX_WORLDS=0 turns server physics off",
        withMaxWorlds("0", async () => {
            const { physics, client, sent } = fakeRoom();
            await physics.receive(client, { op: "scene", scene: BALL });
            assert.strictEqual(sent.at(-1).op, "refused");
            assert.match(sent.at(-1).why, /off/);
            assert.strictEqual(physics.world, null);
        })
    );

    it("a host sets a scene or stops one about once every two seconds", async () => {
        const { physics, client, sent, clock } = fakeRoom();
        await physics.receive(client, { op: "scene", scene: BALL });
        await physics.receive(client, { op: "stop" });
        assert.deepStrictEqual(
            sent.map((m) => m.op),
            ["scene", "stop"]
        );
        await physics.receive(client, { op: "scene", scene: BALL });
        assert.strictEqual(sent.at(-1).op, "refused");
        assert.match(sent.at(-1).why, /every two seconds/);
        assert.strictEqual(physics.world, null);
        clock.now += 2000;
        await physics.receive(client, { op: "scene", scene: BALL });
        assert.strictEqual(sent.at(-1).op, "scene");
        physics.dispose();
    });

    it("someone who is not the host spends none of the host's budget", async () => {
        const host = fakeRoom();
        const other = fakeRoom({ isHost: false });
        for (let i = 0; i < 5; i++) await other.physics.receive(other.client, { op: "scene", scene: BALL });
        assert.ok(other.sent.every((m) => m.op === "refused" && /only the host/.test(m.why)));
        await host.physics.receive(host.client, { op: "scene", scene: BALL });
        assert.strictEqual(host.sent.at(-1).op, "scene");
        host.physics.dispose();
    });

    it("refuses a scene with too many bodies or triangles without serialising it", async () => {
        let serialised = false;
        const spy = { toJSON: () => ((serialised = true), {}) };
        const { physics, client, sent, clock } = fakeRoom();
        await physics.receive(client, { op: "scene", scene: { bodies: new Array(401).fill(spy) } });
        assert.match(sent.at(-1).why, /at most 400 bodies/);
        clock.now += 5000;
        await physics.receive(client, { op: "scene", scene: { bodies: [{ shape: "mesh", triangles: { length: 9 * 20001 }, spy }] } });
        assert.match(sent.at(-1).why, /mesh triangles/);
        assert.strictEqual(serialised, false);
    });

    it("stops a world whose steps keep running over the budget and tells the room", async () => {
        let cpu = 0;
        const { physics, client, sent, frames } = fakeRoom({ cpu: () => (cpu += 10) });
        const live = physicsWorldsLive();
        await physics.receive(client, { op: "scene", scene: BALL });
        assert.strictEqual(physicsWorldsLive(), live + 1);
        frames(PHYSICS_SLOW_FRAMES - 1);
        assert.ok(physics.world, "a few slow frames are forgiven");
        frames(1);
        assert.strictEqual(physics.world, null);
        const stop = sent.at(-1);
        assert.strictEqual(stop.op, "stop");
        assert.match(stop.why, /too slow/);
        assert.strictEqual(physicsWorldsLive(), live);
    });

    it("a fast frame resets the count of slow ones", async () => {
        let cpu = 0;
        let slow = true;
        const { physics, client, frames } = fakeRoom({ cpu: () => (cpu += slow ? 10 : 0.5) });
        await physics.receive(client, { op: "scene", scene: BALL });
        for (let round = 0; round < 3; round++) {
            slow = true;
            frames(PHYSICS_SLOW_FRAMES - 1);
            slow = false;
            frames(1);
        }
        assert.ok(physics.world);
        physics.dispose();
    });

    it("a step that throws stops and frees the world instead of the room's clock", async () => {
        const { physics, client, sent, frames } = fakeRoom();
        const live = physicsWorldsLive();
        await physics.receive(client, { op: "scene", scene: BALL });
        physics.world.advance = () => {
            throw new Error("boom");
        };
        assert.doesNotThrow(() => frames(1));
        assert.strictEqual(physics.world, null);
        assert.strictEqual(sent.at(-1).op, "stop");
        assert.match(sent.at(-1).why, /failed/);
        assert.strictEqual(physicsWorldsLive(), live);
    });

    it("a scene that fails to build is freed and the host told", async () => {
        const { physics, client, sent } = fakeRoom();
        const live = physicsWorldsLive();
        const real = worldModule.buildScene;
        (worldModule as any).buildScene = () => {
            throw new Error("boom");
        };
        try {
            await physics.receive(client, { op: "scene", scene: BALL });
        } finally {
            (worldModule as any).buildScene = real;
        }
        assert.strictEqual(sent.at(-1).op, "refused");
        assert.strictEqual(physics.world, null);
        assert.strictEqual(physicsWorldsLive(), live);
    });
});

describe("physics on the server: rotations", () => {
    it("a scene's rotation must be about a unit quaternion; one off by rounding is made one", async () => {
        const body = (rotation: number[]) => ({ bodies: [{ shape: "box", size: [1, 1, 1], rotation }] });
        for (const bad of [
            [0, 0, 0, 0],
            [0, 0, 0, 0.1],
            [0, 0, 0, 5],
            [0, 0, 0, NaN],
        ])
            assert.match(checkScene(body(bad)).join(), /rotation/, String(bad));
        assert.deepStrictEqual(checkScene(body([0, 0, 0, 1.5])), []);
        assert.deepStrictEqual(unitQuat([0, 0, 0, 1.5]), [0, 0, 0, 1]);
        assert.strictEqual(unitQuat([0, 0, 0, 3]), null);
        const tumble = await loadEngine();
        const world = createPhysicsWorld(tumble);
        buildScene(world, body([0, 0, 0.6, 0.8 * 1.5]) as any);
        const q = world.rotation(0);
        assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-5, `|q| ${Math.hypot(...q)}`);
        world.dispose();
    });

    it("a move with a rotation that is not a unit quaternion is ignored; a near one is normalised", async () => {
        const { physics, client, frames } = fakeRoom();
        await physics.receive(client, {
            op: "scene",
            scene: { gravity: [0, 0, 0], bodies: [{ id: "paddle", shape: "box", size: [1, 1, 0.2], motion: "kinematic" }] },
        });
        const paddle = physics.world.find("paddle");
        await physics.receive(client, { op: "move", id: "paddle", position: [0, 0.1, 0], rotation: [0, 0, 0, 50] });
        frames(1);
        assert.deepStrictEqual(physics.world.position(paddle), [0, 0, 0], "the bad move did nothing");
        await physics.receive(client, { op: "move", id: "paddle", position: [0, 0.1, 0], rotation: [0, 0, 0, 1.5] });
        frames(1);
        const at = physics.world.position(paddle);
        const q = physics.world.rotation(paddle);
        assert.ok([...at, ...q].every(Number.isFinite));
        assert.ok(Math.abs(at[1] - 0.1) < 1e-4);
        assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-5);
        physics.dispose();
    });
});

describe("physics in a party room", () => {
    let colyseus: ColyseusTestServer;

    before(async () => {
        const gameServer = new Server();
        gameServer.define("cyber", CyberRoom);
        await gameServer.listen(2574, "127.0.0.1");
        colyseus = new ColyseusTestServer(gameServer);
    });
    after(async () => colyseus.shutdown());
    beforeEach(async () => await colyseus.cleanup());

    async function party(...names: string[]) {
        const room = await colyseus.createRoom("cyber", { label: PARTY });
        const clients = [];
        const states = [];
        for (const name of names) {
            const client = await colyseus.connectTo(room, joinOpts(name));
            clients.push(client);
            states.push(collect(client, "game-physics-state"));
            for (const type of ["game-roster", "game-match", "rtc-join", "rtc-leave"]) collect(client, type);
            await tick();
        }
        return { room, clients, states };
    }

    it("the host's scene reaches everyone, steps, and a late arrival gets it as it is", async () => {
        const { room, clients, states } = await party("a", "b");
        const [a, b] = clients;
        b.send("game-physics", { op: "scene", scene: PILE });
        await tick(150);
        assert.strictEqual(states[1].at(-1).op, "refused", "only the host sets the scene");
        a.send("game-physics", { op: "scene", scene: PILE });
        await tick(400);
        for (const list of states) {
            assert.ok(list.some((m) => m.op === "scene"));
            const last = list.filter((m) => m.op === "state").at(-1);
            assert.ok(last && last.tick > 5, "states arrive as it steps");
        }
        b.send("game-physics", { op: "push", id: "ball", impulse: [0, 50, 0] });
        await tick(100);
        const late = await colyseus.connectTo(room, joinOpts("c"));
        const lateStates = collect(late, "game-physics-state");
        await tick(150);
        assert.strictEqual(lateStates[0].op, "scene");
        assert.ok(lateStates[0].tick > 10);
        assert.deepStrictEqual(lateStates[0].scene.bodies.length, PILE.bodies.length);
    });

    it("refuses a scene past the limits and says why", async () => {
        const { clients, states } = await party("a");
        clients[0].send("game-physics", { op: "scene", scene: { bodies: [{ shape: "teapot" }] } });
        await tick(150);
        assert.strictEqual(states[0].at(-1).op, "refused");
        assert.match(states[0].at(-1).why, /shape is/);
    });

    it("the host stops it and everyone hears", async () => {
        const { clients, states } = await party("a", "b");
        clients[0].send("game-physics", { op: "scene", scene: PILE });
        await tick(200);
        clients[0].send("game-physics", { op: "stop" });
        await tick(150);
        assert.strictEqual(states[1].at(-1).op, "stop");
    });
});
