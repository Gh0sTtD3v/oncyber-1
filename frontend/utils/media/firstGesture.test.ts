import { onFirstGesture } from "./firstGesture";

describe("onFirstGesture", () => {
    it("unlocks on a canvas tap whose click was cancelled", () => {
        const target = new EventTarget();
        const onGesture = jest.fn();
        onFirstGesture(target, onGesture);
        // A phone tap on the 3D view: touchend fires, no click follows.
        target.dispatchEvent(new Event("touchend"));
        expect(onGesture).toHaveBeenCalledTimes(1);
        target.dispatchEvent(new Event("click"));
        expect(onGesture).toHaveBeenCalledTimes(1);
    });

    it("keeps listening while the gesture is refused", () => {
        const target = new EventTarget();
        const onGesture = jest.fn();
        let ready = false;
        onFirstGesture(target, onGesture, () => ready);
        target.dispatchEvent(new Event("pointerup"));
        expect(onGesture).not.toHaveBeenCalled();
        ready = true;
        target.dispatchEvent(new Event("pointerup"));
        expect(onGesture).toHaveBeenCalledTimes(1);
    });

    it("ignores Escape, which doesn't unlock audio", () => {
        const target = new EventTarget();
        const onGesture = jest.fn();
        onFirstGesture(target, onGesture);
        const escape = new Event("keydown");
        Object.assign(escape, { key: "Escape" });
        target.dispatchEvent(escape);
        expect(onGesture).not.toHaveBeenCalled();
        target.dispatchEvent(new Event("touchend"));
        expect(onGesture).toHaveBeenCalledTimes(1);
    });

    it("stops listening when cleaned up", () => {
        const target = new EventTarget();
        const onGesture = jest.fn();
        const stop = onFirstGesture(target, onGesture);
        stop();
        target.dispatchEvent(new Event("keydown"));
        expect(onGesture).not.toHaveBeenCalled();
    });
});
