jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));
import {
    PERSONAS,
    personaFor,
    speakingSeconds,
    writtenLine,
} from "@features/cafeTerrace/townsfolk";
import { askTownsperson, cleanLine, townsfolkMessages } from "./server";

test("the model reads who they are, then the last turns as a conversation", () => {
    const messages = townsfolkMessages(PERSONAS.waiter, [
        { from: "visitor", text: "Bonsoir" },
        { from: "townsperson", text: "Bonsoir!" },
        { from: "visitor", text: "  " },
    ]);
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toContain("Joseph");
    expect(messages[0].content).toContain("1888");
    expect(messages.slice(1).map((m) => m.role)).toEqual(["user", "assistant"]);
});

test("a spoken line loses its quotes and stage directions", () => {
    expect(cleanLine('"Bonsoir! *wipes a glass* Coffee?"')).toBe(
        "Bonsoir! Coffee?"
    );
});

test("a failed answer is empty, so the page uses a written line", async () => {
    const fetcher: any = async () => ({
        ok: false,
        json: async () => ({ error: { message: "nope" } }),
    });
    const { text } = await askTownsperson(
        PERSONAS.painter,
        [{ from: "visitor", text: "hi" }],
        fetcher,
        { OPENROUTER_API_KEY: "k" }
    );
    expect(text).toBe("");
    expect(writtenLine(PERSONAS.painter, 5)).toBe(PERSONAS.painter.lines[1]);
});

test("everyone in the cast has a voice, and lines take time to say", () => {
    expect(personaFor("nobody").name).toBe("A local");
    expect(speakingSeconds("one two three four five six")).toBeCloseTo(2.4);
    expect(speakingSeconds("")).toBe(1.2);
});

import { parkLine, parkWorker } from "@features/games/townsfolk/parkCast";

test("the gate and five other attendants have a Hamburg setting and separate voices", async () => {
    const staff = ["gate", "orchard", "mirror", "chairs", "music", "boats"].map(
        (id) => parkWorker("luna-" + id)
    );
    expect(new Set(staff.map((p) => p.name)).size).toBe(6);
    expect(parkWorker("constructor")).toBeUndefined();
    const turns = [
        { from: "visitor" as const, text: "Where is the big wheel?" },
    ];
    const mock = jest.fn(async (_url: string, options: RequestInit) => {
        const { messages } = JSON.parse(String(options.body));
        expect(messages[0].content).toContain("Hamburg");
        expect(messages[0].content).toContain("1987");
        expect(messages[0].content).toContain("Lotte");
        expect(messages[0].content).not.toContain("Arles");
        expect(messages[1].content).toBe(turns[0].text);
        return {
            ok: true,
            json: async () => ({
                choices: [{ message: { content: "By the yellow walls!" } }],
            }),
        };
    });
    const answer = await askTownsperson(staff[0], turns, mock as any, {
        OPENROUTER_API_KEY: "test",
    });
    expect(answer.text).toBe("By the yellow walls!");
    expect(parkLine(staff[1], turns)).toContain("gondola");
    expect(
        parkLine(staff[5], [{ from: "visitor", text: "How do I paddle?" }])
    ).toContain("current");
});

import { dailyLimit } from "./server";
test("blank deployment placeholders use the daily allowance, explicit zero stays off", () => {
    expect(dailyLimit({ TOWNSFOLK_DAILY_LIMIT: "  " })).toBe(60);
    expect(dailyLimit({ TOWNSFOLK_DAILY_LIMIT: "0" })).toBe(0);
    expect(dailyLimit({ TOWNSFOLK_DAILY_LIMIT: "12" })).toBe(12);
});

test("a park worker's reply carries its gesture, without the tag", async () => {
    const worker = parkWorker("luna-boats")!;
    const mock = jest.fn(async (_url: string, options: RequestInit) => {
        const { messages } = JSON.parse(String(options.body));
        expect(messages[0].content).toContain("[shrug]");
        return {
            ok: true,
            json: async () => ({
                choices: [
                    {
                        message: {
                            content:
                                "[point] Past the concert shell, on the left.",
                        },
                    },
                ],
            }),
        };
    });
    const answer = await askTownsperson(
        worker,
        [{ from: "visitor", text: "Where are the boats?" }],
        mock as any,
        { OPENROUTER_API_KEY: "test" }
    );
    expect(answer.text).toBe("Past the concert shell, on the left.");
    expect(answer.gesture).toBe("point");
});
