/** @jest-environment jsdom */
import { movementHints } from "./MovementHint";
import { holdGamePause } from "../contract/gamePause";

beforeEach(() => {
    localStorage.clear();
});
afterEach(() => {
    jest.restoreAllMocks();
});

test("first movement hides the keys immediately per game, visitor and control scheme", () => {
    const display = jest.fn();
    const hints = movementHints("park", "visitor", display);
    hints.show("walk");
    expect(display).toHaveBeenCalledWith("walk");
    expect(display).toHaveBeenCalledTimes(1);
    hints.walkPose();
    expect(display).toHaveBeenLastCalledWith(null);
    hints.walkPose();
    expect(display).toHaveBeenCalledTimes(2);
    hints.show("flight");
    hints.walkPose();
    expect(display).toHaveBeenLastCalledWith("flight");
    hints.show("flight", true);
    expect(display).toHaveBeenLastCalledWith(null);
    for (const mode of ["walk", "flight"] as const) {
        movementHints("park", "visitor", display).show(mode);
        expect(display).toHaveBeenLastCalledWith(null);
        movementHints("other", "visitor", display).show(mode);
        expect(display).toHaveBeenLastCalledWith(mode);
        movementHints("park", "other", display).show(mode);
        expect(display).toHaveBeenLastCalledWith(mode);
    }
});

test("leaving a ride before moving keeps its hint available", () => {
    const display = jest.fn();
    const hints = movementHints("park", null, display);
    hints.show("walk", true);
    hints.show("flight");
    expect(display).toHaveBeenLastCalledWith("flight");
    hints.show(null);
    expect(display).toHaveBeenLastCalledWith(null);
    hints.show("flight");
    expect(display).toHaveBeenLastCalledWith("flight");
    hints.show("flight", true);
    expect(display).toHaveBeenLastCalledWith(null);
});

test("paused movement does not count, and denied storage still remembers this visit", () => {
    for (const method of ["getItem", "setItem"] as const) {
        jest.spyOn(Storage.prototype, method).mockImplementation(() => {
            throw new Error("unavailable");
        });
    }
    const display = jest.fn();
    const hints = movementHints("park", null, display);
    const release = holdGamePause();
    try {
        hints.show("walk", true);
        expect(display).toHaveBeenLastCalledWith("walk");
    } finally {
        release();
    }
    hints.walkPose();
    expect(display).toHaveBeenLastCalledWith(null);
    hints.show(null);
    hints.show("walk");
    expect(display).toHaveBeenLastCalledWith(null);
});
