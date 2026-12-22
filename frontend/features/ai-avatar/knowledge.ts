/**
 * An AI character's knowledge: text from files its editors added in Studio,
 * stored on the server and put into its instructions when a voice session
 * starts. Shared by the browser and the server.
 */

export const KNOWLEDGE_LIMITS = {
    /** Characters kept from one file. */
    fileChars: 200_000,
    /** Files per character. */
    files: 20,
    /** File name length. */
    name: 120,
    /**
     * Characters that go into the instructions: a session carries its
     * knowledge in the prompt, so a large file can't go in whole (context
     * and cost).
     */
    promptChars: 12_000,
} as const;

/** What a file's text may be: tidied and cut to the limit. */
export function knowledgeText(text: unknown): string {
    if (typeof text !== "string") return "";
    return text
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, KNOWLEDGE_LIMITS.fileChars);
}

export function knowledgeName(name: unknown): string {
    const clean =
        typeof name === "string" ? name.replace(/[\r\n]+/g, " ").trim() : "";
    return clean.slice(0, KNOWLEDGE_LIMITS.name) || "file";
}

/**
 * The files as one text for the instructions, oldest first, each under a
 * heading, cut at the prompt limit.
 */
export function knowledgeForPrompt(
    files: Array<{ name: string; text: string }>
): string {
    const combined = files
        .filter((f) => f.text)
        .map((f) => `### File: ${f.name}\n${f.text}\n`)
        .join("\n")
        .trim();
    if (combined.length <= KNOWLEDGE_LIMITS.promptChars) return combined;
    return `${combined.slice(
        0,
        KNOWLEDGE_LIMITS.promptChars
    )}\n\n[knowledge truncated]`;
}
