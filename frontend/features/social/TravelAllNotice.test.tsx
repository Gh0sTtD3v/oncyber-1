/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import TravelAllNotice, { useTravelAll } from "./TravelAllNotice";
import { TRAVEL_ALL_COUNTDOWN_S, type TravelAll } from "./travelAll";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let travel: ReturnType<typeof useTravelAll>;
const leave = jest.fn();

function Harness({ card = true }: { card?: boolean }) {
    travel = useTravelAll(leave);
    return card ? (
        <TravelAllNotice
            travel={travel.travel}
            left={travel.left}
            onGo={travel.go}
            onStay={travel.stay}
        />
    ) : null;
}

const offer = (title = "The Gallery"): TravelAll => ({
    sessionId: "mod",
    name: "Rayan",
    avatar: "",
    destination: { href: "/gallery", title },
    receivedAt: Date.now(),
});
const button = (text: string) =>
    [...container.querySelectorAll("button")].find(
        (item) => item.textContent === text
    );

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
    jest.clearAllMocks();
});

test("counts down and then leaves with everyone", () => {
    act(() => root.render(<Harness />));
    expect(container.textContent).toBe("");
    act(() => travel.offer(offer()));
    expect(container.textContent).toContain(
        "Rayan is taking everyone to The Gallery."
    );
    expect(container.textContent).toContain(
        `GOING IN ${TRAVEL_ALL_COUNTDOWN_S}S`
    );
    act(() => jest.advanceTimersByTime(2100));
    expect(container.textContent).toContain("GOING IN 3S");
    expect(leave).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(3000));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledWith({
        href: "/gallery",
        title: "The Gallery",
    });
    expect(container.textContent).toBe("");
});

test("Stay here keeps the visitor where they are; Go now leaves at once", () => {
    act(() => root.render(<Harness />));
    act(() => travel.offer(offer()));
    act(() => button("Stay here").click());
    act(() => jest.advanceTimersByTime(TRAVEL_ALL_COUNTDOWN_S * 1000 + 500));
    expect(leave).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");

    act(() => travel.offer(offer("Luna Luna 1987")));
    act(() => button("Go now").click());
    expect(leave).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(TRAVEL_ALL_COUNTDOWN_S * 1000 + 500));
    expect(leave).toHaveBeenCalledTimes(1);
});

test("the trip still happens where the card can't be shown", () => {
    act(() => root.render(<Harness card={false} />));
    act(() => travel.offer(offer()));
    act(() => jest.advanceTimersByTime(TRAVEL_ALL_COUNTDOWN_S * 1000 + 300));
    expect(leave).toHaveBeenCalledTimes(1);
});
