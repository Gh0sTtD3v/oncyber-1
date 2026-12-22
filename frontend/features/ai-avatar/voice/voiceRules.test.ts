import {
    beatNames,
    captionText,
    HOST_EXPIRY_MS,
    isAddressed,
    pickVoiceHost,
    voiceAnimation,
} from "./voiceRules";

describe("pickVoiceHost", () => {
    const now = 100_000;

    it("picks the smallest session id among recent beats", () => {
        expect(
            pickVoiceHost(
                [
                    { sessionId: "m", live: [], gated: [], names: {}, at: now },
                    {
                        sessionId: "c",
                        live: [],
                        gated: [],
                        names: {},
                        at: now - 1000,
                    },
                    { sessionId: "x", live: [], gated: [], names: {}, at: now },
                ],
                now
            )
        ).toBe("c");
    });

    it("keeps a visitor already running voices", () => {
        expect(
            pickVoiceHost(
                [
                    { sessionId: "a", live: [], gated: [], names: {}, at: now },
                    {
                        sessionId: "k",
                        live: ["pup"],
                        gated: [],
                        names: {},
                        at: now,
                    },
                ],
                now
            )
        ).toBe("k");
    });

    it("forgets visitors who stopped beating", () => {
        expect(
            pickVoiceHost(
                [
                    {
                        sessionId: "a",
                        live: [],
                        gated: [],
                        names: {},
                        at: now - HOST_EXPIRY_MS - 1,
                    },
                    { sessionId: "b", live: [], gated: [], names: {}, at: now },
                ],
                now
            )
        ).toBe("b");
        expect(pickVoiceHost([], now)).toBeNull();
    });
});

describe("isAddressed", () => {
    const romy = ["romy"];
    const others = ["maya"];

    it("wakes the character named first", () => {
        expect(isAddressed("Romy, what is this?", romy, others)).toBe(true);
        expect(isAddressed("Romy and Maya, hi!", romy, others)).toBe(true);
        expect(isAddressed("Maya and Romy, hi!", romy, others)).toBe(false);
    });

    it("stays quiet when not named", () => {
        expect(isAddressed("what is this painting?", romy, others)).toBe(false);
        expect(isAddressed("", romy, others)).toBe(false);
    });
});

it("maps only known animations to avatar clips", () => {
    expect(voiceAnimation("wave")).toBe("avatar:wave");
    expect(voiceAnimation("Moonwalk")).toBeNull();
    expect(voiceAnimation("constructor")).toBeNull();
    expect(voiceAnimation(3)).toBeNull();
});

it("tidies captions", () => {
    expect(captionText("  Hello\n there ")).toBe("Hello there");
    expect(captionText("x".repeat(2400))).toHaveLength(2000);
    expect(captionText(null)).toBe("");
});

it("keeps only short string names", () => {
    expect(
        beatNames({ pup: "  Pip \n the pup ", bad: 3, long: "x".repeat(60) })
    ).toEqual({ pup: "Pip the pup", long: "x".repeat(40) });
    expect(beatNames(["Pip"])).toEqual({});
    expect(beatNames(null)).toEqual({});
});
