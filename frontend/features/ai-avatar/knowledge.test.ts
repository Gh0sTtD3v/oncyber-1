import {
    KNOWLEDGE_LIMITS,
    knowledgeForPrompt,
    knowledgeName,
    knowledgeText,
} from "./knowledge";

it("tidies a file's text and keeps it within the limit", () => {
    expect(knowledgeText("  a  \r\nb\r\n\r\n\r\n\r\nc  ")).toBe("a\nb\n\nc");
    expect(
        knowledgeText("x".repeat(KNOWLEDGE_LIMITS.fileChars + 5))
    ).toHaveLength(KNOWLEDGE_LIMITS.fileChars);
    expect(knowledgeText(null)).toBe("");
});

it("names files sensibly", () => {
    expect(knowledgeName(" notes\n.md ")).toBe("notes .md");
    expect(knowledgeName("")).toBe("file");
    expect(knowledgeName("n".repeat(500))).toHaveLength(KNOWLEDGE_LIMITS.name);
});

it("joins files under headings and cuts at the prompt limit", () => {
    expect(
        knowledgeForPrompt([
            { name: "a.txt", text: "One" },
            { name: "empty.txt", text: "" },
            { name: "b.md", text: "Two" },
        ])
    ).toBe("### File: a.txt\nOne\n\n### File: b.md\nTwo");
    const long = knowledgeForPrompt([
        { name: "big.pdf", text: "y".repeat(KNOWLEDGE_LIMITS.promptChars * 2) },
    ]);
    expect(long.endsWith("\n\n[knowledge truncated]")).toBe(true);
    expect(long.length).toBe(
        KNOWLEDGE_LIMITS.promptChars + "\n\n[knowledge truncated]".length
    );
    expect(knowledgeForPrompt([])).toBe("");
});
