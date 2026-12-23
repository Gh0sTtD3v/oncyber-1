/** @jest-environment jsdom */
// The catalog lists no game today; these tests keep the games it once
// held as their examples (features/games/testing/catalog.fixture.ts).
jest.mock("@features/games/catalog.generated", () =>
    jest.requireActual("@features/games/testing/catalog.fixture")
);
jest.mock("@features/games/saved/savedData.declared.json", () =>
    jest.requireActual(
        "@features/games/testing/savedData.declared.fixture.json"
    )
);
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import {
    failLobbyDestination,
    isLobbyDestination,
    registerLobbyDestinationEntry,
    waitForLobbyDestinationEntry,
} from "@utils/lobbyDestinationBridge";
import { readLobbyGroupCohort } from "@utils/lobbyGroupContext";
import GamePage from "./GamePage";
import { GAMES } from "./catalog";
import { PARK } from "./townsfolk/parkCast";
import { loadGameCredits, parseGameCredits } from "./interface/gameCredits";

jest.mock("./interface/gameCredits", () => ({
    ...jest.requireActual("./interface/gameCredits"),
    loadGameCredits: jest.fn(async () => null),
}));
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@components/context/UserContext", () => ({
    UserContext: require("react").createContext({}),
}));
jest.mock("@features/lobby/avatarSelection", () => ({
    resolveLobbyAvatar: jest.fn(async () => ({ url: "/avatars/me.vrm" })),
    DEFAULT_LOBBY_AVATAR_URL: "/avatars/default.vrm",
}));
jest.mock("@utils/lobbyDestinationBridge", () => ({
    isLobbyDestination: jest.fn(() => false),
    failLobbyDestination: jest.fn(),
    lobbyDestinationPrepared: jest.fn(),
    lobbyDestinationProgress: jest.fn(),
    registerLobbyDestinationEntry: jest.fn(() => jest.fn()),
    requestLobbyDestinationBack: jest.fn(),
    waitForLobbyDestinationEntry: jest.fn(() => new Promise(() => {})),
}));
jest.mock("@utils/lobbyGroupContext", () => ({
    readLobbyGroupCohort: jest.fn(),
}));
// Layers with tests of their own; this file is about the contract.
let mockTalking: string[] = [];
jest.mock("./social/useGameSocial", () => ({
    useGameSocial: () => ({
        state: { talking: mockTalking },
        conversation: { players: [], messages: [] },
        nameOf: (id: string) => (id === "room-me" ? "You" : "Guest"),
    }),
}));
// The space's shell and loading stars (features/content-host,
// features/worlds) are drawn over the game; their tests are their own.
// The shell is reduced to whether its dock stands aside.
jest.mock("@features/content-host/ExperienceShell", () => ({
    __esModule: true,
    default: ({
        dockAway,
        chat,
    }: {
        dockAway?: boolean;
        chat?: { notices?: React.ReactNode };
    }) => (
        <div
            data-shell=""
            data-chat={chat ? "open" : undefined}
            data-dock-away={dockAway ? "" : undefined}
        >
            {chat?.notices}
        </div>
    ),
}));
let mockDock: Parameters<
    typeof import("./interface/useGameDockPanels").useGameDockPanels
>[0];
jest.mock("./interface/useGameDockPanels", () => ({
    useGameDockPanels: (options: typeof mockDock) => {
        mockDock = options;
        return { panel: null, actions: [], node: null };
    },
}));
jest.mock("@features/worlds/WorldStars", () => ({
    WorldStars: ({ phase }: { phase: string }) => (
        <div data-machine="world-stars" data-state={phase} />
    ),
}));
// Field health only listens; its release lookup and analytics stay out.
jest.mock("./health/gameHealth", () => ({ useGameHealth: () => {} }));
// The page's avatar picker (features/avatar-picker), reduced to its two
// ends: opened by the game's request, and the visitor choosing.
const mockPicker = {
    opened: 0,
    close: () => {},
    choose: (_avatar: { id: string; name?: string; url: string }) => {},
};
jest.mock("@features/avatar-picker/usePageAvatarPicker", () => ({
    usePageAvatarPicker: (onChosen: (avatar: any) => void) => {
        mockPicker.choose = onChosen;
        const [open, setOpen] = jest.requireActual("react").useState(false) as [
            boolean,
            (open: boolean) => void
        ];
        mockPicker.close = () => setOpen(false);
        return {
            isOpen: open,
            open: () => {
                mockPicker.opened++;
                setOpen(true);
            },
            close: () => setOpen(false),
            picker: null,
        };
    },
}));
const mockSetAvatar = jest.fn();
jest.mock("./contract/safeArea", () => ({
    bridgeGameSafeArea: () => () => undefined,
    CONTROLS_PLACEMENT: {},
}));
// Match results: the hook is real; its RPC client needs a bundler. The
// visitor here is signed out, so nothing is recorded.
jest.mock("@api/games/_api", () => ({
    __esModule: true,
    default: { reportResult: jest.fn(), leaderboard: jest.fn() },
}));
// Saved data: the bridge is real; the server store's RPC client needs a
// bundler. The visitor here is signed out, so only the browser is used.
jest.mock("@api/gameSaved/_api", () => ({
    __esModule: true,
    default: { savedRead: jest.fn(), savedWrite: jest.fn() },
}));
// Live editing: off without `?live`; its RPC client needs a bundler.
jest.mock("@api/gameLive/_api", () => ({
    __esModule: true,
    default: { pull: jest.fn(), push: jest.fn() },
}));
// The seat key needs the browser's crypto and storage; the bridge is real.
jest.mock("./room/gameMatch", () => ({
    ...jest.requireActual("./room/gameMatch"),
    matchSeatKey: () => "seat-key-0123456789abcdef",
}));
// The party's room: connects at once as "room-me" with whoever `mockPeers` holds.
let mockRoomLabel: string;
let mockTravelRoom: any;
let mockPeers: any[] = [];
let mockPatch: (() => void) | null = null;
// Its roster and match channel, as the page's match bridge sees the room.
const mockMatchRoom = {
    handlers: {} as Record<string, (message: any) => void>,
    onMessage(type: string, handler: (message: any) => void) {
        this.handlers[type] = handler;
    },
    send: jest.fn(),
};
jest.mock("./room/gameRoom", () => ({
    GameRoom: class {
        sessionId = "room-me";
        mockState: (state: any) => void;
        constructor(
            _who: unknown,
            mockState: (state: any) => void,
            label: string
        ) {
            mockRoomLabel = label;
            this.mockState = mockState;
            // The page's other layers (chat, voice, results...) call room
            // methods this test doesn't care about: they do nothing here.
            const nothing = () => undefined;
            return new Proxy(this, {
                get: (room, key) => (key in room ? room[key] : nothing),
            });
        }
        state: any;
        async connect() {
            mockTravelRoom = this;
            this.state = {
                status: "connected",
                contacts: mockPeers,
                players: mockPeers.length + 1,
            };
            this.mockState(this.state);
            (this as any).onRoom?.(mockMatchRoom);
        }
        set onPatch(listener: (() => void) | null) {
            mockPatch = listener;
        }
        setAvatar(url: string) {
            mockSetAvatar(url);
        }
        onRelay() {}
        relay() {}
        setPose() {}
        get arrived() {
            return mockPeers;
        }
        samplePeers() {
            return mockPeers;
        }
        async close() {}
    },
}));

const cohort = "trip_0123456789abcdef";
const view = {
    cameraOffset: { x: 0, y: 2.1, z: -4.4 },
    cameraTargetOffset: { x: 0, y: 1.2, z: 0 },
    avatarRotation: 0,
    avatarLift: 0,
    fov: 55,
    peers: [
        {
            id: "lobby-a",
            name: "Ada",
            offset: { x: 1, y: 0, z: 0 },
            rotation: 0,
        },
    ],
};
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let sent: any[];
const wait = (ms = 30) =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
    });
const frameWindow = () => host.querySelector("iframe").contentWindow;
/** A message from the game: the sandboxed frame's origin is opaque. */
const fromGame = (data: object) =>
    act(async () => {
        window.dispatchEvent(
            new MessageEvent("message", {
                data,
                source: frameWindow(),
                origin: "null",
            })
        );
    });
const types = () => sent.map((message) => message.type);
const last = (type: string) =>
    sent.filter((message) => message.type === type).at(-1);

async function mount(
    id = "ace",
    frame?: React.ComponentProps<typeof GamePage>["frame"],
    entry?: React.ComponentProps<typeof GamePage>["game"]
) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const game =
        entry ?? (id === PARK ? { ...GAMES.garden, id: PARK } : GAMES[id]);
    await act(async () => root.render(<GamePage game={game} frame={frame} />));
    sent = [];
    jest.spyOn(frameWindow(), "postMessage").mockImplementation(
        ((message: any) => void sent.push(message)) as any
    );
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockTalking = [];
    mockRoomLabel = "";
    mockPeers = [];
    mockPicker.opened = 0;
    mockSetAvatar.mockClear();
    (isLobbyDestination as jest.Mock).mockReturnValue(false);
    (readLobbyGroupCohort as jest.Mock).mockReturnValue(undefined);
    (registerLobbyDestinationEntry as jest.Mock).mockClear();
});
afterEach(async () => {
    jest.restoreAllMocks();
    await act(async () => root.unmount());
    host.remove();
});

test("a contract game is answered in the one prefix and told how to enter", async () => {
    await mount();
    await fromGame({
        type: "oncyber:game:hello",
        contract: 3,
        arrival: { walkable: true },
    });
    await wait();
    expect(types()).toEqual([
        "oncyber:game:identity",
        "oncyber:game:party",
        "oncyber:game:enter",
    ]);
    expect(last("oncyber:game:identity").avatarUrl).toBe("/avatars/me.vrm");
    // The page hands the lobby's clips over, and says so (motion/).
    expect(last("oncyber:game:identity").motion).toBe(true);
    expect(last("oncyber:game:enter")).toMatchObject({
        arrival: { from: "direct", view: null },
        trip: null,
    });
    await fromGame({ type: "oncyber:game:ready" });
    await wait();
    expect(types().at(-1)).toBe("oncyber:game:entered");
    expect(types().some((type) => type.startsWith("ace:"))).toBe(false);
});

test("the park teaches walking on entry and flight only on request from its own frame", async () => {
    localStorage.clear();
    await mount(PARK);
    const keys = () =>
        host.querySelectorAll('[data-game-overlay="movement"] kbd');
    const type = "oncyber:game:movement-hint";
    await fromGame({ type, mode: "flight" });
    expect(keys()).toHaveLength(0);
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await wait();
    await fromGame({ type: "oncyber:game:ready" });
    await wait(60);
    expect(keys()).toHaveLength(4);
    expect(keys()[0].textContent).toBe("W↑");
    expect(
        host.querySelector('[data-game-overlay="movement"]').textContent
    ).toBe("W↑A←S↓D→");
    const pose = { type: "oncyber:game:pose", x: 0, y: 1, z: 0, h: 0, a: 0 };
    await fromGame(pose);
    await fromGame({ ...pose, h: 1 });
    await fromGame({ ...pose, a: 1, x: NaN });
    await fromGame({ type, mode: "other" });
    act(() => {
        window.dispatchEvent(
            new MessageEvent("message", {
                source: window,
                origin: "null",
                data: { type, mode: "flight" },
            })
        );
    });
    expect(keys()).toHaveLength(4);
    jest.useFakeTimers();
    try {
        act(() => jest.advanceTimersByTime(3000));
        expect(keys()).toHaveLength(4);
        await fromGame({ ...pose, a: 1, x: 0.25 });
        expect(keys()).toHaveLength(0);
        await fromGame({ type, mode: "flight" });
        expect(Array.from(keys(), (k) => k.textContent)).toEqual([
            "W",
            "A",
            "S",
            "D",
            "↑",
            "↓",
        ]);
        expect(host.textContent).toContain("Up / Down");
        await fromGame({ type, mode: "flight", moved: true });
        expect(keys()).toHaveLength(0);
    } finally {
        jest.useRealTimers();
        localStorage.clear();
    }
});

test("a game asks for the page's avatar picker and is told what was chosen", async () => {
    await mount("garden");
    // Not before the game has been told who is visiting, and never for
    // another window's message.
    await fromGame({ type: "garden:avatar-picker" });
    expect(mockPicker.opened).toBe(0);
    await fromGame({ type: "garden:hello" });
    await wait(150);
    await act(async () => {
        window.dispatchEvent(
            new MessageEvent("message", {
                data: { type: "garden:avatar-picker" },
                source: window,
                origin: window.location.origin,
            })
        );
    });
    expect(mockPicker.opened).toBe(0);
    await fromGame({ type: "garden:avatar-picker" });
    expect(mockPicker.opened).toBe(1);
    // The picker owns the bottom of the screen: the dock stands aside.
    expect(document.querySelector("[data-shell][data-dock-away]")).not.toBe(
        null
    );

    // The visitor chooses: the game hears it in the form it speaks, and
    // the room's seat wears it for everyone else.
    await act(async () =>
        mockPicker.choose({
            id: "vrm-7",
            name: "Astro",
            url: "/models/astro.vrm",
        })
    );
    expect(last("garden:avatar")).toEqual({
        type: "garden:avatar",
        avatarUrl: "/models/astro.vrm",
        avatarId: "vrm-7",
        avatarName: "Astro",
    });
    expect(mockSetAvatar).toHaveBeenCalledWith("/models/astro.vrm");
});

test("a contract game hears its new avatar in the one prefix", async () => {
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await wait();
    await fromGame({ type: "oncyber:game:avatar-picker" });
    expect(mockPicker.opened).toBe(1);
    await act(async () =>
        mockPicker.choose({
            id: "https://cdn.example/w.vrm",
            url: "https://cdn.example/w.vrm",
        })
    );
    expect(types()).not.toContain("oncyber:game:pause");
    expect(last("oncyber:game:input")).toMatchObject({
        paused: true,
        reason: "avatar",
    });
    await act(async () => mockPicker.close());
    expect(last("oncyber:game:input")).toMatchObject({ paused: false });
    expect(last("oncyber:game:avatar")).toMatchObject({
        avatarUrl: "https://cdn.example/w.vrm",
        avatarName: "Avatar",
    });
    expect(types().some((type) => type.startsWith("ace:"))).toBe(false);
});

test("a build one contract behind still loads, and the page says it is out of date", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 2 });
    await fromGame({ type: "oncyber:game:hello", contract: 2 });
    await wait();
    expect(types()).toContain("oncyber:game:identity");
    expect(host.querySelector("iframe").dataset).toMatchObject({
        contract: "2",
        contractSupport: "older",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(
        /ace speaks game contract 2; this page speaks 3/
    );
});

test.each([
    [1, "too-old"],
    [undefined, "too-old"],
    [99, "too-new"],
])(
    "a build that speaks contract %s is not loaded",
    async (contract, support) => {
        jest.spyOn(console, "warn").mockImplementation(() => {});
        await mount();
        await fromGame({ type: "oncyber:game:hello", contract });
        await wait();
        expect(sent).toEqual([]);
        expect(host.querySelector("iframe").dataset.contractSupport).toBe(
            support
        );
        expect(host.querySelector('[role="status"]').textContent).toMatch(
            /built for another version of Oncyber/
        );
        expect(failLobbyDestination).toHaveBeenCalledWith(
            expect.any(String),
            `ace-contract-${support}`
        );
        // It is never told who is visiting, and is never entered.
        await fromGame({ type: "oncyber:game:ready" });
        await wait();
        for (const kind of ["identity", "enter", "entered"])
            expect(types()).not.toContain(`oncyber:game:${kind}`);
    }
);

test("a build from before the contract is answered in its own prefix", async () => {
    await mount("garden");
    await fromGame({ type: "garden:hello" });
    await wait();
    expect(types().slice(0, 2)).toEqual(["garden:identity", "garden:party"]);
    await fromGame({ type: "garden:ready" });
    await wait(150);
    expect(types()).toContain("garden:entered");
    expect(types()).toContain("garden:peers");
    expect(types().some((type) => type.startsWith("oncyber:game:"))).toBe(
        false
    );
});

test("messages for another game, or from another window, are ignored", async () => {
    await mount();
    await fromGame({ type: "garden:hello" });
    await act(async () => {
        window.dispatchEvent(
            new MessageEvent("message", {
                data: { type: "oncyber:game:hello" },
                source: window,
                origin: window.location.origin,
            })
        );
    });
    await wait();
    expect(sent).toEqual([]);
});

test("a trip from another world is staged under its last frame, as the lobby's is", async () => {
    const travel = jest.requireActual("@utils/nativeWorldTravel");
    travel.beginWorldTravel(view);
    const cover = () => document.querySelector("[data-world-travel]");
    expect(cover()).not.toBeNull();
    await mount();
    await fromGame({
        type: "oncyber:game:hello",
        contract: 3,
        arrival: { walkable: true },
    });
    await wait(300);
    // As on a lobby trip, enter waits for the trip's view.
    expect(types()).toContain("oncyber:game:identity");
    expect(types()).not.toContain("oncyber:game:enter");
    await fromGame({ type: "oncyber:game:ready" });
    const enter = last("oncyber:game:enter");
    expect(enter.arrival).toMatchObject({
        from: "lobby",
        view: {
            cameraOffset: view.cameraOffset,
            cameraTargetOffset: view.cameraTargetOffset,
        },
    });
    // The cover stays until the game has drawn the visitor in that view.
    expect(cover()).not.toBeNull();
    expect(types()).not.toContain("oncyber:game:entered");
    await fromGame({ type: "oncyber:game:arrival-ready" });
    await wait();
    expect(cover()).toBeNull();
    expect(types()).toContain("oncyber:game:entered");
    expect(travel.pendingWorldTravel()).toBeUndefined();
});

test("a lobby trip enters with the lobby's view and the party, then hears who arrived", async () => {
    (isLobbyDestination as jest.Mock).mockReturnValue(true);
    (readLobbyGroupCohort as jest.Mock).mockReturnValue(cohort);
    let reveal: () => void;
    (waitForLobbyDestinationEntry as jest.Mock).mockReturnValue(
        new Promise<void>((resolve) => (reveal = resolve))
    );
    await mount();
    await fromGame({
        type: "oncyber:game:hello",
        contract: 3,
        arrival: { walkable: true },
    });
    await wait(300);
    // On a trip, enter waits for the lobby's final view.
    expect(types()).toContain("oncyber:game:identity");
    expect(types()).not.toContain("oncyber:game:enter");
    await fromGame({ type: "oncyber:game:ready" });

    const { prepareReveal } = (registerLobbyDestinationEntry as jest.Mock).mock
        .calls[0][2];
    let staged = false;
    await act(async () => {
        void prepareReveal({ travelView: view }).then(() => (staged = true));
    });
    const enter = last("oncyber:game:enter");
    expect(enter.arrival).toEqual({
        from: "lobby",
        view: {
            cameraOffset: view.cameraOffset,
            cameraTargetOffset: view.cameraTargetOffset,
            avatarRotation: 0,
            avatarHeight: 1.8,
            fov: 55,
            cameraMode: "third-person",
        },
    });
    expect(enter.trip).toMatchObject({
        id: cohort,
        room: `oncyber-ace-party-${cohort}`,
        size: 2,
        members: [{ id: "lobby-a", name: "Ada" }],
    });
    expect(types()).not.toContain("oncyber:game:arrival");
    // The lobby holds its last frame until the game has drawn the arrival.
    expect(staged).toBe(false);
    await fromGame({ type: "oncyber:game:arrival-ready" });
    await wait();
    expect(staged).toBe(true);
    await act(async () => reveal());
    await wait();
    expect(types()).toContain("oncyber:game:entered");

    // Someone arrives in the party's room: the game hears the new trip.
    mockPeers = [{ id: "room-ada", name: "Ada", pfp: "", vrm: "/a.vrm" }];
    await wait(250);
    expect(last("oncyber:game:party").party).toMatchObject({
        self: "room-me",
        arrived: [{ id: "room-ada", name: "Ada", avatarUrl: "/a.vrm" }],
    });
    const parties = sent.filter((m) => m.type === "oncyber:game:party").length;
    await wait(250);
    // Unchanged rosters aren't repeated.
    expect(sent.filter((m) => m.type === "oncyber:game:party").length).toBe(
        parties
    );

    // The room's roster is part of the same trip, not a message of its own.
    const member = (id: string, order: number) => ({
        id,
        session: `room-${id}`,
        name: id,
        seat: "player",
        state: "here",
        order,
    });
    await act(async () =>
        mockMatchRoom.handlers["game-roster"]({
            self: "m-me",
            host: "m-ada",
            members: [member("m-ada", 1), member("m-me", 2)],
        })
    );
    expect(last("oncyber:game:party").party).toMatchObject({
        self: "room-me",
        roster: {
            self: "m-me",
            host: "m-ada",
            online: true,
            members: [{ id: "m-ada" }, { id: "m-me" }],
        },
    });
    expect(types()).not.toContain("oncyber:game:roster");
    expect(types()).not.toContain("ace:roster");

    // The match channel, both ways, in the one prefix.
    await fromGame({ type: "oncyber:game:match", data: [1, 0, { x: 1 }] });
    expect(mockMatchRoom.send).toHaveBeenCalledWith("game-match", {
        data: [1, 0, { x: 1 }],
    });
    await act(async () =>
        mockMatchRoom.handlers["game-match"](["m-ada", [4, 1, { t: "hit" }]])
    );
    expect(last("oncyber:game:match")).toEqual({
        type: "oncyber:game:match",
        from: "m-ada",
        data: [4, 1, { t: "hit" }],
    });
    expect(types()).not.toContain("ace:match");
});

test("a game that isn't walkable is revealed without waiting", async () => {
    (isLobbyDestination as jest.Mock).mockReturnValue(true);
    await mount();
    await fromGame({
        type: "oncyber:game:hello",
        contract: 3,
        arrival: { walkable: false },
    });
    await wait(300);
    const { prepareReveal } = (registerLobbyDestinationEntry as jest.Mock).mock
        .calls[0][2];
    let staged = false;
    await act(async () => {
        void prepareReveal({ travelView: view }).then(() => (staged = true));
    });
    await wait(0);
    expect(staged).toBe(true);
    expect(last("oncyber:game:enter").arrival.from).toBe("lobby");
});

test("a result is read in the form the game speaks and answered through the page's sender", async () => {
    const result = {
        match: "ace-0123456789",
        format: "singles",
        durationSeconds: 61.5,
        teams: [
            {
                score: 2,
                players: [{ id: "room-a", name: "Ada", kind: "peer" }],
            },
            {
                score: 1,
                players: [{ id: "room-me", name: "Me", kind: "self" }],
            },
        ],
        winner: 0,
    };
    // The page logs each result it refuses.
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await wait();
    await fromGame({ type: "oncyber:game:ready" });
    await wait();
    await fromGame({ type: "oncyber:game:result", result });
    await wait();
    expect(last("oncyber:game:result-status")).toMatchObject({
        match: result.match,
        status: "unrecorded",
        reason: "SIGNED_OUT",
    });
    // The card floats over the game: the safe area measures it.
    const card = host.querySelector("[data-game-result]");
    expect(card?.getAttribute("data-game-overlay")).toBe("result");
    expect(card?.textContent).toContain("Ada");
    // The same match again is refused: one result per match.
    await fromGame({ type: "oncyber:game:result", result });
    await wait();
    expect(last("oncyber:game:result-status").status).toBe("rejected");
    expect(types().some((type) => type.startsWith("ace:"))).toBe(false);
});

test("an older build's result is answered in its own prefix", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await mount("garden");
    await fromGame({ type: "garden:hello" });
    await wait();
    await fromGame({ type: "garden:result", result: { match: "nope" } });
    await wait();
    expect(last("garden:result-status")).toMatchObject({
        status: "rejected",
        reason: "RESULT_MATCH_ID",
    });
    expect(types().some((t) => t.startsWith("oncyber:game:"))).toBe(false);
});

test("loading is read in the form the game speaks and a page menu's pause goes out through the page's sender", async () => {
    const { holdGamePause } = jest.requireActual("./contract/gamePause");
    await mount();
    // A space's stars cover the game until it has drawn.
    const cover = () =>
        host.querySelector<HTMLElement>('[data-machine="world-stars"]');
    expect(cover()?.dataset.state).toBe("loading");
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await wait();
    await fromGame({
        type: "oncyber:game:progress",
        value: 0.5,
        label: "Painting the lines…",
    });
    expect(cover()?.dataset.state).toBe("loading");
    await fromGame({
        type: "oncyber:game:first-frame",
        ms: 900,
        width: 1280,
        height: 720,
    });
    expect(cover()?.dataset.state).toBe("ready");
    // The first frame alone does not enter the game: `ready` does.
    expect(types()).not.toContain("oncyber:game:entered");
    await fromGame({ type: "oncyber:game:ready" });
    await wait();
    expect(types()).toContain("oncyber:game:entered");
    let release = () => {};
    await act(async () => void (release = holdGamePause()));
    expect(last("oncyber:game:pause")).toEqual({
        type: "oncyber:game:pause",
        reason: "menu",
    });
    await act(async () => release());
    expect(last("oncyber:game:resume")).toEqual({
        type: "oncyber:game:resume",
        reason: "menu",
    });
    expect(types().some((type) => type.startsWith("ace:"))).toBe(false);
});

test("the game uses the shared content sandbox and keeps gamepad input", async () => {
    await mount();
    const frame = host.querySelector("iframe");
    expect(frame.getAttribute("sandbox")).toBe(
        "allow-scripts allow-pointer-lock"
    );
    expect(frame.hasAttribute("credentialless")).toBe(true);
    expect(frame.getAttribute("allow")).toContain("microphone 'none'");
    expect(frame.getAttribute("allow")).toContain("gamepad *");
});

test.each([
    { name: "You", ids: ["room-me"] },
    { name: "Guest", ids: ["room-a"] },
    { name: "You, Guest", ids: ["room-me", "room-a"] },
])('voice activity keeps "$name talking" out of chat', async ({ ids }) => {
    mockTalking = ids;
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await wait();
    await fromGame({ type: "oncyber:game:ready" });
    const chat = host.querySelector('[data-chat="open"]');
    expect(chat).not.toBeNull();
    expect(chat.textContent).not.toMatch(/talking/i);
});

test("a photo gets a fresh port, canceled on replacement, load or menu removal", async () => {
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ type: "oncyber:game:ready" });
    const register = (label: string) =>
        fromGame({
            type: "oncyber:game:menu",
            items: [{ id: "photo", label }],
        });
    const action = { type: "oncyber:game:menu-action", id: "photo" };
    const original = {
        MessageChannel: globalThis.MessageChannel,
        ImageBitmap: globalThis.ImageBitmap,
    };
    const ports: {
        reply: object;
        close: jest.Mock;
        postMessage: jest.Mock;
    }[] = [];
    try {
        Object.assign(globalThis, {
            ImageBitmap: class {},
            MessageChannel: class {
                port1 = { close: jest.fn(), postMessage: jest.fn() };
                port2 = {};
                constructor() {
                    ports.push({ ...this.port1, reply: this.port2 });
                }
            },
        });
        await register("Photo album");
        mockDock.menu.select("photo");
        expect(frameWindow().postMessage).toHaveBeenLastCalledWith(action, "*");
        expect(ports).toHaveLength(0);
        await register("Take a photo");
        mockDock.menu.select("photo");
        expect(frameWindow().postMessage).toHaveBeenLastCalledWith(
            action,
            "*",
            [ports[0].reply]
        );
        mockDock.menu.select("photo");
        expect(ports[1].reply).not.toBe(ports[0].reply);
        expect(ports[0].close).toHaveBeenCalledTimes(1);
        host.querySelector("iframe")!.dispatchEvent(new Event("load"));
        expect(ports[1].close).toHaveBeenCalledTimes(1);
        await register("Take a photo");
        mockDock.menu.select("photo");
        await fromGame({ type: "oncyber:game:menu", items: [] });
        expect(ports).toHaveLength(3);
        for (const port of ports) {
            expect(port.postMessage).toHaveBeenCalledWith(false);
            expect(port.close).toHaveBeenCalledTimes(1);
        }
    } finally {
        Object.assign(globalThis, original);
    }
});

test("plain Tab opens chat only on the ready park surface outside pauses", async () => {
    await mount(PARK);
    const tab = () => {
        const event = new KeyboardEvent("keydown", {
            code: "Tab",
            bubbles: true,
            cancelable: true,
        });
        act(() => {
            document.body.dispatchEvent(event);
        });
        return event.defaultPrevented;
    };
    expect(tab()).toBe(false);
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ type: "oncyber:game:ready" });
    const release = jest.requireActual("./contract/gamePause").holdGamePause();
    try {
        expect(tab()).toBe(false);
    } finally {
        release();
    }
    expect(tab()).toBe(true);
    expect(tab()).toBe(false);
});

test("only the greeted sandbox can register More rows and receive actions", async () => {
    await mount();
    const items = [
        { id: "map", label: " Map " },
        { id: "camera", label: "Camera" },
    ];
    const data = { type: "oncyber:game:menu", items };
    const ack = "oncyber:game:menu-ready";
    await fromGame(data);
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ ...data, type: "ace:menu" });
    await act(async () => {
        for (const source of [
            { source: window, origin: "null" },
            { source: frameWindow(), origin: "https://example.com" },
        ])
            window.dispatchEvent(
                new MessageEvent("message", { data, ...source })
            );
    });
    expect(mockDock.menu.items).toEqual([]);
    expect(last(ack)).toBeUndefined();

    await fromGame(data);
    expect(last(ack)).toEqual({ type: ack, ids: ["map", "camera"] });
    await fromGame({ ...data, items: [items[0], items[0]] });
    expect(types().filter((type) => type === ack)).toHaveLength(1);
    expect(mockDock.menu.items).toEqual([
        { id: "map", label: "Map" },
        items[1],
    ]);
    mockDock.menu.select("map");
    expect(sent.at(-1)).toEqual({
        type: "oncyber:game:menu-action",
        id: "map",
    });

    await fromGame({ ...data, items: [] });
    expect(last(ack)).toEqual({ type: ack, ids: [] });
    expect(mockDock.menu.items).toEqual([]);
    expect(types()).not.toContain("ace:menu-ready");
});

test("only the greeted sandbox can register settings, and it hears each change", async () => {
    await mount();
    const settings = [
        { id: "edges", label: " Smooth edges ", kind: "toggle", value: true },
        {
            id: "exposure",
            label: "Exposure",
            kind: "range",
            value: 0,
            min: -1.5,
            max: 1.5,
            step: 0.1,
        },
    ];
    const data = { type: "oncyber:game:settings", settings };
    const ack = "oncyber:game:settings-ready";
    await fromGame(data);
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ ...data, type: "ace:settings" });
    expect(mockDock.settings.items).toEqual([]);
    expect(last(ack)).toBeUndefined();

    await fromGame(data);
    expect(last(ack)).toEqual({ type: ack, ids: ["edges", "exposure"] });
    // One bad entry refuses the list and keeps the last good one.
    await fromGame({ ...data, settings: [settings[0], settings[0]] });
    expect(types().filter((type) => type === ack)).toHaveLength(1);
    expect(mockDock.settings.items).toEqual([
        { ...settings[0], label: "Smooth edges" },
        settings[1],
    ]);

    await act(async () => mockDock.settings.change("edges", false));
    expect(sent.at(-1)).toEqual({
        type: "oncyber:game:setting-change",
        id: "edges",
        value: false,
    });
    // Shown at once, before the game answers.
    expect(mockDock.settings.items[0].value).toBe(false);
    // The game's own list is the truth: here it refused the change.
    await fromGame(data);
    expect(mockDock.settings.items[0].value).toBe(true);

    await fromGame({ ...data, settings: [] });
    expect(last(ack)).toEqual({ type: ack, ids: [] });
    expect(mockDock.settings.items).toEqual([]);
});

test("a game may retire a More row once its settings are confirmed", async () => {
    await mount();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    const row = (id: string, label: string) => ({ id, label });
    const first = [
        row("map", "Park map"),
        row("view", "Switch camera"),
        row("photo", "Take a photo"),
        row("dance", "Dance"),
        row("settings", "Park settings"),
    ];
    await fromGame({ type: "oncyber:game:menu", items: first });
    expect(mockDock.menu.items.map(({ id }) => id)).toContain("settings");
    await fromGame({
        type: "oncyber:game:settings",
        settings: [
            { id: "edges", label: "Smooth edges", kind: "toggle", value: true },
        ],
    });
    expect(last("oncyber:game:settings-ready")).toEqual({
        type: "oncyber:game:settings-ready",
        ids: ["edges"],
    });
    // What the SDK's menu sends when a game disposes it and registers anew.
    await fromGame({ type: "oncyber:game:menu", items: [] });
    await fromGame({
        type: "oncyber:game:menu",
        items: [...first.slice(0, 4), row("hdr", "Save HDR frame")],
    });
    expect(mockDock.menu.items.map(({ id }) => id)).toEqual([
        "map",
        "view",
        "photo",
        "dance",
        "hdr",
    ]);
    expect(last("oncyber:game:menu-ready").ids).toEqual([
        "map",
        "view",
        "photo",
        "dance",
        "hdr",
    ]);
});

test("More opens the page's credits without reserving a floating chip", async () => {
    jest.mocked(loadGameCredits).mockResolvedValueOnce(
        parseGameCredits("ace", {
            version: 1,
            credits: [
                {
                    title: "Forest",
                    author: "Ada",
                    kind: "texture",
                    source: "https://example.org/forest",
                    licenseName: "CC BY",
                },
            ],
        })
    );
    await mount();
    expect(mockDock.onCredits).toBeUndefined();
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ type: "oncyber:game:ready" });
    expect(host.querySelector('[data-game-overlay="credits"]')).toBeNull();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => mockDock.onCredits());
    const dialog = host.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain("Forest by Ada");
    expect(dialog.textContent).toContain("CC BY");
    expect(dialog.querySelector("a").href).toBe("https://example.org/forest");
    expect(document.activeElement).toBe(dialog.querySelector("button"));
    expect(types()).not.toContain("oncyber:game:pause");
    expect(last("oncyber:game:input")).toMatchObject({
        paused: true,
        reason: "menu",
    });
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("iframe"));
    expect(types()).not.toContain("oncyber:game:resume");
    expect(last("oncyber:game:input")).toMatchObject({ paused: false });
});

test("a late direct ready clears the retry prompt and enters exactly once", async () => {
    jest.useFakeTimers();
    try {
        await mount();
        await fromGame({ type: "oncyber:game:hello", contract: 3 });
        await act(async () => {
            jest.advanceTimersByTime(120010);
        });
        expect(host.textContent).toContain("Try again");
        await fromGame({ type: "oncyber:game:ready" });
        await fromGame({ type: "oncyber:game:ready" });
        await act(async () => {
            jest.advanceTimersByTime(60);
        });
        expect(host.textContent).not.toContain("Try again");
        expect(
            types().filter((t) => t === "oncyber:game:entered")
        ).toHaveLength(1);
    } finally {
        jest.useRealTimers();
    }
});

test("a confirmed security check gives a direct visitor a way back immediately", async () => {
    jest.useFakeTimers();
    const original = global.fetch;
    const release = "0123456789abcdef";
    try {
        global.fetch = jest.fn().mockResolvedValue({
            status: 429,
            headers: new Headers({ "x-vercel-mitigated": "challenge" }),
        });
        await mount("ace", {
            source: "hosted",
            src: `/api/games/releases/ace/${release}/index.html`,
            release,
        });
        const frame = host.querySelector("iframe");
        await act(async () => {
            frame.dispatchEvent(new Event("load"));
            jest.advanceTimersByTime(2400);
        });
        expect(host.textContent).toContain("browser security check");
        expect(host.textContent).toContain("Try again");
        expect(host.textContent).toContain("Back to lobby");
        expect(frame.getAttribute("sandbox")).toBe(
            "allow-scripts allow-pointer-lock"
        );
        expect(frame.hasAttribute("credentialless")).toBe(true);
        expect(host.querySelector('[data-machine="world-stars"]')).toBeNull();
    } finally {
        global.fetch = original;
        jest.useRealTimers();
    }
});

test("a movement patch reaches a shared world before the next heartbeat", async () => {
    await mount("garden");
    await fromGame({ type: "garden:hello" });
    await wait();
    await fromGame({ type: "garden:ready" });
    await wait();
    mockPeers = [{ id: "walker", x: 2, y: 0, z: 0, a: 1, h: 0, fresh: true }];
    expect(mockPatch).toBeInstanceOf(Function);
    mockPatch!();
    expect(last("garden:peers").players).toEqual(mockPeers);
});

test.each([undefined, 5])(
    "the ordinary host serves the shared release without shopping services (preview %s)",
    async (preview) => {
        const release = "7777777777777777";
        const src = `/api/games/releases/${PARK}/${release}/index.html`;
        await mount(PARK, {
            source: "hosted",
            src,
            release,
            preview,
            hostFeatures: ["commerce", "moments"],
        });
        await fromGame({ type: "oncyber:game:hello", contract: 3 });
        await wait();
        await fromGame({ type: "oncyber:game:ready" });
        await wait();
        expect(host.querySelector("iframe")?.getAttribute("src")).toBe(src);
        expect(types()).not.toContain("oncyber:game:commerce-ready");
        expect(types()).not.toContain("oncyber:game:moments-ready");
        if (preview) expect(host.textContent).toContain("Preview · v5");
    }
);

test.each([false, true])(
    "the branch park plays in its own room (party %s)",
    async (party) => {
        if (party) (readLobbyGroupCohort as jest.Mock).mockReturnValue(cohort);
        const release = "00ffd774152b6374";
        const branchRoom = PARK + "--dev-" + release;
        const socialRoom = "oncyber-" + branchRoom + "-social-v1";
        const src = "/api/luna-park/dpl_1234567890/" + release + "/index.html";
        // Saves are the branch's, not the release's: the next build reads them.
        const savedNamespace = PARK + "--dev";
        await mount(
            PARK,
            { source: "branch", branchRoom, savedNamespace, src, release },
            {
                ...GAMES.garden,
                id: PARK,
                registered: true,
                together: true,
                room: null,
                socialRoom,
                saved: {
                    river: { scope: "visitor", stateVersion: 1, maxBytes: 128 },
                },
            }
        );
        await fromGame({ type: "oncyber:game:hello", contract: 3 });
        await wait();
        await fromGame({ type: "oncyber:game:ready" });
        await wait();
        expect(host.querySelector("iframe")?.getAttribute("src")).toBe(src);
        const expected = party
            ? "oncyber-" + branchRoom + "-party-" + cohort
            : socialRoom;
        expect(mockRoomLabel).toBe(expected);
        if (party) expect(last("oncyber:game:enter").trip.room).toBe(expected);
        mockPeers = [
            { id: "other", x: 2, y: 0, z: 0, a: 1, h: 0, fresh: true },
        ];
        mockPatch!();
        expect(last("oncyber:game:peers").players).toEqual(mockPeers);
        expect(types()).not.toContain("oncyber:game:commerce-ready");
        expect(types()).not.toContain("oncyber:game:moments-ready");

        const score = { score: 1300 };
        const save = {
            type: "oncyber:game:saved",
            op: "set",
            stateVersion: 1,
            value: score,
        };
        await fromGame({ ...save, key: "river", request: 11 });
        expect(last("oncyber:game:saved-result")).toMatchObject({
            request: 11,
            ok: true,
        });
        const key =
            "oncyber:game:" + savedNamespace + ":saved:visitor:guest:river";
        expect(JSON.parse(localStorage.getItem(key)!).value).toEqual(score);
        expect(
            localStorage.getItem(key.replace(savedNamespace, branchRoom))
        ).toBeNull();
        localStorage.removeItem(key);
        await fromGame({ ...save, key: "river-finish", request: 12 });
        expect(last("oncyber:game:saved-result")).toMatchObject({
            request: 12,
            ok: false,
        });
    }
);

test("park People actions require a supporting park and resolve the host again on Go now", async () => {
    mockPeers = [{ id: "admin", name: "Ada", avatar: "", mod: true }];
    await mount(PARK, undefined, {
        ...GAMES.garden,
        id: PARK,
        together: true,
        socialRoom: "park-room",
    });
    const type = "oncyber:game:park-teleport";
    await fromGame({ type: "oncyber:game:hello", contract: 3 });
    await fromGame({ type: "oncyber:game:ready" });
    await wait();
    expect(mockDock.users.goTo).toBeUndefined();
    act(() => {
        window.dispatchEvent(
            new MessageEvent("message", {
                source: window,
                origin: "null",
                data: { type, available: true },
            })
        );
    });
    expect(mockDock.users.goTo).toBeUndefined();
    await fromGame({ type, available: true });
    const target = { x: 12, y: 0, z: 1, a: 0 };
    const room = mockTravelRoom;
    room.parkDestination = jest.fn((id: string, group: boolean) =>
        id === "admin" ? { target: { ...target }, slot: group ? 5 : 0 } : null
    );
    expect(mockDock.users.moderation).toBeNull();
    act(() => mockDock.users.goTo("admin"));
    expect(last(type)).toEqual({ type, target, slot: 0 });
    const ask = (from: string) =>
        act(() => {
            room.onCommand(from, {
                type: "SUMMON_COMMAND",
                data: { place: PARK, x: 900, z: 900 },
            });
        });
    ask("other");
    expect(host.querySelector("[data-travel-all]")).toBeNull();
    ask("admin");
    expect(host.querySelector("[data-travel-all]").textContent).toContain(
        "Ada"
    );
    target.x = 5;
    act(() =>
        host
            .querySelector<HTMLButtonElement>("[data-travel-all] .primary")
            .click()
    );
    expect(last(type)).toEqual({ type, target, slot: 5 });
    expect(host.querySelector("[data-travel-all]")).toBeNull();
    await fromGame({ type, available: false });
    expect(mockDock.users.goTo).toBeUndefined();
});
