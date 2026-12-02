import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createMoves, matchMoves, moveWords } from "../src/moves.ts";

const file = (name) =>
    readFileSync(new URL(`./fixtures/kimodo/${name}`, import.meta.url));
const catalogue = {
    version: 1,
    moves: [
        {
            id: "run-leap",
            prompt: "A person runs forward and then leaps over an obstacle in front of them.",
            tags: ["traversal"],
            file: "run-leap.npz",
            duration: 2,
        },
        {
            id: "pick-up",
            prompt: "A person picks up an object in front of them with two hands and places it to the left side",
            tags: ["bowling"],
            file: "pick-up.npz",
            duration: 1.5,
        },
    ],
};

test("words that carry the motion: filler dropped, synonyms folded", () => {
    assert.deepEqual(
        moveWords("A person sprints and then LEAPS over the wall!"),
        ["run", "jump", "over", "wall"]
    );
});

test("a request finds the library's closest move by what it does", () => {
    const leap = matchMoves(
        { name: "HURDLE", prompt: "running and jumping over an obstacle" },
        catalogue
    );
    assert.equal(leap[0].entry.id, "run-leap");
    const lift = matchMoves(
        {
            name: "BALL",
            prompt: "grab the ball in front with two hands",
            tags: ["bowling"],
        },
        catalogue
    );
    assert.equal(lift[0].entry.id, "pick-up");
    // Nothing alike: no match, not a wrong one.
    assert.equal(
        matchMoves({ name: "X", prompt: "swim breaststroke" }, catalogue)
            .length,
        0
    );
});

test("embeddings decide when both sides have them", () => {
    const withVectors = {
        version: 1,
        moves: [
            { ...catalogue.moves[0], vector: [1, 0] },
            { ...catalogue.moves[1], vector: [0, 1] },
        ],
    };
    const got = matchMoves(
        { name: "X", prompt: "runs and leaps", vector: [0.1, 0.9] },
        withVectors
    );
    assert.equal(got[0].entry.id, "pick-up");
});

test("a game gets the closest move at once and the one made for it when ready", async () => {
    const seen = [];
    let asked = null;
    const moves = createMoves({
        catalogue,
        load: async (name) => file(name),
        generate: async (request) => {
            asked = request;
            return {
                id: "made-1",
                prompt: request.prompt,
                file: "run-leap.npz",
                duration: 2,
            };
        },
        onMove: (move) => seen.push(move),
    });
    const first = await moves.need([
        {
            name: "PICK",
            prompt: "pick up the bowling ball with two hands",
            travel: 10, // the stand-in "made" move is a running leap
        },
    ]);
    // Borrowed from the library straight away, under the game's own name.
    assert.equal(first[0].name, "PICK");
    assert.equal(first[0].id, "pick-up");
    assert.equal(first[0].exact, false);
    assert.equal(first[0].clip.name, "PICK");
    await moves.settled();
    // Not close enough to be the move itself, so one was asked for and swapped in.
    assert.equal(asked.name, "PICK");
    assert.deepEqual(
        seen.map((m) => [m.id, m.exact]),
        [
            ["pick-up", false],
            ["made-1", true],
        ]
    );
});

test("a close match is the move: nothing is generated", async () => {
    let asked = 0;
    const moves = createMoves({
        catalogue,
        load: async (name) => file(name),
        generate: async () => (asked++, null),
        onMove() {},
    });
    const got = await moves.need([
        { name: "LEAP", prompt: catalogue.moves[0].prompt },
    ]);
    await moves.settled();
    assert.equal(got[0].exact, true);
    assert.equal(asked, 0);
});

test("a made move that misses the game's pins is refused; a move with no match is reported", async () => {
    const seen = [];
    const moves = createMoves({
        catalogue,
        load: async (name) => file(name),
        generate: async (request) =>
            request.name === "SWIM"
                ? null
                : {
                      id: "made-2",
                      prompt: request.prompt,
                      file: "pick-up.npz",
                      duration: 1.5,
                  },
        onMove: (move) => seen.push(move.id),
    });
    await moves.need([
        {
            name: "REACH",
            prompt: "pick up an object with two hands",
            pins: [{ joint: "rightHand", time: 1, at: [3, 3, 3] }],
        },
        { name: "SWIM", prompt: "swim breaststroke" },
    ]);
    await moves.settled();
    // The borrowed move plays; the made one missed its pin and never arrives.
    assert.deepEqual(seen, ["pick-up"]);
    assert.deepEqual(moves.missing, ["SWIM"]);
});

test("paceMove plays each stretch at its own speed and moves the moments with it", async () => {
    const { paceMove } = await import("../src/moves.ts");
    const times = Array.from({ length: 61 }, (_, i) => i / 30); // 2 s
    const move = {
        clip: {
            name: "BOWL",
            duration: 2,
            tracks: [{ name: "a.quaternion", times, values: [] }],
        },
        contacts: { left: [[0, 0.25]], right: [[0.75, 1]] },
        moments: {
            top: {
                name: "top",
                time: 1,
                at: [0, 1, -0.4],
                velocity: [0, 0, 0],
            },
            release: {
                name: "release",
                time: 1.5,
                at: [0.2, 0.3, 0.4],
                velocity: [0, 1, 6],
            },
        },
    };
    // A hard bowl: a slower wind-up, then the swing at twice the speed.
    const hard = paceMove(
        move,
        [{ to: "top", speed: 0.8 }, { to: "release", speed: 2 }, { speed: 1 }],
        { blend: 0 }
    );
    const near = (a, b, e = 1e-3) =>
        assert.ok(Math.abs(a - b) < e, `${a} ~ ${b}`);
    near(hard.moments.top.time, 1.25);
    near(hard.moments.release.time, 1.5);
    near(hard.clip.duration, 2);
    near(hard.at(1.25), 1.375);
    assert.deepEqual(
        hard.contacts.left.map((r) => r.map((t) => +t.toFixed(2))),
        [[0, 0.31]]
    );
    // Key times stay in order, one per key, the values untouched.
    const t = hard.clip.tracks[0].times;
    assert.equal(t.length, 61);
    for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1]);
    // The ball leaves faster on a faster swing.
    const eased = paceMove(move, [
        { to: "top", speed: 1 },
        { to: 1.8, speed: 2 },
        { speed: 1 },
    ]);
    near(eased.moments.release.velocity[2], 12);
    // The speed eases between stretches: no key interval jumps in length.
    const e = eased.clip.tracks[0].times;
    const steps = e.slice(1).map((x, i) => x - e[i]);
    for (let i = 1; i < steps.length; i++)
        assert.ok(
            steps[i - 1] / steps[i] < 1.5 && steps[i] / steps[i - 1] < 1.5
        );
    assert.throws(() => paceMove(move, [{ to: "impact", speed: 2 }]), /impact/);
});

test("a made move that walks to the action is refused: moves stay in place by default", async () => {
    const seen = [];
    const moves = createMoves({
        catalogue,
        load: async (name) => file(name),
        generate: async (request) => ({
            id: "made-2",
            prompt: request.prompt,
            file: "run-leap.npz",
            duration: 2,
        }),
        onMove: (move) => seen.push(move.id),
    });
    await moves.need([{ name: "BOWL", prompt: "bowl a ball underhand" }]);
    await moves.settled();
    assert.ok(!seen.includes("made-2"));
});
