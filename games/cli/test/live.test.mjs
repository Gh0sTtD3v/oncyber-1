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
    readMemory,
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

    // A draft the page rolled back: its error, and exit 1.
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
            };
    }, 50);
    try {
        assert.equal(await run(third), 1);
    } finally {
        clearInterval(rolled);
    }
    assert.match(
        third.said.at(-1),
        /draft 3 was rolled back .*\nTypeError: walker is undefined/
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

test("a swap said in one line", () => {
    assert.equal(swapLine(null), null);
    assert.match(
        swapLine({ version: 4, state: "failed", ms: 0, error: "e" }),
        /draft 4 failed/
    );
});
