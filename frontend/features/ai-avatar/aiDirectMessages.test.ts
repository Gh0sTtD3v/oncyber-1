import {
    aiChatId,
    avatarIdOfChat,
    getAiDirectState,
    requestAiDirect,
    resetAiDirectMessages,
    sendAiDirect,
    setAiContacts,
    setAiDirectActions,
} from "./aiDirectMessages";

const PIP = { avatarId: "pup", name: "Pip", picture: "pip.png" };

beforeEach(() => {
    resetAiDirectMessages();
    setAiContacts([PIP]);
});

const texts = () =>
    getAiDirectState().messages.map((m) => [m.from, m.text, !!m.notice]);

it("keeps AI chat ids apart from players'", () => {
    expect(aiChatId("pup")).toBe("ai:pup");
    expect(avatarIdOfChat("ai:pup")).toBe("pup");
    expect(avatarIdOfChat("session-1")).toBeNull();
    expect(avatarIdOfChat(undefined)).toBeNull();
});

it("sends the conversation and adds the reply", async () => {
    const send = jest.fn(async (_args: any) => ({
        type: "reply",
        text: "Hello!",
    }));
    expect(await sendAiDirect(send, "space-1", "pup", " Hi ")).toBe(true);
    expect(send).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
        history: [{ from: "visitor", text: "Hi" }],
    });
    await sendAiDirect(send, "space-1", "pup", "Who made this?");
    expect(send.mock.calls[1][0].history).toEqual([
        { from: "visitor", text: "Hi" },
        { from: "bot", text: "Hello!" },
        { from: "visitor", text: "Who made this?" },
    ]);
    expect(getAiDirectState().pending).toEqual([]);
});

it("says why it didn't answer, and leaves that out of the conversation", async () => {
    const refused = jest.fn(async () => ({
        type: "refused",
        reason: "sign-in",
    }));
    await sendAiDirect(refused, "space-1", "pup", "Hi");
    expect(texts()).toEqual([
        ["visitor", "Hi", false],
        ["bot", "Pip can't answer: sign in to message it", true],
    ]);
    const send = jest.fn(async (_args: any) => ({
        type: "reply",
        text: "Hello!",
    }));
    await sendAiDirect(send, "space-1", "pup", "Hi again");
    expect(send.mock.calls[0][0].history).toEqual([
        { from: "visitor", text: "Hi" },
        { from: "visitor", text: "Hi again" },
    ]);
    const broken = jest.fn(async () => {
        throw new Error("offline");
    });
    await sendAiDirect(broken, "space-1", "pup", "Hello?");
    expect(texts().at(-1)).toEqual([
        "bot",
        "Pip can't answer: its AI service is unavailable",
        true,
    ]);
});

it("waits for one reply before the next message", async () => {
    let finish: (v: any) => void = () => {};
    const send = jest.fn(
        (_args: any) => new Promise((resolve) => (finish = resolve))
    );
    const first = sendAiDirect(send, "space-1", "pup", "Hi");
    expect(getAiDirectState().pending).toEqual(["pup"]);
    expect(await sendAiDirect(send, "space-1", "pup", "Hello?")).toBe(false);
    finish({ type: "reply", text: "Hey" });
    await first;
    expect(send).toHaveBeenCalledTimes(1);
    expect(await sendAiDirect(send, undefined, "pup", "Hi")).toBe(false);
});

it("keeps the same state for the same contacts", () => {
    const before = getAiDirectState();
    setAiContacts([{ ...PIP }]);
    expect(getAiDirectState()).toBe(before);
    setAiContacts([{ ...PIP, name: "Pippa" }]);
    expect(getAiDirectState()).not.toBe(before);
});

it("asks the chat to open a conversation", () => {
    requestAiDirect("pup");
    const first = getAiDirectState().request;
    expect(first).toEqual({ id: "ai:pup", nonce: 1 });
    requestAiDirect("pup");
    expect(getAiDirectState().request?.nonce).toBe(2);
});

it("hands a reply's walks and animations to whoever carries them out", async () => {
    const handler = jest.fn();
    const stop = setAiDirectActions(handler);
    const send = jest.fn(async (_args: any) => ({
        type: "reply",
        text: "Follow me.",
        actions: [
            { type: "move", to: "artwork", artwork: "Two Eyes" },
            { type: "explode" },
        ],
    }));
    await sendAiDirect(send, "space-1", "pup", "Show me Two Eyes");
    expect(handler).toHaveBeenCalledWith("pup", [
        { type: "move", to: "artwork", artwork: "Two Eyes" },
    ]);
    expect(texts().pop()).toEqual(["bot", "Follow me.", false]);

    // A reply that only walks adds no message and no "can't answer".
    const quiet = jest.fn(async (_args: any) => ({
        type: "reply",
        text: "",
        actions: [{ type: "move", to: "home" }],
    }));
    await sendAiDirect(quiet, "space-1", "pup", "Go back");
    expect(texts().pop()).toEqual(["visitor", "Go back", false]);
    stop();
    await sendAiDirect(send, "space-1", "pup", "Again");
    expect(handler).toHaveBeenCalledTimes(2);
});
