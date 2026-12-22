/** @jest-environment node */
const mockDocs = new Map<string, any>();
const mockDeleteKnowledge = jest.fn();

jest.mock("./botKnowledge", () => ({
    deleteBotKnowledge: (id: string) => mockDeleteKnowledge(id),
}));
jest.mock("@utils/firebaseAdmin", () => {
    const where = (field: string, _op: string, value: any) => {
        const matches = () =>
            [...mockDocs.entries()].filter(([, d]) => d[field] === value);
        return {
            get: async () => ({
                docs: matches().map(([id, d]) => ({ id, data: () => d })),
            }),
            count: () => ({
                get: async () => ({
                    data: () => ({ count: matches().length }),
                }),
            }),
        };
    };
    return {
        db: {
            collection: () => ({
                where,
                doc: (id: string) => ({
                    get: async () => ({
                        id,
                        exists: mockDocs.has(id),
                        data: () => mockDocs.get(id),
                    }),
                    set: async (d: any) => mockDocs.set(id, d),
                    update: async (d: any) =>
                        mockDocs.set(id, { ...mockDocs.get(id), ...d }),
                    delete: async () => mockDocs.delete(id),
                }),
            }),
        },
    };
});

import {
    createBot,
    deleteBot,
    getBot,
    listBots,
    newBotId,
    publicBot,
    updateBot,
} from "./aiBots";
import { isBotId } from "@features/ai-avatar/aiBot";

beforeEach(() => {
    mockDocs.clear();
    jest.clearAllMocks();
});

it("makes bot IDs in the bot ID format", () => {
    const ids = new Set(Array.from({ length: 50 }, newBotId));
    expect(ids.size).toBe(50);
    ids.forEach((id) => expect(isBotId(id)).toBe(true));
});

it("creates bots for an account, tidied, and lists only its own", async () => {
    const pip = await createBot("0xMe", { name: "  Pip ", voice: "ash" });
    await createBot("0xSomeoneElse", { name: "Eve" });
    expect(pip).toMatchObject({ owner: "0xme", name: "Pip", voice: "ash" });
    expect((await listBots("0xME")).map((b) => b.name)).toEqual(["Pip"]);
    expect(publicBot(pip)).not.toHaveProperty("owner");
    expect(await getBot(pip.id)).toMatchObject({ name: "Pip" });
    expect(await getBot("not-a-bot")).toBeNull();
});

it("lets only the owner change or delete a bot", async () => {
    const pip = await createBot("0xMe", { name: "Pip" });
    await expect(
        updateBot("0xSomeoneElse", pip.id, { name: "Stolen" })
    ).rejects.toThrow("Bot not found");
    await expect(deleteBot("0xSomeoneElse", pip.id)).rejects.toThrow(
        "Bot not found"
    );
    expect((await getBot(pip.id)).name).toBe("Pip");

    const changed = await updateBot("0xme", pip.id, {
        instructions: "A docent.",
    });
    expect(changed).toMatchObject({ name: "Pip", instructions: "A docent." });

    await deleteBot("0xME", pip.id);
    expect(mockDeleteKnowledge).toHaveBeenCalledWith(pip.id);
    expect(await getBot(pip.id)).toBeNull();
});

it("stops at the per-account limit", async () => {
    for (let i = 0; i < 50; i++) await createBot("0xme");
    expect(await createBot("0xme")).toBeNull();
});
