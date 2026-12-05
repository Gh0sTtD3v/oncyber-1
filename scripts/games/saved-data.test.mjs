// What the check says about a game's `saved` block before the game runs:
// in the repository the keys must be synced to the page's list; outside it
// the game is a published one, and every key the site will not keep for a
// published game is a finding (docs/games/saved-data.md, "Published games").
import assert from "node:assert/strict";
import { test } from "node:test";
import { publishedSavedFindings, savedStaticFindings } from "./saved-data.mjs";

const visitor = (more = {}) => ({
    scope: "visitor",
    stateVersion: 1,
    maxBytes: 64,
    sample: { best: 3 },
    ...more,
});

/** `run` as the check runs it for a game outside the repository. */
async function outside(run) {
    const before = process.env.ONCYBER_GAME_DIR;
    process.env.ONCYBER_GAME_DIR = "/tmp/not-in-the-repository";
    try {
        return await run();
    } finally {
        if (before === undefined) delete process.env.ONCYBER_GAME_DIR;
        else process.env.ONCYBER_GAME_DIR = before;
    }
}

test("outside the repository: a visitor's own key within the limits passes, with no file to sync", async () => {
    const findings = await outside(() =>
        savedStaticFindings({
            id: "moon-yard",
            manifest: { saved: { best: visitor() } },
        })
    );
    assert.deepEqual(findings, []);
});

test("outside the repository: each key a published game cannot keep is a finding that says what to do", async () => {
    const findings = await outside(() =>
        savedStaticFindings({
            id: "moon-yard",
            manifest: {
                saved: {
                    best: visitor(),
                    tally: visitor({ scope: "game" }),
                    format: visitor({ scope: "party" }),
                    save: visitor({ maxBytes: 64 * 1024 }),
                },
            },
        })
    );
    assert.deepEqual(
        findings.map((finding) => finding.code),
        ["SAVED_NOT_KEPT", "SAVED_NOT_KEPT", "SAVED_NOT_KEPT"]
    );
    const [tally, format, save] = findings.map((finding) => finding.message);
    assert.match(
        tally,
        /^key "tally": a published game keeps visitor keys only/
    );
    assert.match(tally, /never save: make it a visitor key/);
    assert.match(tally, /docs\/games\/saved-data\.md, "Published games"/);
    assert.match(format, /^key "format".*scope is party/);
    assert.match(save, /^key "save".*at most 16384 bytes.*65536/);
});

test("in the repository the same keys are held to the page's list, not to a published game's limits", async () => {
    const findings = await savedStaticFindings({
        id: "no-such-game",
        manifest: { saved: { tally: visitor({ scope: "game" }) } },
    });
    assert.deepEqual(
        findings.map((finding) => finding.code),
        ["SAVED_NOT_SYNCED"]
    );
});

test("a malformed declaration is one finding, not two", async () => {
    const findings = await outside(() =>
        savedStaticFindings({
            id: "moon-yard",
            manifest: { saved: { Best: visitor() } },
        })
    );
    assert.deepEqual(
        findings.map((finding) => finding.code),
        ["SAVED_DECLARATION"]
    );
    assert.deepEqual(publishedSavedFindings({ dropped: [] }), []);
});
