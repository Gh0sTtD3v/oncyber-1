import assert from "assert";
import { ColyseusTestServer } from "@colyseus/testing";
import { Server } from "colyseus";

import { CyberRoom } from "../src/rooms/cyber";
import { setWorldAccessLookup } from "../src/identity/worldAccess";
import { PEER_AREA, PEER_HEAR, PEER_SEND } from "../src/voice/plan";

process.env.MAX_PLAYERS = process.env.MAX_PLAYERS || "200";
setWorldAccessLookup(async () => ({ exists: false }));

const GAME = "oncyber-voice-test-game-social-v1";

function joinOpts(userId: string, x: number, label = GAME) {
    return {
        userId,
        username: encodeURIComponent(`Player ${userId}`),
        avatar: "a",
        currentSpace: label,
        position: { x, y: 0, z: 0 },
        rotationY: 0,
        VRM: "",
        token: "",
        label,
    };
}

function collect(room: any, type: string): any[] {
    const out: any[] = [];
    room.onMessage(type, (m: any) => out.push(m));
    return out;
}

const tick = (ms = 350) => new Promise((r) => setTimeout(r, ms));

describe("voice plan in an arena room", () => {
    let colyseus: ColyseusTestServer;

    before(async () => {
        const gameServer = new Server();
        gameServer.define("cyber", CyberRoom);
        await gameServer.listen(2577, "127.0.0.1");
        colyseus = new ColyseusTestServer(gameServer);
    });

    after(async () => colyseus.shutdown());

    beforeEach(async () => await colyseus.cleanup());

    async function visitors(label: string, ...people: Array<[string, number, boolean?]>) {
        const room = await colyseus.createRoom("cyber", { label });
        const clients = [];
        const plans = [];
        const signals = [];
        for (const [name, x, legacy] of people) {
            const client = await colyseus.connectTo(room, joinOpts(name, x, label));
            clients.push(client);
            plans.push(collect(client, "voice-plan"));
            signals.push(collect(client, "rtc-signal"));
            for (const type of ["rtc-join", "rtc-leave"]) collect(client, type);
            client.send("rtc-ready", legacy ? undefined : { plan: 1, mic: true });
            await tick(30);
        }
        return { room, clients, plans, signals };
    }

    it("tells each browser on the plan who it hears and who hears it", async () => {
        const { clients, plans } = await visitors(GAME, ["a", 0], ["b", 10]);
        await tick();
        const [a, b] = clients;
        const plan = plans[0].at(-1);
        assert.strictEqual(plan.r, 100);
        assert.strictEqual(plan.u, 1);
        assert.deepStrictEqual(plan.p, [[b.sessionId, PEER_HEAR | PEER_SEND]]);
        assert.deepStrictEqual(plans[1].at(-1).p, [[a.sessionId, PEER_HEAR | PEER_SEND]]);
    });

    it("sends a plan only when it changes", async () => {
        const { plans } = await visitors(GAME, ["a", 0], ["b", 10]);
        await tick();
        const count = plans[0].length;
        await tick(600);
        assert.strictEqual(plans[0].length, count);
    });

    it("a muted visitor is connected but not heard", async () => {
        const { clients, plans } = await visitors(GAME, ["a", 0], ["b", 10]);
        clients[1].send("voice-flags", { mic: false });
        await tick();
        assert.deepStrictEqual(plans[0].at(-1).p, [[clients[1].sessionId, PEER_SEND]]);
    });

    it("signals pass only between linked pairs, and freely for older browsers", async () => {
        // c is 400 m away, outside everyone's reach; d is an older browser
        const { clients, signals } = await visitors(GAME, ["a", 0], ["b", 10], ["c", 400], ["d", 5, true]);
        await tick();
        const [a, b, c, d] = clients;
        const offer = { kind: "candidate", candidate: {} };
        a.send("rtc-signal", { to: b.sessionId, payload: offer });
        a.send("rtc-signal", { to: c.sessionId, payload: offer });
        a.send("rtc-signal", { to: d.sessionId, payload: offer });
        d.send("rtc-signal", { to: c.sessionId, payload: offer });
        await tick(120);
        assert.strictEqual(signals[1].length, 1);
        assert.strictEqual(signals[3].length, 1);
        // only d's, never a's
        assert.deepStrictEqual(
            signals[2].map((m: any) => m.from),
            [d.sessionId]
        );
    });

    it("a logical group joins people wherever they stand", async () => {
        const { clients, plans } = await visitors(GAME, ["a", 0], ["b", 400]);
        clients[0].send("voice-area", { id: "table:boat-1" });
        clients[1].send("voice-area", { id: "table:boat-1" });
        await tick();
        const plan = plans[0].at(-1);
        assert.deepStrictEqual(plan.a, ["table:boat-1", "group", 2]);
        assert.deepStrictEqual(plan.p, [[clients[1].sessionId, PEER_HEAR | PEER_SEND | PEER_AREA]]);
        clients[1].send("voice-area", null);
        await tick();
        assert.deepStrictEqual(plans[0].at(-1).p, []);
    });

    it("refuses private shapes and stage speakers from visitors", async () => {
        const { clients, plans } = await visitors(GAME, ["a", 0], ["b", 1]);
        clients[0].send("voice-areas", [{ id: "cell", mode: "private", shape: { kind: "circle", x: 0, z: 0, r: 0.5 } }]);
        clients[0].send("voice-stage", { id: "talk", speakers: [clients[0].sessionId] });
        await tick();
        assert.strictEqual(plans[1].at(-1).a, null);
        assert.deepStrictEqual(plans[1].at(-1).p, [[clients[0].sessionId, PEER_HEAR | PEER_SEND]]);
    });

    it("galleries count 1.9 units a metre", async () => {
        const { plans } = await visitors("some-gallery", ["a", 0], ["b", 10]);
        await tick();
        assert.strictEqual(plans[0].at(-1).u, 1.9);
    });
});
