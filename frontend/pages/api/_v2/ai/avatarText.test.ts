/** @jest-environment node */
const mockGetExhibit = jest.fn();
const mockReserve = jest.fn();
const mockReply = jest.fn();
const mockKey = jest.fn();
const mockBots = new Map<string, any>();
const mockFiles = jest.fn();

jest.mock("@utils/rpc/server", () => ({
    NoApi: jest.fn(),
    proc: (options) => Object.assign(options.handler, { _RPC_OPTS: options }),
}));
jest.mock("pages/api/exhibit", () => ({
    getExhibitById: (id: string) => mockGetExhibit(id),
}));
jest.mock("@utils/ai/avatarChatLimiter", () => ({
    reserveAvatarChatMessage: (...a: any[]) => mockReserve(...a),
}));
jest.mock("@utils/ai/textReply", () => ({
    textReply: (...a: any[]) => mockReply(...a),
}));
jest.mock("@utils/ai/userOpenAiKey", () => ({
    getUserOpenAiKey: (...a: any[]) => mockKey(...a),
}));
jest.mock("@utils/ai/botKnowledge", () => ({
    knowledgeFiles: (...a: any[]) => mockFiles(...a),
}));
jest.mock("@utils/ai/aiBots", () => ({
    getBot: async (id: string) => mockBots.get(id) ?? null,
}));
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import { avatarText } from "./avatarText";

const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";
const PIP = "bot_pip0000000000000";
const MAYA = "bot_maya000000000000";
const STRANGER = "bot_strngr0000000000";

const bot = (id: string, owner: string, name: string, spellings = []) => ({
    id,
    owner,
    name,
    instructions: "A docent.",
    voice: "coral",
    nameGated: false,
    altSpellings: spellings,
});

const space = {
    id: "space-1",
    owner: "0xowner",
    editors: ["0xeditor"],
    artworks: {
        pup: { data: { id: "pup", ai: { enabled: true, botId: PIP } } },
        maya: { data: { id: "maya", ai: { enabled: true, botId: MAYA } } },
        nobot: { data: { id: "nobot", ai: { enabled: true } } },
        stolen: {
            data: { id: "stolen", ai: { enabled: true, botId: STRANGER } },
        },
    },
};

const ctx = (userId: string | null) => ({
    userId,
    req: { headers: { "x-forwarded-for": "203.0.113.7" } },
});
const HISTORY = [
    { from: "visitor", text: "Hi" },
    { from: "bot", text: "Hello!" },
    { from: "visitor", text: "Who made this?" },
];
const call = (userId: string | null, avatarId = "pup", history = HISTORY) =>
    (avatarText as any).call(ctx(userId), {
        exhibitId: "space-1",
        avatarId,
        history,
    });

beforeEach(() => {
    jest.clearAllMocks();
    mockBots.clear();
    mockBots.set(PIP, bot(PIP, "0xowner", "Pip", ["Pipp"]));
    mockBots.set(MAYA, bot(MAYA, "0xeditor", "Maya", ["Maia"]));
    mockBots.set(STRANGER, bot(STRANGER, "0xsomeoneelse", "Eve"));
    mockGetExhibit.mockResolvedValue(space);
    mockReserve.mockResolvedValue(true);
    mockKey.mockResolvedValue(KEY);
    mockFiles.mockResolvedValue([{ name: "a.txt", text: "Facts" }]);
    mockReply.mockResolvedValue({ ok: true, text: "Pip made it." });
});

it("replies as the avatar's bot, on its owner's key", async () => {
    expect(await call("0xvisitor")).toEqual({
        type: "reply",
        name: "Pip",
        text: "Pip made it.",
    });
    expect(mockKey).toHaveBeenCalledWith("0xowner");
    expect(mockFiles).toHaveBeenCalledWith(PIP);
    const [args] = mockReply.mock.calls[0];
    expect(args.apiKey).toBe(KEY);
    expect(args.exhibitId).toBe("space-1");
    expect(args.character).toMatchObject({ name: "Pip" });
    expect(args.history).toEqual(HISTORY);
    expect(mockReserve).toHaveBeenCalledWith("space-1", "user:0xvisitor");
});

it("answers only a visitor's new message", async () => {
    expect(
        await call("0xvisitor", "pup", [{ from: "bot", text: "Hello!" }])
    ).toEqual({ type: "refused", reason: "unavailable" });
    expect(mockReply).not.toHaveBeenCalled();
});

it("won't answer as a bot whose owner doesn't edit the space", async () => {
    expect(await call("0xvisitor", "stolen")).toEqual({
        type: "refused",
        reason: "bot",
    });
    expect(mockKey).not.toHaveBeenCalled();
});

it("refuses without a bot, access, a key or budget", async () => {
    expect(await call("0xvisitor", "nobot")).toEqual({
        type: "refused",
        reason: "no-bot",
    });
    expect(await call(null)).toEqual({ type: "refused", reason: "sign-in" });
    mockKey.mockResolvedValueOnce(null);
    expect(await call("0xvisitor")).toEqual({
        type: "refused",
        reason: "no-key",
    });
    mockReserve.mockResolvedValueOnce(false);
    expect(await call("0xvisitor")).toEqual({
        type: "refused",
        reason: "busy",
    });
    mockReply.mockResolvedValueOnce({ ok: false, reason: "limit" });
    expect(await call("0xvisitor")).toEqual({
        type: "refused",
        reason: "limit",
    });
});
