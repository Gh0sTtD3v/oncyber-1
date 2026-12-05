import {
    LIVE_ERROR_MAX,
    LIVE_FILES_MAX,
    LIVE_NOTE_MAX,
    liveFiles,
    liveNote,
    liveStatus,
} from "./gameLive";

describe("what a live draft says about itself", () => {
    test("a note is one plain line within the limit", () => {
        expect(liveNote("  Faster lanterns\n\tand a\u0007 bigger yard ")).toBe(
            "Faster lanterns and a bigger yard"
        );
        expect(liveNote("x".repeat(LIVE_NOTE_MAX + 50))).toHaveLength(
            LIVE_NOTE_MAX
        );
        expect(liveNote("   ")).toBeUndefined();
        expect(liveNote(42)).toBeUndefined();
    });

    test("changed files are relative paths, a few, once each", () => {
        expect(
            liveFiles([
                "src/round.js",
                "src/round.js",
                "/etc/passwd",
                "../outside.js",
                "src/../../x.js",
                7,
                "src/world.js",
            ])
        ).toEqual(["src/round.js", "src/world.js"]);
        expect(
            liveFiles(Array.from({ length: 50 }, (_, i) => `src/f${i}.js`))
        ).toHaveLength(LIVE_FILES_MAX);
        expect(liveFiles([])).toBeUndefined();
        expect(liveFiles("src/a.js")).toBeUndefined();
    });

    test("a page's report keeps its error only when the swap did not apply", () => {
        expect(
            liveStatus(
                { version: 3, state: "applied", ms: 84.6, error: "x" },
                10
            )
        ).toEqual({ version: 3, state: "applied", ms: 85, at: 10 });
        expect(
            liveStatus(
                { version: 4, state: "rolled-back", ms: 3, error: "boom" },
                11
            )
        ).toEqual({
            version: 4,
            state: "rolled-back",
            ms: 3,
            error: "boom",
            at: 11,
        });
        expect(
            liveStatus({ version: 5, state: "weird", error: "e".repeat(5000) })
                .error
        ).toHaveLength(LIVE_ERROR_MAX);
        expect(liveStatus({ version: 5, state: "weird" }).state).toBe("failed");
    });
});
