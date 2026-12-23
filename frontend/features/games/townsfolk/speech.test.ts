/** @jest-environment jsdom */
import { listenOnce } from "./speech";

test("one utterance, including partial words, ends at a final result or walking away", () => {
    let mic;
    class Fake {
        start() {
            mic = this;
        }
        abort() {}
    }
    const result = (isFinal: boolean) => ({
        results: [{ 0: { transcript: "  My ticket! " }, isFinal }],
    });
    const heard = jest.fn(),
        fail = jest.fn();
    const stop = listenOnce(Fake as any, heard, fail);
    mic.onresult(result(false));
    mic.onresult(result(true));
    mic.onresult(result(true));
    mic.onend();
    expect(heard.mock.calls).toEqual([
        ["My ticket!", false],
        ["My ticket!", true],
    ]);
    expect(fail).not.toHaveBeenCalled();
    stop();
    const leave = listenOnce(Fake as any, heard, fail);
    leave();
    mic.onresult(result(true));
    expect(heard).toHaveBeenCalledTimes(2);
    listenOnce(Fake as any, heard, fail);
    mic.onerror({ error: "not-allowed" });
    expect(fail).toHaveBeenCalledWith(expect.stringContaining("Type"));
});
