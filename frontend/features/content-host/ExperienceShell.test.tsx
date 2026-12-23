/** @jest-environment jsdom */
import React, { act } from "react";
import { Simulate } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import ExperienceShell, {
    ExperienceIcon,
    ExperienceShellChat,
} from "./ExperienceShell";

import { trackExperienceNavigation } from "@utils/experienceNavigation";
import {
    finishLobbyReturn,
    pendingLobbyReturn,
} from "@utils/lobbyReturnTransition";

jest.mock("@features/landing-carousel/components/Header", () => ({
    __esModule: true,
    default: ({ onHome }) => (
        <header>
            <button onClick={onHome}>Oncyber home</button>
        </header>
    ),
}));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const exit = jest.fn();
const render = (props = {}) =>
    act(() =>
        root.render(
            <ExperienceShell title="Example world" onExit={exit} {...props} />
        )
    );
const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const click = (element: Element) =>
    act(() =>
        element.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    );
const makeChat = (
    patch: Partial<ExperienceShellChat["social"]> = {}
): ExperienceShellChat => ({
    open: false,
    onOpenChange: jest.fn(),
    hidden: false,
    inputRef: React.createRef(),
    inputAttributes: { "data-game-chat": "" },
    spaceLabel: "game",
    social: {
        sessionId: "me",
        status: "connected",
        players: [{ id: "ada", name: "Ada", avatar: "/ada.png" }],
        messages: [],
        sendMessage: jest.fn(() => true),
        ...patch,
    },
});

function ChatShell({
    chat,
    actions = [],
}: {
    chat: ExperienceShellChat;
    actions?: React.ComponentProps<typeof ExperienceShell>["actions"];
}) {
    const [open, setOpen] = React.useState(false);
    return (
        <ExperienceShell
            title="World"
            onExit={exit}
            actions={actions}
            chat={{ ...chat, open, onOpenChange: setOpen }}
        />
    );
}

const type = (value: string) =>
    act(() => {
        const input = container.querySelector("input");
        input.value = value;
        Simulate.change(input);
    });
const submit = () =>
    act(() => {
        container
            .querySelector("form")
            .dispatchEvent(
                new Event("submit", { bubbles: true, cancelable: true })
            );
    });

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

test("exposes only supplied runtime actions and preserves disabled/active state", () => {
    const actOnWorld = jest.fn();
    render({
        actions: [
            {
                id: "voice",
                label: "Mute microphone",
                icon: "mic",
                active: true,
                onClick: actOnWorld,
            },
            { id: "save", label: "Save", disabled: true, onClick: actOnWorld },
        ],
    });
    expect(button("Avatars")).toBeNull();
    expect(button("Mute microphone").getAttribute("aria-pressed")).toBe("true");
    click(button("Mute microphone"));
    click(button("Save"));
    expect(actOnWorld).toHaveBeenCalledTimes(1);
    click(button("Back to previous world"));
    expect(exit).toHaveBeenCalledTimes(1);
});

test("only a live microphone shows a dot, without replacing its accessible button", () => {
    for (const micStatus of ["off", "pending", "live"] as const) {
        render({
            actions: [
                {
                    id: "voice",
                    label: "Microphone",
                    micStatus,
                    active: micStatus === "live",
                    onClick() {},
                },
            ],
        });
        const dot = button("Microphone").querySelector("[data-mic-status]");
        if (micStatus === "live") {
            expect(dot?.getAttribute("data-mic-status")).toBe("live");
            expect(dot?.getAttribute("aria-hidden")).toBe("true");
        } else expect(dot).toBeNull();
        expect(button("Microphone").getAttribute("aria-pressed")).toBe(
            String(micStatus === "live")
        );
    }
});

test("the connection line sits under the title, in the lobby's words", () => {
    const title = () => container.querySelector(".experience-title");
    render();
    expect(title().textContent).toBe("Example world");
    render({ connection: { state: "connected", count: 12 } });
    expect(title().querySelector(".presence-status").textContent).toBe(
        "12 here"
    );
    render({ connection: { state: "connecting" } });
    expect(title().querySelector(".presence-status").textContent).toBe(
        "Connecting…"
    );
    render({ connection: { state: "offline", reason: "Connection lost." } });
    expect(title().querySelector(".presence-status").textContent).toBe(
        "You’re offline"
    );
    expect(title().querySelector(".presence-reason").textContent).toBe(
        "Connection lost."
    );
    // Under the title: the line, its reason, and the words read aloud.
    expect(
        [...title().children].map(
            (child) =>
                [...child.classList].find((name) =>
                    name.startsWith("presence-")
                ) || child.tagName
        )
    ).toEqual([
        "SPAN",
        "presence-status",
        "presence-reason",
        "presence-announcement",
    ]);
    expect(title().querySelector('[role="status"]').textContent).toBe(
        "You’re offline. Connection lost."
    );
});

test("an offline connection can carry the way back as a button under its reason", () => {
    const rejoin = jest.fn();
    render({
        connection: {
            state: "offline",
            reason: "You were away for a while.",
            action: { label: "Rejoin", onClick: rejoin },
        },
    });
    const title = container.querySelector(".experience-title");
    const action = title.querySelector<HTMLButtonElement>(
        "button.presence-action"
    );
    expect(action.textContent).toBe("Rejoin");
    expect(action.previousElementSibling.textContent).toBe(
        "You were away for a while."
    );
    click(action);
    expect(rejoin).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
});

test("a status about the place itself takes the line instead", () => {
    render({
        status: "Ready to enter",
        connection: { state: "connected", count: 3 },
    });
    const title = container.querySelector(".experience-title");
    expect(title.querySelector("small").textContent).toBe("Ready to enter");
    expect(title.querySelector(".presence-status")).toBeNull();
    render({ connection: {} });
    expect(title.textContent).toBe("Example world");
});

test("the title carries the connection machine's state for tests to wait on", () => {
    render({ connectionState: "connecting" });
    const title = container.querySelector(".experience-title");
    expect(title.getAttribute("data-machine")).toBe("space-connection");
    expect(title.getAttribute("data-state")).toBe("connecting");
    render({});
    expect(title.hasAttribute("data-machine")).toBe(false);
    expect(title.hasAttribute("data-state")).toBe(false);
});

test("games mount the lobby globe, conversation picker and composer in one measured surface", () => {
    const chat = makeChat();
    act(() => root.render(<ChatShell chat={chat} />));
    const surface = container.querySelector('[data-game-overlay="chat"]');
    const composer = surface.querySelector(
        surface.getAttribute("data-game-overlay-box")
    );
    expect(composer).toBe(
        container.querySelector(".lobby-chat .chat-composer")
    );
    const globe = button("Current conversation: Global. Choose conversation");
    expect(globe.querySelector(".chat-input-glyph svg")).not.toBeNull();
    expect(
        composer
            .querySelector("input[data-game-chat]")
            .getAttribute("placeholder")
    ).toBe("Message everyone…");
    expect(composer.querySelector("kbd").textContent).toBe("Tab");
    expect(button("Show chat history")).toBeNull();
    click(globe);
    click(button("Message Ada"));
    type("just Ada");
    submit();
    expect(chat.social.sendMessage).toHaveBeenCalledWith("just Ada", "ada");
    click(button("Back to Global chat"));
    type("everyone");
    submit();
    expect(chat.social.sendMessage).toHaveBeenLastCalledWith("everyone");
});

test("sending requires a nonempty enabled composer and keeps failed drafts", () => {
    const chat = makeChat();
    render({ chat });
    type("  ");
    submit();
    expect(chat.social.sendMessage).not.toHaveBeenCalled();
    type("hello");
    render({ chat: { ...chat, disabledReason: "Disabled" } });
    submit();
    expect(chat.social.sendMessage).not.toHaveBeenCalled();
    expect(chat.inputRef.current.value).toBe("hello");
    render({ chat });
    submit();
    expect(chat.social.sendMessage).toHaveBeenCalledWith("hello");
    expect(chat.inputRef.current.value).toBe("");
});

test("Escape gives the game focus without passing it the key", () => {
    const runtimeKey = jest.fn();
    const chat = makeChat();
    const frame = document.createElement("iframe");
    container.after(frame);
    window.addEventListener("keydown", runtimeKey);
    try {
        render({
            chat: { ...chat, open: true, returnFocusRef: { current: frame } },
        });
        act(() => {
            chat.inputRef.current.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
            );
        });
        expect(chat.onOpenChange).toHaveBeenCalledWith(false);
        expect(runtimeKey).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(frame);
    } finally {
        window.removeEventListener("keydown", runtimeKey);
        frame.remove();
    }
});

test("closed chat shows public lines as text and only marks private ones unread", () => {
    const line = {
        id: "one",
        sessionId: "ada",
        sentAt: 100,
        name: "<img onerror=alert(1)>",
        text: "<script>alert(1)</script>",
    };
    const chat = makeChat({
        messages: [
            line,
            { ...line, id: "two", text: "private", recipientId: "me" },
        ],
    });
    render({ chat });
    expect(container.querySelector("script")).toBeNull();
    const log = container.querySelector('[role="log"]');
    expect(log.textContent).toContain("<script>alert(1)</script>");
    expect(log.textContent).not.toContain("private");
    expect(container.textContent).toContain("Unread messages");
    click(button("Current conversation: Global. Choose conversation"));
    click(button("Message Ada"));
    render({ chat: { ...chat, open: true } });
    expect(container.textContent).not.toContain("Unread messages");
});

test("native and embedded action names use shared masks without changing button behavior", () => {
    const activate = jest.fn();
    const icons = [
        "mic",
        "mic-off",
        "user",
        "smile",
        "users",
        "grid",
        "dashboard",
        "lock",
        "refresh-cw",
        "info",
    ];
    render({
        actions: icons.map((icon) => ({
            id: icon,
            label: icon,
            icon,
            onClick: activate,
            disabled: icon === "lock",
        })),
    });
    for (const icon of icons) {
        const action = button(icon);
        const artwork = action.querySelector<HTMLElement>(
            ".experience-control-icon"
        );
        expect(artwork.style.width).toBe("22px");
        expect(action.querySelector("img")).toBeNull();
        click(action);
    }
    expect(activate).toHaveBeenCalledTimes(9);
    expect(button("lock").disabled).toBe(true);
    expect(
        button("info").querySelector<HTMLElement>("span").style.maskImage
    ).toContain("/icons/generated-v2/info.png");
});

test("utility glyphs retain their established SVG source and explicit sizing", () => {
    act(() =>
        root.render(
            <>
                <ExperienceIcon name="send" size={16} />
                <ExperienceIcon name="x" />
                <ExperienceIcon name="info" />
            </>
        )
    );
    const send = container.querySelector<HTMLImageElement>(
        'img[src="/icons/send.svg"]'
    );
    expect(send.width).toBe(16);
    expect(
        container.querySelector<HTMLImageElement>('img[src="/icons/x.svg"]')
            .width
    ).toBe(18);
    expect(
        container.querySelector<HTMLElement>(".experience-control-icon").style
            .width
    ).toBe("22px");
});

test("the home control opens the 3D lobby instead of invoking the runtime's 2D exit", async () => {
    const push = jest.fn().mockResolvedValue(true);
    const stop = trackExperienceNavigation({
        push,
        replace: jest.fn(),
        events: { on: jest.fn(), off: jest.fn() },
    });
    try {
        render();
        click(container.querySelector("header button"));
        await act(async () => {
            await Promise.resolve();
        });
        expect(push).toHaveBeenCalledWith("/?lobby=1");
        expect(exit).not.toHaveBeenCalled();
    } finally {
        stop();
        const pending = pendingLobbyReturn();
        if (pending) finishLobbyReturn(pending);
    }
});

test("says a failed dock action above the dock, with Retry only when given", () => {
    const actions = [{ id: "voice", label: "Request to speak", onClick() {} }];
    render({ actions });
    expect(container.querySelector(".experience-notice")).toBeNull();

    render({ actions, notice: { message: "No moderator is here." } });
    const alert = container.querySelector('.experience-notice [role="alert"]');
    expect(alert.textContent).toBe("No moderator is here.");
    expect(alert.querySelector("button")).toBeNull();

    const retry = jest.fn();
    render({ actions, notice: { message: "Couldn't share.", onRetry: retry } });
    click(container.querySelector(".experience-notice button"));
    expect(retry).toHaveBeenCalledTimes(1);
});

test("on a phone the chat folds into a dock button beside the mic", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({
        matches: true,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
    });
    try {
        const chat = makeChat({
            messages: [
                {
                    id: "one",
                    sessionId: "ada",
                    sentAt: 100,
                    name: "A visitor",
                    text: "Hello",
                },
            ],
        });
        const sound = { id: "sound", label: "Sound", onClick: jest.fn() };
        const voice = { id: "voice", label: "Microphone", onClick: jest.fn() };
        act(() =>
            root.render(<ChatShell chat={chat} actions={[voice, sound]} />)
        );
        const shell = container.querySelector("[data-experience-chrome]");
        const surface = shell.querySelector(".experience-chat");
        expect(surface.getAttribute("data-phone-chat")).toBe("closed");
        const ids = [
            ...container.querySelectorAll("[data-experience-action]"),
        ].map((item) => item.getAttribute("data-experience-action"));
        expect(ids).toEqual(["voice", "chat", "sound"]);
        // Closed, the last lines still show above the dock.
        expect(container.querySelector('[role="log"]').textContent).toContain(
            "Hello"
        );
        click(button("Open chat"));
        expect(surface.getAttribute("data-phone-chat")).toBe("open");
        expect(shell.hasAttribute("data-phone-chat-open")).toBe(true);
        expect(document.activeElement).toBe(container.querySelector("input"));
        expect(
            container
                .querySelector('[data-experience-action="sound"]')
                .getAttribute("aria-hidden")
        ).toBe("true");
        expect(
            container
                .querySelector('[data-experience-action="voice"]')
                .hasAttribute("aria-hidden")
        ).toBe(false);
        // Escape in the composer folds it away again.
        act(() =>
            container.querySelector("input").dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "Escape",
                    bubbles: true,
                })
            )
        );
        expect(surface.getAttribute("data-phone-chat")).toBe("closed");
        expect(shell.hasAttribute("data-phone-chat-open")).toBe(false);
    } finally {
        window.matchMedia = matchMedia;
    }
});
