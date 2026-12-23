/** @jest-environment jsdom */
import React, { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { VisitorSpeech } from "./VisitorSpeech";

const GAME = "toy";

function setup(messages: any[] = []) {
    const frame = createRef<HTMLDivElement>();
    const posted: Array<[string, any]> = [];
    const props = {
        game: GAME,
        active: true,
        messages,
        self: "me",
        selfName: "Rayan",
        selfPhoto: "/me.png",
        contacts: [{ id: "ada", name: "Ada", avatar: "/ada.png" }],
        frame,
        fromGame: (event: MessageEvent) => event.data?.trusted === true,
        post: (kind: string, data: any) => {
            posted.push([kind, data]);
        },
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    const again = (next: Partial<typeof props> = {}) =>
        act(() =>
            root.render(
                <>
                    <div ref={frame} />
                    <VisitorSpeech {...props} {...next} />
                </>
            )
        );
    again();
    frame.current.getBoundingClientRect = () =>
        ({ left: 100, top: 50, width: 1000, height: 500 } as DOMRect);
    const fromGame = (data: object, trusted = true) =>
        act(() => {
            window.dispatchEvent(
                new MessageEvent("message", { data: { ...data, trusted } })
            );
        });
    const layer = () =>
        container.querySelector<HTMLElement>("[data-visitor-speech]");
    return { posted, again, fromGame, layer };
}

describe("a visitor's chat line over their avatar in a game", () => {
    beforeAll(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    });
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(1_000_000);
    });
    afterEach(() => {
        jest.useRealTimers();
    });
    const frames = (ms: number) => act(() => jest.advanceTimersByTime(ms));
    const said = (sessionId: string, text: string) => ({
        sessionId,
        text,
        sentAt: Date.now(),
    });

    test("the game is told who, never what, and the line stands where it says", () => {
        const { posted, again, fromGame, layer } = setup();
        frames(50);
        // Nobody has written: the game hears nothing.
        expect(posted).toEqual([]);

        again({ messages: [said("me", "gm everyone")] });
        frames(50);
        expect(posted).toEqual([["speech", { ids: ["me"] }]]);
        expect(JSON.stringify(posted)).not.toContain("gm everyone");
        // Until the game says where the tag is, nothing is drawn.
        expect(layer().textContent).toBe("");

        // Only the game's frame can place a line.
        fromGame(
            {
                type: "oncyber:game:speech-at",
                at: [{ id: "me", x: 0.5, y: 0.4, scale: 120 }],
            },
            false
        );
        frames(50);
        expect(layer().textContent).toBe("");

        fromGame({
            type: "oncyber:game:speech-at",
            at: [
                { id: "me", x: 0.5, y: 0.4, scale: 120 },
                // Ada wrote nothing: no line can be put over her.
                { id: "ada", x: 0.2, y: 0.4, scale: 120 },
            ],
        });
        frames(50);
        expect(layer().textContent).toContain("gm everyone");
        expect(layer().textContent).toContain("Rayan");
        expect(layer().textContent).not.toContain("Ada");
        // In the frame's own rectangle: 100 + 0.5 * 1000, 50 + 0.4 * 500.
        expect(
            (layer().firstElementChild as HTMLElement).style.transform
        ).toContain("translate3d(600.00px, 250.00px, 0)");
    });

    test("who is speaking is said again for a game that listens late, and ends", () => {
        const { posted, again, layer } = setup();
        again({ messages: [said("ada", "hello")] });
        frames(50);
        expect(posted).toEqual([["speech", { ids: ["ada"] }]]);
        frames(1100);
        expect(posted.length).toBeGreaterThanOrEqual(2);
        expect(posted.at(-1)).toEqual(["speech", { ids: ["ada"] }]);
        // The line has had its time: the game's own tag comes back.
        frames(6000);
        expect(posted.at(-1)).toEqual(["speech", { ids: [] }]);
        expect(layer().textContent).toBe("");
        const count = posted.length;
        frames(3000);
        expect(posted).toHaveLength(count);
    });

    test("leaving the game clears the line", () => {
        const { posted, again, layer } = setup([]);
        again({ messages: [said("me", "bye")] });
        frames(50);
        again({ messages: [said("me", "bye")], active: false });
        expect(posted.at(-1)).toEqual(["speech", { ids: [] }]);
        expect(layer().textContent).toBe("");
    });
});
