/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import LobbySummonNotice from "@features/lobby/LobbySummonNotice";
import { useParkTravel } from "./useParkTravel";
import type { GameRoom } from "./gameRoom";

const from = "mod";
const cmd = { type: "SUMMON_COMMAND", data: { place: "luna-luna-1987" } };
const admin = { id: from, name: "Ada", avatar: "", mod: true };
let root: ReturnType<typeof createRoot>;
let div: HTMLDivElement;
let travel: ReturnType<typeof useParkTravel>;
const post = jest.fn();
const broadcast = jest.fn(() => true);
const destination = jest.fn(() => ({
    target: { x: 1, y: 0, z: 2, a: 0 },
    slot: 7,
}));
let room: GameRoom;
function Visit() {
    travel = useParkTravel(room, post);
    return travel.summon ? (
        <LobbySummonNotice
            standalone
            summon={travel.summon}
            onGo={travel.go}
            onStay={travel.stay}
        />
    ) : null;
}
const ask = () => act(() => travel.receive.current(room, from, cmd));
const tick = (ms: number) =>
    act(() => {
        jest.advanceTimersByTime(ms);
    });
beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    room = {
        sessionId: "me",
        state: { status: "connected", contacts: [admin] },
        parkDestination: destination,
        broadcast,
    } as unknown as GameRoom;
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
    act(() => root.render(<Visit />));
    act(() => travel.setAvailable(true));
});
afterEach(() => {
    act(() => root.unmount());
    div.remove();
    jest.useRealTimers();
});
test("only a moderator can send, once per cooldown, without coordinates", () => {
    expect(travel.summonAll).toBeUndefined();
    room.state.moderator = true;
    act(() => root.render(<Visit />));
    act(() => {
        travel.summonAll();
        travel.summonAll();
    });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith({
        type: "RTM_COMMAND",
        command: cmd,
    });
    tick(10100);
    act(() => travel.summonAll());
    expect(broadcast).toHaveBeenCalledTimes(2);
});
test("Stay here cancels, Go now or expiry follows the host only once", () => {
    ask();
    tick(4700);
    expect(post).not.toHaveBeenCalled();
    act(() =>
        div.querySelector<HTMLButtonElement>("button:last-child").click()
    );
    tick(6000);
    expect(post).not.toHaveBeenCalled();
    ask();
    tick(4999);
    expect(post).not.toHaveBeenCalled();
    tick(1);
    tick(1000);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("park-teleport", {
        target: { x: 1, y: 0, z: 2, a: 0 },
        slot: 7,
    });
    expect(destination).toHaveBeenLastCalledWith(from, true);
});
test.each([
    "room",
    "admin left",
    "role lost",
    "activity",
    "hidden",
    "disconnected",
])("cancel during the countdown on %s", (why) => {
    ask();
    expect(travel.summon).toBeTruthy();
    tick(2000);
    act(() => {
        if (why === "room") room = { ...room } as GameRoom;
        if (why === "admin left") room.state.contacts = [];
        if (why === "role lost") destination.mockReturnValueOnce(null);
        if (why === "activity") travel.setAvailable(false);
        if (why === "disconnected") room.state.status = "connecting";
        if (why === "hidden") {
            Object.defineProperty(document, "hidden", {
                configurable: true,
                value: true,
            });
            document.dispatchEvent(new Event("visibilitychange"));
            delete (document as any).hidden;
        }
        root.render(<Visit />);
    });
    tick(4000);
    expect(travel.summon).toBeNull();
    expect(post).not.toHaveBeenCalled();
});

test("release mouse look for Stay here only on a valid offer", () => {
    const exit = jest.fn();
    Object.defineProperty(document, "pointerLockElement", {
        configurable: true,
        value: div,
    });
    Object.defineProperty(document, "exitPointerLock", {
        configurable: true,
        value: exit,
    });
    try {
        act(() => travel.receive.current(room, "visitor", cmd));
        expect(exit).not.toHaveBeenCalled();
        ask();
        expect(exit).toHaveBeenCalledTimes(1);
        act(() => travel.stay());
        tick(5000);
        expect(post).not.toHaveBeenCalled();
    } finally {
        delete (document as any).pointerLockElement;
        delete (document as any).exitPointerLock;
    }
});
