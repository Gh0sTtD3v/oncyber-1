/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AiBotsDashboard } from "./AiBotsDashboard";

// The real account context loads the whole app's clients.
jest.mock("@components/context/UserContext", () => ({
    UserContext: require("react").createContext(null),
}));
const { UserContext } = jest.requireMock("@components/context/UserContext");

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string, values?: Record<string, any>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => String(values?.[k] ?? "")),
}));
jest.mock("@features/studio/styles/StudioTheme", () => ({
    StudioTheme: () => null,
}));
const mockSignIn = jest.fn();
jest.mock("@ui/components/ConnectWallet/SignInSheetHost", () => ({
    useSignInSheet: () => ({ open: mockSignIn }),
}));
const mockRouter = {
    pathname: "/ai",
    query: {} as any,
    replace: jest.fn(),
};
jest.mock("@utils/factory/httpPinata", () => ({ uploadFile: jest.fn() }));
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));

const mockApi = {
    myOpenAiKey: jest.fn(),
    myBots: jest.fn(),
    saveBot: jest.fn(),
    deleteBot: jest.fn(),
    botKnowledge: jest.fn(),
};
jest.mock("@api/ai/_api", () => {
    const api = new Proxy(
        {},
        { get: (_, name: string) => (a: any) => (mockApi as any)[name](a) }
    );
    return {
        __esModule: true,
        default: new Proxy(
            {},
            {
                get: (_, name: string) =>
                    name === "opts"
                        ? () => api
                        : (a: any) => (mockApi as any)[name](a),
            }
        ),
    };
});
const mockRead = jest.fn();
jest.mock("@features/ai-avatar/readKnowledgeFile", () => ({
    KNOWLEDGE_ACCEPT: ".txt,.pdf",
    readKnowledgeFile: (f: File) => mockRead(f),
}));

const PIP = "bot_pip0000000000000";
const pip = {
    id: PIP,
    name: "Pip",
    instructions: "",
    voice: "marin",
    nameGated: false,
    altSpellings: [],
    createdAt: 1,
    updatedAt: 1,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
    mockRouter.query = {};
    mockRouter.replace.mockImplementation(({ query }) => {
        mockRouter.query = query;
        return Promise.resolve(true);
    });
    mockApi.myOpenAiKey.mockResolvedValue({ type: "ok", hint: "sk-…a1b2" });
    mockApi.myBots.mockResolvedValue({ bots: [pip] });
    mockApi.botKnowledge.mockResolvedValue({ type: "ok", files: [] });
    mockApi.saveBot.mockImplementation(async ({ botId, fields }) => ({
        type: "ok",
        bot: { ...pip, id: botId ?? "bot_new0000000000000", ...fields },
    }));
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const user = { isSignedIn: true, isAnonInitialized: true };

async function show(context: any = user) {
    await act(async () =>
        root.render(
            <UserContext.Provider value={context}>
                <AiBotsDashboard />
            </UserContext.Provider>
        )
    );
    // The first bot opens (the address changes): render again.
    await act(async () =>
        root.render(
            <UserContext.Provider value={context}>
                <AiBotsDashboard />
            </UserContext.Provider>
        )
    );
}

const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === text
    )!;

const field = (label: string) =>
    container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[aria-labelledby="${
            Array.from(container.querySelectorAll("[id]")).find(
                (el) => el.textContent === label
            )?.id
        }"]`
    )!;

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const proto =
        el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
    act(() => {
        el.focus();
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

it("asks signed-out visitors to sign in", async () => {
    await show({ isSignedIn: false, isAnonInitialized: true });
    expect(container.textContent).toContain("Sign in to make bots");
    act(() => button("Sign in").click());
    expect(mockSignIn).toHaveBeenCalled();
    expect(mockApi.myBots).not.toHaveBeenCalled();
});

it("lists the account's bots with their IDs and opens the first", async () => {
    await show();
    expect(container.textContent).toContain("OpenAI API key");
    expect(container.textContent).toContain("Saved on the server · sk-…a1b2");
    expect(container.textContent).toContain(PIP);
    expect(mockRouter.query).toEqual({ bot: PIP });
    expect((field("Name") as HTMLInputElement).value).toBe("Pip");
});

it("makes a new bot and opens it", async () => {
    await show();
    await act(async () => button("New bot").click());
    expect(mockApi.saveBot).toHaveBeenCalledWith({
        fields: { name: "New bot" },
    });
    expect(mockRouter.query).toEqual({ bot: "bot_new0000000000000" });
    expect((field("Name") as HTMLInputElement).value).toBe("New bot");
});

it("saves a bot's name and instructions when they lose focus", async () => {
    await show();
    const name = field("Name");
    type(name, "Romy");
    expect(mockApi.saveBot).not.toHaveBeenCalled();
    await act(async () => name.blur());
    expect(mockApi.saveBot).toHaveBeenLastCalledWith({
        botId: PIP,
        fields: expect.objectContaining({ name: "Romy" }),
    });
    const instructions = field("Instructions");
    type(instructions, "You are a guide.");
    await act(async () => instructions.blur());
    expect(mockApi.saveBot).toHaveBeenLastCalledWith({
        botId: PIP,
        fields: expect.objectContaining({
            name: "Romy",
            instructions: "You are a guide.",
        }),
    });
});

it("chooses a voice from a menu and answers only when named", async () => {
    await show();
    expect(container.querySelector("select")).toBeNull();
    const voice = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === "Marin"
    )!;
    act(() => voice.click());
    const coral = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    ).find((b) => b.textContent === "Coral")!;
    await act(async () => coral.click());
    expect(mockApi.saveBot).toHaveBeenLastCalledWith({
        botId: PIP,
        fields: expect.objectContaining({ voice: "coral" }),
    });
    await act(async () =>
        container
            .querySelector<HTMLButtonElement>(
                '[aria-label="Answer only when named"]'
            )!
            .click()
    );
    const spellings = field("Other spellings");
    type(spellings, "Pipp, Pipe");
    await act(async () => spellings.blur());
    expect(mockApi.saveBot).toHaveBeenLastCalledWith({
        botId: PIP,
        fields: expect.objectContaining({
            nameGated: true,
            altSpellings: ["Pipp", "Pipe"],
        }),
    });
});

it("adds knowledge files as text and removes them", async () => {
    mockRead.mockResolvedValue({ type: "ok", text: "Facts" });
    await show();
    mockApi.botKnowledge.mockResolvedValueOnce({
        type: "ok",
        files: [{ id: "f1", name: "notes.txt", chars: 5 }],
    });
    const picker = container.querySelector<HTMLInputElement>(
        'input[type="file"][multiple]'
    )!;
    Object.defineProperty(picker, "files", {
        value: [new File(["Facts"], "notes.txt")],
        configurable: true,
    });
    await act(async () => {
        picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(mockApi.botKnowledge).toHaveBeenLastCalledWith({
        botId: PIP,
        action: "add",
        name: "notes.txt",
        text: "Facts",
    });
    expect(container.textContent).toMatch(
        /5 of 12[,.\u00a0 ]?000 characters used\./
    );

    mockApi.botKnowledge.mockResolvedValueOnce({ type: "ok", files: [] });
    await act(async () =>
        container
            .querySelector<HTMLButtonElement>(
                '[aria-label="Remove notes.txt"]'
            )!
            .click()
    );
    expect(mockApi.botKnowledge).toHaveBeenLastCalledWith({
        botId: PIP,
        action: "remove",
        fileId: "f1",
    });
});

it("says why a file couldn't be added", async () => {
    mockRead.mockResolvedValue({ type: "empty" });
    await show();
    const picker = container.querySelector<HTMLInputElement>(
        'input[type="file"][multiple]'
    )!;
    Object.defineProperty(picker, "files", {
        value: [new File([""], "scan.pdf")],
        configurable: true,
    });
    await act(async () => {
        picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("scan.pdf has no text to read");
});

it("deletes a bot only after confirming", async () => {
    mockApi.deleteBot.mockResolvedValue({ ok: true });
    await show();
    act(() => button("Delete").click());
    expect(mockApi.deleteBot).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Delete this bot and its files?");
    await act(async () => button("Delete bot").click());
    expect(mockApi.deleteBot).toHaveBeenCalledWith({ botId: PIP });
    expect(container.textContent).toContain("No bots yet");
});

it("warns when no key is set", async () => {
    mockApi.myOpenAiKey.mockResolvedValue({ type: "ok", hint: null });
    await show();
    expect(container.textContent).toContain("Add your OpenAI API key first");
});
