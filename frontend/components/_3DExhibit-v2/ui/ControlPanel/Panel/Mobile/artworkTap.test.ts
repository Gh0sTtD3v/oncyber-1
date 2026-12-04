import { subscribeArtworkTap, takeArtworkTap, tapArtwork } from "./artworkTap";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("the label for the tapped work claims the tap; no flight runs", () => {
    const preview = jest.fn();
    const heard = jest.fn();
    const off = subscribeArtworkTap(heard);
    tapArtwork({ id: "a", preview });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(takeArtworkTap("b")).toBeNull();
    expect(takeArtworkTap("a")?.id).toBe("a");
    expect(takeArtworkTap("a")).toBeNull();
    jest.advanceTimersByTime(2000);
    expect(preview).not.toHaveBeenCalled();
    off();
});

test("an unclaimed tap falls back to the look-closer flight once", () => {
    const preview = jest.fn();
    tapArtwork({ id: "a", preview }, 700);
    jest.advanceTimersByTime(699);
    expect(preview).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(takeArtworkTap("a")).toBeNull();
});

test("a new tap replaces the pending one", () => {
    const first = jest.fn();
    const second = jest.fn();
    tapArtwork({ id: "a", preview: first });
    tapArtwork({ id: "b", preview: second });
    jest.advanceTimersByTime(1000);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
});
