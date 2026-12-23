// The game's side of the lobby's clips (src/motion.ts): asking the page
// for a set, hearing the answer, and going without where no page offers.
import assert from "node:assert/strict";
import test from "node:test";
import {
    MOTION_KIND,
    MOTION_SETS,
    connectMotion,
    readMotionClips,
} from "../src/motion.ts";
import { GAME_MESSAGE_PREFIX } from "../src/contract.ts";

const repo = new URL("../../../", import.meta.url);
const page = await import(
    new URL("frontend/features/games/motion/lobbyClips.ts", repo).href
);
const origin = "https://oncyber.example";
const clip = (name) => ({
    name,
    duration: 1,
    tracks: [
        {
            name: "mixamorigHips.quaternion",
            times: [0, 1],
            values: [0, 0, 0, 1, 0, 0, 0, 1],
        },
    ],
});

/** A game's window inside a page, or on its own. */
function frame({ embedded = true } = {}) {
    const handlers = new Set();
    const sent = [];
    const parent = { postMessage: (message, to) => sent.push({ message, to }) };
    const win = {
        location: { origin },
        addEventListener: (_, handler) => handlers.add(handler),
        removeEventListener: (_, handler) => handlers.delete(handler),
    };
    win.parent = embedded ? parent : win;
    const deliver = (data, from = {}) =>
        handlers.forEach((handler) =>
            handler({ source: parent, origin, data, ...from })
        );
    return { win, sent, deliver, handlers };
}
const tick = () => new Promise((done) => setTimeout(done, 0));

test("the game and the page name the sets the same", () => {
    assert.deepEqual([...MOTION_SETS], [...page.MOTION_SETS]);
});

test("a set is asked for once and answered by its nonce", async () => {
    const { win, sent, deliver } = frame();
    const motion = connectMotion({ window: win, offered: true });
    const first = motion.clips("locomotion");
    const second = motion.clips("locomotion");
    await tick();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, origin);
    assert.deepEqual(sent[0].message, {
        type: GAME_MESSAGE_PREFIX + MOTION_KIND,
        set: "locomotion",
        nonce: 1,
    });
    // Another answer's nonce is not this one's.
    deliver({
        type: GAME_MESSAGE_PREFIX + MOTION_KIND,
        nonce: 7,
        clips: { IDLE: clip("IDLE") },
    });
    deliver({
        type: GAME_MESSAGE_PREFIX + MOTION_KIND,
        nonce: 1,
        clips: { IDLE: clip("IDLE"), WALK: clip("WALK") },
    });
    assert.deepEqual(Object.keys(await first), ["IDLE", "WALK"]);
    assert.equal(await second, await first);
});

test("a page that never offered is not asked, and neither is no page", async () => {
    const silent = frame();
    const unoffered = connectMotion({
        window: silent.win,
        offered: () => Promise.resolve(false),
    });
    assert.equal(await unoffered.clips("locomotion"), null);
    assert.equal(silent.sent.length, 0);
    const alone = frame({ embedded: false });
    const standalone = connectMotion({ window: alone.win, offered: true });
    assert.equal(standalone.available, false);
    assert.equal(await standalone.clips("emotes"), null);
    assert.equal(alone.handlers.size, 0);
});

test("the offer is asked for when the first set is wanted, not before", async () => {
    const { win, sent } = frame();
    let asked = 0;
    const motion = connectMotion({
        window: win,
        offered: () => (asked++, true),
    });
    assert.equal(asked, 0);
    void motion.clips("emotes");
    await tick();
    assert.equal(asked, 1);
    assert.equal(sent[0].message.set, "emotes");
});

test("a null answer, a late page and a stranger all leave the game without", async () => {
    const { win, sent, deliver } = frame();
    const motion = connectMotion({ window: win, offered: true, timeoutMs: 20 });
    const refused = motion.clips("locomotion");
    await tick();
    // Not the page: another window, and another origin.
    deliver(
        {
            type: GAME_MESSAGE_PREFIX + MOTION_KIND,
            nonce: 1,
            clips: { IDLE: clip("IDLE") },
        },
        { source: {} }
    );
    deliver(
        {
            type: GAME_MESSAGE_PREFIX + MOTION_KIND,
            nonce: 1,
            clips: { IDLE: clip("IDLE") },
        },
        { origin: "https://elsewhere.example" }
    );
    deliver({ type: GAME_MESSAGE_PREFIX + MOTION_KIND, nonce: 1, clips: null });
    assert.equal(await refused, null);
    // A set the page could not hand over may be asked for again.
    const late = motion.clips("locomotion");
    await tick();
    assert.equal(sent.length, 2);
    assert.equal(await late, null); // the page stayed silent: timed out
    motion.dispose();
});

test("only clips the kit could play are read", () => {
    assert.equal(readMotionClips(null), null);
    assert.equal(readMotionClips([clip("IDLE")]), null);
    assert.equal(readMotionClips({}), null);
    assert.equal(readMotionClips({ idle: clip("idle") }), null);
    const read = readMotionClips({
        IDLE: clip("IDLE"),
        EMPTY: { name: "EMPTY", duration: 1, tracks: [] },
        STILL: { name: "STILL", duration: 0, tracks: clip("x").tracks },
        TEXT: {
            name: "TEXT",
            duration: 1,
            tracks: [{ name: "a.b", times: [0], values: ["1"] }],
        },
        JUMP_2: { ...clip("whatever"), blendMode: 2500 },
    });
    assert.deepEqual(Object.keys(read), ["IDLE", "JUMP_2"]);
    // A clip goes by the name it was handed over under.
    assert.equal(read.JUMP_2.name, "JUMP_2");
    assert.equal(read.JUMP_2.blendMode, 2500);
});
