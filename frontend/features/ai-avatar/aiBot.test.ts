import {
    AI_BOT_LIMITS,
    botLabel,
    isBotId,
    normalizeBotFields,
    normalizeBotPicture,
    normalizeSpellings,
} from "./aiBot";

it("tidies a bot's fields, with defaults", () => {
    expect(
        normalizeBotFields({
            name: "  Romy   Lee ",
            instructions: " You are a guide. ",
            voice: "coral",
            nameGated: true,
            altSpellings: "Romi, Romee, Romi, ",
            owner: "0xsomeone",
        })
    ).toEqual({
        name: "Romy Lee",
        instructions: "You are a guide.",
        voice: "coral",
        nameGated: true,
        altSpellings: ["Romi", "Romee"],
        picture: "",
    });
    expect(normalizeBotFields(null)).toEqual({
        name: "",
        instructions: "",
        voice: "marin",
        nameGated: false,
        altSpellings: [],
        picture: "",
    });
    expect(normalizeBotFields({ voice: "robot" }).voice).toBe("marin");
    expect(
        normalizeBotFields({ instructions: "x".repeat(5000) }).instructions
    ).toHaveLength(AI_BOT_LIMITS.instructions);
});

it("keeps at most ten spellings", () => {
    expect(
        normalizeSpellings(Array.from({ length: 15 }, (_, i) => `n${i}`))
    ).toHaveLength(AI_BOT_LIMITS.spellings);
});

it("recognises bot IDs and labels bots", () => {
    expect(isBotId("bot_a1b2c3d4e5f6g7h8")).toBe(true);
    expect(isBotId("bot_A1B2C3D4E5F6G7H8")).toBe(false);
    expect(isBotId("bot_short")).toBe(false);
    expect(botLabel({ name: "Pip" })).toBe("Pip");
    expect(botLabel({ name: " " })).toBe("Untitled bot");
});

it("keeps a picture only from the app's Pinata gateway", () => {
    const pinned =
        "https://cyber.mypinata.cloud/ipfs/bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy";
    expect(normalizeBotPicture(pinned)).toBe(pinned);
    expect(normalizeBotPicture(pinned + "?img-width=256")).toBe(
        pinned + "?img-width=256"
    );
    expect(normalizeBotPicture("https://evil.example/ipfs/Qm123")).toBe("");
    expect(
        normalizeBotPicture("https://cyber.mypinata.cloud/ipfs/../../x")
    ).toBe("");
    expect(normalizeBotPicture(42)).toBe("");
});
