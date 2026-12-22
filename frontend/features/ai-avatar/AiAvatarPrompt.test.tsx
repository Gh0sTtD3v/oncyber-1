/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AiAvatarPrompt, type NearbyVoice } from "./AiAvatarPrompt";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string, values?: Record<string, string>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => values?.[k] ?? ""),
}));

let container: HTMLDivElement;
let root: Root;
const nearby = { id: "pup", name: "Pip" };
const voice: NearbyVoice = {
    live: true,
    gated: true,
    micOn: true,
    problem: "",
};

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const show = (v: Partial<NearbyVoice> = {}, n: any = nearby) =>
    act(() =>
        root.render(<AiAvatarPrompt nearby={n} voice={{ ...voice, ...v }} />)
    );

it("says how to talk out loud", () => {
    show();
    expect(container.textContent).toBe("Say “Pip” to talk");
    show({ gated: false });
    expect(container.textContent).toBe("Pip is listening: just talk");
});

it("asks for the mic, or says it is connecting", () => {
    show({ micOn: false });
    expect(container.textContent).toBe("Turn on your mic to talk to Pip");
    show({ live: false });
    expect(container.textContent).toBe("Connecting Pip's voice…");
});

it("says why it can't talk", () => {
    show({ problem: "no-bot" });
    expect(container.textContent).toBe("Pip can't talk: it has no bot yet");
    show({ problem: "no-key" });
    expect(container.textContent).toContain(
        "its bot's owner hasn't set an OpenAI key"
    );
    show({ problem: "something new" });
    expect(container.textContent).toContain("voice service is unavailable");
});

it("shows nothing without an avatar near", () => {
    show({}, null);
    expect(container.textContent).toBe("");
});
