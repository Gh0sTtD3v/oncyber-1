/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { OpenAiKeyField } from "./OpenAiKeyField";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string, values?: Record<string, any>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => String(values?.[k] ?? "")),
}));
const mockKey = jest.fn();
jest.mock("@api/ai/_api", () => {
    const api = { myOpenAiKey: (a: any) => mockKey(a) };
    return { __esModule: true, default: { ...api, opts: () => api } };
});

// A made-up key.
const KEY = "sk-proj-" + "x".repeat(24) + "a1b2";

let container: HTMLDivElement;
let root: Root;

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

const show = () => act(async () => root.render(<OpenAiKeyField />));
const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === text
    )!;

function type(el: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
    )!.set!;
    act(() => {
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

it("saves a key and shows only its hint", async () => {
    mockKey.mockResolvedValueOnce({ type: "ok", hint: null });
    await show();
    const input = container.querySelector<HTMLInputElement>(
        'input[type="password"]'
    )!;
    expect(input).not.toBeNull();
    type(input, KEY);
    mockKey.mockResolvedValueOnce({ type: "ok", hint: "sk-proj-…a1b2" });
    await act(async () => button("Save").click());
    expect(mockKey).toHaveBeenLastCalledWith({
        action: "set",
        key: KEY,
    });
    expect(container.textContent).toContain(
        "Saved on the server · sk-proj-…a1b2"
    );
    expect(container.innerHTML).not.toContain(KEY);
    expect(container.querySelector('input[type="password"]')).toBeNull();
});

it("says when OpenAI refuses the key", async () => {
    mockKey.mockResolvedValueOnce({ type: "ok", hint: null });
    await show();
    type(container.querySelector<HTMLInputElement>("input")!, KEY);
    mockKey.mockResolvedValueOnce({ type: "refused", hint: null });
    await act(async () => button("Save").click());
    expect(container.textContent).toContain("OpenAI refused this key");
});

it("removes a saved key", async () => {
    mockKey.mockResolvedValueOnce({ type: "ok", hint: "sk-…a1b2" });
    await show();
    mockKey.mockResolvedValueOnce({ type: "ok", hint: null });
    await act(async () => button("Remove").click());
    expect(mockKey).toHaveBeenLastCalledWith({
        action: "clear",
    });
    expect(container.querySelector('input[type="password"]')).not.toBeNull();
});
