/**
 * Events that count as a user gesture for starting sound and video. A plain
 * `click` is not enough on phones: the 3D view calls preventDefault on its
 * touches, so a tap on the canvas never produces a click. Only a tap on a 2D
 * button did, which is why video sound waited for one (2026-12-13).
 * `touchend` and a touch or pen `pointerup` still unlock audio after
 * preventDefault; `keydown` covers keyboards.
 */
export const GESTURE_EVENTS = [
    "pointerup",
    "touchend",
    "click",
    "keydown",
] as const;

/**
 * Calls `onGesture` once, on the first gesture anywhere in `target` that
 * `accept` allows. A gesture `accept` refuses (the world is still
 * preparing) keeps listening rather than being used up. Listens in the
 * capture phase so a handler that stops propagation can't hide the tap.
 * Returns a function that stops listening.
 */
export function onFirstGesture(
    target: Pick<EventTarget, "addEventListener" | "removeEventListener">,
    onGesture: () => void,
    accept: () => boolean = () => true
) {
    let done = false;
    const stop = () => {
        done = true;
        for (const type of GESTURE_EVENTS)
            target.removeEventListener(type, handle, true);
    };
    function handle(event: Event) {
        // Escape is not a user activation: the browser keeps audio locked.
        if ((event as KeyboardEvent).key === "Escape") return;
        if (done || !accept()) return;
        stop();
        onGesture();
    }
    for (const type of GESTURE_EVENTS)
        target.addEventListener(type, handle, true);
    return stop;
}
