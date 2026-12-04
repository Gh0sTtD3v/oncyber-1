import { liveDraftUrl, liveToken, readLiveToken } from "./liveToken";

const ticket = { game: "face-lab", user: "u1", version: 3, expires: 2000 };

describe("live draft tokens", () => {
    it("reads back what it signed, until it expires", () => {
        const token = liveToken(ticket, "secret");
        expect(readLiveToken(token, "secret", 1000)).toEqual(ticket);
        expect(readLiveToken(token, "secret", 2001)).toBeNull();
    });

    it("refuses another secret, an edited body and junk", () => {
        const token = liveToken(ticket, "secret");
        expect(readLiveToken(token, "other", 1000)).toBeNull();
        const [, signature] = token.split(".");
        const forged = `${Buffer.from(
            JSON.stringify(["face-lab", "u2", 3, 2000])
        ).toString("base64url")}.${signature}`;
        expect(readLiveToken(forged, "secret", 1000)).toBeNull();
        for (const junk of ["", "a.b", "a.b.c", 42, null])
            expect(readLiveToken(junk, "secret", 1000)).toBeNull();
        expect(readLiveToken(token, "", 1000)).toBeNull();
    });

    it("is a module address on the site", () => {
        expect(liveDraftUrl("face-lab", "abc.def")).toBe(
            "/api/games/live/face-lab/abc.def.js"
        );
    });
});
