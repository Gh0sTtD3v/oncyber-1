/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { VoiceFields } from "./VoiceFields";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string, values?: Record<string, string>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => values?.[k] ?? ""),
}));

const mockSecret = jest.fn();
jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: { avatarVoiceSecret: (a: any) => mockSecret(a) },
}));

let container: HTMLDivElement;
let root: Root;
const onBotId = jest.fn();

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function show(botId = "") {
    await act(async () => {
        root.render(
            <VoiceFields
                exhibitId="space-1"
                avatarId="pup"
                botId={botId}
                onBotId={onBotId}
            />
        );
    });
}

function type(el: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
    )!.set!;
    act(() => {
        el.focus();
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === text
    ) as HTMLButtonElement;

const secretInput = () =>
    container.querySelector<HTMLInputElement>('input[type="password"]');

it("saves a typed secret to the server and keeps only its hint", async () => {
    mockSecret
        .mockResolvedValueOnce({ type: "ok", hint: null })
        .mockResolvedValueOnce({ type: "ok", hint: "psk_…t123" });
    await show();
    expect(mockSecret).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
        action: "status",
    });
    type(secretInput()!, " psk_secret123 ");
    await act(async () => button("Save").click());
    expect(mockSecret).toHaveBeenLastCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
        action: "set",
        secret: "psk_secret123",
    });
    expect(secretInput()).toBeNull();
    expect(container.textContent).toContain("Saved on the server · psk_…t123");
    expect(container.innerHTML).not.toContain("psk_secret123");
});

it("says when the secret isn't one", async () => {
    mockSecret
        .mockResolvedValueOnce({ type: "ok", hint: null })
        .mockResolvedValueOnce({ type: "invalid", hint: null });
    await show();
    type(secretInput()!, "sk-live");
    await act(async () => button("Save").click());
    expect(container.textContent).toContain(
        "doesn't look like a project secret"
    );
    expect(secretInput()).not.toBeNull();
});

it("replaces a saved secret", async () => {
    mockSecret.mockResolvedValue({ type: "ok", hint: "psk_…t123" });
    await show();
    expect(secretInput()).toBeNull();
    act(() => button("Replace").click());
    expect(secretInput()).not.toBeNull();
});

it("removes a saved secret", async () => {
    mockSecret.mockResolvedValue({ type: "ok", hint: "psk_…t123" });
    await show();
    mockSecret.mockResolvedValueOnce({ type: "ok", hint: null });
    await act(async () => button("Remove").click());
    expect(mockSecret).toHaveBeenLastCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
        action: "clear",
    });
    expect(secretInput()).not.toBeNull();
});

it("saves the bot ID when it loses focus", async () => {
    mockSecret.mockResolvedValue({ type: "ok", hint: null });
    await show("bot_old");
    const bot = container.querySelector<HTMLInputElement>(
        'input:not([type="password"])'
    )!;
    expect(bot.value).toBe("bot_old");
    type(bot, "bot_new");
    act(() => bot.blur());
    expect(onBotId).toHaveBeenCalledWith("bot_new");
});
