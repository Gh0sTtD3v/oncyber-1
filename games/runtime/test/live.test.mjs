// Live editing (src/live.ts): a new version takes over the running game's
// state through the lifecycle, and bad code never stays.
import assert from "node:assert/strict";
import test from "node:test";
import { LiveSession } from "../src/live.ts";

const options = (swaps) => ({
    manifest: {
        input: { jump: { keyboard: ["Space"] } },
        assets: [],
        capabilities: [],
    },
    graphics: {},
    services: {
        identity: { id: "visitor", name: "R" },
        asset: async () => new ArrayBuffer(0),
        call: async () => null,
    },
    sendUI() {},
    onSwap: (swap) => swaps.push(swap),
});

/** A game whose score counts frames, from `step` a frame; `breaks` says where it throws. */
const version =
    (name, step = 1, breaks = "") =>
    () => {
        const game = { name, score: 0, disposed: false };
        versions.push(game);
        return {
            async prepare() {
                if (breaks === "prepare") throw new Error(`${name} prepare`);
            },
            enter() {},
            update() {
                if (breaks === "update") throw new Error(`${name} update`);
                game.score += step;
            },
            suspend: () => ({ score: game.score }),
            restore(state) {
                if (breaks === "restore") throw new Error(`${name} restore`);
                game.score = state.score;
            },
            dispose() {
                game.disposed = true;
            },
            inspect: () => ({ name, score: game.score }),
        };
    };
let versions = [];
const settle = async (live) => {
    for (let i = 0; i < 20 && live.swapping; i++)
        await new Promise((r) => setTimeout(r, 1));
};
const play = (live, frames) => {
    for (let i = 0; i < frames; i++) live.tick(1 / 60);
};
const start = async (swaps) => {
    versions = [];
    const live = new LiveSession(version("v0"), options(swaps));
    await live.prepare();
    await live.enter({
        avatar: { id: "a", position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        camera: {
            position: [0, 0, 0],
            target: [0, 0, 0],
            fov: 50,
            mode: "third",
        },
        party: [],
    });
    play(live, 5);
    return live;
};

test("a new version carries on from the running one's state", async () => {
    const swaps = [];
    const live = await start(swaps);
    live.swap(version("v1", 10), "1");
    await settle(live);
    assert.equal(live.version, "1");
    assert.equal(live.inspect().name, "v1");
    assert.equal(live.inspect().score, 5);
    play(live, 2);
    assert.equal(live.inspect().score, 25);
    assert.equal(versions[0].disposed, true);
    assert.equal(swaps[0].state, "applied");
});

test("a version that fails to start never runs; the old one carries on", async () => {
    const swaps = [];
    const live = await start(swaps);
    live.swap(version("bad", 1, "prepare"), "2");
    await settle(live);
    assert.equal(live.version, "");
    assert.equal(live.inspect().name, "v0");
    assert.equal(live.inspect().score, 5);
    assert.equal(live.phase, "entered");
    assert.equal(swaps[0].state, "failed");
    assert.match(swaps[0].error, /bad prepare/);
});

test("a version that throws on trial is rolled back with the state it had", async () => {
    const swaps = [];
    const live = await start(swaps);
    live.swap(version("throws", 1, "update"), "3");
    await settle(live);
    play(live, 1);
    await settle(live);
    assert.equal(live.inspect().name, "v0");
    assert.equal(live.inspect().score, 5);
    assert.deepEqual(
        swaps.map((s) => s.state),
        ["applied", "rolled-back"]
    );
});

test("the newest waiting version wins", async () => {
    const swaps = [];
    const live = await start(swaps);
    live.swap(version("a"), "a");
    live.swap(version("b"), "b");
    live.swap(version("c"), "c");
    await settle(live);
    await settle(live);
    assert.equal(live.version, "c");
    assert.ok(swaps.every((s) => s.state === "applied"));
    assert.ok(swaps.length <= 2);
});

test("a swap before the visit has entered waits for it", async () => {
    versions = [];
    const swaps = [];
    const live = new LiveSession(version("v0"), options(swaps));
    live.swap(version("early"), "e");
    await live.prepare();
    assert.equal(live.version, "");
    await live.enter({
        avatar: { id: "a", position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        camera: {
            position: [0, 0, 0],
            target: [0, 0, 0],
            fov: 50,
            mode: "third",
        },
        party: [],
    });
    await settle(live);
    assert.equal(live.version, "e");
});

test("a kept value is made once and handed to every version", async () => {
    const { kept } = await import("../src/live.ts");
    let made = 0;
    const one = kept("test-renderer", () => ({ n: ++made }));
    const two = kept("test-renderer", () => ({ n: ++made }));
    assert.equal(one, two);
    assert.equal(made, 1);
});
