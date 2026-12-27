/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";

jest.mock("@components/context/I18nContext", () => ({
    useCyberTranslation: () => ({
        t: (s: TemplateStringsArray) => s[0],
    }),
    tx: (s: string, vars: Record<string, string> = {}) =>
        s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ""),
}));
jest.mock("@ui/components/Avatar", () => ({
    __esModule: true,
    default: ({ src }: { src: string }) => <img alt="" src={src} />,
}));

import AiCharacters from "./AiCharacters";
import {
    getAiDirectState,
    resetAiDirectMessages,
    setAiContacts,
} from "@features/ai-avatar/aiDirectMessages";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    resetAiDirectMessages();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const render = (search = "", onOpen = jest.fn()) => {
    act(() => root.render(<AiCharacters search={search} onOpen={onOpen} />));
    return onOpen;
};

it("is hidden when the space has no AI characters", () => {
    render();
    expect(container.innerHTML).toBe("");
});

it("lists the AI characters and opens a conversation with one", () => {
    act(() =>
        setAiContacts([
            { avatarId: "pup", name: "Pip", picture: "pip.png" },
            { avatarId: "jane", name: "Jane", picture: "" },
        ])
    );
    const onOpen = render();
    expect(container.textContent).toContain("AI_CHARACTERS");
    const rows = container.querySelectorAll("button");
    expect(rows).toHaveLength(2);
    expect(rows[0].getAttribute("aria-label")).toBe("Message Pip");
    act(() => rows[0].click());
    expect(getAiDirectState().request).toEqual({ id: "ai:pup", nonce: 1 });
    expect(onOpen).toHaveBeenCalled();
});

it("follows the people search", () => {
    act(() =>
        setAiContacts([
            { avatarId: "pup", name: "Pip", picture: "" },
            { avatarId: "jane", name: "Jane", picture: "" },
        ])
    );
    render("ja");
    expect(container.querySelectorAll("button")).toHaveLength(1);
    render("zzz");
    expect(container.innerHTML).toBe("");
});
