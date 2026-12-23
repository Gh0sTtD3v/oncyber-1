/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useGameDockPanels } from "./useGameDockPanels";
import { gamePauseHeld } from "../contract/gamePause";
import { goToExperience } from "@utils/experienceNavigation";

jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@features/lobby/LobbyExplorePanel", () => ({
    __esModule: true,
    default: ({
        active,
        heading,
        onSelect,
    }: {
        active: boolean;
        heading?: string;
        onSelect(destination: object): void;
    }) => (
        <div
            data-testid="search"
            data-active={active || undefined}
            data-heading={heading}
            onClick={() =>
                onSelect({ id: "gallery", title: "Gallery", href: "/gallery" })
            }
        />
    ),
}));
jest.mock("@utils/experienceNavigation", () => ({
    goToExperience: jest.fn(),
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
    expect(gamePauseHeld()).toBe(false);
    act(() => dock.actions[1].onClick());
    expect(dock.panel).toBe("more");
    expect(gamePauseHeld()).toBe(false);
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

test("the game's group leaves page rows intact and sends the choice after closing", () => {
    const select = jest.fn(() => expect(gamePauseHeld()).toBe(false));
    const closed = jest.fn();
    const credits = jest.fn();
    function Game() {
        dock = useGameDockPanels({
            onClosed: closed,
            onCredits: credits,
            menu: { items: [{ id: "map", label: "Park map" }], select },
        });
        return dock.node;
    }
    act(() => root.render(<Game />));
    expect(container.textContent).toBe("");
    act(() => dock.actions[1].onClick());
    const map = container.querySelector<HTMLButtonElement>(
        '[role="group"] button'
    );
    const page = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Credits"]'
    );
    expect(map.textContent).toBe("Park map");
    expect(page).not.toBeNull();
    expect(document.activeElement.getAttribute("aria-label")).toBe("Copy link");
    act(() => {
        document.activeElement.dispatchEvent(
            new KeyboardEvent("keydown", { key: "End", bubbles: true })
        );
    });
    expect(document.activeElement).toBe(map);
    act(() => map.click());
    expect(select).toHaveBeenCalledWith("map");
    expect(select).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(dock.panel).toBeNull();

    act(() => dock.actions[1].onClick());
    act(() =>
        container
            .querySelector<HTMLButtonElement>('button[aria-label="Credits"]')
            .click()
    );
    expect(dock.panel).toBeNull();
    expect(credits).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledTimes(1);
});

test("a game's settings are the first row of More and open the page's own panel", () => {
    const change = jest.fn();
    const closed = jest.fn();
    const items = [
        { id: "edges", label: "Smooth edges", kind: "toggle", value: true },
        {
            id: "graphics",
            label: "Graphics",
            kind: "choice",
            value: "auto",
            options: [
                { id: "auto", label: "Auto" },
                { id: "high", label: "High" },
            ],
        },
        {
            id: "exposure",
            label: "Exposure",
            kind: "range",
            value: 0.3,
            min: -1.5,
            max: 1.5,
            step: 0.1,
            unit: "EV",
        },
    ] as const;
    function Game({ list = items as any }) {
        dock = useGameDockPanels({
            onClosed: closed,
            settings: { items: list, change },
        });
        return dock.node;
    }
    act(() => root.render(<Game />));
    act(() => dock.actions[1].onClick());
    const first = container.querySelector<HTMLButtonElement>(
        ".more-actions button"
    );
    expect(first.getAttribute("aria-label")).toBe("Settings");
    act(() => first.click());
    expect(dock.panel).toBe("settings");
    const panel = container.querySelector('[role="dialog"]');
    expect(panel.getAttribute("aria-label")).toBe("Settings");

    const edges = panel.querySelector<HTMLButtonElement>('[role="switch"]');
    expect(edges.getAttribute("aria-checked")).toBe("true");
    act(() => edges.click());
    expect(change).toHaveBeenLastCalledWith("edges", false);
    const radios = panel.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    expect(
        Array.from(radios).map((radio) => radio.getAttribute("aria-checked"))
    ).toEqual(["true", "false"]);
    act(() => radios[1].click());
    expect(change).toHaveBeenLastCalledWith("graphics", "high");
    const slider = panel.querySelector<HTMLInputElement>('input[type="range"]');
    expect(slider.getAttribute("aria-valuetext")).toBe("0.3 EV");
    expect(panel.querySelector("output").textContent).toBe("0.3 EV");
    // Arrows walk the rows, and leave a slider's own arrows alone.
    edges.focus();
    act(() => {
        edges.dispatchEvent(
            new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
    });
    expect(document.activeElement).toBe(radios[0]);
    slider.focus();
    act(() => {
        slider.dispatchEvent(
            new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
        );
    });
    expect(document.activeElement).toBe(slider);

    // A press inside keeps it open; Back returns to More.
    act(() => {
        edges.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(dock.panel).toBe("settings");
    act(() =>
        panel
            .querySelector<HTMLButtonElement>(
                'button[aria-label="Back to More"]'
            )
            .click()
    );
    expect(dock.panel).toBe("more");

    // The game takes its settings back: the panel and the row go.
    act(() =>
        container
            .querySelector<HTMLButtonElement>('button[aria-label="Settings"]')
            .click()
    );
    act(() => root.render(<Game list={[]} />));
    expect(dock.panel).toBeNull();
    act(() => dock.actions[1].onClick());
    expect(container.querySelector('button[aria-label="Settings"]')).toBeNull();
});

const self = { id: "me", name: "Rayan", avatar: "" };
const peer = {
    id: "friend",
    name: "Ada",
    avatar: "https://example.org/a.png",
};
const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const menuItem = (text: string) =>
    [
        ...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((item) => item.textContent === text);

test("Users list opens the People panel a space has, and follows the room", () => {
    function Room({ alone = false }) {
        dock = useGameDockPanels({
            users: {
                self,
                status: "connected",
                contacts: alone ? [] : [peer],
                talking: alone ? [] : [peer.id],
            },
        });
        return dock.node;
    }
    act(() => root.render(<Room />));
    act(() => dock.actions[1].onClick());
    act(() => button("Users list").click());
    expect(dock.panel).toBe("people");
    expect(container.querySelector("#lobby-people")).not.toBeNull();
    expect(container.textContent).toContain("2 in this world");
    expect(container.querySelectorAll(".people-list li")).toHaveLength(2);
    expect(
        container.querySelector('[aria-label="Speaking"]').closest("li")
            .textContent
    ).toContain("Ada");
    // A visitor has nothing to manage.
    expect(container.querySelector(".person-more")).toBeNull();
    expect(gamePauseHeld()).toBe(false);
    act(() => root.render(<Room alone />));
    expect(container.querySelectorAll(".people-list li")).toHaveLength(1);
    expect(container.querySelector(".people-list").textContent).toContain(
        "Rayan"
    );
    act(() => button("Close people").click());
    expect(dock.panel).toBeNull();
});

test("a moderator mutes and removes from a person's menu, never another moderator", () => {
    const moderation = {
        mute: jest.fn(() => true),
        remove: jest.fn(() => true),
        travelAll: jest.fn(() => true),
    };
    const other = { id: "mod-2", name: "Grace", avatar: "", mod: true };
    function Room() {
        dock = useGameDockPanels({
            users: {
                self,
                status: "connected",
                contacts: [peer, other],
                talking: [],
                moderation,
            },
        });
        return dock.node;
    }
    act(() => root.render(<Room />));
    act(() => dock.actions[1].onClick());
    act(() => button("Users list").click());
    expect(button("Manage Grace")).toBeNull();
    act(() => button("Manage Ada").click());
    act(() => menuItem("Mute").click());
    expect(moderation.mute).toHaveBeenCalledWith("friend");
    act(() => button("Manage Ada").click());
    act(() => menuItem("Remove from world").click());
    expect(moderation.remove).toHaveBeenCalledWith("friend");
    expect(container.querySelector('[role="menu"]')).toBeNull();
});

test("a moderator takes everyone to the world they choose in Search", () => {
    jest.useFakeTimers();
    const moderation = {
        mute: jest.fn(() => true),
        remove: jest.fn(() => true),
        travelAll: jest.fn(() => true),
    };
    function Room() {
        dock = useGameDockPanels({
            users: {
                self,
                status: "connected",
                contacts: [peer],
                talking: [],
                moderation,
            },
        });
        return dock.node;
    }
    act(() => root.render(<Room />));
    act(() => dock.actions[1].onClick());
    act(() => button("Users list").click());
    act(() => button("Manage Rayan").click());
    act(() => menuItem("Take everyone to another world").click());
    expect(dock.panel).toBe("search");
    const search = container.querySelector<HTMLElement>(
        '[data-testid="search"]'
    );
    expect(search.dataset.heading).toBe("Take everyone to another world");
    act(() => search.click());
    expect(moderation.travelAll).toHaveBeenCalledWith({
        href: "/gallery",
        title: "Gallery",
        id: "gallery",
    });
    expect(goToExperience).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(500));
    expect(goToExperience).toHaveBeenCalledWith(
        "/gallery",
        expect.any(Function)
    );
    // Search opened the ordinary way is a visit of one's own again.
    act(() => dock.actions[0].onClick());
    expect(
        container.querySelector<HTMLElement>('[data-testid="search"]').dataset
            .heading
    ).toBeUndefined();
    jest.useRealTimers();
});

test("park visitors find Go to them and only moderators can bring everyone", () => {
    const goTo = jest.fn(),
        summonAll = jest.fn();
    const moderation = {
        mute: () => true,
        remove: () => true,
        travelAll: () => true,
        summonAll,
    };
    function Room({ admin = false }) {
        dock = useGameDockPanels({
            users: {
                self,
                status: "connected",
                contacts: [peer],
                talking: [],
                goTo,
                moderation: admin ? moderation : null,
            },
        });
        return dock.node;
    }
    function open() {
        act(() => dock.actions[1].onClick());
        act(() => button("Users list").click());
    }
    act(() => root.render(<Room />));
    open();
    expect(button("Manage Rayan")).toBeNull();
    act(() => button("Manage Ada").click());
    expect(menuItem("Bring everyone here")).toBeUndefined();
    act(() => menuItem("Go to them").click());
    expect(goTo).toHaveBeenCalledWith("friend");
    expect(dock.panel).toBeNull();
    act(() => root.render(<Room admin />));
    open();
    act(() => button("Manage Rayan").click());
    act(() => menuItem("Bring everyone here").click());
    expect(summonAll).toHaveBeenCalledTimes(1);
    expect(dock.panel).toBeNull();
});
