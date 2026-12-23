import assert from "assert";
import { Client, ClientState, Protocol, SchemaSerializer } from "colyseus";
import { Reflection } from "@colyseus/schema";
import { LunaMovement } from "../src/rooms/cyber/lunaMovement";
import { isLunaPark, roomPatchHz } from "../src/rooms/cyber/match/limits";
import { MatchTables } from "../src/rooms/cyber/match/tables";
import { Player } from "../src/rooms/cyber/schema/CyberPlayerState";
import { CyberState } from "../src/rooms/cyber/schema/CyberState";

const label = "oncyber-luna-luna-1987-social-v1";
const id = (i: number) => "guest" + i;

// Decode unmodified state messages with the reflection handshake used by
// clients that know nothing about distance filtering or queue pressure.
function room(size = 40) {
    const state = new CyberState();
    const tables = new MatchTables();
    let now = 0;
    const wire = new LunaMovement(
        (key) => tables.tableOf(key),
        () => now
    );
    wire.reset(state);
    const player = (i: number) => state.players.get(id(i))!;
    const move = (i: number, x: number, a = 1, y = 0, z = 0) => {
        const p = player(i);
        p._onMoveMessage([x, y, z, 0.5, a, true], true);
        p.moveMs = now & 65535;
    };
    const add = (i: number) => {
        const p = new Player({ sessionId: id(i) } as Client);
        p.assign({ sessionId: id(i), username: "Visitor" + i });
        state.extendedPlayers.set(id(i), p);
        move(i, i);
        tables.enter(id(i), id(i), { name: id(i), pfp: "", avatarUrl: "" });
    };
    for (let i = 0; i < size; i++) add(i);
    const stock = new SchemaSerializer<CyberState>();
    stock.reset(state);
    assert.deepStrictEqual(wire.handshake(), stock.handshake());
    const clients: Client[] = [];
    const watch = (i: number) => {
        const view = Reflection.decode(wire.handshake()) as CyberState;
        const socket = { bufferedAmount: 0 };
        const messages: number[][] = [];
        const client = {
            sessionId: id(i),
            state: ClientState.JOINED,
            ref: socket,
            raw(packet: number[]) {
                assert.strictEqual(packet[0], Protocol.ROOM_STATE_PATCH);
                messages.push(packet);
                view.decode(packet, { offset: 1 });
            },
        } as unknown as Client;
        view.decode(wire.getFullState(client));
        clients.push(client);
        return { socket, messages, client, view, row: (j: number) => view.players.get(id(j))! };
    };
    const tick = (ms: number) => {
        now += ms;
        return wire.applyPatches(clients);
    };
    const first = watch(0);
    tick(0);
    const same = (watcher: typeof first) => assert.deepStrictEqual(JSON.parse(JSON.stringify(watcher.view)), JSON.parse(JSON.stringify(state)));
    return { state, clients, tables, add, move, tick, player, watch, first, same, wire };
}

describe("Luna public movement", () => {
    it("selects only public Luna rooms, including deployment-specific aliases", () => {
        for (const name of [label, "oncyber-luna-luna-1987--dev-80db03e81496da92-social-v1", "oncyber-luna-luna-1987--dev-commerce-0123456789abcdef-social-v1"]) {
            assert(isLunaPark(name));
            assert.strictEqual(roomPatchHz(name, 1), 5);
            for (let i = 2; i <= 100; i++) assert.strictEqual(roomPatchHz(name, i), 30);
            assert.deepStrictEqual(
                [101, 120, 150, 200, 500].map((n) => roomPatchHz(name, n)),
                [29, 25, 20, 15, 6]
            );
        }
        for (const name of ["oncyber-luna-luna-1987-party-1234567890abcdef", "oncyber-other-social-v1", "oncyber-luna-luna-1987--dev-wrong-social-v1", undefined, 7]) assert(!isLunaPark(name));
        assert.strictEqual(roomPatchHz("oncyber-other-social-v1", 100), 6);
        assert.strictEqual(roomPatchHz("gallery", 100), 5);
    });

    it("coalesces only distant movement, then delivers the final pose even on an idle tick", () => {
        const { first, watch, move, tick, same } = room(100);
        const other = watch(99);
        move(97, 97.5, 1, 1, 5);
        move(1, 1.5);
        tick(34);
        move(97, 98, 1, 2, 6);
        move(1, 2);
        tick(34);
        assert.strictEqual(first.row(1).positionX, 2);
        assert.strictEqual(other.row(97).positionX, 98);
        assert.strictEqual(first.row(97).positionX, 97.5);
        assert.strictEqual(other.row(1).positionX, 1.5);
        move(97, 99, 1, 2, 6);
        tick(34);
        tick(150);
        same(first);
        same(other);
        assert.strictEqual(tick(40), false);
    });

    it("keeps a distant table partner current, even across a changed table", () => {
        const { tables, first, move, tick } = room();
        for (const i of [0, 39]) tables.join(id(i), { activity: "river", min: 2, max: 4 }, 0);
        assert.strictEqual(tables.tableOf(id(0))?.members.length, 2);
        move(39, 41);
        tick(35);
        move(39, 42);
        tick(35);
        assert.strictEqual(first.row(39).positionX, 42);
        tables.leave(id(39), 80);
        move(39, 43);
        tick(35);
        assert.strictEqual(first.row(39).positionX, 42);
        tick(200);
        assert.strictEqual(first.row(39).positionX, 43);
    });

    it("promotes a far walker when it comes close", () => {
        const { first, move, tick } = room();
        move(39, 41);
        tick(34);
        move(39, 42);
        tick(34);
        move(39, -1);
        tick(105);
        assert.strictEqual(first.row(39).positionX, -1);
    });

    it("never applies stale strides over stops, jumps, seats, profiles or a rejoin", () => {
        const { state, first, move, tick, add, same, player } = room();
        move(39, 45);
        tick(35);
        move(39, 48, 1, 1, 7);
        tick(35);
        move(39, 48, 0, 1, 7);
        tick(35);
        same(first);
        for (const a of [3, 23, 24, 0, 1]) {
            move(39, 49, a);
            tick(1);
            same(first);
        }
        move(39, 50);
        tick(30);
        player(39).username = "changed";
        state.serverTime = 999;
        tick(10);
        assert.strictEqual(first.row(39).username, "changed");
        assert.strictEqual(first.view.serverTime, 999);
        state.extendedPlayers.delete(id(39));
        tick(10);
        assert(!first.row(39));
        add(39);
        tick(10);
        tick(500);
        same(first);
    });

    it("a slow socket cannot slow other viewers, and drains without replaying a backlog", () => {
        const { first, watch, move, tick, same, player } = room(6);
        const healthy = watch(1);
        first.socket.bufferedAmount = 300000;
        for (let i = 0; i < 15; i++) {
            move(2, i + 10);
            tick(34);
            assert.strictEqual(healthy.row(2).positionX, i + 10);
        }
        assert.strictEqual(first.row(2).positionX, 2);
        player(3).isAdmin = true;
        tick(20);
        assert(first.row(3).isAdmin);
        const before = first.messages.length;
        first.socket.bufferedAmount = 0;
        tick(35);
        assert.strictEqual(first.messages.length, before + 1);
        same(first);
        move(2, 25);
        tick(34);
        assert.strictEqual(first.row(2).positionX, 24);
        tick(70);
        same(first);
        tick(1000);
        for (const x of [27, 28, 29]) {
            move(2, x);
            tick(34);
            same(first);
        }
    });

    it("flushes skipped fields with an action or simultaneous profile change before falling back to stock", () => {
        const { state, first, move, tick, player, same } = room(36);
        move(35, 36);
        tick(34);
        move(35, 37, 1, 4, 3);
        player(35).floor = false;
        tick(34);
        assert.strictEqual(first.row(35).positionY, 0);
        move(35, 38, 1, 4, 3);
        player(35).floor = false;
        player(35).username = "New name";
        tick(34);
        same(first);
        move(35, 39);
        tick(34);
        assert.strictEqual(first.row(35).positionX, 38);
        for (const i of [32, 33, 34]) state.extendedPlayers.delete(id(i));
        tick(34);
        same(first);
        move(35, 40);
        tick(34);
        same(first);
    });

    it("paces only the pressured recipient until its queue has stayed low for a second", () => {
        const { first, watch, tick, move, same } = room();
        const healthy = watch(3);
        first.socket.bufferedAmount = 64 * 1024;
        for (let i = 1; i <= 5; i++) {
            move(1, 1 + i);
            move(39, 39 + i);
            tick(50);
            assert.strictEqual(healthy.row(1).positionX, 1 + i);
            assert.strictEqual(first.row(1).positionX, i % 2 === 1 ? 1 + i : i);
            assert.strictEqual(first.row(39).positionX, 40);
        }
        first.socket.bufferedAmount = 8192;
        tick(300);
        same(first);
        tick(900);
        first.socket.bufferedAmount++;
        tick(100);
        first.socket.bufferedAmount = 0;
        move(1, 7);
        tick(50);
        move(1, 8);
        tick(50);
        assert.strictEqual(first.row(1).positionX, 7);
        tick(950);
        move(1, 9);
        tick(34);
        same(first);
    });

    it("converges after mixed movement, congestion, actions, late joins and departures in a crowd", () => {
        const { state, first, watch, tick, move, player, same, add } = room(128);
        const mid = watch(63);
        const far = watch(127);
        for (let t = 1; t <= 48; t++) {
            mid.socket.bufferedAmount = t < 18 ? 270000 : t < 32 ? 85000 : 0;
            for (let i = t % 2; i < 128; i += 2) {
                if (!player(i)) continue;
                const code = (i * 3 + t) % 13;
                move(i, (i + t) % 128, code === 0 ? 23 : code === 1 ? 0 : (i % 2) + 1, t % 4, i % 7);
                if (i === 65) player(i).username = "User" + t;
            }
            if (t === 10) state.extendedPlayers.delete(id(40));
            if (t === 15) add(40);
            tick(44);
        }
        const late = watch(40);
        tick(1100);
        for (const view of [first, mid, far, late]) same(view);
        assert.strictEqual(tick(44), false);
    });

    it("a new full snapshot replaces the old delivery queue for a reused connection", () => {
        const { first, clients, wire, move, tick, same } = room();
        move(39, 40);
        tick(34);
        move(39, 41);
        tick(34);
        assert.strictEqual(first.row(39).positionX, 40);
        clients.pop();
        move(39, 42);
        tick(34);
        clients.push(first.client);
        first.view.decode(wire.getFullState(first.client));
        same(first);
        tick(250);
        same(first);
        assert.strictEqual(tick(250), false);
    });

    it("a fresh client gets current state during coalescing and a 16-bit timestamp wrap", () => {
        const { first, watch, move, tick, same } = room(140);
        tick(65530);
        move(139, 150);
        tick(5);
        move(139, 159);
        tick(34);
        const late = watch(2);
        same(late);
        move(139, 161);
        tick(34);
        tick(260);
        same(first);
        same(late);
    });
});
