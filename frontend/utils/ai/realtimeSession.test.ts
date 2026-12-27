/** @jest-environment node */
import {
    WALKING_INSTRUCTIONS,
    buildInstructions,
    buildSessionConfig,
    startVoiceSession,
    triggerWords,
} from "./realtimeSession";
import { DEFAULT_BOT_FIELDS } from "@features/ai-avatar/aiBot";

const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";
const romy = {
    ...DEFAULT_BOT_FIELDS,
    name: "Romy",
    instructions: "You are a museum guide.",
    voice: "coral" as const,
    nameGated: true,
    altSpellings: ["Romi", "Ro me"],
};

const reply = (status: number, body: any) =>
    jest.fn(async () => ({
        ok: status < 300,
        status,
        json: async () => body,
    })) as any;

it("builds the instructions: its own, its name, the gate, walking, then knowledge", () => {
    const text = buildInstructions(romy, "### File: a.txt\nFacts");
    expect(text.indexOf("You are a museum guide.")).toBe(0);
    expect(text).toContain("Your name is Romy.");
    expect(text).toContain(
        "Only respond when addressed by one of these names: Romy, Romi, Ro me."
    );
    expect(text).toMatch(/knowledge when answering:\n\n### File: a\.txt/);
    // Every character is told it can walk, before its knowledge.
    expect(text.indexOf(WALKING_INSTRUCTIONS)).toBeGreaterThan(
        text.indexOf("Only respond when addressed")
    );
    expect(text.indexOf(WALKING_INSTRUCTIONS)).toBeLessThan(
        text.indexOf("knowledge when answering")
    );
    const plain = buildInstructions(
        { ...romy, instructions: "", nameGated: false, name: "" },
        ""
    );
    expect(plain).toBe(
        "You are a friendly interactive AI character in a 3D space.\n\n" +
            WALKING_INSTRUCTIONS
    );
});

it("puts the space's artworks after walking and before knowledge", () => {
    const text = buildInstructions(
        romy,
        "### File: a.txt\nFacts",
        'The artworks in this space:\n- "Silver Bloom"'
    );
    const walking = text.indexOf(WALKING_INSTRUCTIONS);
    const artworks = text.indexOf("Silver Bloom");
    expect(walking).toBeGreaterThan(0);
    expect(artworks).toBeGreaterThan(walking);
    expect(text.indexOf("### File: a.txt")).toBeGreaterThan(artworks);
    expect(buildInstructions(romy, "")).not.toContain("artworks in this space");
});

it("configures the session: spoken, its voice, no auto replies when gated", () => {
    const gated = buildSessionConfig(romy, "", "gpt-realtime").session;
    expect(gated.output_modalities).toEqual(["audio"]);
    expect(gated.audio.output.voice).toBe("coral");
    expect(gated.audio.input.turn_detection.create_response).toBe(false);
    const open = buildSessionConfig({ ...romy, nameGated: false }, "").session;
    expect(open.audio.input.turn_detection.create_response).toBe(true);
});

it("asks OpenAI for a token with the space's key", async () => {
    const fetchImpl = reply(200, { value: "ek_123", expires_at: 1 });
    const result = await startVoiceSession(
        {
            apiKey: KEY,
            exhibitId: "space-1",
            character: romy,
            knowledgeFiles: [{ name: "a.txt", text: "Facts" }],
            otherNames: ["Maya", "romi"],
        },
        fetchImpl
    );
    expect(result).toEqual({
        ok: true,
        value: {
            token: "ek_123",
            model: "gpt-realtime",
            name: "Romy",
            nameGated: true,
            triggers: ["romy", "romi", "rome"],
            // Its own spelling is dropped from the others'.
            otherTriggers: ["maya"],
        },
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/realtime/client_secrets");
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    const sent = JSON.parse(init.body);
    expect(sent.session.instructions).toContain("### File: a.txt\nFacts");
});

it("says why it couldn't start", async () => {
    const start = (fetchImpl: any, apiKey: string | null = KEY) =>
        startVoiceSession(
            {
                apiKey,
                exhibitId: "space-1",
                character: romy,
                knowledgeFiles: [],
                otherNames: [],
            },
            fetchImpl
        ).then((r) => (r.ok === false ? r.reason : "ok"));
    jest.spyOn(console, "warn").mockImplementation(() => {});
    expect(await start(reply(200, {}), null)).toBe("no-key");
    expect(await start(reply(401, {}))).toBe("key");
    expect(
        await start(
            reply(429, { error: { code: "project_spend_limit_exceeded" } })
        )
    ).toBe("limit");
    expect(await start(reply(429, { error: { code: "rate_limit" } }))).toBe(
        "busy"
    );
    expect(await start(reply(500, {}))).toBe("unavailable");
    expect(await start(reply(200, {}))).toBe("unavailable");
    expect(
        await start(
            jest.fn(async () => {
                throw new Error("offline");
            })
        )
    ).toBe("unavailable");
});

it("normalises trigger words", () => {
    expect(triggerWords(["Ro My", "ROMY", "", 3])).toEqual(["romy"]);
    expect(triggerWords(null)).toEqual([]);
});
