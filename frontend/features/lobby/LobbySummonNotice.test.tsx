/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { LOBBY_GUEST_PORTRAIT } from "./lobbyIdentity";
import LobbySummonNotice from "./LobbySummonNotice";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
});

it("counts down five seconds, then goes, unless you stay", () => {
    const onGo = jest.fn();
    const onStay = jest.fn();
    const summon = {
        sessionId: "4",
        name: "Rayan",
        avatar: "",
        receivedAt: Date.now(),
    };
    act(() =>
        root.render(
            <LobbySummonNotice summon={summon} onGo={onGo} onStay={onStay} />
        )
    );
    expect(container.textContent).toContain(
        "Rayan is bringing everyone to them."
    );
    expect(container.textContent).toContain("GOING IN 5S");
    act(() => jest.advanceTimersByTime(2100));
    expect(container.textContent).toContain("GOING IN 3S");
    expect(onGo).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(3000));
    expect(onGo).toHaveBeenCalledWith("4");
    act(() => (container.querySelectorAll("button")[1] as HTMLElement).click());
    expect(onStay).toHaveBeenCalled();
});

it("shows the standalone travel controls, with a resilient portrait and a one-shot countdown", () => {
    const summon = {
        sessionId: "7",
        name: "Rosa",
        avatar: "/portraits/old.png",
        receivedAt: Date.now(),
    };
    const onGo = jest.fn();
    const onStay = jest.fn();
    act(() =>
        root.render(
            <LobbySummonNotice
                standalone
                summon={summon}
                onGo={onGo}
                onStay={onStay}
            />
        )
    );
    const notice = container.querySelector(
        '[role="alertdialog"][data-travel-all]'
    );
    expect(notice.getAttribute("aria-label")).toBe(
        "Rosa is bringing everyone to them"
    );
    expect(notice.querySelector(".primary.notice-primary").textContent).toBe(
        "Go now"
    );
    const image = notice.querySelector("img");
    act(() => image.dispatchEvent(new Event("error")));
    expect(image.getAttribute("src")).toBe(LOBBY_GUEST_PORTRAIT);
    act(() => jest.advanceTimersByTime(3000));
    const afterChange = jest.fn();
    act(() =>
        root.render(
            <LobbySummonNotice
                standalone
                summon={summon}
                onGo={afterChange}
                onStay={onStay}
            />
        )
    );
    act(() => jest.advanceTimersByTime(1999));
    expect(afterChange).not.toHaveBeenCalled();
    expect(onGo).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1001));
    expect(onGo).not.toHaveBeenCalled();
    expect(afterChange).toHaveBeenCalledTimes(1);
    expect(afterChange).toHaveBeenCalledWith("7");
});
