import test from "node:test";
import assert from "node:assert/strict";
import {
    cleanSpeechPoints,
    connectSpeech,
    readSpeechIds,
    SPEECH_MAX,
} from "../src/speech.ts";

function frame() {
    const sent = [];
    const parent = { postMessage: (...v) => sent.push(v) };
    const origin = "https://oncyber.io";
    const win = Object.assign(new EventTarget(), {
        location: new URL(origin),
        parent,
    });
    const say = (data, source = parent, site = origin) =>
        win.dispatchEvent(
            Object.assign(new Event("message"), {
                origin: site,
                source,
                data,
            })
        );
    return { sent, parent, origin, win, say };
}

test("the game hears who is speaking, never what was said", () => {
    assert.deepEqual(
        readSpeechIds({ type: "oncyber:game:speech", ids: ["a", "a", 3, ""] }),
        ["a"]
    );
    assert.equal(
        readSpeechIds({ type: "oncyber:game:talking", ids: [] }),
        null
    );
    assert.equal(readSpeechIds({ type: "oncyber:game:speech" }), null);
    const many = Array.from({ length: 80 }, (_, i) => `p${i}`);
    assert.equal(
        readSpeechIds({ type: "oncyber:game:speech", ids: many }).length,
        SPEECH_MAX
    );
});

test("tags are reported for the people speaking, once per change", () => {
    const { sent, origin, win, say } = frame();
    let redrawn = 0;
    const speech = connectSpeech({ window: win, redraw: () => redrawn++ });
    const tag = { id: "a", x: 0.5, y: 0.25, scale: 120 };
    // Nobody is speaking: nothing is sent, not even "nobody".
    speech.place([tag]);
    assert.equal(sent.length, 0);
    // Only the page can say who speaks.
    say({ type: "oncyber:game:speech", ids: ["a"] }, {});
    say({ type: "oncyber:game:speech", ids: ["a"] }, undefined, "null");
    assert.equal(speech.speaking("a"), false);
    say({ type: "oncyber:game:speech", ids: ["a"] });
    assert.equal(speech.speaking("a"), true);
    assert.equal(speech.any, true);
    assert.equal(redrawn, 1);
    speech.place([tag, { id: "b", x: 0.1, y: 0.1, scale: 90 }]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0][1], origin);
    assert.deepEqual(sent[0][0], {
        type: "oncyber:game:speech-at",
        at: [tag],
    });
    // The same frame again says nothing; a move does.
    speech.place([tag]);
    assert.equal(sent.length, 1);
    speech.place([{ ...tag, x: 0.51 }]);
    assert.equal(sent.length, 2);
    // The page asks again (it repeats who speaks): the places are said again.
    say({ type: "oncyber:game:speech", ids: ["a"] });
    speech.place([{ ...tag, x: 0.51 }]);
    speech.place([{ ...tag, x: 0.51 }]);
    assert.equal(sent.length, 3);
    // Out of view: one empty list, then silence.
    speech.place([]);
    speech.place([]);
    assert.equal(sent.length, 4);
    assert.deepEqual(sent[3][0].at, []);
    // The line is over.
    speech.place([tag]);
    say({ type: "oncyber:game:speech", ids: [] });
    assert.equal(speech.speaking("a"), false);
    speech.place([tag]);
    assert.deepEqual(sent.at(-1)[0].at, []);
    const count = sent.length;
    speech.dispose();
    say({ type: "oncyber:game:speech", ids: ["a"] });
    assert.equal(speech.speaking("a"), false);
    speech.place([tag]);
    assert.equal(sent.length, count);
});

test("leaving while a line is up clears it", () => {
    const { sent, win, say } = frame();
    const speech = connectSpeech({ window: win });
    say({ type: "oncyber:game:speech", ids: ["a"] });
    speech.place([{ id: "a", x: 0.5, y: 0.5, scale: 100 }]);
    speech.dispose();
    assert.deepEqual(sent.at(-1)[0].at, []);
});

test("points that could not be drawn are left out", () => {
    const good = { id: "a", x: 0.123456, y: 0.5, scale: 100.04 };
    assert.deepEqual(
        cleanSpeechPoints([
            good,
            { ...good },
            { id: "b", x: NaN, y: 0, scale: 1 },
            { id: "c", x: 2, y: 0.5, scale: 100 },
            { id: "d", x: 0.5, y: 0.5, scale: 0 },
            { id: "bad id", x: 0.5, y: 0.5, scale: 100 },
            null,
        ]),
        [{ id: "a", x: 0.1235, y: 0.5, scale: 100 }]
    );
    assert.deepEqual(cleanSpeechPoints("no"), []);
    assert.deepEqual(
        cleanSpeechPoints([good], (id) => id !== "a"),
        []
    );
});

test("outside a page nothing is posted", () => {
    const sent = [];
    const win = Object.assign(new EventTarget(), {
        location: new URL("https://oncyber.io"),
    });
    win.parent = win;
    win.postMessage = (...v) => sent.push(v);
    const speech = connectSpeech({ window: win });
    speech.place([{ id: "a", x: 0.5, y: 0.5, scale: 100 }]);
    speech.dispose();
    assert.equal(sent.length, 0);
});
