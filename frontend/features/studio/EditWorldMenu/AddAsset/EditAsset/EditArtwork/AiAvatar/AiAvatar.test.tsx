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
    tx: (text: string, values?: Record<string, any>) =>
        text.replace(/\{(\w+)\}/g, (_, k) => String(values?.[k] ?? "")),
}));

const mockBots = jest.fn();
jest.mock("@api/ai/_api", () => {
    const api = { myBots: (a: any) => mockBots(a) };
    return { __esModule: true, default: { ...api, opts: () => api } };
});

const PIP = "bot_pip0000000000000";
const MAYA = "bot_maya000000000000";

const mockMesh: { current: any } = { current: null };
const mockUpdate = jest.fn((opts: any) => {
    opts.targetMesh.userData = { ...opts.targetMesh.userData, ...opts.data };
});
jest.mock("@features/studio/EditWorldMenu/hooks/worldHooks", () => ({
    useSelectedArtwork: () => mockMesh.current,
}));
jest.mock("@features/studio/EditWorldMenu/context/WorldEditContext", () => ({
    useEditWorld: () => ({
        handleUpdateArtworkData: mockUpdate,
        exhibit: { id: "space-1" },
    }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
    mockBots.mockResolvedValue({
        bots: [
            { id: PIP, name: "Pip" },
            { id: MAYA, name: "Maya" },
        ],
    });
    mockMesh.current = { userData: { id: "guide", name: "sunshine.vrm" } };
    localStorage.clear();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const switchFor = (label: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

const flush = () => act(async () => {});

function savedAi() {
    return mockUpdate.mock.calls.map(([opts]) => opts.data.ai);
}

it("switches AI on with guests kept out", async () => {
    act(() => root.render(<AiAvatar />));
    expect(switchFor("Signed-out visitors can talk")).toBeNull();
    act(() => switchFor("AI").click());
    await flush();
    expect(savedAi()).toEqual([
        {
            enabled: true,
            allowGuests: false,
            botId: "",
            hearingRange: 5,
            global: false,
            private: false,
            walkSpeed: 1.4,
            stride: 1,
        },
    ]);
    expect(switchFor("Signed-out visitors can talk")).not.toBeNull();
});

const caption = () =>
    container.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
const rows = () =>
    Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')
    );

it("picks the bot from a menu of the account's bots, by name and ID", async () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    await flush();
    expect(container.querySelector("select")).toBeNull();
    expect(caption().textContent).toBe("Choose a bot");
    await act(async () => caption().click());
    expect(rows().map((r) => r.textContent)).toEqual([
        `Pip${PIP}`,
        `Maya${MAYA}`,
    ]);
    act(() => rows()[1].click());
    expect(savedAi().at(-1)).toMatchObject({ botId: MAYA });
    expect(caption().textContent).toBe("Maya");
});

it("shows a bot that isn't the account's own by its ID", async () => {
    mockMesh.current.userData.ai = {
        enabled: true,
        botId: "bot_other00000000000",
    };
    act(() => root.render(<AiAvatar />));
    await flush();
    expect(caption().textContent).toBe("bot_other00000000000");
    expect(container.textContent).toContain("isn't one of yours");
});

it("links to the dashboard to make bots", async () => {
    mockBots.mockResolvedValue({ bots: [] });
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    await flush();
    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/ai");
    expect(link.textContent).toBe("Make a bot and set your OpenAI key");
});

it("lets signed-out visitors talk only when switched on", async () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    await flush();
    act(() => switchFor("Signed-out visitors can talk").click());
    expect(savedAi()[0].allowGuests).toBe(true);
    expect(container.textContent).toContain("Anyone with the link");
});

it("global hides the hearing range", async () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    await flush();
    expect(container.textContent).toContain("Hearing range (m)");
    act(() => switchFor("Global").click());
    expect(savedAi()[0].global).toBe(true);
    expect(container.textContent).not.toContain("Hearing range (m)");
    expect(container.textContent).toContain("hears everyone in the space");
});

it("private makes it single player", async () => {
    mockMesh.current.userData.ai = { enabled: true };
    act(() => root.render(<AiAvatar />));
    await flush();
    expect(container.textContent).toContain("Multiplayer: everyone nearby");
    act(() => switchFor("Private").click());
    expect(savedAi()[0].private).toBe(true);
    expect(container.textContent).toContain("Single player");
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
