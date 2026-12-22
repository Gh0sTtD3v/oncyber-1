/** @jest-environment node */
const mockDocs = new Map<string, any>();
jest.mock("@utils/firebaseAdmin", () => ({
    db: {
        collection: (name: string) => ({
            doc: (id: string) => {
                const key = `${name}/${id}`;
                return {
                    get: async () => ({
                        exists: mockDocs.has(key),
                        get: (field: string) => mockDocs.get(key)?.[field],
                    }),
                    set: async (data: any) => mockDocs.set(key, data),
                    delete: async () => mockDocs.delete(key),
                };
            },
        }),
    },
}));

import {
    checkOpenAiKey,
    clearUserOpenAiKey,
    getUserOpenAiKey,
    looksLikeOpenAiKey,
    setUserOpenAiKey,
    userOpenAiKeyHint,
} from "./userOpenAiKey";

// A made-up key.
const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";

beforeEach(() => {
    mockDocs.clear();
    process.env.SECRET_JWT_KEY = "a-long-random-test-key";
});

it("stores the key sealed and gives back only a hint", async () => {
    expect(await getUserOpenAiKey("0xOwner")).toBeNull();
    expect(await setUserOpenAiKey("0xOwner", KEY)).toBe("sk-proj-…a1b2");
    const stored = mockDocs.get("aiUserKeys/0xowner");
    expect(JSON.stringify(stored)).not.toContain(KEY);
    expect(await getUserOpenAiKey("0xOwner")).toBe(KEY);
    expect(await userOpenAiKeyHint("0xOwner")).toBe("sk-proj-…a1b2");
    await clearUserOpenAiKey("0xOwner");
    expect(await getUserOpenAiKey("0xOwner")).toBeNull();
});

it("recognises OpenAI keys", () => {
    expect(looksLikeOpenAiKey(KEY)).toBe(true);
    expect(looksLikeOpenAiKey("sk-short")).toBe(false);
    expect(looksLikeOpenAiKey("psk_" + "x".repeat(24))).toBe(false);
    expect(looksLikeOpenAiKey("sk-has space " + "x".repeat(20))).toBe(false);
});

it("checks a key with OpenAI", async () => {
    const answer = (status: number) =>
        jest.fn(async () => ({ ok: status < 300, status })) as any;
    const ok = answer(200);
    expect(await checkOpenAiKey(KEY, ok)).toBe("ok");
    expect(ok.mock.calls[0][0]).toBe("https://api.openai.com/v1/models");
    expect(ok.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(await checkOpenAiKey(KEY, answer(401))).toBe("refused");
    expect(await checkOpenAiKey(KEY, answer(500))).toBe("unreachable");
    const down = jest.fn(async () => {
        throw new Error("offline");
    }) as any;
    expect(await checkOpenAiKey(KEY, down)).toBe("unreachable");
});
