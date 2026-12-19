/** @jest-environment node */
const mockCreate = jest.fn();
const mockReserve = jest.fn();
const mockGetExhibit = jest.fn();

jest.mock("@utils/rpc/server", () => ({
    NoApi: jest.fn(),
    proc: (options) => Object.assign(options.handler, { _RPC_OPTS: options }),
}));
jest.mock("openai", () => ({
    Configuration: jest.fn(),
    OpenAIApi: jest.fn(() => ({ createChatCompletion: mockCreate })),
}));
jest.mock("pages/api/exhibit", () => ({
    getExhibitById: (id: string) => mockGetExhibit(id),
}));
jest.mock("@utils/ai/avatarChatLimiter", () => ({
    reserveAvatarChatMessage: (...args: any[]) => mockReserve(...args),
}));
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import { avatarChat } from "./avatarChat";

const space = {
    id: "space-1",
    owner: "0xowner",
    editors: ["0xowner"],
    info: { title: "Night Show" },
    artworks: {
        guide: {
            data: {
                id: "guide",
                name: "sunshine.vrm",
                ai: { enabled: true, name: "Ada", persona: "A docent." },
            },
        },
        dusk: { data: { id: "dusk", name: "Dusk", credit: { artist: "Rae" } } },
    },
};

const call = (userId: string | null, body: any = {}) =>
    (avatarChat as any).call(
        { userId, req: { headers: { "x-forwarded-for": "203.0.113.7" } } },
        {
            exhibitId: "space-1",
            avatarId: "guide",
            messages: [{ role: "visitor", text: "Show me something" }],
            ...body,
        }
    );

beforeEach(() => {
    jest.clearAllMocks();
    process.env.OPENAI_API_KEY = "test-key";
    mockGetExhibit.mockResolvedValue(space);
    mockReserve.mockResolvedValue(true);
    mockCreate.mockResolvedValue({
        data: {
            choices: [
                {
                    message: {
                        content: '{"reply":"Follow me!","goTo":"dusk"}',
                    },
                },
            ],
        },
    });
});

it("answers in character from the saved space", async () => {
    await expect(call("0xVisitor")).resolves.toEqual({
        type: "reply",
        reply: "Follow me!",
        goTo: "dusk",
    });
    const request = mockCreate.mock.calls[0][0];
    expect(request.messages[0].role).toBe("system");
    expect(request.messages[0].content).toContain("You are Ada");
    expect(request.messages[0].content).toContain("A docent.");
    expect(request.messages[0].content).toContain('- dusk: "Dusk", by Rae');
    expect(request.messages[1]).toEqual({
        role: "user",
        content: "Show me something",
    });
    expect(mockReserve).toHaveBeenCalledWith("space-1", "user:0xvisitor");
});

it("asks signed-out visitors to sign in unless guests are allowed", async () => {
    await expect(call(null)).resolves.toEqual({
        type: "refused",
        reason: "sign-in",
    });
    expect(mockCreate).not.toHaveBeenCalled();

    const open = JSON.parse(JSON.stringify(space));
    open.artworks.guide.data.ai["allowGuests"] = true;
    mockGetExhibit.mockResolvedValue(open);
    await expect(call(null)).resolves.toMatchObject({ type: "reply" });
    expect(mockReserve).toHaveBeenCalledWith("space-1", "ip:203.0.113.7");
});

it("stops at the rate limit before asking the model", async () => {
    mockReserve.mockResolvedValue(false);
    await expect(call("0xVisitor")).resolves.toEqual({
        type: "refused",
        reason: "busy",
    });
    expect(mockCreate).not.toHaveBeenCalled();
});

it("refuses avatars whose AI is off, and unknown avatars", async () => {
    const off = JSON.parse(JSON.stringify(space));
    off.artworks.guide.data.ai.enabled = false;
    mockGetExhibit.mockResolvedValue(off);
    await expect(call("0xVisitor")).resolves.toEqual({
        type: "refused",
        reason: "off",
    });
    await expect(call("0xVisitor", { avatarId: "nope" })).rejects.toThrow(
        "Avatar not found"
    );
});

it("is unavailable without a server key", async () => {
    delete process.env.OPENAI_API_KEY;
    await expect(call("0xVisitor")).resolves.toEqual({
        type: "refused",
        reason: "unavailable",
    });
});
