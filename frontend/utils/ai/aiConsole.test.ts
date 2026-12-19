/** @jest-environment node */
import {
    consoleUrl,
    reportVoiceUsage,
    requestVoiceSession,
    triggerWords,
} from "./aiConsole";

const reply = (status: number, body: unknown) =>
    jest.fn(async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    })) as any;

beforeEach(() => {
    process.env.AI_CONSOLE_URL = "https://console.example/v2/ai/";
});

it("accepts https consoles, or http on this machine only", () => {
    expect(consoleUrl("https://console.example/v2/ai/")).toBe(
        "https://console.example/v2/ai"
    );
    expect(consoleUrl("http://localhost:4000")).toBe("http://localhost:4000");
    expect(consoleUrl("http://console.example")).toBeNull();
    expect(consoleUrl("")).toBeNull();
    expect(consoleUrl("not a url")).toBeNull();
});

it("asks for a session with the secret and keeps what it needs", async () => {
    const fetchImpl = reply(200, {
        value: "ek_123",
        name: "Romy",
        nameGated: true,
        model: "gpt-realtime",
        altSpellings: ["Romi", "Ro My"],
        otherNames: ["Maya", "romi"],
    });
    const result = await requestVoiceSession(
        { secret: "psk_secret123", botId: "bot_1" },
        fetchImpl
    );
    expect(fetchImpl).toHaveBeenCalledWith(
        "https://console.example/v2/ai/realtime/session",
        expect.objectContaining({
            method: "POST",
            headers: expect.objectContaining({
                Authorization: "Bearer psk_secret123",
            }),
            body: JSON.stringify({ botId: "bot_1" }),
        })
    );
    expect(result).toEqual({
        ok: true,
        value: {
            token: "ek_123",
            model: "gpt-realtime",
            name: "Romy",
            nameGated: true,
            triggers: ["romy", "romi"],
            // Its own spelling is not a sibling's.
            otherTriggers: ["maya"],
        },
    });
});

it("says why a session was refused", async () => {
    const ask = (status: number, body: unknown = {}) =>
        requestVoiceSession(
            { secret: "psk_x", botId: "bot_1" },
            reply(status, body)
        );
    expect(await ask(402, { error: { code: "SPEND_LIMIT_EXCEEDED" } })).toEqual(
        { ok: false, reason: "limit" }
    );
    expect(await ask(401)).toEqual({ ok: false, reason: "secret" });
    expect(await ask(404)).toEqual({ ok: false, reason: "bot" });
    expect(await ask(500)).toEqual({ ok: false, reason: "unavailable" });
    // A success without a token is no session.
    expect(await ask(200, { name: "Romy" })).toEqual({
        ok: false,
        reason: "unavailable",
    });
});

it("is unavailable without a console or when it can't be reached", async () => {
    const fetchImpl = jest.fn(async () => {
        throw new Error("offline");
    }) as any;
    expect(
        await requestVoiceSession({ secret: "psk_x", botId: "b" }, fetchImpl)
    ).toEqual({ ok: false, reason: "unavailable" });

    delete process.env.AI_CONSOLE_URL;
    const unused = reply(200, {});
    expect(
        await requestVoiceSession({ secret: "psk_x", botId: "b" }, unused)
    ).toEqual({ ok: false, reason: "unavailable" });
    expect(unused).not.toHaveBeenCalled();
});

it("falls back to the default model for an odd model name", async () => {
    const result: any = await requestVoiceSession(
        { secret: "psk_x", botId: "b" },
        reply(200, { value: "ek", model: "x/../y?" })
    );
    expect(result.value.model).toBe("gpt-realtime");
});

it("passes usage on", async () => {
    const fetchImpl = reply(200, {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    expect(
        await reportVoiceUsage(
            { secret: "psk_x", botId: "bot_1", tokens: 42 },
            fetchImpl
        )
    ).toBe(true);
    expect((fetchImpl as jest.Mock).mock.calls[0][0]).toBe(
        "https://console.example/v2/ai/realtime/usage"
    );
    expect(
        await reportVoiceUsage(
            { secret: "psk_x", botId: "bot_1", tokens: 42 },
            reply(500, {})
        )
    ).toBe(false);
});

it("turns names into trigger words", () => {
    expect(triggerWords(["Ro My", "", null, "ROMY", "x".repeat(60)])).toEqual([
        "romy",
        "x".repeat(40),
    ]);
    expect(triggerWords("Romy")).toEqual([]);
});
