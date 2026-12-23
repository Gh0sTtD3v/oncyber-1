/** @jest-environment jsdom */
import {
    createGameInputHost,
    focusGameChat,
    isTypingTarget,
    GAME_RESERVED_KEYS,
    GAME_PAGE_CHORDS,
    type GameKeyIntent,
} from "./gameInput";
import { readGameMessage } from "./gameContract";

function setup(muted = false) {
    const sent: any[] = [];
    const intents: GameKeyIntent[] = [];
    let focused = 0;
    const host = createGameInputHost({
        game: "ace",
        send: (message) => sent.push(message),
        focusGame: () => focused++,
        intent: (intent) => intents.push(intent),
        muted,
    });
    return { host, sent, intents, focused: () => focused };
}
const press = (target: EventTarget, code: string, more = {}) => {
    const event = new KeyboardEvent("keydown", {
        code,
        bubbles: true,
        cancelable: true,
        ...more,
    });
    target.dispatchEvent(event);
    return event;
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => (document.body.innerHTML = ""));

test("the page reserves Escape, Enter and M (sound), and Cmd or Ctrl with M", () => {
    expect(GAME_RESERVED_KEYS).toEqual({
        Escape: "unlock",
        Enter: "chat",
        NumpadEnter: "chat",
        KeyM: "mute",
    });
    expect(GAME_PAGE_CHORDS).toEqual({ KeyM: "mute" });
});

test("overlapping holds reach the game as one pause and one resume", () => {
    const { host, sent, focused } = setup();
    host.hold("menu");
    host.hold("typing");
    host.hold("menu");
    host.release("menu");
    expect(sent).toEqual([
        { type: "ace:input", paused: true, reason: "menu" },
        { type: "ace:input", paused: true, reason: "typing" },
    ]);
    expect(focused()).toBe(0);
    host.release("typing");
    host.release("typing");
    expect(sent[2]).toEqual({ type: "ace:input", paused: false, reason: "" });
    expect(sent).toHaveLength(3);
    expect(focused()).toBe(1);
    host.hold("Bad Reason");
    expect(host.paused).toBe(false);
});

test("only reserved keys from the game become intents", () => {
    const { host, intents } = setup();
    // The kind is read by the page (readGameMessage), whichever form the
    // game speaks: oncyber:game:key, or ace:key in an older build.
    const receive = (type: unknown, data: any = { type }) =>
        host.receive(readGameMessage(type, "ace")?.kind, data);
    expect(receive("oncyber:game:key", { code: "Escape" })).toBe(true);
    expect(receive("ace:key", { code: "NumpadEnter" })).toBe(true);
    // M is the page's sound key, on its own or with Cmd or Ctrl.
    expect(receive("oncyber:game:key", { code: "KeyM" })).toBe(true);
    expect(receive("oncyber:game:key", { code: "KeyM", mod: true })).toBe(true);
    expect(receive("oncyber:game:key", { code: "Escape", mod: true })).toBe(
        true
    );
    expect(receive("ace:key", { code: "KeyW" })).toBe(true);
    expect(receive("oncyber:game:key", { code: "constructor" })).toBe(true);
    expect(receive("garden:key", { code: "Escape" })).toBe(false);
    expect(receive("oncyber:game:ready")).toBe(false);
    expect(host.receive(null, null)).toBe(false);
    expect(intents).toEqual(["chat", "mute", "mute"]);
});

test("typing in any page text field pauses the game; leaving it resumes", async () => {
    const { host, sent, intents, focused } = setup();
    document.body.innerHTML = `<input id="chat" data-game-chat><button id="b">x</button>`;
    const stop = host.watch(document);
    expect(host.paused).toBe(false);
    expect(focusGameChat(document)).toBe(true);
    expect(sent).toEqual([
        { type: "ace:input", paused: true, reason: "typing" },
    ]);
    const chat = document.getElementById("chat")!;
    // Letters and Enter are text while typing, never page shortcuts.
    expect(press(chat, "KeyM").defaultPrevented).toBe(false);
    expect(press(chat, "Enter").defaultPrevented).toBe(false);
    expect(intents).toEqual([]);
    // Escape leaves the field and the game takes focus again.
    expect(press(chat, "Escape").defaultPrevented).toBe(true);
    await tick();
    expect(document.activeElement).toBe(document.body);
    expect(host.paused).toBe(false);
    expect(sent[1]).toEqual({ type: "ace:input", paused: false, reason: "" });
    expect(focused()).toBeGreaterThan(0);
    stop();
    chat.focus();
    expect(host.paused).toBe(false);
});

test("page keys work when the page, not the game, has focus", () => {
    const { host, intents } = setup();
    document.body.innerHTML = `<button id="b">x</button>`;
    host.watch(document);
    expect(press(document.body, "Escape").defaultPrevented).toBe(false);
    // M is the page's, on its own or with Cmd or Ctrl.
    expect(press(document.body, "KeyM").defaultPrevented).toBe(true);
    expect(
        press(document.body, "KeyM", { metaKey: true }).defaultPrevented
    ).toBe(true);
    press(document.body, "Enter");
    press(document.body, "KeyM", { ctrlKey: true, repeat: true });
    press(document.body, "KeyM", { ctrlKey: true, altKey: true });
    press(document.body, "KeyW");
    // Enter on a button presses the button.
    press(document.getElementById("b")!, "Enter");
    expect(intents).toEqual(["mute", "mute", "chat"]);
});

test("plain Tab opens chat only from an opted-in world with page focus", () => {
    const intent = jest.fn();
    let allow = false;
    const host = createGameInputHost({
        game: "park",
        send: jest.fn(),
        focusGame: jest.fn(),
        intent,
        tabToChat: () => allow,
    });
    document.body.innerHTML = "<input data-game-chat><button>Menu</button>";
    const stop = host.watch(document);
    try {
        expect(press(document.body, "Tab").defaultPrevented).toBe(false);
        allow = true;
        expect(press(document.body, "Tab").defaultPrevented).toBe(true);
        expect(intent).toHaveBeenCalledWith("chat");
        for (const flag of [
            "altKey",
            "shiftKey",
            "metaKey",
            "ctrlKey",
            "repeat",
            "isComposing",
        ])
            expect(
                press(document.body, "Tab", { [flag]: true }).defaultPrevented
            ).toBe(false);
        for (const control of Array.from(document.body.children))
            expect(press(control, "Tab").defaultPrevented).toBe(false);
        document.documentElement.setAttribute("data-party-chat-open", "");
        try {
            expect(press(document.body, "Tab").defaultPrevented).toBe(false);
        } finally {
            document.documentElement.removeAttribute("data-party-chat-open");
        }
        const button = document.querySelector("button")!;
        const child = button.appendChild(document.createElement("span"));
        expect(press(child, "Enter").defaultPrevented).toBe(false);
        host.hold("menu");
        expect(press(document.body, "Tab").defaultPrevented).toBe(false);
        host.release("menu");
        document.body
            .appendChild(document.createElement("dialog"))
            .setAttribute("open", "");
        expect(press(document.body, "Tab").defaultPrevented).toBe(false);
        expect(intent).toHaveBeenCalledTimes(1);
    } finally {
        stop();
    }
});

test("sound state is sent on change and again on sync", () => {
    const { host, sent } = setup(true);
    expect(host.muted).toBe(true);
    host.setMuted(false);
    host.hold("menu");
    host.sync();
    expect(sent).toEqual([
        { type: "ace:muted", muted: false },
        { type: "ace:input", paused: true, reason: "menu" },
        { type: "ace:input", paused: true, reason: "menu" },
        { type: "ace:muted", muted: false },
    ]);
});

test("Enter from a game with party chat open reaches only the lobby", () => {
    document.body.innerHTML = '<input id="party"><iframe></iframe>';
    const child = document.querySelector("iframe").contentDocument;
    child.body.innerHTML = "<input data-game-chat>";
    child.documentElement.setAttribute("data-party-chat-open", "");
    const party = document.getElementById("party");
    child.defaultView.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            party.focus();
        }
    });
    expect(focusGameChat(child)).toBe(true);
    expect(document.activeElement).toBe(party);
    child.documentElement.removeAttribute("data-party-chat-open");
    expect(focusGameChat(child)).toBe(true);
    expect(child.activeElement).toBe(child.querySelector("input"));
});

test("what counts as typing", () => {
    const el = (html: string) => {
        document.body.innerHTML = html;
        return document.body.firstElementChild;
    };
    expect(isTypingTarget(el("<input>"))).toBe(true);
    expect(isTypingTarget(el("<textarea></textarea>"))).toBe(true);
    expect(isTypingTarget(el('<input type="checkbox">'))).toBe(false);
    expect(isTypingTarget(el("<input readonly>"))).toBe(false);
    expect(isTypingTarget(el("<button></button>"))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(focusGameChat(document)).toBe(false);
});
