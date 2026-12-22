/** @jest-environment node */
const mockKey = {
    hint: jest.fn(),
    set: jest.fn(),
    clear: jest.fn(),
    check: jest.fn(),
};
const mockStore = {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    assertOwn: jest.fn(),
};
const mockKnowledge = { list: jest.fn(), add: jest.fn(), remove: jest.fn() };

jest.mock("@utils/rpc/server", () => ({
    NoApi: jest.fn(),
    proc: (options) => Object.assign(options.handler, { _RPC_OPTS: options }),
}));
jest.mock("@utils/ai/userOpenAiKey", () => ({
    looksLikeOpenAiKey: (v: string) => /^sk-[\w-]{20,}$/.test(v ?? ""),
    checkOpenAiKey: (...a: any[]) => mockKey.check(...a),
    userOpenAiKeyHint: (...a: any[]) => mockKey.hint(...a),
    setUserOpenAiKey: (...a: any[]) => mockKey.set(...a),
    clearUserOpenAiKey: (...a: any[]) => mockKey.clear(...a),
}));
jest.mock("@utils/ai/aiBots", () => ({
    listBots: (...a: any[]) => mockStore.list(...a),
    createBot: (...a: any[]) => mockStore.create(...a),
    updateBot: (...a: any[]) => mockStore.update(...a),
    deleteBot: (...a: any[]) => mockStore.remove(...a),
    assertOwnBot: (...a: any[]) => mockStore.assertOwn(...a),
    publicBot: ({ owner, ...bot }: any) => bot,
}));
jest.mock("@utils/ai/botKnowledge", () => ({
    listKnowledge: (...a: any[]) => mockKnowledge.list(...a),
    addKnowledge: (...a: any[]) => mockKnowledge.add(...a),
    removeKnowledge: (...a: any[]) => mockKnowledge.remove(...a),
}));
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import {
    botKnowledge,
    deleteBot,
    myBots,
    myOpenAiKey,
    saveBot,
} from "./aiBots";

const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";
const PIP = "bot_pip0000000000000";
const as = (fn: any, body: any, userId = "0xMe") =>
    fn.call({ userId, req: {} }, body);

beforeEach(() => {
    jest.clearAllMocks();
    mockKey.check.mockResolvedValue("ok");
    mockKey.set.mockResolvedValue("sk-proj-…a1b2");
    mockStore.assertOwn.mockResolvedValue(undefined);
    mockKnowledge.list.mockResolvedValue([]);
});

it("all need a signed-in account", () => {
    for (const fn of [myOpenAiKey, myBots, saveBot, deleteBot, botKnowledge])
        expect((fn as any)._RPC_OPTS.auth).toBe(true);
});

describe("myOpenAiKey", () => {
    it("stores a working key for the caller and returns only its hint", async () => {
        const res = await as(myOpenAiKey, { action: "set", key: ` ${KEY} ` });
        expect(res).toEqual({ type: "ok", hint: "sk-proj-…a1b2" });
        expect(mockKey.check).toHaveBeenCalledWith(KEY);
        expect(mockKey.set).toHaveBeenCalledWith("0xMe", KEY);
        expect(JSON.stringify(res)).not.toContain(KEY);
    });

    it("stores nothing OpenAI refuses or that isn't a key", async () => {
        expect(await as(myOpenAiKey, { action: "set", key: "nope" })).toEqual({
            type: "invalid",
            hint: null,
        });
        mockKey.check.mockResolvedValueOnce("refused");
        expect(await as(myOpenAiKey, { action: "set", key: KEY })).toEqual({
            type: "refused",
            hint: null,
        });
        expect(mockKey.set).not.toHaveBeenCalled();
    });

    it("reports and clears", async () => {
        mockKey.hint.mockResolvedValueOnce("sk-…a1b2");
        expect(await as(myOpenAiKey, { action: "status" })).toEqual({
            type: "ok",
            hint: "sk-…a1b2",
        });
        await as(myOpenAiKey, { action: "clear" });
        expect(mockKey.clear).toHaveBeenCalledWith("0xMe");
    });
});

describe("bots", () => {
    const pip = { id: PIP, owner: "0xme", name: "Pip" };

    it("lists the caller's bots without their owner", async () => {
        mockStore.list.mockResolvedValue([pip]);
        expect(await as(myBots, {})).toEqual({
            bots: [{ id: PIP, name: "Pip" }],
        });
        expect(mockStore.list).toHaveBeenCalledWith("0xMe");
    });

    it("creates, changes and deletes the caller's own", async () => {
        mockStore.create.mockResolvedValue(pip);
        expect(await as(saveBot, { fields: { name: "Pip" } })).toEqual({
            type: "ok",
            bot: { id: PIP, name: "Pip" },
        });
        expect(mockStore.create).toHaveBeenCalledWith("0xMe", { name: "Pip" });

        mockStore.update.mockResolvedValue({ ...pip, voice: "ash" });
        await as(saveBot, { botId: PIP, fields: { voice: "ash" } });
        expect(mockStore.update).toHaveBeenCalledWith("0xMe", PIP, {
            voice: "ash",
        });

        await as(deleteBot, { botId: PIP });
        expect(mockStore.remove).toHaveBeenCalledWith("0xMe", PIP);
    });

    it("says when the account has too many bots", async () => {
        mockStore.create.mockResolvedValue(null);
        expect(await as(saveBot, { fields: {} })).toEqual({
            type: "full",
            bot: null,
        });
    });

    it("accepts only bot ids", () => {
        const schema = (deleteBot as any)._RPC_OPTS.schema;
        expect(schema.safeParse({ botId: PIP }).success).toBe(true);
        expect(schema.safeParse({ botId: "bot_../x" }).success).toBe(false);
    });
});

describe("botKnowledge", () => {
    it("adds and removes files on the caller's own bot", async () => {
        mockKnowledge.add.mockResolvedValue({ type: "ok" });
        mockKnowledge.list.mockResolvedValue([{ id: "f1", name: "a.txt" }]);
        expect(
            await as(botKnowledge, {
                botId: PIP,
                action: "add",
                name: "a.txt",
                text: "Facts",
            })
        ).toEqual({ type: "ok", files: [{ id: "f1", name: "a.txt" }] });
        expect(mockStore.assertOwn).toHaveBeenCalledWith("0xMe", PIP);
        expect(mockKnowledge.add).toHaveBeenCalledWith(PIP, {
            name: "a.txt",
            text: "Facts",
        });
        await as(botKnowledge, { botId: PIP, action: "remove", fileId: "f1" });
        expect(mockKnowledge.remove).toHaveBeenCalledWith(PIP, "f1");
    });

    it("refuses someone else's bot", async () => {
        mockStore.assertOwn.mockRejectedValueOnce(new Error("Bot not found"));
        await expect(
            as(botKnowledge, { botId: PIP, action: "list" })
        ).rejects.toThrow("Bot not found");
        expect(mockKnowledge.list).not.toHaveBeenCalled();
    });
});
