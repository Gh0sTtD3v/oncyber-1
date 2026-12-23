import test from "node:test";
import assert from "node:assert/strict";
import { connectTownsfolk } from "../src/townsfolk.ts";

test("nearby cast, movement deduplication, trusted acting cues and leaving", () => {
    const sent = [];
    const parent = { postMessage: (...v) => sent.push(v) };
    const origin = "https://oncyber.io";
    const win = Object.assign(new EventTarget(), {
        location: new URL(origin),
        innerWidth: 800,
        innerHeight: 600,
        parent,
    });
    const link = connectTownsfolk({ window: win });
    const cue = (cast, source = parent, site = origin) =>
        win.dispatchEvent(
            Object.assign(new Event("message"), {
                origin: site,
                source,
                data: {
                    type: "oncyber:game:character-cue",
                    cast,
                    phase: "speaking",
                    beat: true,
                    bubble: true,
                },
            })
        );
    link.offer("gate", 0.4, 0.2);
    link.offer("gate", 0.4, 0.2);
    assert.equal(sent.length, 1);
    assert.equal(sent[0][1], origin);
    link.open();
    assert.equal(sent[1][0].open, true);
    cue("gate", {});
    cue("gate", parent, "null");
    cue("boats");
    assert.equal(link.phase, "idle");
    cue("gate");
    assert.equal(link.phase, "speaking");
    assert.equal(link.beat, 1);
    assert.equal(link.bubbleVisible, true);
    link.offer("boats", 0.5, 0.2);
    assert.equal(link.bubbleVisible, false);
    assert.equal(link.phase, "idle");
    link.dispose();
    cue("boats");
    assert.equal(link.phase, "idle");
    assert.equal(sent.at(-1)[0].cast, "");
});

test("a glance can't open a conversation, regaining focus is immediate", () => {
    const sent = [];
    const parent = { postMessage: (d) => sent.push(d) };
    const win = Object.assign(new EventTarget(), {
        location: new URL("https://oncyber.io"),
        innerWidth: 900,
        innerHeight: 600,
        parent,
    });
    const link = connectTownsfolk({ window: win });
    link.offer("gate", 0.5, 0.5, { facing: false });
    link.open();
    assert.equal(sent.length, 1);
    link.offer("gate", 0.5, 0.5, {
        facing: true,
        activity: "dance",
        inWorldTag: true,
    });
    link.open();
    assert.equal(sent.at(-1).open, true);
    assert.equal(sent.at(-1).activity, "dance");
    assert.equal(sent.at(-1).inWorldTag, true);
    assert.equal(sent.at(-1).talkWidth, undefined);
    const inline = {
        facing: true,
        activity: "dance",
        inWorldTag: true,
        talkWidth: 7.25,
    };
    const before = sent.length;
    link.offer("gate", 0.5, 0.5, inline);
    link.offer("gate", 0.5, 0.5, inline);
    assert.equal(sent.length, before + 1, "only the pill width changed");
    assert.equal(sent.at(-1).talkWidth, 7.25);
    link.open();
    assert.equal(sent.at(-1).talkWidth, 7.25);
    link.dispose();
});
