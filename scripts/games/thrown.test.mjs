// A game that threw under the check: found in the first visit's report,
// placed in the author's own files, and said in a few lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    silentGame,
    stackFrames,
    thrownFinding,
    thrownIn,
    thrownLines,
    thrownPlaces,
} from "./thrown.mjs";

const STACK = [
    "ReferenceError: lanternGlow is not defined",
    "    at Object.$ [as update] (http://127.0.0.1:35827/game-builds/moon-yard/assets/index-Wo.js:1:11)",
    "    at BA.tick (http://127.0.0.1:35827/game-builds/moon-yard/assets/index-Wo.js:2:3)",
    "    at async a (http://127.0.0.1:35827/game-builds/moon-yard/assets/vendor-x.js:9:9)",
    "    at <anonymous>",
].join("\n");

// One bundle of two files: line 1 column 11 came from src/round.js 3:5,
// line 2 column 3 from the SDK (the map of games/cli/test/live.test.mjs).
const MAP = {
    version: 3,
    sources: ["../../src/round.js", "../../node_modules/oncyber/sdk/x.ts"],
    mappings: "AAAA,UAEI;ACFF,K",
};

test("the game threw: the stage that says so, with what and where", () => {
    assert.equal(thrownIn({}), null);
    assert.equal(
        thrownIn({ report: { stages: [{ stage: "boot", status: "passed" }] } }),
        null
    );
    // A step of the scenario that did not hold is not a throw.
    assert.equal(
        thrownIn({
            report: {
                stages: [
                    {
                        stage: "scenario",
                        status: "failed",
                        error: "SCENARIO_ASSERT:count",
                    },
                ],
            },
        }),
        null
    );
    assert.deepEqual(
        thrownIn({
            report: {
                stages: [
                    { stage: "boot", status: "passed" },
                    {
                        stage: "scenario",
                        status: "failed",
                        error: "ReferenceError: lanternGlow is not defined",
                        threw: true,
                        stack: STACK,
                    },
                ],
            },
        }),
        {
            stage: "scenario",
            message: "ReferenceError: lanternGlow is not defined",
            stack: STACK,
        }
    );
});

test("a game that never reported and said why threw while it started", () => {
    // Its host logged what it caught: the stack is the console's.
    const logged = `TypeError: world.build is not a function\n    at prepare (http://127.0.0.1:1/game-builds/a/assets/index.js:1:11)`;
    assert.deepEqual(
        thrownIn({
            gameError: "world.build is not a function",
            errors: ["Failed to load resource", logged],
        }),
        {
            stage: "boot",
            // By name, as the console had it.
            message: "TypeError: world.build is not a function",
            stack: logged,
        }
    );
    assert.deepEqual(thrownIn({ gameError: "boot failed", errors: [] }), {
        stage: "boot",
        message: "boot failed",
        stack: "",
    });
    // A report came: the game started, whatever it said on the way.
    assert.equal(thrownIn({ report: { stages: [] }, gameError: "late" }), null);
});

test("a stack's frames, as paths within the build", () => {
    assert.deepEqual(stackFrames(STACK, { served: "/game-builds/moon-yard" }), [
        { path: "/assets/index-Wo.js", line: 1, column: 11 },
        { path: "/assets/index-Wo.js", line: 2, column: 3 },
        { path: "/assets/vendor-x.js", line: 9, column: 9 },
    ]);
    assert.deepEqual(stackFrames(STACK, { limit: 1 }), [
        {
            path: "/game-builds/moon-yard/assets/index-Wo.js",
            line: 1,
            column: 11,
        },
    ]);
    assert.deepEqual(stackFrames(""), []);
    assert.deepEqual(stackFrames(undefined), []);
});

test("the place is the author's own file, by the build's source map", () => {
    const asked = [];
    const readMap = (path) => {
        asked.push(path);
        return path === "/assets/index-Wo.js" ? MAP : null;
    };
    assert.deepEqual(
        thrownPlaces(STACK, {
            dir: "/work/moon-yard",
            out: "/work/moon-yard/dist",
            served: "/game-builds/moon-yard",
            readMap,
        }),
        ["src/round.js:3:5"]
    );
    // Each built file's map is read once.
    assert.deepEqual(asked, ["/assets/index-Wo.js", "/assets/vendor-x.js"]);
    // None of the game's own files: the innermost one, whatever it is.
    const sdkOnly = STACK.split("\n")
        .filter((line) => !line.includes(":1:11"))
        .join("\n");
    assert.deepEqual(
        thrownPlaces(sdkOnly, {
            dir: "/work/moon-yard",
            out: "/work/moon-yard/dist",
            served: "/game-builds/moon-yard",
            readMap,
        }),
        ["node_modules/oncyber/sdk/x.ts:1:3"]
    );
    // No map: no place, and no guess.
    assert.deepEqual(
        thrownPlaces(STACK, {
            dir: "/work/moon-yard",
            out: "/work/moon-yard/dist",
            readMap: () => null,
        }),
        []
    );
});

test("what the check says: the error, its place, and that the rest was not run", () => {
    const thrown = {
        stage: "scenario",
        message: "ReferenceError: lanternGlow is not defined",
    };
    assert.deepEqual(
        thrownLines({
            id: "moon-yard",
            thrown,
            places: ["src/game.js:520:30", "src/host.js:338:17"],
            again: "npx oncyber check",
            hint: true,
        }),
        [
            "moon-yard: failed. The game threw while the scenario played it:",
            "  ReferenceError: lanternGlow is not defined",
            "      at src/game.js:520:30",
            "      at src/host.js:338:17",
            "  Nothing after it was checked: every stage after it fails for this one reason. Fix it, then run `npx oncyber check` again.",
        ]
    );
    // No place: how to get one, only where that helps.
    const bare = thrownLines({
        id: "a",
        thrown: { stage: "boot", message: "boom" },
        places: [],
        again: "pnpm games:check a",
        hint: true,
    });
    assert.equal(
        bare[0],
        "a: failed. The game threw while it started (prepare or enter):"
    );
    assert.match(bare[2], /The build left no source map/);
    assert.equal(
        thrownLines({
            id: "a",
            thrown: { stage: "boot", message: "boom" },
            places: [],
            again: "pnpm games:check a",
        }).length,
        3
    );
    assert.deepEqual(thrownFinding(thrown, ["src/game.js:520:30"]), {
        code: "GAME_THREW",
        message:
            "ReferenceError: lanternGlow is not defined (at src/game.js:520:30)",
    });
    assert.equal(thrownFinding(thrown, []).message, thrown.message);
});

test("a game that gave the check nothing is said the same way, with what it owed", () => {
    const silent = silentGame({
        seconds: 180,
        lifecycle: true,
        errors: ["Uncaught (in promise) Error: no scenario"],
    });
    assert.equal(silent.stage, "silent");
    assert.deepEqual(
        thrownLines({
            id: "moon-yard",
            thrown: silent,
            places: [],
            again: "npx oncyber check",
            hint: true,
        }),
        [
            "moon-yard: failed. The game gave the check no report in 180 s: the scenario never finished.",
            "  A game opened with `?check` plays scenario.json with `runCheck()` and posts its report (the starter's src/host.js does both). Either the host no longer does, or a step of the scenario waits on something that never happens.",
            "  The page's console, first error: Uncaught (in promise) Error: no scenario",
            "  Nothing after it was checked: every stage after it fails for this one reason. Fix it, then run `npx oncyber check` again.",
        ]
    );
    // A game that only boots owes `ready`.
    const boot = thrownLines({
        id: "a",
        thrown: silentGame({ seconds: 180, lifecycle: false }),
        places: [],
        again: "pnpm games:check a",
    });
    assert.equal(
        boot[0],
        "a: failed. The game gave the check no `ready` in 180 s."
    );
    assert.equal(boot.length, 3);
});

test("a lifecycle call that never ended is said in plain words", () => {
    // As the console logs it: "Error: RUNTIME_TIMEOUT", from the runtime's own timer.
    const logged =
        "Error: RUNTIME_TIMEOUT\n    at http://127.0.0.1:1/game-builds/a/assets/index.js:1:11";
    const thrown = thrownIn({ gameError: "RUNTIME_TIMEOUT", errors: [logged] });
    assert.equal(thrown.message, "RUNTIME_TIMEOUT");
    const lines = thrownLines({
        id: "a",
        thrown,
        places: ["node_modules/oncyber/sdk/games/runtime/src/index.ts:395:24"],
        again: "npx oncyber check",
        hint: true,
    });
    assert.match(lines[2], /did not finish in 30 s/);
    // Neither the runtime's own line nor source-map advice.
    assert.equal(lines.length, 4);
});

test("a silent game's finding has its own code", () => {
    assert.deepEqual(
        thrownFinding(silentGame({ seconds: 180, lifecycle: true }), []),
        {
            code: "GAME_SILENT",
            message: "no report in 180 s: the scenario never finished",
        }
    );
});
