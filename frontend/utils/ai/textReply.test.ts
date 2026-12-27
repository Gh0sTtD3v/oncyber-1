/** @jest-environment node */
import { WALKING_INSTRUCTIONS } from "./realtimeSession";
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

it("builds the instructions: its own, its name, texting, walking, artworks, then knowledge", () => {
    const text = buildTextInstructions(
        romy,
        "### File: a.txt\nFacts",
        'The artworks in this space:\n- "Silver Bloom"'
    );
    expect(text.indexOf("You are a museum guide.")).toBe(0);
    expect(text).toContain("Your name is Romy.");
    const order = [
        TEXT_INSTRUCTIONS,
        WALKING_INSTRUCTIONS,
        "Silver Bloom",
        "### File: a.txt",
    ].map((part) => text.indexOf(part));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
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
    expect(await ask(fetchImpl)).toEqual({
        ok: true,
        text: "Romy made it.",
        actions: [],
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toMatch(/\/responses$/);
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(init.headers["OpenAI-Safety-Identifier"]).toBe("space:space-1");
    const body = JSON.parse(init.body);
    expect(body.model).toBe(textModel());
    expect(body.store).toBe(false);
    expect(body.instructions).toContain("Facts");
    expect(body.tools.map((t: any) => t.name)).toEqual([
        "play_animation",
        "move",
    ]);
    expect(body.tool_choice).toBe("auto");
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

/** Answers each request in turn with the next body. */
const answers = (...bodies: any[]) => {
    let i = 0;
    return jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => bodies[Math.min(i++, bodies.length - 1)],
    })) as any;
};

const call = (id: string, name: string, args: any) => ({
    type: "function_call",
    call_id: id,
    name,
    arguments: JSON.stringify(args),
});

const askWithArtworks = (fetchImpl: any) =>
    textReply(
        {
            apiKey: KEY,
            exhibitId: "space-1",
            character: romy,
            knowledgeFiles: [],
            history: [{ from: "visitor", text: "Show me Silver Bloom" }],
            artworks: 'The artworks in this space:\n- "Silver Bloom"',
            artworkTitles: ["Silver Bloom"],
        },
        fetchImpl
    );

it("answers its tool calls, asks again, and returns the walk with the reply", async () => {
    const fetchImpl = answers(
        {
            output: [
                call("c1", "move", { to: "artwork", artwork: "silver bloom" }),
                call("c2", "play_animation", { animation: "wave" }),
            ],
        },
        { output_text: "Follow me to Silver Bloom." }
    );
    expect(await askWithArtworks(fetchImpl)).toEqual({
        ok: true,
        text: "Follow me to Silver Bloom.",
        actions: [
            { type: "move", to: "artwork", artwork: "Silver Bloom" },
            { type: "animation", animation: "wave" },
        ],
    });
    const first = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(first.instructions).toContain("Silver Bloom");
    const move = first.tools.find((t: any) => t.name === "move");
    expect(move.parameters.properties.artwork.enum).toEqual(["Silver Bloom"]);
    const second = JSON.parse(fetchImpl.mock.calls[1][1].body);
    const outputs = second.input.filter(
        (item: any) => item.type === "function_call_output"
    );
    expect(outputs.map((o: any) => [o.call_id, JSON.parse(o.output)])).toEqual([
        ["c1", { success: true }],
        ["c2", { success: true }],
    ]);
});

it("tells the model why a call failed and carries out nothing for it", async () => {
    const fetchImpl = answers(
        { output: [call("c1", "move", { to: "artwork", artwork: "Nope" })] },
        { output_text: "I can't find that one." }
    );
    const result: any = await askWithArtworks(fetchImpl);
    expect(result.actions).toEqual([]);
    const second = JSON.parse(fetchImpl.mock.calls[1][1].body);
    const output = second.input.find(
        (item: any) => item.type === "function_call_output"
    );
    expect(JSON.parse(output.output)).toEqual({
        success: false,
        error: "No artwork with that title",
    });
});

it("stops calling tools after two rounds and asks for words", async () => {
    const walk = { output: [call("c", "move", { to: "wander" })] };
    const fetchImpl = answers(walk, walk, { output_text: "Done walking." });
    const result: any = await askWithArtworks(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body).tool_choice).toBe(
        "none"
    );
    expect(result.text).toBe("Done walking.");
    expect(result.actions).toHaveLength(2);
});
