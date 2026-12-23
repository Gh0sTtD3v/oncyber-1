/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import TravelChoiceNotice, {
    askTravelChoice,
    asksTravelChoice,
    clearTravelChoice,
} from "./TravelChoice";

const destination = { href: "/games/chess", title: "Chess" };
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<TravelChoiceNotice />));
});
afterEach(() => {
    act(() => clearTravelChoice());
    act(() => root.unmount());
    container.remove();
});

test("asks only a moderator with others here, for a destination not already for everyone", () => {
    const base = {
        moderator: true,
        others: 3,
        destination,
        forEveryone: false,
    };
    expect(asksTravelChoice(base)).toBe(true);
    expect(asksTravelChoice({ ...base, moderator: false })).toBe(false);
    expect(asksTravelChoice({ ...base, others: 0 })).toBe(false);
    expect(asksTravelChoice({ ...base, destination: null })).toBe(false);
    expect(asksTravelChoice({ ...base, forEveryone: true })).toBe(false);
});

test("shows in the chat and answers once, then goes away", () => {
    const onEveryone = jest.fn(),
        onAlone = jest.fn();
    expect(container.textContent).toBe("");
    act(() => askTravelChoice({ destination, others: 3, onEveryone, onAlone }));
    expect(container.textContent).toContain("Going to Chess");
    const [everyone, alone] = Array.from(container.querySelectorAll("button"));
    expect(everyone.textContent).toBe("Take everyone (3)");
    expect(alone.textContent).toBe("Just me");
    act(() => everyone.click());
    expect(onEveryone).toHaveBeenCalledTimes(1);
    expect(onAlone).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
});

test("Just me, Cancel and Escape", () => {
    const onEveryone = jest.fn(),
        onAlone = jest.fn();
    act(() => askTravelChoice({ destination, others: 1, onEveryone, onAlone }));
    act(() => container.querySelectorAll("button")[1].click());
    expect(onAlone).toHaveBeenCalledTimes(1);
    act(() => askTravelChoice({ destination, others: 1, onEveryone, onAlone }));
    act(() => container.querySelectorAll("button")[2].click());
    expect(container.textContent).toBe("");
    act(() => askTravelChoice({ destination, others: 1, onEveryone, onAlone }));
    act(() => {
        container
            .querySelector("article")
            .dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
            );
    });
    expect(container.textContent).toBe("");
    expect(onEveryone).not.toHaveBeenCalled();
});
