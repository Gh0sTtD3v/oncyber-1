// Matchmaking: the table rules (tables.ts, the room server runs the same
// file) and the game's helper on top of them (matchmaking.ts), played here
// by two and more players in a room kept in memory.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
    MatchTables,
    TABLE_AWAY_MS,
    TABLE_GRACE_MS,
    TABLE_PLAY_MS,
    TABLES_MAX,
    readTableOptions,
    readTableResult,
} from "../src/tables.ts";
import { createLocalTables, createMatchmaker } from "../src/matchmaking.ts";

const repo = new URL("../../../", import.meta.url);
const profile = (name) => ({ name, pfp: "", avatarUrl: "" });

function room(names) {
    const tables = new MatchTables(() => 0.5);
    names.forEach((name) => tables.enter(name, "", profile(name)));
    return tables;
}

test("the server's copy of the rules is this file, byte for byte", () => {
    const server = new URL("multiplayer/src/rooms/cyber/match/tables.ts", repo);
    // A packed copy of the SDK travels without the server.
    if (!existsSync(server)) return;
    assert.equal(
        readFileSync(server, "utf8"),
        readFileSync(new URL("games/runtime/src/tables.ts", repo), "utf8"),
        "copy games/runtime/src/tables.ts over the server's"
    );
});

test("what a game asks for is held to the limits", () => {
    assert.deepEqual(readTableOptions({}), {
        activity: "",
        min: 2,
        max: 8,
        countdownMs: 15_000,
        parallel: false,
        open: false,
    });
    assert.deepEqual(
        readTableOptions({
            activity: "boats",
            min: 9,
            max: 5,
            countdown: 1,
            parallel: true,
        }),
        {
            activity: "boats",
            min: 5,
            max: 5,
            countdownMs: 3000,
            parallel: true,
            open: false,
        }
    );
    assert.equal(readTableOptions({ open: true }).open, true);
    assert.equal(readTableOptions({ open: "yes" }).open, false);
    assert.equal(readTableOptions({ countdown: 600 }).countdownMs, 60_000);
    assert.equal(readTableOptions({ max: 40 }).max, 8);
    for (const activity of ["Boats", "a b", "-x", "x".repeat(33), 4])
        assert.equal(readTableOptions({ activity }), null, String(activity));
    assert.deepEqual(readTableResult({ order: ["a"] }), { order: ["a"] });
    assert.equal(readTableResult("x".repeat(2000)), null);
    assert.equal(readTableResult(undefined), null);
});

test("the first to join opens a table and the countdown starts the match", () => {
    const t = room(["a", "b", "c"]);
    const opened = t.join("a", { activity: "boats" }, 1000);
    assert.equal(opened.changed[0].phase, "gathering");
    assert.equal(opened.changed[0].host, "a");
    assert.equal(t.view(opened.changed[0], 1000).startsIn, 15_000);
    t.join("b", { activity: "boats" }, 5000);
    assert.deepEqual(t.tick(15_999), { changed: [], ended: [] });
    const started = t.tick(16_000);
    assert.equal(started.changed[0].phase, "playing");
    assert.deepEqual(
        started.changed[0].members.map((m) => [m.id, m.order]),
        [
            ["a", 1],
            ["b", 2],
        ]
    );
    assert.equal(started.changed[0].seed, 0x80000000);
    // A match is on: nobody new gathers for boats until it ends.
    assert.equal(
        t.join("c", { activity: "boats" }, 17_000).refused.why,
        "busy"
    );
    assert.equal(t.notice("boats", 17_000).busy, true);
    assert.equal(t.notice("boats", 17_000).playing, 2);
    // Another part of the game is free the whole time.
    assert.equal(
        t.join("c", { activity: "cans" }, 17_000).changed[0].activity,
        "cans"
    );
});

test("a table nobody else joins ends alone; a table of one can be asked for", () => {
    const t = room(["a"]);
    t.join("a", {}, 0);
    const ended = t.tick(15_000).ended[0];
    assert.equal(ended.why, "alone");
    assert.equal(t.tables.length, 0);
    t.join("a", { min: 1, countdown: 3 }, 20_000);
    assert.equal(t.tick(23_000).changed[0].phase, "playing");
});

test("a late joiner gets a few seconds, and a full table starts early", () => {
    const t = room(["a", "b", "c"]);
    t.join("a", { max: 3 }, 0);
    const table = t.join("b", { max: 3 }, 14_500).changed[0];
    assert.equal(table.startsAt, 14_500 + TABLE_GRACE_MS);
    const full = room(["a", "b", "c", "d"]);
    full.join("a", { max: 3 }, 0);
    full.join("b", { max: 3 }, 1000);
    const filled = full.join("c", { max: 3 }, 2000).changed[0];
    assert.equal(filled.startsAt, 2000 + TABLE_GRACE_MS);
    assert.equal(full.join("d", { max: 3 }, 2500).refused.why, "full");
    assert.equal(full.tick(5000).changed[0].phase, "playing");
});

test("the host may start early and end the match with a result", () => {
    const t = room(["a", "b"]);
    t.join("a", {}, 0);
    assert.deepEqual(t.start("a", 100).changed, [], "not below the minimum");
    t.join("b", {}, 200);
    assert.deepEqual(t.start("b", 300).changed, [], "only the host");
    assert.equal(t.start("a", 400).changed[0].phase, "playing");
    assert.deepEqual(t.end("b", {}, 500).ended, [], "only the host");
    const ended = t.end("a", { order: ["b", "a"] }, 900).ended[0];
    assert.equal(ended.why, "finished");
    assert.deepEqual(ended.result, { order: ["b", "a"] });
    assert.equal(t.tables.length, 0);
});

test("a drop before the start is a leave; during play the seat is held", () => {
    const t = room(["a", "b", "c"]);
    t.join("a", {}, 0);
    t.join("b", {}, 0);
    t.join("c", {}, 0);
    // Before the start the host drops: the next in line hosts.
    assert.equal(t.exit("a", false, 100).changed[0].host, "b");
    t.start("b", 200);
    const dropped = t.exit("b", false, 1000).changed[0];
    assert.equal(dropped.members[0].state, "away");
    assert.equal(dropped.host, "c");
    // A second tab with the same id while they are here is someone else.
    assert.deepEqual(t.enter("c2", "c", profile("c")).changed, []);
    assert.equal(t.join("c2", {}, 1500).refused.why, "busy");
    // They come back under the same id with a new session.
    const back = t.enter("b2", "b", profile("b")).changed[0];
    assert.equal(back.members[0].session, "b2");
    assert.equal(back.members[0].state, "here");
    assert.equal(back.host, "c", "the host does not flip back");
    // A drop that never returns loses the seat after the hold.
    t.exit("b2", false, 2000);
    assert.equal(t.tick(2000 + TABLE_AWAY_MS - 1).changed.length, 0);
    assert.equal(t.tick(2000 + TABLE_AWAY_MS).changed[0].members.length, 1);
    // The last one leaving closes the table.
    assert.equal(t.leave("c", 30_000).ended[0].why, "empty");
});

test("a match ends by itself after its longest length", () => {
    const t = room(["a", "b"]);
    t.join("a", {}, 0);
    t.join("b", {}, 0);
    t.start("a", 0);
    assert.equal(t.tick(TABLE_PLAY_MS - 1).ended.length, 0);
    assert.equal(t.tick(TABLE_PLAY_MS).ended[0].why, "timeout");
});

test("a room holds a bounded number of tables, and one seat a player", () => {
    const names = Array.from({ length: TABLES_MAX + 1 }, (_, i) => `p${i}`);
    const t = room(names);
    for (let i = 0; i < TABLES_MAX; i++)
        assert.ok(
            t.join(`p${i}`, { activity: `a${i}` }, 0).changed.length,
            `table ${i}`
        );
    assert.equal(
        t.join(`p${TABLES_MAX}`, { activity: "more" }, 0).refused.why,
        "limit"
    );
    assert.equal(t.join("p0", { activity: "a1" }, 0).refused.why, "seated");
    assert.equal(t.join("ghost", {}, 0).refused.why, "invalid");
    assert.equal(t.join("p0", { activity: "No" }, 0).refused.why, "invalid");
});

test("an open table waits as long as it takes, then starts", () => {
    const t = room(["a", "b", "c"]);
    const ask = { activity: "chess", min: 2, max: 2, open: true };
    const table = t.join("a", ask, 0).changed[0];
    assert.equal(t.view(table, 0).open, true);
    assert.equal(t.view(table, 0).startsIn, 0);
    assert.deepEqual(t.notice("chess", 0).waiting, {
        count: 1,
        max: 2,
        startsIn: 0,
        open: true,
        names: ["a"],
    });
    // An hour later it is still there: no countdown, no "alone".
    assert.deepEqual(t.tick(3_600_000), { changed: [], ended: [] });
    // A challenger sits: it starts after the grace.
    t.join("b", ask, 3_600_000);
    assert.equal(t.view(table, 3_600_000).open, false);
    assert.equal(t.view(table, 3_600_000).startsIn, TABLE_GRACE_MS);
    assert.equal(t.join("c", ask, 3_600_100).refused.why, "full");
    // They get up before the start: back to waiting, as long as it takes.
    t.leave("b", 3_601_000);
    assert.equal(t.view(table, 3_601_000).open, true);
    assert.deepEqual(t.tick(9_000_000), { changed: [], ended: [] });
    t.join("c", ask, 9_000_000);
    assert.equal(
        t.tick(9_000_000 + TABLE_GRACE_MS).changed[0].phase,
        "playing"
    );
    // The one waiting leaves: the table is gone.
    const alone = room(["a"]);
    alone.join("a", ask, 0);
    assert.equal(alone.leave("a", 10).ended[0].why, "empty");
});

test("parallel tables: a second race gathers while the first runs", () => {
    const t = room(["a", "b", "c", "d"]);
    const ask = { activity: "boats", parallel: true };
    t.join("a", ask, 0);
    t.join("b", ask, 0);
    t.start("a", 0);
    assert.equal(t.join("c", ask, 100).changed[0].phase, "gathering");
    assert.equal(t.notice("boats", 100).busy, false);
    assert.equal(t.tables.length, 2);
});

test("players hear their table, everyone else hears who is waiting", () => {
    const t = room(["a", "b", "c"]);
    const all = ["a", "b", "c", "d"];
    t.enter("d", "", profile("d"));
    // b and c are looking at the boats; d never asked and hears nothing.
    for (const who of ["b", "c"])
        t.request(who, { op: "sync", activity: "boats" }, all, 0);
    let mail = t.request("a", { op: "join", activity: "boats" }, all, 0);
    assert.deepEqual(
        mail.map(([to, m]) => [to, m.phase]),
        [
            ["a", "gathering"],
            ["b", "idle"],
            ["c", "idle"],
        ]
    );
    assert.equal(mail[0][1].self, "a");
    assert.deepEqual(mail[1][1].waiting, {
        count: 1,
        max: 8,
        startsIn: 15_000,
        open: false,
        names: ["a"],
    });
    // Someone looking at another part of the game is told about that part.
    mail = t.request("c", { op: "sync", activity: "cans" }, all, 10);
    assert.equal(mail[0][1].activity, "cans");
    assert.equal(mail[0][1].waiting, null);
    t.request("b", { op: "join", activity: "boats" }, all, 20);
    mail = t.request("a", { op: "start" }, all, 30);
    assert.deepEqual(
        mail.map(([to, m]) => [to, m.phase]),
        [
            ["a", "playing"],
            ["b", "playing"],
            ["c", "idle"],
        ]
    );
    mail = t.request("c", { op: "join", activity: "boats" }, all, 40);
    assert.deepEqual(
        mail.map(([to, m]) => [to, m.phase, m.why]),
        [["c", "idle", "busy"]]
    );
    // Packets go to the table and nowhere else.
    assert.deepEqual(t.recipients("a"), { from: "a", sessions: ["b"] });
    assert.deepEqual(t.recipients("a", "nobody").sessions, []);
    assert.equal(t.recipients("c"), null);
    mail = t.request("a", { op: "end", result: { winner: "b" } }, all, 50);
    assert.deepEqual(
        mail.map(([to, m]) => [to, m.phase]),
        [
            ["a", "ended"],
            ["b", "ended"],
            ["a", "idle"],
            ["b", "idle"],
            ["c", "idle"],
        ]
    );
    assert.deepEqual(mail[0][1].result, { winner: "b" });
    // Leaving a table nobody else is at still gets an answer.
    t.request("a", { op: "join" }, all, 60);
    mail = t.request("a", { op: "leave" }, all, 70);
    assert.ok(mail.some(([to, m]) => to === "a" && m.phase === "idle"));
});

/** Players' matchmakers in one room in memory, on one clock. */
function party(names, options = {}) {
    let time = 0;
    const local = createLocalTables(() => time);
    const players = names.map((name) => {
        const transport = local.connect(name, name);
        const maker = createMatchmaker({
            activity: "boats",
            ...options,
            transport,
            now: () => time,
        });
        const seen = [];
        for (const type of ["start", "end", "refused", "data"])
            maker.on(type, (value) => seen.push([type, value]));
        return { name, maker, seen, transport };
    });
    return {
        local,
        players,
        advance(ms, step = 250) {
            for (let t = 0; t < ms; t += step) {
                time += step;
                for (const p of players) p.maker.update();
            }
        },
    };
}

test("a public display is opt-in, scoped to one activity and visible on late sync", () => {
    const { players, local, advance } = party(["a", "b", "watcher"], {
        activity: "chess",
        max: 2,
        open: true,
    });
    const [a, b, watcher] = players.map((p) => p.maker);
    const other = createMatchmaker({
        activity: "checkers",
        transport: players[2].transport,
    });
    const unregistered = local.connect("not watching");
    const unrelated = [];
    unregistered.listen((...args) => unrelated.push(args));
    a.join();
    b.join();
    assert.equal(a.display("too soon"), false);
    advance(TABLE_GRACE_MS);
    assert.equal(watcher.state.display, undefined);
    assert.equal(b.display("not host"), false);
    assert.equal(watcher.display("not playing"), false);
    const changes = [];
    a.on("change", () => changes.push("a"));
    b.on("change", () => changes.push("b"));
    watcher.on("change", (s) => changes.push(s.display));
    a.channel.state({ private: 1 });
    b.channel.event({ private: 2 }, a.state.self);
    advance(250);
    assert.deepEqual(players[2].seen, []);
    assert.deepEqual(changes, []);
    const value = "8/8/8/8/8/8/8/8 w - - 0 1";
    const expected = { table: a.state.table, value };
    assert.equal(a.display(value), true);
    assert.deepEqual(changes, [expected]);
    assert.deepEqual(watcher.state.display, expected);
    assert.equal(watcher.state.phase, "idle");
    assert.equal(watcher.state.members.length, 0);
    assert.equal(other.state.display, undefined);
    assert.deepEqual(unrelated, []);
    assert.equal(a.state.display, undefined);
    assert.equal(b.state.display, undefined);
    const late = createMatchmaker({
        activity: "chess",
        transport: unregistered,
    });
    assert.deepEqual(late.state.display, expected);
    assert.equal(unrelated.length, 1);
    assert.deepEqual(Object.keys(unrelated[0][1].state.display), [
        "table",
        "value",
    ]);
    assert.equal(unrelated[0][1].state.members, undefined);
    assert.equal(unrelated[0][1].state.host, undefined);
    assert.equal(unrelated[0][1].state.result, undefined);
    watcher.join();
    assert.deepEqual(players[2].seen, [["refused", { why: "busy" }]]);
    assert.deepEqual(watcher.state.display, expected);
});

test("the server checks host, phase, table, activity, size and lifetime itself", () => {
    const all = ["a", "b", "c"];
    const t = room(all);
    t.request("c", { op: "sync", activity: "chess" }, all, 0);
    for (const name of ["a", "b"])
        t.request(name, { op: "join", activity: "chess" }, all, 0);
    const table = t.tableOf("a").id;
    const display = { op: "display", activity: "chess", table, value: "ok" };
    assert.deepEqual(t.request("a", display, all, 0), []);
    t.start("a", 10);
    for (const who of ["b", "c", "missing"])
        assert.deepEqual(t.request(who, display, all, 20), []);
    for (const fields of [
        { table: "t0" },
        { table: "t100" },
        { table: undefined },
        { activity: "checkers" },
        { activity: undefined },
        ...["", "x".repeat(257), "a\n", "\t", "é", "\x7f", null, [], 0].map(
            (value) => ({ value })
        ),
    ])
        assert.deepEqual(
            t.request("a", { ...display, ...fields }, all, 20),
            []
        );
    assert.equal(t.notice("chess", 20).display, undefined);
    const value = " ~".repeat(128);
    const mail = t.request("a", { ...display, value }, all, 20);
    assert.deepEqual(
        mail.map(([to]) => to),
        ["c"]
    );
    assert.deepEqual(mail[0][1].display, { table, value });
    assert.deepEqual(t.request("a", display, all, TABLE_PLAY_MS + 10), []);
    t.tick(TABLE_PLAY_MS + 10);
    assert.equal(t.notice("chess", TABLE_PLAY_MS + 10).display, undefined);
});

test("display bursts coalesce, deduplicate and flush before a finished game clears", () => {
    const { players, advance } = party(["a", "b", "c"], { max: 2 });
    const [a, b, watcher] = players.map((p) => p.maker);
    a.join();
    b.join();
    advance(TABLE_GRACE_MS);
    const table = a.state.table;
    const shown = [];
    watcher.on("change", (state) => shown.push(state.display?.value));
    a.display("first");
    a.display("second");
    a.display("third");
    advance(249, 249);
    assert.deepEqual(shown, ["first"]);
    advance(1, 1);
    assert.deepEqual(shown, ["first", "third"]);
    a.display("fourth");
    a.display("third");
    advance(250);
    a.display("third");
    assert.deepEqual(shown, ["first", "third"]);
    a.display("fifth");
    a.display("mate");
    a.end({ private: "result" });
    assert.deepEqual(shown, ["first", "third", "fifth", "mate", undefined]);
    assert.deepEqual(players[2].seen, []);
    assert.equal(watcher.state.display, undefined);
    a.join();
    b.join();
    advance(TABLE_GRACE_MS);
    assert.notEqual(table, a.state.table);
    players[0].transport.send("table", {
        op: "display",
        activity: "boats",
        value: "stale",
        table,
    });
    advance(250);
    assert.equal(watcher.state.display, undefined);
    assert.equal(a.display("new game"), true);
    assert.deepEqual(watcher.state.display, {
        table: a.state.table,
        value: "new game",
    });
});

test("a display follows the match across host migration, never the old host", () => {
    const { players, local, advance } = party(["a", "b", "c"], { max: 2 });
    const [a, b, watcher] = players.map((p) => p.maker);
    a.join();
    b.join();
    advance(TABLE_GRACE_MS);
    a.display("opening");
    local.disconnect(players[0].transport);
    assert.equal(b.state.isHost, true);
    assert.equal(watcher.state.display.value, "opening");
    const back = local.connect("A again", "a");
    const returning = createMatchmaker({ activity: "boats", transport: back });
    assert.equal(returning.state.isHost, false);
    assert.equal(returning.display("wrong host"), false);
    b.display("second");
    back.send("table", {
        op: "display",
        activity: "boats",
        table: b.state.table,
        value: "stale",
    });
    advance(250);
    assert.equal(watcher.state.display.value, "second");
    b.leave();
    returning.leave();
    advance(250);
    assert.equal(watcher.state.display, undefined);
});

test("a synchronous host display at start or takeover follows the room notice", () => {
    const { players, local, advance } = party(["a", "b", "watcher"], {
        max: 2,
    });
    const [a, b, watcher] = players.map((p) => p.maker);
    a.on("start", () => a.display("opening"));
    b.on("change", (s) => {
        if (s.phase === "playing" && s.isHost) b.display("takeover");
    });
    a.join();
    b.join();
    advance(TABLE_GRACE_MS);
    assert.equal(watcher.state.display?.value, "opening");
    advance(250);
    local.disconnect(players[0].transport);
    assert.equal(watcher.state.display?.value, "takeover");
});

test("parallel tables never accept a public display, even after host change", () => {
    const { players, local, advance } = party(["a", "watcher"], {
        max: 2,
        parallel: true,
    });
    const [a, watcher] = players.map((p) => p.maker);
    const back = local.connect("b", "b");
    const b = createMatchmaker({ activity: "boats", transport: back });
    a.join();
    b.join();
    advance(TABLE_GRACE_MS);
    assert.equal(a.display("parallel"), false);
    a.leave();
    assert.equal(b.state.isHost, true);
    assert.equal(b.display("parallel"), false);
    back.send("table", {
        op: "display",
        activity: "boats",
        table: b.state.table,
        value: "parallel",
    });
    assert.equal(watcher.state.display, undefined);
});

test("two simultaneous boards share a transport and both flush to the same watcher", () => {
    const { players, local, advance } = party(["a", "b", "c"], { max: 2 });
    const [a, b, watcher] = players.map((p) => p.maker);
    const chess = (transport) =>
        createMatchmaker({ activity: "chess", max: 2, transport });
    const d = chess(local.connect("d")),
        e = chess(local.connect("e"));
    const also = chess(players[2].transport);
    for (const maker of [a, b, d, e]) maker.join();
    advance(TABLE_GRACE_MS);
    a.display("boats");
    d.display("chess");
    a.display("boats again");
    d.display("chess again");
    advance(250);
    assert.equal(watcher.state.display.value, "boats again");
    assert.equal(also.state.display.value, "chess again");
});

test("the SDK filters malformed public data and forgets it when the room drops", () => {
    let hear;
    const sent = [];
    const maker = createMatchmaker({
        transport: {
            send: (...args) => sent.push(args),
            listen: (fn) => {
                hear = fn;
                return () => {};
            },
        },
    });
    const display = { table: "t1", value: "show" };
    const idle = {
        activity: "",
        phase: "idle",
        busy: true,
        playing: 2,
        display,
    };
    for (const fields of [
        { display: { table: "t1", value: "x".repeat(257) } },
        { display: { table: "x", value: "board" } },
        { busy: false },
        { playing: 0 },
    ]) {
        hear("table", { state: { ...idle, ...fields } });
        assert.equal(maker.state.display, undefined);
    }
    hear("table", { state: idle });
    assert.deepEqual(maker.state.display, display);
    hear("table", { state: { activity: "", offline: true } });
    assert.equal(maker.state.display, undefined);
    hear("table", {
        state: {
            activity: "",
            phase: "playing",
            host: "a",
            self: "a",
            table: "t1",
        },
    });
    sent.length = 0;
    for (const v of ["", "\n", "x".repeat(257), null, []])
        assert.equal(maker.display(v), false);
    assert.deepEqual(sent, []);
    assert.equal(maker.display("show"), true);
    assert.deepEqual(sent, [
        ["table", { op: "display", activity: "", ...display }],
    ]);
    maker.dispose();
    assert.equal(maker.display("after dispose"), false);
});

test("two players: join, count down together, race, finish", () => {
    const { players, advance } = party(["ada", "bo", "cy"]);
    const [ada, bo, cy] = players;
    assert.equal(ada.maker.state.online, true);
    ada.maker.join();
    assert.equal(ada.maker.state.phase, "gathering");
    assert.equal(ada.maker.state.isHost, true);
    assert.equal(ada.maker.secondsLeft(), 15);
    // The others see one player waiting, with the same count.
    assert.deepEqual(bo.maker.state.waiting.names, ["ada"]);
    assert.equal(bo.maker.state.waiting.count, 1);
    assert.equal(bo.maker.secondsLeft(), 15);
    advance(5000);
    bo.maker.join();
    assert.deepEqual(
        ada.maker.state.members.map((m) => m.name),
        ["ada", "bo"]
    );
    assert.equal(bo.maker.secondsLeft(), 10);
    assert.equal(cy.maker.state.waiting.count, 2);
    advance(10_000);
    for (const p of [ada, bo]) {
        assert.equal(p.maker.state.phase, "playing");
        assert.equal(p.seen[0][0], "start");
    }
    assert.ok(ada.maker.state.seed > 0);
    assert.equal(ada.maker.state.seed, bo.maker.state.seed);
    assert.equal(cy.maker.state.busy, true);
    assert.equal(cy.maker.state.playing, 2);
    cy.maker.join();
    assert.deepEqual(cy.seen, [["refused", { why: "busy" }]]);
    // Each sends their boat; only the other one at the table gets it.
    ada.maker.channel.state({ d: 12 });
    bo.maker.channel.event({ bump: "ada" });
    advance(250);
    assert.deepEqual(bo.seen.at(-1), [
        "data",
        { from: "ada", kind: "state", seq: 1, data: { d: 12 } },
    ]);
    assert.deepEqual(ada.seen.at(-1)[1].data, { bump: "ada" });
    assert.equal(cy.seen.length, 1);
    assert.ok(ada.maker.elapsed() >= 250);
    // Only the host ends it; everyone at the table hears the result.
    bo.maker.end({ order: ["bo"] });
    assert.equal(bo.maker.state.phase, "playing");
    ada.maker.end({ order: ["bo", "ada"] });
    for (const p of [ada, bo]) {
        assert.equal(p.maker.state.phase, "idle");
        const [type, end] = p.seen.at(-1);
        assert.equal(type, "end");
        assert.equal(end.why, "finished");
        assert.deepEqual(end.result, { order: ["bo", "ada"] });
        assert.equal(end.members.length, 2);
    }
    assert.equal(cy.maker.state.busy, false);
});

test("a seat at a board: wait for a challenger, then play", () => {
    const { players, advance } = party(["ada", "bo"], {
        activity: "chess",
        min: 2,
        max: 2,
        open: true,
    });
    const [ada, bo] = players;
    ada.maker.join();
    advance(60_000);
    assert.equal(ada.maker.state.phase, "gathering");
    assert.equal(ada.maker.state.open, true);
    assert.equal(ada.maker.secondsLeft(), 0);
    assert.deepEqual(ada.seen, []);
    assert.equal(bo.maker.state.waiting.open, true);
    assert.deepEqual(bo.maker.state.waiting.names, ["ada"]);
    bo.maker.join();
    assert.equal(ada.maker.state.open, false);
    assert.equal(ada.maker.secondsLeft(), 3);
    advance(3000);
    assert.equal(ada.maker.state.phase, "playing");
    assert.equal(bo.maker.state.phase, "playing");
    assert.deepEqual(
        bo.maker.state.members.map((m) => [m.name, m.order]),
        [
            ["ada", 1],
            ["bo", 2],
        ]
    );
});

test("nobody else comes: the match ends alone, the cue to play solo", () => {
    const { players, advance } = party(["ada"], { countdown: 5 });
    const [ada] = players;
    ada.maker.join();
    advance(5000);
    assert.equal(ada.maker.state.phase, "idle");
    assert.deepEqual(ada.seen, [
        [
            "end",
            { why: "alone", result: null, members: ada.seen[0][1].members },
        ],
    ]);
    assert.equal(ada.seen[0][1].members[0].name, "ada");
});

test("leaving before the start is quiet, and joining again works", () => {
    const { players, advance } = party(["ada", "bo"]);
    const [ada, bo] = players;
    ada.maker.join();
    bo.maker.join();
    bo.maker.leave();
    assert.equal(bo.maker.state.phase, "idle");
    assert.deepEqual(bo.seen, []);
    assert.equal(ada.maker.state.members.length, 1);
    assert.equal(bo.maker.state.waiting.count, 1);
    bo.maker.join();
    assert.equal(bo.maker.state.phase, "gathering");
    ada.maker.start();
    advance(250);
    assert.equal(bo.maker.state.phase, "playing");
});

test("a player who drops mid-race is marked away, then comes back", () => {
    const { local, players, advance } = party(["ada", "bo"]);
    const [ada, bo] = players;
    ada.maker.join();
    bo.maker.join();
    ada.maker.start();
    local.disconnect(bo.transport);
    assert.equal(ada.maker.state.members[1].state, "away");
    const again = createMatchmaker({
        activity: "boats",
        transport: local.connect("bo", "bo"),
    });
    assert.equal(again.state.phase, "playing");
    assert.equal(again.state.self, "bo");
    assert.equal(ada.maker.state.members[1].state, "here");
    advance(250);
    again.dispose();
    assert.equal(ada.maker.state.members.length, 1);
});

test("the host's last packet arrives before the match ends", () => {
    const { players, advance } = party(["ada", "bo"], { min: 2, max: 2 });
    const [ada, bo] = players;
    ada.maker.join();
    bo.maker.join();
    advance(4000);
    assert.equal(ada.maker.state.phase, "playing");
    // Same frame: the final score, then the end.
    ada.maker.channel.event({ point: "ada" });
    ada.maker.channel.state({ score: [3, 2] });
    ada.maker.end({ winner: "ada" });
    assert.deepEqual(
        bo.seen.slice(-3).map(([type, value]) => [type, value.data ?? null]),
        [
            ["data", { point: "ada" }],
            ["data", { score: [3, 2] }],
            ["end", null],
        ]
    );
    assert.equal(bo.maker.state.phase, "idle");
});

test("a player who gets up mid-match is heard one last time", () => {
    const { players, advance } = party(["ada", "bo"], { min: 2, max: 2 });
    const [ada, bo] = players;
    ada.maker.join();
    bo.maker.join();
    advance(4000);
    bo.maker.channel.state({ bye: true });
    bo.maker.leave();
    assert.ok(
        ada.seen.some(([type, value]) => type === "data" && value.data.bye)
    );
});

test("a page that answers late: the first question is asked again", () => {
    let time = 0;
    const sent = [];
    let hear = () => {};
    const maker = createMatchmaker({
        activity: "boats",
        now: () => time,
        transport: {
            send: (kind, data) => sent.push([time, kind, data.op]),
            listen: (handler) => ((hear = handler), () => {}),
        },
    });
    const run = (until) => {
        for (; time < until; time += 100) maker.update();
    };
    run(12_000);
    // Once at the start, then after 1, 2 and every 4 seconds.
    assert.deepEqual(
        sent.map(([at]) => at),
        [0, 1000, 3000, 7000, 11_000]
    );
    assert.ok(sent.every(([, kind, op]) => kind === "table" && op === "sync"));
    assert.equal(maker.state.online, false);
    // The page is up: it answers, and the asking stops.
    hear("table", {
        state: {
            activity: "boats",
            phase: "idle",
            waiting: { count: 1, max: 8, names: ["ada"], startsIn: 9000 },
        },
    });
    assert.equal(maker.state.online, true);
    assert.equal(maker.state.waiting.count, 1);
    run(40_000);
    assert.equal(sent.length, 5);
});

test("an answer for another activity is no answer", () => {
    let time = 0;
    const sent = [];
    let hear = () => {};
    const maker = createMatchmaker({
        activity: "boats",
        now: () => time,
        transport: {
            send: (kind, data) => sent.push(data.op),
            listen: (handler) => ((hear = handler), () => {}),
        },
    });
    hear("table", { state: { activity: "chess", phase: "idle" } });
    time = 1000;
    maker.update();
    assert.deepEqual(sent, ["sync", "sync"]);
    // "No room yet" is the page's answer, not the room's: the asking
    // goes on, slowly, until the room itself has spoken.
    hear("table", { state: { activity: "boats", offline: true } });
    time = 3000;
    maker.update();
    assert.deepEqual(sent, ["sync", "sync"]);
    time = 5000;
    maker.update();
    assert.deepEqual(sent, ["sync", "sync", "sync"]);
    hear("table", { state: { activity: "boats", phase: "idle" } });
    assert.equal(maker.state.online, true);
    time = 60_000;
    maker.update();
    assert.equal(sent.length, 3);
    // The room drops: the page says so, and the asking starts again, so
    // a lost answer after the reconnect cannot leave the game offline.
    hear("table", { state: { activity: "boats", offline: true } });
    assert.equal(maker.state.online, false);
    time = 64_000;
    maker.update();
    assert.equal(sent.length, 4);
    time = 66_000;
    maker.update();
    assert.equal(sent.length, 4);
    time = 68_000;
    maker.update();
    assert.equal(sent.length, 5);
});

test("a page that never answers: the game goes on alone", () => {
    let time = 0;
    const sent = [];
    const maker = createMatchmaker({
        activity: "boats",
        now: () => time,
        transport: {
            send: (kind, data) => sent.push([kind, data]),
            listen: () => () => {},
        },
    });
    const ends = [];
    maker.on("end", (end) => ends.push(end.why));
    assert.equal(maker.state.online, false);
    maker.join();
    assert.deepEqual(sent.at(-1), [
        "table",
        {
            op: "join",
            activity: "boats",
            min: 2,
            max: 8,
            countdown: 15,
            parallel: false,
        },
    ]);
    time = 2000;
    maker.update();
    assert.deepEqual(ends, []);
    time = 2600;
    maker.update();
    assert.deepEqual(ends, ["offline"]);
});

test("with no page at all the same rules run for one player", () => {
    let time = 0;
    const scope = { location: { origin: "http://x", hostname: "x", hash: "" } };
    scope.parent = scope;
    const maker = createMatchmaker(
        { min: 1, countdown: 3, now: () => time },
        scope
    );
    assert.equal(maker.hosted, false);
    const seen = [];
    maker.on("start", (state) => seen.push(state.members.length));
    maker.join();
    assert.equal(maker.state.phase, "gathering");
    // The room in memory keeps real time: start it by hand as the host.
    maker.start();
    assert.equal(maker.state.phase, "playing");
    assert.deepEqual(seen, [1]);
});

test("a match with voice puts its players in one voice group while it plays", () => {
    const { players, advance } = party(["ada", "bo"], {
        activity: "chess",
        min: 2,
        max: 2,
        open: true,
        voice: "group",
    });
    const sent = [];
    for (const p of players) {
        const send = p.transport.send.bind(p.transport);
        p.transport.send = (kind, data) => {
            if (kind === "voice-group") sent.push([p.name, data]);
            return send(kind, data);
        };
    }
    const [ada, bo] = players;
    ada.maker.join();
    bo.maker.join();
    advance(3000);
    assert.equal(ada.maker.state.phase, "playing");
    const id = `table:chess:${ada.maker.state.table}`;
    assert.deepEqual(sent, [
        ["ada", { id, mode: "group" }],
        ["bo", { id, mode: "group" }],
    ]);
    assert.match(id, /^[\w:.-]{1,64}$/);
    sent.length = 0;
    ada.maker.end({ winner: "ada" });
    assert.deepEqual(
        sent.map(([name, data]) => [name, data.id]),
        [
            ["ada", null],
            ["bo", null],
        ]
    );
});
