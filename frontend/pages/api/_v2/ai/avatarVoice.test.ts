/** @jest-environment node */
const mockGetExhibit = jest.fn();
const mockReserve = jest.fn();
const mockSession = jest.fn();
const mockUsage = jest.fn();
const mockSecrets = {
    get: jest.fn(),
    hint: jest.fn(),
    set: jest.fn(),
    clear: jest.fn(),
};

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
jest.mock("@utils/ai/aiConsole", () => ({
    requestVoiceSession: (...a: any[]) => mockSession(...a),
    reportVoiceUsage: (...a: any[]) => mockUsage(...a),
}));
jest.mock("@utils/ai/avatarVoiceSecrets", () => ({
    isProjectSecret: (v: string) => /^psk_\w{8,}$/.test(v ?? ""),
    getAvatarVoiceSecret: (...a: any[]) => mockSecrets.get(...a),
    avatarVoiceSecretHint: (...a: any[]) => mockSecrets.hint(...a),
    setAvatarVoiceSecret: (...a: any[]) => mockSecrets.set(...a),
    clearAvatarVoiceSecret: (...a: any[]) => mockSecrets.clear(...a),
}));
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import {
    avatarVoiceSecret,
    avatarVoiceSession,
    avatarVoiceUsage,
} from "./avatarVoice";

const space = {
    id: "space-1",
    owner: "0xowner",
    editors: ["0xeditor"],
    artworks: {
        pup: {
            data: {
                id: "pup",
                ai: { enabled: true, name: "Pip", botId: "bot_pip" },
            },
        },
        mute: { data: { id: "mute", ai: { enabled: true } } },
    },
};

const ctx = (userId: string | null) => ({
    userId,
    req: { headers: { "x-forwarded-for": "203.0.113.7" } },
});

beforeEach(() => {
    jest.clearAllMocks();
    mockGetExhibit.mockResolvedValue(space);
    mockReserve.mockResolvedValue(true);
    mockSecrets.get.mockResolvedValue("psk_secret123");
    mockSecrets.set.mockResolvedValue("psk_…t123");
});

describe("avatarVoiceSecret", () => {
    const call = (userId: string, body: any) =>
        (avatarVoiceSecret as any).call(ctx(userId), {
            exhibitId: "space-1",
            avatarId: "pup",
            ...body,
        });

    it("lets editors set a secret and only returns its hint", async () => {
        const res = await call("0xEDITOR", {
            action: "set",
            secret: " psk_secret123 ",
        });
        expect(res).toEqual({ type: "ok", hint: "psk_…t123" });
        expect(mockSecrets.set).toHaveBeenCalledWith(
            "space-1",
            "pup",
            "psk_secret123"
        );
    });

    it("refuses anyone else", async () => {
        await expect(
            call("0xvisitor", { action: "set", secret: "psk_secret123" })
        ).rejects.toThrow("editors");
        await expect(call("0xvisitor", { action: "status" })).rejects.toThrow();
        expect(mockSecrets.set).not.toHaveBeenCalled();
    });

    it("rejects what isn't a project secret", async () => {
        expect(
            await call("0xowner", { action: "set", secret: "sk-live-key" })
        ).toEqual({ type: "invalid", hint: null });
        expect(mockSecrets.set).not.toHaveBeenCalled();
    });

    it("reports and clears", async () => {
        mockSecrets.hint.mockResolvedValue("psk_…t123");
        expect(await call("0xowner", { action: "status" })).toEqual({
            type: "ok",
            hint: "psk_…t123",
        });
        expect(await call("0xowner", { action: "clear" })).toEqual({
            type: "ok",
            hint: null,
        });
        expect(mockSecrets.clear).toHaveBeenCalledWith("space-1", "pup");
    });
});

describe("avatarVoiceSession", () => {
    const call = (userId: string | null, avatarId = "pup") =>
        (avatarVoiceSession as any).call(ctx(userId), {
            exhibitId: "space-1",
            avatarId,
        });

    it("returns the console's session for a visitor", async () => {
        mockSession.mockResolvedValue({
            ok: true,
            value: { token: "ek_1", name: "Pip", nameGated: false },
        });
        expect(await call("0xvisitor")).toEqual({
            type: "session",
            token: "ek_1",
            name: "Pip",
            nameGated: false,
        });
        expect(mockSession).toHaveBeenCalledWith({
            botId: "bot_pip",
            secret: "psk_secret123",
        });
        expect(mockReserve).toHaveBeenCalledWith("space-1", "user:0xvisitor");
    });

    it("refuses without a bot, a secret, access or budget", async () => {
        expect(await call("0xvisitor", "mute")).toEqual({
            type: "refused",
            reason: "off",
        });
        // Signed out, and the avatar doesn't allow guests.
        expect(await call(null)).toEqual({
            type: "refused",
            reason: "sign-in",
        });
        mockSecrets.get.mockResolvedValueOnce(null);
        expect(await call("0xvisitor")).toEqual({
            type: "refused",
            reason: "no-secret",
        });
        mockReserve.mockResolvedValueOnce(false);
        expect(await call("0xvisitor")).toEqual({
            type: "refused",
            reason: "busy",
        });
        mockSession.mockResolvedValueOnce({ ok: false, reason: "limit" });
        expect(await call("0xvisitor")).toEqual({
            type: "refused",
            reason: "limit",
        });
    });
});

it("passes usage on only for an avatar the caller may talk to", async () => {
    mockUsage.mockResolvedValue(true);
    const call = (userId: string | null) =>
        (avatarVoiceUsage as any).call(ctx(userId), {
            exhibitId: "space-1",
            avatarId: "pup",
            tokens: 120,
        });
    expect(await call("0xvisitor")).toEqual({ ok: true });
    expect(mockUsage).toHaveBeenCalledWith({
        botId: "bot_pip",
        secret: "psk_secret123",
        tokens: 120,
    });
    expect(await call(null)).toEqual({ ok: false });
    expect(mockUsage).toHaveBeenCalledTimes(1);
});

it("accepts placed artwork ids and nothing stranger", () => {
    const schema = (avatarVoiceSession as any)._RPC_OPTS.schema;
    const ok = (avatarId: string) =>
        schema.safeParse({ exhibitId: "space-1", avatarId }).success;
    expect(ok("0.00X2.85X-4.60X0.00X0.00X0.00@f1797634480726")).toBe(true);
    expect(ok("pup")).toBe(true);
    expect(ok("a/b")).toBe(false);
    expect(ok("a b")).toBe(false);
    expect(ok("")).toBe(false);
});
