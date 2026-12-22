const GESTURES = ["pointerdown", "pointerup", "keydown"];

/**
 * Browsers start an AudioContext made outside a click or key press as
 * "suspended", and a suspended context passes on silence. Resume it now,
 * and again on the visitor's next click or key press while it isn't
 * running. Returns a function that stops listening.
 */
export function keepAudioRunning(context: AudioContext): () => void {
    let listening = false;
    const resume = () => {
        if (context.state === "closed") return stop();
        context
            .resume?.()
            .then(() => {
                if (context.state === "running") stop();
            })
            .catch?.(() => {});
    };
    const stop = () => {
        if (!listening) return;
        listening = false;
        GESTURES.forEach((name) =>
            globalThis.removeEventListener?.(name, resume, true)
        );
    };
    if (context.state !== "running") {
        listening = true;
        GESTURES.forEach((name) =>
            globalThis.addEventListener?.(name, resume, true)
        );
    }
    resume();
    return stop;
}
