/** @jest-environment jsdom */
import { keepAudioRunning } from "./keepAudioRunning";

function context(state: string, allowed: () => boolean) {
    const ctx: any = {
        state,
        resume: jest.fn(async () => {
            if (allowed()) ctx.state = "running";
        }),
    };
    return ctx;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

it("resumes a suspended context on the next key press or click", async () => {
    let gesture = false;
    const ctx = context("suspended", () => gesture);
    keepAudioRunning(ctx);
    await flush();
    expect(ctx.state).toBe("suspended");

    gesture = true;
    window.dispatchEvent(new KeyboardEvent("keydown"));
    await flush();
    expect(ctx.state).toBe("running");

    // Running: it stops listening.
    const calls = ctx.resume.mock.calls.length;
    window.dispatchEvent(new MouseEvent("pointerdown"));
    expect(ctx.resume).toHaveBeenCalledTimes(calls);
});

it("stops listening when asked", async () => {
    const ctx = context("suspended", () => false);
    const stop = keepAudioRunning(ctx);
    stop();
    const calls = ctx.resume.mock.calls.length;
    window.dispatchEvent(new KeyboardEvent("keydown"));
    expect(ctx.resume).toHaveBeenCalledTimes(calls);
});
