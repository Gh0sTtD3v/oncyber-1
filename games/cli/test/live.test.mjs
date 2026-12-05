// `oncyber live`: drafts of a published game's code into its owner's open
// page, each saying what changed, and, sent once, whether the page runs it
// (docs/games/live.md). Against the stand-in site; the bundling itself is
// the repository's (scripts/games/live-push.mjs) and is stood in for here.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
    changedFiles,
    draftNote,
    liveDrafts,
    moduleHashes,
    originalPlace,
    readMemory,
    sourcePlaces,
    swapLine,
} from "../../../scripts/games/live-push.mjs";
import { createStandin } from "./standin.mjs";

const tmp = mkdtempSync(join(tmpdir(), "oncyber-live-"));
let standin;
before(async () => {
    standin = await createStandin({
        tokens: { "test-token": "account-1", "other-token": "account-2" },
    });
    // A game account-1 published.
    standin.state.games.set("sky-run", { id: "sky-run", owner: "account-1" });
});
after(async () => {
    await standin.close();
    rmSync(tmp, { recursive: true, force: true });
});

const lines = () => {
    const said = [];
    return {
        said,
        log: (line) => said.push(line),
        error: (line) => said.push(line),
    };
};

test("which of the game's files changed between two drafts", () => {
    const dir = "/work/sky-run";
    const hashes = moduleHashes(
        {
            modules: {
                "/work/sky-run/src/round.js": { code: "a" },
                "/work/sky-run/src/world.js?used": { code: "b" },
                "/work/sky-run/node_modules/three/build/three.js": {
                    code: "c",
                },
                "/sdk/games/runtime/src/live.ts": { code: "d" },
            },
        },
        dir
    );
    assert.deepEqual(Object.keys(hashes).sort(), [
        "src/round.js",
        "src/world.js",
    ]);
    assert.deepEqual(changedFiles(null, hashes), []);
    assert.deepEqual(
        changedFiles(hashes, {
            ...hashes,
            "src/round.js": "x",
            "src/new.js": "y",
        }),
        ["src/new.js", "src/round.js"]
    );
});

test("a draft's note: the one given, else a commit made since the draft before", () => {
    assert.equal(
        draftNote({ given: " Faster lanterns ", commit: "h2 Other" }),
        "Faster lanterns"
    );
    assert.equal(
        draftNote({
            commit: "h2 Lanterns fade faster",
            lastCommit: "h1 Before",
        }),
        "Lanterns fade faster"
    );
    assert.equal(
        draftNote({ commit: "h1 Before", lastCommit: "h1 Before" }),
        undefined
    );
    assert.equal(draftNote({}), undefined);
});

test("--once: sends the draft with what changed, then says the page runs it", async () => {
    const dir = mkdtempSync(join(tmp, "game-"));
    let round = "1";
    const bundle = async () => ({
        code: `export default () => ({ round: ${round} })`,
        modules: { "src/round.js": round, "src/world.js": "w" },
    });
    const run = (extra) =>
        liveDrafts({
            id: "sky-run",
            dir,
            site: standin.url,
            token: "test-token",
            once: true,
            waitMs: 2000,
            bundle,
            commitOf: () => "",
            ...extra,
        });

    // Nobody has the page open: said, with the address to open.
    const first = lines();
    assert.equal(await run({ note: "First try", ...first }), 2);
    assert.match(first.said[0], /draft 1 of sky-run sent .*: First try/);
    assert.match(
        first.said.at(-1),
        /no open page has run draft 1 yet. Open .*\/games\/sky-run\?live/
    );
    const kept = standin.state.drafts.get("sky-run/account-1");
    assert.equal(kept.note, "First try");
    assert.equal(kept.files, undefined); // nothing to compare with yet
    assert.deepEqual(Object.keys(readMemory(dir).modules), [
        "src/round.js",
        "src/world.js",
    ]);

    // The second draft says which file changed; the open page runs it.
    round = "2";
    const second = lines();
    const answered = setInterval(() => {
        const draft = standin.state.drafts.get("sky-run/account-1");
        if (draft.version === 2 && !draft.status)
            draft.status = { version: 2, state: "applied", ms: 84 };
    }, 50);
    try {
        assert.equal(await run({ note: "Faster lanterns", ...second }), 0);
    } finally {
        clearInterval(answered);
    }
    assert.match(
        second.said[0],
        /draft 2 .*: Faster lanterns\n\s+changed: src\/round\.js$/
    );
    assert.match(
        second.said.at(-1),
        /draft 2 is running in the open page \(swapped in 84 ms\)/
    );
    assert.deepEqual(standin.state.drafts.get("sky-run/account-1").files, [
        "src/round.js",
    ]);

    // A draft the page rolled back: its error, where in the game's own
    // files it was thrown (the page says where in the draft, the draft's
    // map says which file and line), and exit 1.
    round = "3";
    const third = lines();
    const rolled = setInterval(() => {
        const draft = standin.state.drafts.get("sky-run/account-1");
        if (draft.version === 3 && !draft.status)
            draft.status = {
                version: 3,
                state: "rolled-back",
                ms: 5,
                error: "TypeError: walker is undefined",
                where: [1, 11, 2, 3],
            };
    }, 50);
    try {
        assert.equal(
            await run({
                ...third,
                bundle: async () => ({
                    ...(await bundle()),
                    map: MAP,
                    root: dir,
                }),
            }),
            1
        );
    } finally {
        clearInterval(rolled);
    }
    assert.equal(
        third.said.at(-1),
        [
            "live: draft 3 was rolled back in the open page; the last good version runs.",
            "TypeError: walker is undefined",
            "    at src/round.js:3:5",
            "    at src/world.js:1:3",
        ].join("\n")
    );
});

test("saving again and again: each draft's result is said when it comes, the reminder once", async () => {
    const dir = mkdtempSync(join(tmp, "game-"));
    const said = lines();
    const game = "sky-run/account-1";
    standin.state.drafts.delete(game);
    let save;
    const code = await liveDrafts({
        id: "sky-run",
        dir,
        site: standin.url,
        token: "test-token",
        waitMs: 400,
        everyMs: 20,
        commitOf: () => "",
        // The watcher: one bundle now, one for each later save.
        bundle: async (id, { onBundle }) => {
            save = (text) =>
                onBundle({
                    code: `export default () => "${text}"`,
                    modules: { "src/round.js": text },
                    map: MAP,
                    root: dir,
                });
            save("one");
        },
        ...said,
    });
    assert.equal(code, 0);
    const until = async (test) => {
        for (let i = 0; i < 100 && !test(); i++)
            await new Promise((r) => setTimeout(r, 20));
        assert.ok(test(), said.said.join("\n"));
    };
    // Nobody has the page open: said once, with the address.
    await until(() => said.said.some((line) => /no open page/.test(line)));
    // The page opens and takes the next save.
    save("two");
    await until(() => standin.state.drafts.get(game)?.version === 2);
    standin.state.drafts.get(game).status = {
        version: 2,
        state: "applied",
        ms: 61,
    };
    await until(() =>
        said.said.some((line) => /draft 2 is running .*61 ms/.test(line))
    );
    // A save that breaks: its error and the place, without stopping.
    save("three");
    await until(() => standin.state.drafts.get(game)?.version === 3);
    standin.state.drafts.get(game).status = {
        version: 3,
        state: "failed",
        ms: 2,
        error: "ReferenceError: lantern is not defined",
        where: [2, 3],
    };
    await until(() =>
        said.said.some((line) =>
            /draft 3 failed .*\nReferenceError: lantern is not defined\n {4}at src\/world\.js:1:3$/.test(
                line
            )
        )
    );
    // A draft nobody answers after the page was seen is not nagged about.
    save("four");
    await until(() => standin.state.drafts.get(game)?.version === 4);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(
        said.said.filter((line) => /no open page/.test(line)).length,
        1
    );
});

test("a game this account did not publish is refused, said plainly", async () => {
    const dir = mkdtempSync(join(tmp, "game-"));
    const said = lines();
    const code = await liveDrafts({
        id: "sky-run",
        dir,
        site: standin.url,
        token: "other-token",
        once: true,
        bundle: async () => ({ code: "export default 1", modules: {} }),
        commitOf: () => "",
        ...said,
    });
    assert.equal(code, 1);
    assert.match(said.said[0], /refused the draft: Unknown game/);
});

test("a swap said in one line, and a failed one with where it was thrown", () => {
    assert.equal(swapLine(null), null);
    assert.match(
        swapLine({ version: 4, state: "failed", ms: 0, error: "e" }),
        /draft 4 failed/
    );
    assert.equal(
        swapLine({ version: 4, state: "applied", ms: 12 }, ["src/a.js:1:1"]),
        "live: draft 4 is running in the open page (swapped in 12 ms)"
    );
    assert.equal(
        swapLine(
            {
                version: 5,
                state: "failed",
                ms: 0,
                error: "TypeError: x is undefined",
            },
            ["src/world.js:83:27", "src/game.js:647:17"]
        ),
        [
            "live: draft 5 failed in the open page; the last good version runs.",
            "TypeError: x is undefined",
            "    at src/world.js:83:27",
            "    at src/game.js:647:17",
        ].join("\n")
    );
});

// A source map written out by hand (version 3). Line 1 of the bundle: from
// column 0, src/round.js 1:1; from column 10, src/round.js 3:5. Line 2:
// from column 0, src/world.js 1:3; from column 5, code from no source.
const MAP = {
    version: 3,
    sources: ["src/round.js", "src/world.js"],
    mappings: "AAAA,UAEI;ACFF,K",
};

test("a place in a draft is found in the game's own files by the draft's map", () => {
    // Lines and columns count from 1, as a browser's stack counts them.
    assert.deepEqual(originalPlace(MAP, 1, 1), {
        source: "src/round.js",
        line: 1,
        column: 1,
    });
    assert.deepEqual(originalPlace(MAP, 1, 11), {
        source: "src/round.js",
        line: 3,
        column: 5,
    });
    // Between two marks: the one before.
    assert.deepEqual(originalPlace(MAP, 1, 40), {
        source: "src/round.js",
        line: 3,
        column: 5,
    });
    assert.deepEqual(originalPlace(MAP, 2, 3), {
        source: "src/world.js",
        line: 1,
        column: 3,
    });
    // Code the bundler wrote itself, a line past the end, no map at all.
    assert.equal(originalPlace(MAP, 2, 6), null);
    assert.equal(originalPlace(MAP, 9, 1), null);
    assert.equal(originalPlace(MAP, 0, 1), null);
    assert.equal(originalPlace(null, 1, 1), null);
});

test("an error's places: the game's own files, innermost first, else the innermost one", () => {
    const dir = "/work/sky-run";
    assert.deepEqual(sourcePlaces([1, 11, 2, 3], MAP, { dir }), [
        "src/round.js:3:5",
        "src/world.js:1:3",
    ]);
    // A map whose sources are named from the folder it was built in.
    const built = {
        ...MAP,
        sources: [
            "../../work/sky-run/src/round.js",
            "../../work/sky-run/node_modules/three/build/three.core.js?v=1",
        ],
    };
    assert.deepEqual(
        sourcePlaces([2, 3, 1, 11], built, { dir, root: "/tmp/draft" }),
        ["src/round.js:3:5"]
    );
    // Thrown only in a library: the innermost place is still worth saying.
    assert.deepEqual(sourcePlaces([2, 3], built, { dir, root: "/tmp/draft" }), [
        "node_modules/three/build/three.core.js:1:3",
    ]);
    // A page that said nothing, half a pair, a place the map does not know.
    assert.deepEqual(sourcePlaces(undefined, MAP, { dir }), []);
    assert.deepEqual(sourcePlaces([1], MAP, { dir }), []);
    assert.deepEqual(sourcePlaces([9, 9], MAP, { dir }), []);
    assert.deepEqual(sourcePlaces([1, 1], null, { dir }), []);
});
