/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useGameDockPanels } from "./useGameDockPanels";
import { gamePauseHeld } from "../contract/gamePause";

jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@features/lobby/LobbyExplorePanel", () => ({
    __esModule: true,
    default: ({ active }: { active: boolean }) => (
        <div data-testid="search" data-active={active || undefined} />
    ),
}));
jest.mock("@utils/lobbyDestinationBridge", () => ({
    requestLobbyPartyTravel: jest.fn(() => false),
}));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let dock: ReturnType<typeof useGameDockPanels>;
const setShown = jest.fn();

function Harness({ withChat = true }: { withChat?: boolean }) {
    dock = useGameDockPanels({
        chat: withChat ? { shown: true, setShown } : undefined,
    });
    return dock.node;
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
});

test("the dock gains Search worlds and More, as in a space", () => {
    act(() => root.render(<Harness />));
    expect(dock.actions.map((action) => action.id)).toEqual(["search", "more"]);
    expect(dock.panel).toBeNull();
    act(() => dock.actions[0].onClick());
    expect(dock.panel).toBe("search");
    expect(
        container.querySelector('[data-testid="search"][data-active]')
    ).not.toBeNull();
    // A panel over the game pauses it, as the page's menu does.
    expect(gamePauseHeld()).toBe(true);
    act(() => dock.actions[1].onClick());
    expect(dock.panel).toBe("more");
    expect(dock.actions[1].label).toBe("Close More");
    expect(container.textContent).toContain("Copy link");
    const hide = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Hide chat"]'
    );
    act(() => hide.click());
    expect(setShown).toHaveBeenCalledWith(false);
    expect(dock.panel).toBeNull();
    expect(gamePauseHeld()).toBe(false);
});

test("More has no chat row where the game has no chat", () => {
    act(() => root.render(<Harness withChat={false} />));
    act(() => dock.actions[1].onClick());
    expect(container.textContent).not.toContain("Hide chat");
});
