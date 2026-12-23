import { SPEECH_SHOW_MS } from "@features/lobby/speechBubbles";
import {
    readSpeechAnchors,
    speechIds,
    visitorLines,
    SPEECH_MAX,
} from "./speechAnchors";

const NOW = 1_000_000;
const line = (sessionId: string, text: string, ago = 0, to?: string) => ({
    sessionId,
    text,
    sentAt: NOW - ago,
    recipientId: to,
});

describe("whose chat line stands over their avatar in a game", () => {
    const here = (id: string) => ["me", "ada", "bo"].includes(id);

    test("the newest public line of each person in the room", () => {
        const lines = visitorLines(
            [
                line("me", "gm", 3000),
                line("me", "come", 100),
                line("ada", "hello", 500),
                // Carried from the lobby: nobody to stand over.
                line("lobby", "before the trip", 200),
                // A private line is never shown in the world.
                line("bo", "psst", 100, "me"),
                // Not in the room (a character, someone who left).
                line("staff:gate", "welcome", 100),
                // Long gone.
                line("ada", "old", SPEECH_SHOW_MS + 1),
            ],
            here,
            NOW
        );
        expect(lines).toEqual({
            me: { text: "come", at: NOW - 100 },
            ada: { text: "hello", at: NOW - 500 },
        });
        expect(speechIds(lines)).toEqual(["ada", "me"]);
    });

    test("a crowd talking at once keeps the newest lines", () => {
        const crowd = Array.from({ length: SPEECH_MAX + 6 }, (_, i) =>
            line(`p${i}`, "hi", i * 10)
        );
        const lines = visitorLines(crowd, () => true, NOW);
        expect(Object.keys(lines)).toHaveLength(SPEECH_MAX);
        expect(lines.p0).toBeTruthy();
        expect(lines[`p${SPEECH_MAX + 5}`]).toBeUndefined();
    });
});

describe("where the game says the speakers' name tags are", () => {
    const speaking = (id: string) => id === "me" || id === "ada";

    test("a place per person the page asked about, nothing else", () => {
        const anchors = readSpeechAnchors(
            {
                at: [
                    { id: "me", x: 0.5, y: 0.3, scale: 120 },
                    { id: "me", x: 0.9, y: 0.9, scale: 120 },
                    // Said nothing: a game cannot put a line over them.
                    { id: "bo", x: 0.5, y: 0.3, scale: 120 },
                    { id: "ada", x: Infinity, y: 0.3, scale: 120 },
                    null,
                ],
            },
            speaking
        );
        expect([...anchors]).toEqual([["me", { x: 0.5, y: 0.3, scale: 120 }]]);
    });

    test("off screen, unscaled and malformed places are dropped", () => {
        const read = (point: object) =>
            readSpeechAnchors({ at: [{ id: "me", ...point }] }, speaking).size;
        expect(read({ x: 0.5, y: 0.5, scale: 100 })).toBe(1);
        expect(read({ x: 1.5, y: 0.5, scale: 100 })).toBe(0);
        expect(read({ x: 0.5, y: -0.5, scale: 100 })).toBe(0);
        expect(read({ x: 0.5, y: 0.5, scale: 0 })).toBe(0);
        expect(read({ x: "0.5", y: 0.5, scale: 100 })).toBe(0);
        expect(readSpeechAnchors({ at: "everyone" }, speaking).size).toBe(0);
        expect(readSpeechAnchors(null, speaking).size).toBe(0);
    });
});
