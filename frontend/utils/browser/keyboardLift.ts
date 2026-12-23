/**
 * How far a phone's on-screen keyboard covers the bottom of the page, as
 * the CSS variable `--keyboard-lift` on the document: a chat bar fixed to
 * the bottom rises by it, on a transition, instead of the browser jolting
 * the page to show the field (Rayan, 2026-12-11). Zero with no keyboard,
 * and on a computer.
 */
import { useEffect } from "react";

export const KEYBOARD_LIFT = "--keyboard-lift";

/** The part of the layout the keyboard hides, in CSS pixels. */
export function keyboardLift(
    innerHeight: number,
    viewport: { height: number; offsetTop: number } | null | undefined
): number {
    if (!viewport) return 0;
    const hidden = innerHeight - viewport.height - viewport.offsetTop;
    // Browser bars that come and go move the viewport a little: only a
    // keyboard covers this much.
    return hidden > 80 ? Math.round(hidden) : 0;
}

let users = 0;
let release: (() => void) | null = null;

function follow(win: Window) {
    const viewport = win.visualViewport;
    const root = win.document.documentElement;
    if (!viewport) return () => {};
    let frame = 0;
    const update = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            const lift = keyboardLift(win.innerHeight, viewport);
            root.style.setProperty(KEYBOARD_LIFT, `${lift}px`);
            if (lift) root.dataset.keyboardOpen = "";
            else delete root.dataset.keyboardOpen;
        });
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    update();
    return () => {
        cancelAnimationFrame(frame);
        viewport.removeEventListener("resize", update);
        viewport.removeEventListener("scroll", update);
        root.style.removeProperty(KEYBOARD_LIFT);
        delete root.dataset.keyboardOpen;
    };
}

/** Keeps `--keyboard-lift` current while any component using it is mounted. */
export function useKeyboardLift() {
    useEffect(() => {
        if (
            typeof window === "undefined" ||
            !window.visualViewport ||
            !window.matchMedia?.("(pointer: coarse)").matches
        )
            return;
        if (users++ === 0) release = follow(window);
        return () => {
            if (--users === 0) {
                release?.();
                release = null;
            }
        };
    }, []);
}
