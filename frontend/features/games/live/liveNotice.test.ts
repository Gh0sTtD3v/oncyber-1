import {
    HINT_NO_DRAFT,
    HINT_NO_NOTE,
    HINT_PROBLEM,
    NOTICE_ATTENTION_MS,
    NOTICE_OPEN_MS,
    filesLine,
    liveNotice,
    noticeOpenMs,
    noticeOpens,
} from "./liveNotice";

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

    test("a state with nothing to report says what to do next", () => {
        expect(
            liveNotice({ draft: { version: 1, at: 1 }, swap: null })
        ).toEqual({
            title: "Draft 1 arriving",
            hint: HINT_NO_NOTE,
            tone: "waiting",
        });
        expect(liveNotice({ draft: null, swap: null })).toEqual({
            title: "Live: waiting for a draft",
            hint: HINT_NO_DRAFT,
            tone: "waiting",
        });
        expect(liveNotice({ draft, swap: null, problem: "Sign in" })).toEqual({
            title: "Sign in",
            hint: HINT_PROBLEM,
            tone: "bad",
        });
        // A draft that says what changed needs no hint.
        expect(liveNotice({ draft, swap: null }).hint).toBeUndefined();
    });

    test("the card opens by itself only on news of a draft", () => {
        const arriving = liveNotice({ draft, swap: null });
        const live = liveNotice({
            draft,
            swap: { version: "7", state: "applied", ms: 84 },
        });
        const failed = liveNotice({
            draft: { version: 7, at: 1 },
            swap: { version: "7", state: "failed", ms: 3, error: "boom" },
        });
        expect(noticeOpens(arriving)).toBe(true);
        expect(noticeOpens(live)).toBe(true);
        expect(noticeOpens(failed)).toBe(true);
        expect(noticeOpens(liveNotice({ draft: null, swap: null }))).toBe(
            false
        );
        expect(
            noticeOpens(
                liveNotice({ draft: { version: 1, at: 1 }, swap: null })
            )
        ).toBe(false);
        // One that ran folds sooner than one that needs reading.
        expect(noticeOpenMs(live)).toBe(NOTICE_OPEN_MS);
        expect(noticeOpenMs(failed)).toBe(NOTICE_ATTENTION_MS);
        expect(noticeOpenMs(arriving)).toBe(NOTICE_ATTENTION_MS);
        expect(NOTICE_ATTENTION_MS).toBeGreaterThan(NOTICE_OPEN_MS);
    });

    test("names a few files, then how many more", () => {
        expect(filesLine(["a", "b", "c", "d", "e"])).toBe("a, b, c and 2 more");
        expect(filesLine([])).toBeUndefined();
    });
});
