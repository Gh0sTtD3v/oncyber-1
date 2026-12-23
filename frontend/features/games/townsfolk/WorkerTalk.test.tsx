/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useWorkerTalk } from "./WorkerTalk";

const mockSay = jest.fn();
jest.mock("@api/townsfolk/_api", () => ({
    __esModule: true,
    default: { opts: () => ({ say: mockSay }) },
}));
jest.mock("@features/content-host/ExperienceShell", () => ({
    ExperienceIcon: () => null,
}));

test("only a direct local turn goes to the worker, and leaving cancels a delayed reply", async () => {
    const root = createRoot(document.createElement("div"));
    const sendMessage = jest.fn(() => true),
        post = jest.fn();
    let staff: ReturnType<typeof useWorkerTalk>;
    let finish: (reply: object) => void;
    const room = {
        sessionId: "",
        status: "connected" as const,
        players: [],
        messages: [],
        sendMessage,
    };
    function Page() {
        staff = useWorkerTalk({
            active: true,
            blocked: false,
            account: "me",
            conversation: room,
            showChat: jest.fn(),
            speaking: jest.fn(),
            roomMic: false,
            chatOpen: false,
            fromGame: (e) => e.source === window,
            post,
        });
        return staff.node;
    }
    const near = (cast: string, facing = true) =>
        act(() => {
            window.dispatchEvent(
                new MessageEvent("message", {
                    source: window,
                    data: {
                        type: "oncyber:game:character-near",
                        cast,
                        x: 0.5,
                        y: 0.5,
                        activity: "dance",
                        facing,
                    },
                })
            );
        });
    const send = async (text: string, to?: string) => {
        await act(async () => {
            expect(staff.social.sendMessage(text, to)).toBe(true);
        });
    };
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    try {
        act(() => root.render(<Page />));
        const visit = staff.social.visit;
        expect(visit).toBeDefined();
        near("luna-gate", false);
        await send("Hey Lotte!");
        near("luna-gate");
        await send("Did Lotte see us?");
        await send("Lotte, how are you?", "friend");
        expect(mockSay).not.toHaveBeenCalled();
        expect(sendMessage).toHaveBeenCalledTimes(3);
        mockSay.mockResolvedValueOnce({
            text: "That step is a keeper!",
            written: false,
        });
        await send("Lotte, can you see me?");
        expect(mockSay).toHaveBeenCalledWith({
            cast: "luna-gate",
            activity: "dance",
            turns: [{ from: "visitor", text: "Lotte, can you see me?" }],
        });
        act(() => {
            jest.advanceTimersByTime(300);
        });
        expect(staff.social.messages.map((m) => m.text)).toEqual([
            "Lotte, can you see me?",
            "That step is a keeper!",
        ]);
        expect(staff.social.messages.every((m) => !!m.recipientId)).toBe(true);
        expect(staff.social.messages[1].recipientId).toBe(
            staff.social.sessionId
        );
        room.sessionId = "rejoined";
        act(() => root.render(<Page />));
        expect(staff.social.visit).toBe(visit);
        expect(staff.social.messages[1].recipientId).toBe("rejoined");
        expect(post).toHaveBeenCalledWith(
            "character-cue",
            expect.objectContaining({ bubble: true })
        );
        expect(JSON.stringify(post.mock.calls)).not.toMatch(/keeper|see me/);
        mockSay.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                })
        );
        await send("How about now?", "townsfolk:luna-gate");
        expect(mockSay.mock.calls[1][0].turns).toHaveLength(3);
        near("");
        await act(async () => finish({ text: "Too late", written: false }));
        act(() => {
            jest.advanceTimersByTime(500);
        });
        near("luna-boats");
        mockSay.mockResolvedValueOnce({ text: "Ahoy!", written: false });
        await send("Hello!", "townsfolk:luna-boats");
        expect(mockSay.mock.calls[2][0].turns).toHaveLength(1);
        act(() => {
            jest.advanceTimersByTime(500);
        });
        expect(staff.social.messages.map((m) => m.text)).not.toContain(
            "Too late"
        );
        // A signed-in visitor gets known guide facts without any provider
        // request, public room traffic or answer text in the 3D cue.
        await send("Where is the gallery?", "townsfolk:luna-boats");
        act(() => {
            jest.advanceTimersByTime(500);
        });
        expect(staff.social.messages.at(-1)?.text).toMatch(/west walk/);
        expect(mockSay).toHaveBeenCalledTimes(3);
        expect(JSON.stringify(post.mock.calls)).not.toContain("west walk");
        expect(sendMessage).toHaveBeenCalledTimes(3);
    } finally {
        act(() => root.unmount());
        jest.useRealTimers();
        delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
});

test("the entire in-world pill opens chat, even with dictation available", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const showChat = jest.fn();
    const previous = Object.getOwnPropertyDescriptor(
        window,
        "SpeechRecognition"
    );
    Object.defineProperty(window, "SpeechRecognition", {
        configurable: true,
        value: class {},
    });
    function Page() {
        return useWorkerTalk({
            active: true,
            blocked: false,
            conversation: {
                sessionId: "me",
                status: "connected",
                players: [],
                messages: [],
                sendMessage: jest.fn(),
            },
            showChat,
            speaking: jest.fn(),
            roomMic: false,
            chatOpen: false,
            fromGame: (e) => e.source === window,
            post: jest.fn(),
        }).node;
    }
    function offer(talkWidth?: number) {
        act(() => {
            window.dispatchEvent(
                new MessageEvent("message", {
                    source: window,
                    data: {
                        type: "oncyber:game:character-near",
                        cast: "luna-gate",
                        x: 0.5,
                        y: 0.25,
                        inWorldTag: true,
                        talkWidth,
                    },
                })
            );
        });
    }
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    try {
        act(() => root.render(<Page />));
        offer();
        const anchor = container.querySelector<HTMLElement>("[data-worker]");
        expect(anchor.querySelectorAll("button")).toHaveLength(1);
        const talk = anchor.querySelector("button");
        expect(talk.getAttribute("aria-keyshortcuts")).toBe("T");
        expect(anchor.style.getPropertyValue("--talk-width")).toBe("5.5em");
        offer(7.25);
        expect(anchor.style.getPropertyValue("--talk-width")).toBe("7.25em");
        offer(10000);
        expect(anchor.style.getPropertyValue("--talk-width")).toBe("14em");
        expect(anchor.querySelectorAll("button")).toHaveLength(1);
        act(() => talk.click());
        expect(showChat).toHaveBeenCalledTimes(1);
    } finally {
        act(() => root.unmount());
        if (previous)
            Object.defineProperty(window, "SpeechRecognition", previous);
        else Reflect.deleteProperty(window, "SpeechRecognition");
        delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
});

test("Pip speaks a tour stop through the shared bubble, one line at a time", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const post = jest.fn();
    function Page() {
        return useWorkerTalk({
            active: true,
            blocked: false,
            conversation: {
                sessionId: "me",
                status: "connected",
                players: [],
                messages: [],
                sendMessage: jest.fn(),
            },
            showChat: jest.fn(),
            speaking: jest.fn(),
            roomMic: false,
            chatOpen: false,
            fromGame: (e) => e.source === window,
            post,
        }).node;
    }
    function offer(activity?: string, cast = "luna-pip") {
        act(() => {
            window.dispatchEvent(
                new MessageEvent("message", {
                    source: window,
                    data: {
                        type: "oncyber:game:character-near",
                        cast,
                        x: 0.5,
                        y: 0.25,
                        inWorldTag: true,
                        activity,
                    },
                })
            );
        });
    }
    const cues = () =>
        post.mock.calls
            .filter(([kind]) => kind === "character-cue")
            .map(([, cue]) => [cue.phase, cue.beat, cue.bubble]);
    const speech = () => container.querySelector("[data-worker-speech]");
    jest.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    try {
        act(() => root.render(<Page />));
        offer();
        expect(speech()).toBeNull();
        // He arrives at the swing boats: the first line, and a beat.
        offer("tour-boats");
        expect(speech()?.getAttribute("data-worker-speech")).toBe("luna-pip");
        expect(cues().at(-1)).toEqual(["speaking", true, true]);
        const spoken = cues().length;
        // The game keeps offering the same stop: nothing starts again.
        offer("tour-boats");
        expect(cues()).toHaveLength(spoken);
        // Each further line gets its own beat, then he is quiet again.
        act(() => jest.advanceTimersByTime(6000));
        expect(cues()).toHaveLength(spoken + 1);
        expect(cues().at(-1)).toEqual(["speaking", true, true]);
        act(() => jest.advanceTimersByTime(6000));
        expect(cues()).toHaveLength(spoken + 2);
        expect(cues().at(-1)).toEqual(["speaking", true, true]);
        act(() => jest.advanceTimersByTime(6000));
        expect(cues().at(-1)).toEqual(["idle", false, false]);
        expect(speech()).toBeNull();
        // Walking on mid-line cuts it short; the next stop starts fresh.
        offer("tour-tree");
        expect(speech()).not.toBeNull();
        offer("");
        expect(speech()).toBeNull();
        expect(cues().at(-1)).toEqual(["idle", false, false]);
        offer("tour-haring");
        expect(cues().at(-1)).toEqual(["speaking", true, true]);
        // Another member of staff at a tour cue says nothing.
        offer("tour-boats", "luna-gate");
        expect(speech()).toBeNull();
    } finally {
        act(() => root.unmount());
        container.remove();
        jest.useRealTimers();
        delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
});
