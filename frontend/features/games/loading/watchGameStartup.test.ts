/** @jest-environment jsdom */
import { watchGameStartup } from "./watchGameStartup";

beforeEach(() => {
    jest.useFakeTimers();
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});
const release = "/api/games/releases/ace/0123456789abcdef/index.html";
function visit(direct = true, src = release) {
    const frame = document.createElement("iframe");
    frame.src = src;
    const reload = jest.spyOn(frame, "src", "set");
    const stalled = jest.fn();
    const watcher = watchGameStartup(frame, direct, stalled);
    const load = () => frame.dispatchEvent(new Event("load"));
    return { watcher, load, reload, stalled };
}
test("only retry once after the iframe loads without its script", () => {
    const { load, reload, stalled } = visit();
    jest.advanceTimersByTime(12000);
    expect(reload).not.toHaveBeenCalled();
    load();
    jest.advanceTimersByTime(5000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload.mock.calls[0][0]).toBe(window.location.origin + release);
    load();
    jest.advanceTimersByTime(121000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(stalled).toHaveBeenCalledTimes(1);
});
test("activity before or after load prevents a restart, advancing progress renews the timer", () => {
    for (const alreadyHeard of [true, false]) {
        const { watcher, load, reload, stalled } = visit();
        if (alreadyHeard) watcher.activity();
        load();
        watcher.activity();
        jest.advanceTimersByTime(20000);
        watcher.activity(0.7);
        jest.advanceTimersByTime(20000);
        expect(stalled).not.toHaveBeenCalled();
        watcher.activity(0.7);
        jest.advanceTimersByTime(5000);
        expect(stalled).toHaveBeenCalledTimes(1);
        expect(reload).not.toHaveBeenCalled();
    }
});
test("hidden tabs cannot time out, a ready frame stays mounted", () => {
    const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
    const { watcher, load, reload, stalled } = visit();
    load();
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    jest.advanceTimersByTime(180000);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    watcher.stop();
    load();
    jest.advanceTimersByTime(180000);
    expect(stalled).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
});
test("an active lobby trip keeps its original deadline and never reloads", () => {
    const { load, reload, stalled } = visit(false);
    load();
    jest.advanceTimersByTime(120000);
    expect(reload).not.toHaveBeenCalled();
    expect(stalled).toHaveBeenCalledTimes(1);
});

describe("a silent hosted game", () => {
    const original = global.fetch;
    const settled = () =>
        new Promise<void>((resolve) =>
            jest.requireActual("timers").setImmediate(resolve)
        );
    const head = jest.fn();
    const response = (status: number, challenge = false) => ({
        status,
        headers: new Headers(
            challenge ? { "x-vercel-mitigated": "challenge" } : {}
        ),
    });
    beforeEach(() => {
        global.fetch = head.mockReset();
    });
    afterEach(() => {
        global.fetch = original;
    });

    test.each([true, false])(
        "only an explicit checkpoint stops the retry (direct %s)",
        async (direct) => {
            head.mockResolvedValueOnce(response(429, true));
            const { load, reload, stalled } = visit(direct);
            load();
            jest.advanceTimersByTime(2000);
            await settled();
            expect(head).toHaveBeenCalledWith(
                window.location.origin + release,
                expect.objectContaining({
                    method: "HEAD",
                    credentials: "omit",
                    redirect: "error",
                    mode: "same-origin",
                    cache: "no-store",
                })
            );
            expect(stalled).toHaveBeenCalledWith("checkpoint");
            jest.advanceTimersByTime(125000);
            expect(stalled).toHaveBeenCalledTimes(1);
            expect(reload).not.toHaveBeenCalled();
        }
    );

    test("a missing release has its own explanation", async () => {
        head.mockResolvedValueOnce(response(404));
        const { load, stalled } = visit();
        load();
        jest.advanceTimersByTime(2000);
        await settled();
        expect(stalled).toHaveBeenCalledWith("unavailable");
    });

    test("normal startup, external frames and unrelated URLs need no request", () => {
        const { load, watcher } = visit();
        load();
        jest.advanceTimersByTime(1500);
        watcher.activity();
        for (const src of [
            "https://example.org" + release,
            "http://127.0.0.1:4220/",
            release + "?foo",
            "/api/other",
        ])
            visit(true, src).load();
        jest.advanceTimersByTime(3000);
        expect(head).not.toHaveBeenCalled();
    });

    test.each([200, 403, 429, 500])(
        "an inconclusive HEAD (%i) keeps the silent retry",
        async (code) => {
            head.mockResolvedValueOnce(response(code));
            const { load, reload, stalled } = visit();
            load();
            jest.advanceTimersByTime(2000);
            await settled();
            jest.advanceTimersByTime(3000);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(stalled).not.toHaveBeenCalled();
        }
    );

    test("a hung HEAD cannot delay the silent retry", () => {
        head.mockReturnValueOnce(new Promise(() => {}));
        const { load, reload, stalled } = visit();
        load();
        jest.advanceTimersByTime(5000);
        expect(head.mock.calls[0][1].signal.aborted).toBe(true);
        expect(stalled).not.toHaveBeenCalled();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    test("a late hello cancels a pending diagnosis, including a late response", async () => {
        head.mockResolvedValueOnce(response(429, true));
        const { load, watcher, reload, stalled } = visit();
        load();
        jest.advanceTimersByTime(2000);
        watcher.activity();
        expect(head.mock.calls[0][1].signal.aborted).toBe(true);
        await settled();
        jest.advanceTimersByTime(6000);
        expect(stalled).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
    });
});
