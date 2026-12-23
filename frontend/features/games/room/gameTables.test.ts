import { MATCH_BURST, MATCH_MAX_BYTES } from "./gameMatch";
import {
    TABLE_OP_BURST,
    TablesBridge,
    readTableRequest,
    tableActivity,
} from "./gameTables";

function fakeRoom() {
    const handlers = new Map<string, (message: any) => void>();
    return {
        handlers,
        sent: [] as [string, any][],
        onMessage(type: string, handler: (message: any) => void) {
            handlers.set(type, handler);
        },
        send(type: string, message: any) {
            this.sent.push([type, message]);
        },
    };
}
function bridge() {
    const posted: [string, any][] = [];
    let time = 10_000;
    const tables = new TablesBridge(
        (kind, data) => posted.push([kind, data]),
        () => time
    );
    return { tables, posted, advance: (ms: number) => (time += ms) };
}

it("passes on only what the room could take", () => {
    expect(
        readTableRequest({
            op: "join",
            activity: "boats",
            min: 2,
            max: 5,
            countdown: 15,
            parallel: true,
            extra: "dropped",
        })
    ).toEqual({
        op: "join",
        activity: "boats",
        min: 2,
        max: 5,
        countdown: 15,
        parallel: true,
    });
    expect(
        readTableRequest({ op: "join", activity: "chess", open: true })
    ).toEqual({ op: "join", activity: "chess", open: true });
    // No activity is the game itself.
    expect(readTableRequest({ op: "sync" })).toEqual({
        op: "sync",
        activity: "",
    });
    expect(readTableRequest({ op: "leave", activity: "x" })).toEqual({
        op: "leave",
    });
    expect(readTableRequest({ op: "end", result: { order: ["a"] } })).toEqual({
        op: "end",
        result: { order: ["a"] },
    });
    expect(readTableRequest({ op: "end", result: "x".repeat(2000) })).toEqual({
        op: "end",
    });
    for (const bad of [
        null,
        {},
        { op: "kick" },
        { op: "join", activity: "Boats" },
        { op: "sync", activity: 4 },
    ])
        expect(readTableRequest(bad)).toBeNull();
});

it("carries requests to the room and its answers to the game", () => {
    const { tables, posted } = bridge();
    const room = fakeRoom();
    tables.attach(room);
    expect(tables.request({ op: "sync", activity: "boats" })).toBe(true);
    expect(tables.request({ op: "join", activity: "boats", max: 5 })).toBe(
        true
    );
    expect(room.sent).toEqual([
        ["game-table", { op: "sync", activity: "boats" }],
        ["game-table", { op: "join", activity: "boats", max: 5 }],
    ]);
    const state = { activity: "boats", phase: "gathering", members: [] };
    room.handlers.get("game-table")!(state);
    room.handlers.get("game-table")!("nonsense");
    room.handlers.get("game-table-data")!(["a", [1, 0, { d: 3 }]]);
    room.handlers.get("game-table-data")!({ from: "a" });
    room.handlers.get("game-table-limit")!({ dropped: 3 });
    expect(posted).toEqual([
        ["table", { state }],
        ["table-data", { from: "a", data: [1, 0, { d: 3 }] }],
        ["table-limit", { dropped: 3 }],
    ]);
});

it("answers for the room while there is none, and catches up after", () => {
    const { tables, posted } = bridge();
    expect(tables.request({ op: "join", activity: "boats" })).toBe(false);
    expect(posted).toEqual([
        ["table", { state: { activity: "boats", offline: true } }],
    ]);
    // The room arrives: the page asks where the boats stand.
    const room = fakeRoom();
    tables.attach(room);
    expect(room.sent).toEqual([
        ["game-table", { op: "sync", activity: "boats" }],
    ]);
    // It drops: the game hears it once for each thing it asked about.
    tables.request({ op: "sync" });
    posted.length = 0;
    tables.attach(null);
    expect(posted).toEqual([
        ["table", { state: { activity: "boats", offline: true } }],
        ["table", { state: { activity: "", offline: true } }],
    ]);
    // A room that is gone says nothing more.
    posted.length = 0;
    room.handlers.get("game-table")!({ activity: "boats", phase: "idle" });
    expect(posted).toEqual([]);
});

it("answers what the game asked before the room existed", () => {
    // The frame spoke while the page had no bridge: the page kept what
    // it asked about.
    expect(tableActivity({ op: "sync", activity: "chess" })).toBe("chess");
    expect(tableActivity({ op: "join" })).toBe("");
    expect(tableActivity({ op: "leave" })).toBeNull();
    expect(tableActivity({ op: "sync", activity: "No Good" })).toBeNull();
    const { tables, posted } = bridge();
    tables.watch(["chess", ""]);
    // Nothing is said until the room can answer for itself.
    expect(posted).toEqual([]);
    const room = fakeRoom();
    tables.attach(room);
    expect(room.sent).toEqual([
        ["game-table", { op: "sync", activity: "chess" }],
        ["game-table", { op: "sync", activity: "" }],
    ]);
    // With a room already there, a new one is asked at once, and once.
    tables.watch(["chess", "boats"]);
    expect(room.sent.slice(2)).toEqual([
        ["game-table", { op: "sync", activity: "boats" }],
    ]);
});

it("forwards bounded display requests without subscribing or replaying them", () => {
    const { tables, posted } = bridge();
    const room = fakeRoom();
    tables.attach(room);
    const snapshot = { table: "t12", value: " ~".repeat(128) };
    const message = { op: "display", activity: "chess-1", ...snapshot };
    expect(tableActivity(message)).toBeNull();
    expect(tables.request({ ...message, result: "hidden", to: "c" })).toBe(
        true
    );
    expect(room.sent).toEqual([["game-table", message]]);
    const state = {
        activity: "chess-1",
        phase: "idle",
        playing: 2,
        busy: true,
        display: snapshot,
    };
    room.handlers.get("game-table")!(state);
    expect(posted).toEqual([["table", { state }]]);
    tables.attach(null);
    expect(tables.request(message)).toBe(false);
    expect(posted).toHaveLength(1);
    const replacement = fakeRoom();
    tables.attach(replacement);
    expect(replacement.sent).toEqual([]);
});

it("syncs all nine park activities on connect and again on room replacement", () => {
    const { tables, posted } = bridge();
    const activities = [
        "boats",
        "inflatable",
        "schiessbude",
        "chess-1",
        "chess-2",
        "chess-3",
        "checkers-1",
        "checkers-2",
        "checkers-3",
    ];
    tables.watch(activities);
    const room = fakeRoom();
    tables.attach(room);
    const sync = activities.map((activity) => [
        "game-table",
        { op: "sync", activity },
    ]);
    expect(room.sent).toEqual(sync);
    const activity = "chess-1";
    const state = {
        activity,
        phase: "idle",
        busy: true,
        playing: 2,
        display: { table: "t1", value: "opening" },
    };
    room.handlers.get("game-table")!(state);
    expect(posted).toEqual([["table", { state }]]);
    tables.attach(null);
    expect(posted).toContainEqual([
        "table",
        { state: { activity, offline: true } },
    ]);
    posted.length = 0;
    const replacement = fakeRoom();
    tables.attach(replacement);
    expect(replacement.sent).toEqual(sync);
    const next = { ...state, display: { table: "t2", value: "new game" } };
    replacement.handlers.get("game-table")!(next);
    room.handlers.get("game-table")!(state);
    expect(posted).toEqual([["table", { state: next }]]);
});

it("rejects malformed displays and shares the existing request budget", () => {
    const { tables } = bridge();
    const room = fakeRoom();
    tables.attach(room);
    const valid = { op: "display", activity: "", table: "t1", value: "show" };
    for (const extra of [
        { activity: undefined },
        { activity: "not a name" },
        { table: undefined },
        { table: "x" },
        { table: "t0" },
        { table: "t" + "1".repeat(32) },
        { table: 1 },
        ...["", "x".repeat(257), "a\n", "é", "\x7f", null, {}, []].map(
            (value) => ({ value })
        ),
    ])
        expect(tables.request({ ...valid, ...extra })).toBe(false);
    expect(room.sent).toEqual([]);
    for (let i = 0; i < TABLE_OP_BURST; i++)
        expect(tables.request(valid)).toBe(true);
    expect(tables.request(valid)).toBe(false);
    expect(tables.request({ op: "sync" })).toBe(false);
    expect(room.sent).toHaveLength(TABLE_OP_BURST);
});

it("keeps a flood from the frame off the room", () => {
    const { tables, posted, advance } = bridge();
    const room = fakeRoom();
    tables.attach(room);
    let passed = 0;
    for (let i = 0; i < 40; i++)
        if (tables.request({ op: "sync", activity: "boats" })) passed++;
    expect(passed).toBe(TABLE_OP_BURST);
    room.sent.length = 0;
    passed = 0;
    for (let i = 0; i < 60; i++) if (tables.data({ data: [i, 0, i] })) passed++;
    expect(passed).toBe(MATCH_BURST);
    expect(posted.at(-1)).toEqual(["table-limit", { dropped: 1 }]);
    // Too large never leaves the page.
    advance(1000);
    expect(tables.data({ data: [1, 0, "x".repeat(MATCH_MAX_BYTES)] })).toBe(
        false
    );
    expect(tables.data({ data: [2, 0, "ok"], to: "b" })).toBe(true);
    expect(room.sent.at(-1)).toEqual([
        "game-table-data",
        { data: [2, 0, "ok"], to: "b" },
    ]);
});
