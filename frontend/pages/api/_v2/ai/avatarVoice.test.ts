/** @jest-environment node */
const mockGetExhibit = jest.fn();
const mockReserve = jest.fn();
const mockStart = jest.fn();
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
jest.mock("@utils/ai/realtimeSession", () => ({
    startVoiceSession: (...a: any[]) => mockStart(...a),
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

import { avatarVoiceSession } from "./avatarVoice";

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
const call = (userId: string | null, avatarId = "pup") =>
    (avatarVoiceSession as any).call(ctx(userId), {
        exhibitId: "space-1",
        avatarId,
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
    mockStart.mockResolvedValue({
        ok: true,
        value: { token: "ek_1", model: "gpt-realtime", name: "Pip" },
    });
});

it("starts a session as the avatar's bot, on its owner's key", async () => {
    expect(await call("0xvisitor")).toEqual({
        type: "session",
        token: "ek_1",
        model: "gpt-realtime",
        name: "Pip",
    });
    expect(mockKey).toHaveBeenCalledWith("0xowner");
    expect(mockFiles).toHaveBeenCalledWith(PIP);
    const [args] = mockStart.mock.calls[0];
    expect(args.apiKey).toBe(KEY);
    expect(args.character).toMatchObject({ name: "Pip", voice: "coral" });
    // The other bots in the space whose owners edit it; not the stranger's.
    expect(args.otherNames).toEqual(["Maya", "Maia", "Eve"]);
    expect(mockReserve).toHaveBeenCalledWith("space-1", "user:0xvisitor");
});

it("won't speak as a bot whose owner doesn't edit the space", async () => {
    expect(await call("0xvisitor", "stolen")).toEqual({
        type: "refused",
        reason: "bot",
    });
    expect(mockKey).not.toHaveBeenCalled();
    mockBots.delete(PIP);
    expect(await call("0xvisitor")).toEqual({ type: "refused", reason: "bot" });
});

it("refuses without a bot, access, a key or budget", async () => {
    expect(await call("0xvisitor", "nobot")).toEqual({
        type: "refused",
        reason: "no-bot",
    });
    // Signed out, and the avatar doesn't allow guests.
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
    mockStart.mockResolvedValueOnce({ ok: false, reason: "limit" });
    expect(await call("0xvisitor")).toEqual({
        type: "refused",
        reason: "limit",
    });
});

it("accepts placed artwork ids and nothing stranger", () => {
    const schema = (avatarVoiceSession as any)._RPC_OPTS.schema;
    const ok = (avatarId: string) =>
        schema.safeParse({ exhibitId: "space-1", avatarId }).success;
    expect(ok("0.00X2.85X-4.60X0.00X0.00X0.00@f1797634480726")).toBe(true);
    expect(ok("pup")).toBe(true);
    expect(ok("a/b")).toBe(false);
    expect(ok("")).toBe(false);
});
