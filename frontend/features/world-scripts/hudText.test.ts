import { hudPieces } from "./hudText";

describe("hudPieces", () => {
    it("keeps plain text as one piece", () => {
        expect(hudPieces("7 / 21 crates down")).toEqual([
            { kind: "text", text: "7 / 21 crates down" },
        ]);
    });

    it("turns bracketed keys into key pieces", () => {
        expect(hudPieces("[E] Throw   [Space] Jump")).toEqual([
            { kind: "key", key: "E" },
            { kind: "text", text: " Throw   " },
            { kind: "key", key: "Space" },
            { kind: "text", text: " Jump" },
        ]);
    });

    it("leaves long or empty brackets as text", () => {
        expect(hudPieces("[] and [not a key at all]")).toEqual([
            { kind: "text", text: "[] and [not a key at all]" },
        ]);
    });
});
