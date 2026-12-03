/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { BULLE_MOTION, useLeavingArtwork } from "./bulleMotion";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
jest.useFakeTimers();

const a = { id: "a" };
const b = { id: "b" };
let seen: ReturnType<typeof useLeavingArtwork>;
function Probe({ art }: { art: any }) {
    seen = useLeavingArtwork(art);
    return null;
}
let root: ReturnType<typeof createRoot>;
const show = (art: any) => act(() => root.render(<Probe art={art} />));
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));
beforeEach(() => {
    root = createRoot(document.createElement("div"));
});
afterEach(() => act(() => root.unmount()));

test("an artwork shows at once, not leaving", () => {
    show(a);
    expect(seen).toEqual({ artwork: a, leaving: false });
});

test("when the look leaves, the last artwork stays while it fades out", () => {
    show(a);
    show(null);
    expect(seen).toEqual({ artwork: a, leaving: true });
    wait(BULLE_MOTION.leaveMs);
    expect(seen).toEqual({ artwork: null, leaving: false });
});

test("a new artwork during the exit takes over at once", () => {
    show(a);
    show(null);
    show(b);
    expect(seen).toEqual({ artwork: b, leaving: false });
    wait(BULLE_MOTION.leaveMs * 2);
    expect(seen).toEqual({ artwork: b, leaving: false });
});

test("nothing looked at, nothing shown", () => {
    show(null);
    expect(seen).toEqual({ artwork: null, leaving: false });
});
