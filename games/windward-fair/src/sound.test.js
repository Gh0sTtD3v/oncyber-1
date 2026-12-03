import test from "node:test";
import assert from "node:assert/strict";
import { createSound } from "./sound.js";

function fakeMixer() {
    const oscs = [],
        nodes = [],
        changes = new Set();
    const param = () => ({
        value: 0,
        setValueAtTime() {},
        exponentialRampToValueAtTime() {},
        setTargetAtTime() {},
    });
    const node = (extras = {}) => {
        const n = {
            connect(to) {
                this.target = to;
                return to;
            },
            disconnect() {
                this.disconnected = true;
            },
            ...extras,
        };
        nodes.push(n);
        return n;
    };
    const ctx = {
        currentTime: 1,
        sampleRate: 100,
        createBuffer: (_, length) => ({
            getChannelData: () => new Float32Array(length),
        }),
        createGain: () => node({ gain: param() }),
        createBufferSource: () => node({ start() {}, stop() {} }),
        createBiquadFilter: () => node({ frequency: param(), Q: param() }),
        createOscillator: () => {
            const n = node({
                frequency: param(),
                start(t) {
                    this.started = t;
                },
                stop() {},
            });
            oscs.push(n);
            return n;
        },
    };
    return {
        context: ctx,
        output: {},
        audible: true,
        oscs,
        nodes,
        changes,
        onChange(cb) {
            changes.add(cb);
            return () => changes.delete(cb);
        },
    };
}

test("countdown, go and results fire once per transition; every node is released", () => {
    const m = fakeMixer(),
        s = createSound(m);
    const state = {
        phase: "lobby",
        game: null,
        remaining: 0,
        round: {},
        frame: 0,
        roundNumber: 0,
    };
    const p = { id: "a", color: 0xf00, score: 0 };
    const play = (phase, remaining) => {
        const start = m.oscs.length;
        Object.assign(state, { phase, remaining, frame: state.frame + 1 });
        s.update(state, p, 1 / 60);
        return m.oscs.slice(start);
    };
    assert.equal(play("lobby", 0).length, 2);
    assert.equal(play("countdown", 3).length, 1);
    assert.equal(play("countdown", 2.8).length, 0);
    assert.equal(play("countdown", 2).length, 1);
    assert.equal(play("countdown", 1).length, 1);
    const go = play("playing", 35);
    assert.equal(go.length, 4);
    assert.ok(go[2].started > go[0].started);
    assert.equal(play("playing", 34.9).length, 0);
    const notes = play("results", 0);
    assert.equal(notes.length, 8);
    assert.equal(notes[6].started, m.context.currentTime + 0.33);
    assert.equal(play("results", 0).length, 0);
    s.dispose();
    s.dispose();
    assert.equal(
        m.nodes.every((n) => n.disconnected),
        true
    );
    assert.equal(m.changes.size, 0);
});

test("cue deduplication tracks local actions and per-arena scores; mute discards past events", () => {
    const m = fakeMixer(),
        s = createSound(m);
    const p = { id: "a", score: 0, action: "run" };
    const state = {
        phase: "playing",
        game: "ribbon",
        roundNumber: 1,
        frame: 0,
        round: { runners: { a: { bumps: 0, clears: 0 } } },
    };
    const update = () => {
        const before = m.oscs.length;
        state.frame++;
        s.update(state, p, 1 / 60);
        return m.oscs.length - before;
    };
    update();
    p.action = "jump";
    assert.equal(update(), 1);
    assert.equal(update(), 0);
    state.round.runners.a.clears++;
    assert.equal(update(), 2);
    p.action = "stumble";
    state.round.runners.a.bumps++;
    assert.equal(update(), 1);
    state.game = "bells";
    state.round = { hits: [0, 1, 0] };
    update();
    p.action = "strike";
    p.score++;
    assert.equal(update(), 3);
    assert.equal(update(), 0);
    state.game = "kites";
    state.round = {};
    update();
    p.action = "dash";
    assert.equal(update(), 1);
    p.score++;
    assert.equal(update(), 4);
    m.audible = false;
    p.score++;
    assert.equal(update(), 0);
    m.audible = true;
    assert.equal(update(), 0);
    for (let i = 0; i < 100; i++) s.select();
    assert.ok(m.oscs.filter((osc) => !osc.disconnected).length <= 18);
    s.dispose();
});

test("a missing native audio device is supported", () => {
    const s = createSound();
    s.select();
    s.update({}, null, 0);
    s.dispose();
});
