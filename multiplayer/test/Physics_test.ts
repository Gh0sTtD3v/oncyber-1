import assert from "assert";
import { readFileSync } from "fs";
import { join } from "path";
import { ColyseusTestServer } from "@colyseus/testing";
import { Server } from "colyseus";

import { CyberRoom } from "../src/rooms/cyber";
import { setWorldAccessLookup } from "../src/identity/worldAccess";
import { loadEngine, ServerPhysics, PHYSICS_MAX_PUSH } from "../src/physics/serverPhysics";
import { buildScene, createPhysicsWorld, BODY_FLOATS } from "../src/physics/world";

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
