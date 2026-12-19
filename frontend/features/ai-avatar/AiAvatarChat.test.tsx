/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AiAvatarChat } from "./AiAvatarChat";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string, values?: Record<string, string>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => values?.[k] ?? ""),
}));

let container: HTMLDivElement;
let root: Root;
const onOpen = jest.fn();
const onClose = jest.fn();
const onSend = jest.fn();
const nearby = { id: "guide", name: "Ada" };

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

function show(props: Partial<React.ComponentProps<typeof AiAvatarChat>> = {}) {
    act(() =>
        root.render(
            <AiAvatarChat
                nearby={nearby}
                open={false}
                messages={[]}
                status={{ type: "idle" }}
                onOpen={onOpen}
                onClose={onClose}
                onSend={onSend}
                {...props}
            />
        )
    );
}

function key(k: string, opts: KeyboardEventInit = {}) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: k, ...opts }));
    });
}

it("shows nothing with no AI avatar in reach", () => {
    show({ nearby: null });
    expect(container.textContent).toBe("");
});

it("prompts to talk, and T or a click opens", () => {
    show();
    expect(container.textContent).toContain("Talk to Ada");
    key("t");
    expect(onOpen).toHaveBeenCalledTimes(1);
    key("T", { shiftKey: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
    act(() => container.querySelector("button")!.click());
    expect(onOpen).toHaveBeenCalledTimes(2);
});

it("sends what was typed and clears the field", () => {
    show({ open: true });
    const input = container.querySelector("input")!;
    expect(document.activeElement).toBe(input);
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
    )!.set!;
    act(() => {
        setter.call(input, "  Hello  ");
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
        container
            .querySelector("form")!
            .dispatchEvent(
                new Event("submit", { bubbles: true, cancelable: true })
            );
    });
    expect(onSend).toHaveBeenCalledWith("Hello");
    expect(input.value).toBe("");
});

it("doesn't send while thinking, and says so", () => {
    show({
        open: true,
        messages: [{ role: "visitor", text: "Hi" }],
        status: { type: "thinking" },
    });
    expect(container.textContent).toContain("Ada is thinking…");
    expect(
        container.querySelector<HTMLButtonElement>('button[type="submit"]')!
            .disabled
    ).toBe(true);
});

it("explains refusals and walking", () => {
    show({ open: true, status: { type: "error", reason: "sign-in" } });
    expect(container.textContent).toContain("Sign in to talk to Ada.");
    show({ open: true, status: { type: "error", reason: "busy" } });
    expect(container.textContent).toContain("needs a short break");
    show({ open: true, status: { type: "walking", title: "Dusk" } });
    expect(container.textContent).toContain("Walking to Dusk.");
});

it("Escape closes the conversation", () => {
    show({ open: true });
    key("Escape");
    expect(onClose).toHaveBeenCalled();
});

describe("a voiced avatar", () => {
    const voice = { gated: true, micOn: true, caption: "" };

    it("says how to talk out loud, and T still types", () => {
        show({ voice });
        expect(container.textContent).toContain("Say “Ada” to talk out loud");
        expect(container.textContent).toContain("Type to Ada");
        show({ voice: { ...voice, gated: false } });
        expect(container.textContent).toContain("Ada is listening");
    });

    it("asks for the mic when it is off", () => {
        show({ voice: { ...voice, micOn: false } });
        expect(container.textContent).toContain(
            "Turn on your mic to talk to Ada out loud"
        );
    });

    it("shows what it said last", () => {
        show({ voice: { ...voice, caption: "This one is Dusk." } });
        const caption = container.querySelector("[aria-live] p");
        expect(caption?.textContent).toBe("Ada This one is Dusk.");
    });

    it("is the plain prompt without a voice", () => {
        show();
        expect(container.querySelector("[aria-live]")).toBeNull();
        expect(container.textContent).toContain("Talk to Ada");
    });
});
