/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AiAvatar } from "./index";
import {
    NEW_AVATAR_AI_KEY,
    NewAvatarAiSwitch,
    useNewAvatarAi,
} from "../../../Avatars/NewAvatarAiSwitch";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string) => text,
}));

jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: { avatarVoiceSecret: jest.fn(() => Promise.resolve({})) },
}));

const mockMesh: { current: any } = { current: null };
const mockUpdate = jest.fn((opts: any) => {
    opts.targetMesh.userData = { ...opts.targetMesh.userData, ...opts.data };
});
jest.mock("@features/studio/EditWorldMenu/hooks/worldHooks", () => ({
    useSelectedArtwork: () => mockMesh.current,
}));
jest.mock("@features/studio/EditWorldMenu/context/WorldEditContext", () => ({
    useEditWorld: () => ({ handleUpdateArtworkData: mockUpdate }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUpdate.mockClear();
    mockMesh.current = { userData: { id: "guide" } };
    localStorage.clear();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const switchFor = (label: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

function savedAi() {
    return mockUpdate.mock.calls.map(([opts]) => opts.data.ai);
}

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

it("switches AI on with guiding allowed and guests kept out", () => {
    act(() => root.render(<AiAvatar />));
    expect(container.querySelector("textarea")).toBeNull();
    act(() => switchFor("AI").click());
    expect(savedAi()).toEqual([
        {
            enabled: true,
            name: "",
            persona: "",
            allowGuests: false,
            guide: true,
            botId: "",
        },
    ]);
    expect(container.querySelector("textarea")).not.toBeNull();
});

it("saves the name and character when they lose focus", () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    type(container.querySelector("input")!, " Ada ");
    expect(mockUpdate).not.toHaveBeenCalled();
    act(() => container.querySelector("input")!.blur());
    type(container.querySelector("textarea")!, "A docent");
    act(() => container.querySelector("textarea")!.blur());
    expect(savedAi()[1]).toMatchObject({ name: "Ada", persona: "A docent" });
});

it("lets signed-out visitors talk only when switched on", () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    act(() => switchFor("Signed-out visitors can talk").click());
    expect(savedAi()[0].allowGuests).toBe(true);
    expect(container.textContent).toContain("Anyone with the link");
    act(() => switchFor("Guide visitors to artworks").click());
    expect(savedAi()[1].guide).toBe(false);
});

it("the picker remembers AI for new avatars", () => {
    let state: [boolean, (on: boolean) => void];
    function Probe() {
        state = useNewAvatarAi();
        return <NewAvatarAiSwitch value={state[0]} onChange={state[1]} />;
    }
    act(() => root.render(<Probe />));
    expect(state![0]).toBe(false);
    act(() => switchFor("AI for new avatars").click());
    expect(state![0]).toBe(true);
    expect(localStorage.getItem(NEW_AVATAR_AI_KEY)).toBe("1");
    expect(container.textContent).toContain("talk with visitors");
});
