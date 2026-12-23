/** @jest-environment jsdom */
import React, { act, createRef } from "react";
import { createRoot } from "react-dom/client";

const mockLog = jest.fn(async (_name: string, _event: unknown) => {});
jest.mock("@utils/analytics", () => ({
    amplitude_logAnalyticsEvent: (name: string, event: unknown) =>
        mockLog(name, event),
}));
jest.mock("./gameDisabled", () => ({
    fetchGameRelease: async () => "rel1",
}));

import { useGameHealth } from "./gameHealth";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const env = process.env as Record<string, string | undefined>;
const key = env.NEXT_PUBLIC_POSTHOG_KEY;
afterEach(() => {
    env.NEXT_PUBLIC_POSTHOG_KEY = key;
    mockLog.mockClear();
});

async function mount(game: string | null, roomType?: "social") {
    let monitor: ReturnType<typeof useGameHealth>;
    const frame = createRef<HTMLIFrameElement>();
    function Probe() {
        monitor = useGameHealth(game, frame, undefined, roomType);
        return <iframe ref={frame} />;
    }
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    await act(async () => root.render(<Probe />));
    const say = (data: object, source = frame.current.contentWindow) =>
        act(async () => {
            window.dispatchEvent(
                new MessageEvent("message", { data, origin: "null", source })
            );
        });
    return { say, monitor, unmount: () => act(() => root.unmount()) };
}
const events = () => mockLog.mock.calls.map(([, event]) => event);

test("the first frame is timed by the game's loading signal, in either prefix", async () => {
    env.NEXT_PUBLIC_POSTHOG_KEY = "phc_test";
    const ace = await mount("ace");
    // `ready` alone measures nothing: the loading signal is the one clock.
    await ace.say({ type: "oncyber:game:ready" });
    expect(events()).toEqual([]);
    await ace.unmount();

    const contract = await mount("ace");
    await contract.say({
        type: "oncyber:game:first-frame",
        ms: 1840,
        width: 1280,
        height: 720,
    });
    await contract.say({ type: "oncyber:game:ready" });
    await contract.say({
        type: "oncyber:game:health",
        kind: "error",
        message: "TypeError: ball is undefined",
        where: "index-abc.js:12",
        // Anything else in the message stays in the browser.
        name: "Ada",
        save: { coins: 4 },
    });
    // Not this game's frame.
    await contract.say(
        { type: "oncyber:game:health", kind: "error", message: "x" },
        window
    );
    expect(mockLog.mock.calls.map(([name]) => name)).toEqual([
        "game_health",
        "game_health",
    ]);
    expect(events()).toEqual([
        {
            game: "ace",
            release: "rel1",
            device: "desktop",
            kind: "first-frame",
            ms: 1840,
        },
        {
            game: "ace",
            release: "rel1",
            device: "desktop",
            kind: "error",
            message: "TypeError: ball is undefined",
            where: "index-abc.js:12",
            afterReady: true,
        },
    ]);
    await contract.unmount();
    mockLog.mockClear();

    // A build from before the contract speaks its own prefix.
    const older = await mount("garden");
    await older.say({
        type: "garden:first-frame",
        ms: 900,
        width: 800,
        height: 600,
    });
    expect(events()).toEqual([
        {
            game: "garden",
            release: "rel1",
            device: "desktop",
            kind: "first-frame",
            ms: 900,
        },
    ]);
    await older.unmount();
});

test("nothing is sent without an analytics key", async () => {
    env.NEXT_PUBLIC_POSTHOG_KEY = "";
    const ace = await mount("ace");
    await ace.say({
        type: "oncyber:game:first-frame",
        ms: 1000,
        width: 10,
        height: 10,
    });
    await ace.say({
        type: "oncyber:game:health",
        kind: "error",
        message: "boom",
    });
    expect(mockLog).not.toHaveBeenCalled();
    await ace.unmount();
});

test("dev monitors only the sampled visit, discards hidden time and ignores spoofed room reports", async () => {
    const fetch = global.fetch;
    const original = { ...process.env };
    const uuid = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    const send = jest.fn().mockResolvedValue({});
    const now = jest.spyOn(performance, "now");
    const random = jest.spyOn(Math, "random");
    const hidden = jest.spyOn(document, "hidden", "get");
    try {
        Object.defineProperty(globalThis, "crypto", {
            value: { randomUUID: () => "random-visit" },
            configurable: true,
        });
        env.NEXT_PUBLIC_GAME_HEALTH_KEY = "mock";
        env.NEXT_PUBLIC_VERCEL_ENV = "preview";
        global.fetch = send;
        hidden.mockReturnValue(false);
        random.mockReturnValue(0.05);
        const other = await mount("ace", "social");
        expect(other.monitor.current).toBeNull();
        await other.unmount();
        random.mockReturnValue(0.049);
        now.mockReturnValue(0);
        const game = await mount("ace", "social");
        await game.say({ type: "oncyber:game:ready" });
        await game.say({
            type: "oncyber:game:health",
            kind: "multiplayer",
            intervals: 99,
        });
        const pose = (moveMs: number) =>
            game.monitor.current.sample(
                [{ id: "private-peer", moveMs, fresh: true }],
                2
            );
        pose(0);
        now.mockReturnValue(29000);
        hidden.mockReturnValue(true);
        document.dispatchEvent(new Event("visibilitychange"));
        expect(game.monitor.current).toBeNull();
        now.mockReturnValue(45000);
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event("visibilitychange"));
        pose(0);
        now.mockReturnValue(45100);
        pose(100);
        expect(send).not.toHaveBeenCalled();
        now.mockReturnValue(75000);
        pose(200);
        expect(send).toHaveBeenCalledTimes(1);
        const { body } = send.mock.calls[0][1];
        expect(body).not.toContain("private-peer");
        expect(JSON.parse(body).properties).toMatchObject({
            game: "ace",
            release: "rel1",
            kind: "multiplayer",
            intervals: 1,
            roomType: "social",
            distinct_id: "random-visit",
            gameEnvironment: "dev",
        });
        expect(mockLog).not.toHaveBeenCalled();
        await game.unmount();
        expect(game.monitor.current).toBeNull();
    } finally {
        global.fetch = fetch;
        for (const prop of [
            "NEXT_PUBLIC_GAME_HEALTH_KEY",
            "NEXT_PUBLIC_VERCEL_ENV",
        ]) {
            if (original[prop] === undefined) delete env[prop];
            else env[prop] = original[prop];
        }
        if (uuid) Object.defineProperty(globalThis, "crypto", uuid);
        else Reflect.deleteProperty(globalThis, "crypto");
        jest.restoreAllMocks();
    }
});

test("private version reviews contribute no visits or room measurements", async () => {
    env.NEXT_PUBLIC_POSTHOG_KEY = "test";
    const review = await mount(null, "social");
    await review.say({
        type: "oncyber:game:first-frame",
        ms: 200,
        width: 16,
        height: 9,
    });
    expect(review.monitor.current).toBeNull();
    expect(mockLog).not.toHaveBeenCalled();
    await review.unmount();
});
