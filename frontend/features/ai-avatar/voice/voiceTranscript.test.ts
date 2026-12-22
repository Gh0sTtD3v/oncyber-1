import {
    avatarChatId,
    CHAT_PART_MAX,
    splitChatText,
    voiceChatMessages,
} from "./voiceTranscript";

it("makes a spoken chat line", () => {
    const now = new Date(2026, 11, 20, 9, 5, 0);
    const [line] = voiceChatMessages({
        sessionId: avatarChatId("pup"),
        username: "Pip",
        text: "  Hello\n there ",
        now,
    });
    expect(line).toMatchObject({
        type: "MESSAGE",
        sessionId: "ai:pup",
        username: "Pip",
        text: "🎤 Hello there",
        date: "9:05",
        direct: undefined,
    });
    // Two lines at the same moment still get their own key.
    const [again] = voiceChatMessages({
        sessionId: "ai:pup",
        username: "Pip",
        text: "Hi",
        now,
    });
    expect(again.acc_date).not.toBe(line.acc_date);
});

it("says nothing for an empty line", () => {
    expect(
        voiceChatMessages({ sessionId: "s1", username: "", text: "  " })
    ).toEqual([]);
    expect(
        voiceChatMessages({ sessionId: "s1", username: "", text: null })
    ).toEqual([]);
});

it("splits long lines into numbered parts that fit", () => {
    const sentence = "This painting was made in the spring of that year. ";
    const text = sentence.repeat(12);
    const lines = voiceChatMessages({
        sessionId: "ai:pup",
        username: "Pip",
        text,
    });
    expect(lines.length).toBeGreaterThan(2);
    lines.forEach((line, n) => {
        expect(line.text.length).toBeLessThanOrEqual(CHAT_PART_MAX);
        expect(line.text.endsWith(`(${n + 1}/${lines.length})`)).toBe(true);
    });
    // Oldest first, keys in order; nothing lost.
    const keys = lines.map((l) => l.acc_date);
    expect([...keys].sort()).toEqual(keys);
    const joined = lines
        .map((l) => l.text.replace(/^🎤 /, "").replace(/ \(\d+\/\d+\)$/, ""))
        .join(" ");
    expect(joined).toBe(text.trim());
});

it("splits at sentence ends, then words, then anywhere", () => {
    expect(splitChatText("Short one.", 50)).toEqual(["Short one."]);
    const parts = splitChatText(
        "First sentence is here. Second sentence follows it now.",
        40
    );
    expect(parts[0]).toBe("First sentence is here. (1/2)");
    const words = splitChatText("word ".repeat(20).trim(), 30);
    words.forEach((p) => {
        expect(p.length).toBeLessThanOrEqual(30);
        expect(p).toMatch(/^(word ?)+ \(\d+\/\d+\)$/);
    });
    const long = splitChatText("x".repeat(70), 30);
    expect(long.every((p) => p.length <= 30)).toBe(true);
    expect(long.map((p) => p.split(" ")[0]).join("")).toBe("x".repeat(70));
});
