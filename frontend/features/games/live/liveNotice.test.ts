import { filesLine, liveNotice } from "./liveNotice";

const draft = {
    version: 7,
    at: 1,
    note: "Lanterns fade faster after the first minute",
    files: ["src/round.js", "src/world.js"],
};

describe("the live page's notice", () => {
    test("says what changed while a draft arrives", () => {
        expect(liveNotice({ draft, swap: null })).toEqual({
            title: "Draft 7 arriving",
            note: "Lanterns fade faster after the first minute",
            files: "src/round.js, src/world.js",
            tone: "waiting",
        });
    });

    test("says it is live once the frame swapped it in", () => {
        const notice = liveNotice({
            draft,
            swap: { version: "7", state: "applied", ms: 84 },
        });
        expect(notice.title).toBe("Draft 7 is live (84 ms)");
        expect(notice.tone).toBe("good");
        expect(notice.note).toBe(draft.note);
    });

    test("a swap of an older draft does not speak for the new one", () => {
        expect(
            liveNotice({
                draft,
                swap: { version: "6", state: "failed", ms: 0, error: "x" },
            }).title
        ).toBe("Draft 7 arriving");
    });

    test("says why a draft did not run, and that the last good one runs", () => {
        const notice = liveNotice({
            draft,
            swap: {
                version: "7",
                state: "rolled-back",
                ms: 12,
                error: "TypeError: walker is undefined",
            },
        });
        expect(notice).toMatchObject({
            title: "Draft 7 was rolled back: the last good one runs",
            error: "TypeError: walker is undefined",
            tone: "bad",
        });
    });

    test("a draft with no note or files still has its title", () => {
        expect(
            liveNotice({ draft: { version: 1, at: 1 }, swap: null })
        ).toEqual({ title: "Draft 1 arriving", tone: "waiting" });
        expect(liveNotice({ draft: null, swap: null }).title).toMatch(
            /waiting for a draft/
        );
        expect(liveNotice({ draft, swap: null, problem: "Sign in" })).toEqual({
            title: "Sign in",
            tone: "bad",
        });
    });

    test("names a few files, then how many more", () => {
        expect(filesLine(["a", "b", "c", "d", "e"])).toBe("a, b, c and 2 more");
        expect(filesLine([])).toBeUndefined();
    });
});
