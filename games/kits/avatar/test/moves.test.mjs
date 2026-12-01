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
        { name: "PICK", prompt: "pick up the bowling ball with two hands" },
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
