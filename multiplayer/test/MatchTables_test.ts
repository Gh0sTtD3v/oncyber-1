import assert from "assert";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { ColyseusTestServer } from "@colyseus/testing";
import { Server } from "colyseus";

import { CyberRoom } from "../src/rooms/cyber";
import { setWorldAccessLookup } from "../src/identity/worldAccess";
import { MATCH_MAX_BYTES, MATCH_RATE, MATCH_BURST } from "../src/rooms/cyber/match/limits";
import { seatId } from "../src/rooms/cyber/match/roster";

process.env.MAX_PLAYERS = process.env.MAX_PLAYERS || "200";
setWorldAccessLookup(async () => ({ exists: false }));

// A public game room: matchmaking is not a party's alone.
const PARK = "oncyber-luna-luna-1987-social-v1";
const key = (name: string) => `${name}-key-0123456789abcdef`;
const id = (name: string) => seatId(key(name));

function joinOpts(userId: string, label = PARK, matchKey = key(userId)) {
    return {
        userId,
        username: encodeURIComponent(`Player ${userId}`),
        avatar: "a",
        currentSpace: label,
        position: { x: 0, y: 0, z: 0 },
        rotationY: 0,
        VRM: "",
        token: "",
        label,
        matchKey,
    };
}

function collect(room: any, type: string): any[] {
    const out: any[] = [];
    room.onMessage(type, (m: any) => out.push(m));
    return out;
}

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

describe("matchmaking tables in a game's room", () => {
    let colyseus: ColyseusTestServer;

    before(async () => {
        const gameServer = new Server();
        gameServer.define("cyber", CyberRoom);
        await gameServer.listen(2575, "127.0.0.1");
        colyseus = new ColyseusTestServer(gameServer);
    });

    after(async () => colyseus.shutdown());

    beforeEach(async () => await colyseus.cleanup());

    async function visitors(label: string, ...names: string[]) {
        const room = await colyseus.createRoom("cyber", { label });
        const clients = [];
        const tables = [];
        const packets = [];
        const limits = [];
        for (const name of names) {
            const client = await colyseus.connectTo(room, joinOpts(name, label));
            clients.push(client);
            tables.push(collect(client, "game-table"));
            packets.push(collect(client, "game-table-data"));
            limits.push(collect(client, "game-table-limit"));
            for (const type of ["rtc-join", "rtc-leave", "game-roster", "game-match"]) collect(client, type);
            await tick();
        }
        return { room, clients, tables, packets, limits };
    }

    it("runs the same rules file as the games runtime, byte for byte", () => {
        const runtime = join(__dirname, "../../games/runtime/src/tables.ts");
        // The server's image is built without the rest of the repository.
        if (!existsSync(runtime)) return;
        const here = readFileSync(join(__dirname, "../src/rooms/cyber/match/tables.ts"), "utf8");
        assert.strictEqual(here, readFileSync(runtime, "utf8"), "copy games/runtime/src/tables.ts over the server's");
    });

    it("gathers visitors of a public game room at a table and starts the match", async () => {
        const { clients, tables } = await visitors(PARK, "a", "b", "c");
        const [a, b, c] = clients;
        // c is looking at the boats without joining.
        c.send("game-table", { op: "sync", activity: "boats" });
        await tick();
        assert.deepStrictEqual(tables[2].at(-1), { activity: "boats", phase: "idle", waiting: null, playing: 0, busy: false });
        a.send("game-table", { op: "join", activity: "boats", max: 5, countdown: 15 });
        await tick();
        const first = tables[0].at(-1);
        assert.strictEqual(first.phase, "gathering");
        assert.strictEqual(first.self, id("a"));
        assert.strictEqual(first.host, id("a"));
        assert.strictEqual(first.max, 5);
        assert.ok(first.startsIn > 14_000 && first.startsIn <= 15_000, String(first.startsIn));
        assert.deepStrictEqual(
            first.members.map((m: any) => [m.id, m.session, m.name, m.state]),
            [[id("a"), a.sessionId, "Player a", "here"]]
        );
        // The bystander is told who is waiting; b, who never asked, is not.
        assert.strictEqual(tables[2].at(-1).waiting.count, 1);
        assert.deepStrictEqual(tables[2].at(-1).waiting.names, ["Player a"]);
        assert.strictEqual(tables[1].length, 0);
        b.send("game-table", { op: "join", activity: "boats", max: 5 });
        await tick();
        assert.strictEqual(tables[0].at(-1).members.length, 2);
        assert.strictEqual(tables[1].at(-1).self, id("b"));
        assert.strictEqual(tables[2].at(-1).waiting.count, 2);
        // Only the host starts early.
        b.send("game-table", { op: "start" });
        await tick();
        assert.strictEqual(tables[1].at(-1).phase, "gathering");
        a.send("game-table", { op: "start" });
        await tick();
        for (const seen of [tables[0], tables[1]]) assert.strictEqual(seen.at(-1).phase, "playing");
        assert.strictEqual(tables[0].at(-1).seed, tables[1].at(-1).seed);
        assert.strictEqual(tables[2].at(-1).busy, true);
        assert.strictEqual(tables[2].at(-1).playing, 2);
        c.send("game-table", { op: "join", activity: "boats" });
        await tick();
        assert.strictEqual(tables[2].at(-1).why, "busy");
    });

    it("relays a table's packets to its players only, inside the channel's limits", async () => {
        const { clients, packets, limits } = await visitors(PARK, "a", "b", "c");
        const [a, b, c] = clients;
        // Not at a table: nothing is relayed.
        a.send("game-table-data", { data: [1, 0, { d: 1 }] });
        await tick();
        assert.strictEqual(packets[1].length, 0);
        a.send("game-table", { op: "join", activity: "boats" });
        b.send("game-table", { op: "join", activity: "boats" });
        c.send("game-table", { op: "sync", activity: "boats" });
        await tick();
        a.send("game-table", { op: "start" });
        await tick();
        a.send("game-table-data", { data: [1, 0, { d: 12.5 }] });
        b.send("game-table-data", { data: [1, 1, "bump"], to: id("a") });
        b.send("game-table-data", { data: [2, 1, "lost"], to: "nobody" });
        await tick();
        assert.deepStrictEqual(packets[1], [[id("a"), [1, 0, { d: 12.5 }]]]);
        assert.deepStrictEqual(packets[0], [[id("b"), [1, 1, "bump"]]]);
        assert.strictEqual(packets[2].length, 0);
        // Too large, and then a flood: dropped, and the sender is told.
        a.send("game-table-data", { data: [2, 0, "x".repeat(MATCH_MAX_BYTES)] });
        for (let i = 0; i < MATCH_RATE + MATCH_BURST + 40; i++) a.send("game-table-data", { data: [3 + i, 0, i] });
        await tick(150);
        assert.ok(packets[1].length <= 1 + MATCH_BURST + 8, `relayed ${packets[1].length}`);
        assert.ok(limits[0].length >= 1 && limits[0][0].dropped >= 1);
        assert.strictEqual(limits[1].length, 0);
    });

    it("ends with the host's result, and frees the activity", async () => {
        const { clients, tables } = await visitors(PARK, "a", "b");
        const [a, b] = clients;
        a.send("game-table", { op: "join" });
        b.send("game-table", { op: "join" });
        await tick();
        a.send("game-table", { op: "start" });
        await tick();
        b.send("game-table", { op: "end", result: { order: ["b"] } });
        await tick();
        assert.strictEqual(tables[1].at(-1).phase, "playing");
        a.send("game-table", { op: "end", result: { order: [id("b"), id("a")] } });
        await tick();
        for (const seen of [tables[0], tables[1]]) {
            const ended = seen.find((m) => m.phase === "ended");
            assert.strictEqual(ended.why, "finished");
            assert.deepStrictEqual(ended.result, { order: [id("b"), id("a")] });
            assert.deepStrictEqual(seen.at(-1), { activity: "", phase: "idle", waiting: null, playing: 0, busy: false });
        }
        b.send("game-table", { op: "join" });
        await tick();
        assert.strictEqual(tables[1].at(-1).phase, "gathering");
    });

    it("holds a dropped player's seat during a match and hands it back", async () => {
        const { room, clients, tables } = await visitors(PARK, "a", "b");
        const [a, b] = clients;
        a.send("game-table", { op: "join", activity: "boats" });
        b.send("game-table", { op: "join", activity: "boats" });
        await tick();
        a.send("game-table", { op: "start" });
        await tick();
        // The host's connection drops: b hosts, a's seat waits.
        (a as any).connection.close(4005);
        await tick(120);
        const dropped = tables[1].at(-1);
        assert.strictEqual(dropped.host, id("b"));
        assert.deepStrictEqual(
            dropped.members.map((m: any) => [m.id, m.state]),
            [
                [id("a"), "away"],
                [id("b"), "here"],
            ]
        );
        const again = await colyseus.connectTo(room, joinOpts("a"));
        const seen = collect(again, "game-table");
        for (const type of ["rtc-join", "rtc-leave"]) collect(again, type);
        await tick();
        assert.strictEqual(seen.at(-1).phase, "playing");
        assert.strictEqual(seen.at(-1).self, id("a"));
        assert.strictEqual(tables[1].at(-1).members[0].state, "here");
        assert.strictEqual(tables[1].at(-1).members[0].session, again.sessionId);
        // Leaving on purpose gives the seat up at once.
        await again.leave(true);
        await tick(120);
        assert.strictEqual(tables[1].at(-1).members.length, 1);
    });

    it("counts down and starts by itself; a table of one ends alone", async function () {
        this.timeout(12_000);
        const { clients, tables } = await visitors(PARK, "a", "b", "c");
        const [a, b, c] = clients;
        a.send("game-table", { op: "join", activity: "boats", countdown: 3 });
        b.send("game-table", { op: "join", activity: "boats", countdown: 3 });
        c.send("game-table", { op: "join", activity: "cans", countdown: 3 });
        await tick(3600);
        assert.strictEqual(tables[0].at(-1).phase, "playing");
        assert.strictEqual(tables[1].at(-1).phase, "playing");
        const alone = tables[2].find((m) => m.phase === "ended");
        assert.strictEqual(alone.why, "alone");
        assert.strictEqual(alone.activity, "cans");
    });

    it("holds an open seat until a challenger sits, then starts", async function () {
        this.timeout(12_000);
        const { clients, tables } = await visitors(PARK, "a", "b");
        const [a, b] = clients;
        b.send("game-table", { op: "sync", activity: "chess" });
        a.send("game-table", { op: "join", activity: "chess", min: 2, max: 2, open: true });
        // Longer than the shortest countdown: still waiting, nothing ended.
        await tick(3400);
        assert.strictEqual(tables[0].at(-1).phase, "gathering");
        assert.strictEqual(tables[0].at(-1).open, true);
        assert.ok(!tables[0].some((m) => m.phase === "ended"));
        assert.deepStrictEqual(tables[1].at(-1).waiting, { count: 1, max: 2, startsIn: 0, open: true, names: ["Player a"] });
        b.send("game-table", { op: "join", activity: "chess", min: 2, max: 2, open: true });
        await tick(3500);
        for (const seen of [tables[0], tables[1]]) assert.strictEqual(seen.at(-1).phase, "playing");
    });

    it("keeps a flood of requests from one visitor from reaching the rules", async () => {
        const { clients, tables } = await visitors(PARK, "a");
        for (let i = 0; i < 60; i++) clients[0].send("game-table", { op: "sync", activity: "boats" });
        await tick(120);
        assert.ok(tables[0].length >= 5 && tables[0].length <= 12, `answered ${tables[0].length}`);
    });

    it("keeps tables in a party's room too, and none in a gallery", async () => {
        const party = "oncyber-ace-party-dev-party-2-preview";
        const { room, clients, tables } = await visitors(party, "a");
        assert.ok((room as any).matchTables);
        clients[0].send("game-table", { op: "join", min: 1, countdown: 3 });
        await tick();
        assert.strictEqual(tables[0].at(-1).phase, "gathering");
        const gallery = await visitors("space1", "a");
        assert.strictEqual((gallery.room as any).matchTables, null);
        gallery.clients[0].send("game-table", { op: "join" });
        await tick();
        assert.strictEqual(gallery.tables[0].length, 0);
    });
});
