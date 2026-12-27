/** @jest-environment node */
import {
    MAX_REPLY_CHARS,
    TEXT_INSTRUCTIONS,
    buildTextInstructions,
    openAiRefusal,
    replyText,
    textModel,
    textReply,
} from "./textReply";

const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";
const romy = { name: "Romy", instructions: "You are a museum guide." };

const answer = (status: number, body: any) =>
    jest.fn(async () => ({
        ok: status < 300,
        status,
        json: async () => body,
    })) as any;

const ask = (fetchImpl: any, apiKey: string | null = KEY) =>
    textReply(
        {
            apiKey,
            exhibitId: "space-1",
            character: romy,
            knowledgeFiles: [{ name: "a.txt", text: "Facts" }],
            history: [
                { from: "visitor", text: "Hi" },
                { from: "bot", text: "Hello!" },
                { from: "visitor", text: "Who made this?" },
            ],
        },
        fetchImpl
    );

it("builds the instructions: its own, its name, texting, then knowledge", () => {
    const text = buildTextInstructions(romy, "### File: a.txt\nFacts");
    expect(text.indexOf("You are a museum guide.")).toBe(0);
    expect(text).toContain("Your name is Romy.");
    expect(text.indexOf(TEXT_INSTRUCTIONS)).toBeLessThan(
        text.indexOf("### File: a.txt")
    );
    expect(text).not.toContain("move tool");
});

it("reads the reply from either answer shape", () => {
    expect(replyText({ output_text: "Hi" })).toBe("Hi");
    expect(
        replyText({
            output: [
                { type: "reasoning", summary: [] },
                {
                    type: "message",
                    content: [
                        { type: "output_text", text: "Hel" },
                        { type: "output_text", text: "lo" },
                    ],
                },
            ],
        })
    ).toBe("Hello");
    expect(replyText(null)).toBe("");
});

it("asks OpenAI as the bot with the conversation, on the owner's key", async () => {
    const fetchImpl = answer(200, { output_text: "  Romy made it.  " });
    expect(await ask(fetchImpl)).toEqual({ ok: true, text: "Romy made it." });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toMatch(/\/responses$/);
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(init.headers["OpenAI-Safety-Identifier"]).toBe("space:space-1");
    const body = JSON.parse(init.body);
    expect(body.model).toBe(textModel());
    expect(body.store).toBe(false);
    expect(body.instructions).toContain("Facts");
    expect(body.input).toEqual([
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello!" },
        { role: "user", content: "Who made this?" },
    ]);
});

it("keeps long replies to the chat's limit", async () => {
    const long = "a".repeat(MAX_REPLY_CHARS + 50);
    const result: any = await ask(answer(200, { output_text: long }));
    expect(result.text).toHaveLength(MAX_REPLY_CHARS);
});

it("says why it couldn't answer", async () => {
    expect(await ask(answer(200, {}), null)).toEqual({
        ok: false,
        reason: "no-key",
    });
    expect(await ask(answer(401, {}))).toEqual({ ok: false, reason: "key" });
    expect(
        await ask(answer(429, { error: { code: "insufficient_quota" } }))
    ).toEqual({ ok: false, reason: "limit" });
    expect(await ask(answer(429, {}))).toEqual({ ok: false, reason: "busy" });
    expect(await ask(answer(200, { output: [] }))).toEqual({
        ok: false,
        reason: "unavailable",
    });
    const down = jest.fn(async () => {
        throw new Error("offline");
    }) as any;
    expect(await ask(down)).toEqual({ ok: false, reason: "unavailable" });
});

it("maps OpenAI's refusals", () => {
    expect(openAiRefusal(403, "")).toBe("key");
    expect(openAiRefusal(429, "spend_limit_reached")).toBe("limit");
    expect(openAiRefusal(500, "")).toBe("unavailable");
});

it("takes the model from the environment only when it looks like one", () => {
    expect(textModel("gpt-5-mini")).toBe("gpt-5-mini");
    expect(textModel("bad model; drop")).toBe("gpt-4.1-mini");
    expect(textModel(undefined)).toBe("gpt-4.1-mini");
});
