/**
 * The page's half of keys and focus for games (docs/games/keys-focus.md).
 * Escape releases pointer lock. The page owns Enter (chat), M (sound, as in
 * galleries and the lobby: features/sound) and, with Cmd or Ctrl held, the
 * shortcuts of its control panel (Cmd+M, sound too). A game hands those
 * over when it has focus, and gets no input while the visitor types in the
 * page or a page menu is open. Every other key is the game's.
 *
 * No imports and no framework: the games check loads this file as it is
 * (scripts/games/keysCheck.mjs), so the check exercises the code the site
 * runs.
 */

/** Keys the page owns, by `KeyboardEvent.code`. Same table as games/runtime/src/keys.ts. */
export const GAME_RESERVED_KEYS: Readonly<
    Record<string, "unlock" | "chat" | "mute">
> = Object.freeze({
    Escape: "unlock",
    Enter: "chat",
    NumpadEnter: "chat",
    KeyM: "mute",
});
/**
 * With Cmd or Ctrl held, these are the page's too: its control panel's
 * shortcuts. Same table as `PAGE_CHORDS` in games/runtime/src/keys.ts.
 */
export const GAME_PAGE_CHORDS: Readonly<Record<string, "mute">> = Object.freeze(
    {
        KeyM: "mute",
    }
);
export type GameKeyIntent = "chat" | "mute";
const own = (table: object, code: unknown): code is string =>
    typeof code === "string" &&
    Object.prototype.hasOwnProperty.call(table, code);

/** Marks the field Enter focuses. Any text field pauses game input. */
export const GAME_CHAT_ATTRIBUTE = "data-game-chat";

/** True for an element the visitor types into. */
export function isTypingTarget(target: unknown): boolean {
    const element = target as {
        tagName?: unknown;
        isContentEditable?: boolean;
        type?: unknown;
        readOnly?: boolean;
        disabled?: boolean;
    } | null;
    if (!element || typeof element.tagName !== "string") return false;
    if (element.isContentEditable) return true;
    if (element.disabled || element.readOnly) return false;
    if (element.tagName === "TEXTAREA" || element.tagName === "SELECT")
        return true;
    if (element.tagName !== "INPUT") return false;
    // Buttons, checkboxes and sliders take no text.
    return !/^(button|checkbox|radio|range|submit|reset|file|image|color)$/.test(
        String(element.type ?? "text")
    );
}

export interface GameInputHostOptions {
    /** The game's id: messages are named `<game>:<kind>`. */
    game: string;
    /**
     * Posts to the game's frame, in the form the game speaks (GamePage's
     * `send` turns `<game>:<kind>` into `oncyber:game:<kind>` for a game on
     * the one contract).
     */
    send(message: object): void;
    /** Gives keyboard focus back to the game's frame. */
    focusGame(): void;
    /** A page key was pressed, in the game or in the page. */
    intent(intent: GameKeyIntent): void;
    /** Opt in while the world is ready and the page has no panel open. */
    tabToChat?(): boolean;
    muted?: boolean;
}

export interface GameInputHost {
    readonly paused: boolean;
    readonly reason: string;
    readonly muted: boolean;
    /** Pause game input for a page surface ("menu", "chat"...). */
    hold(reason: string): void;
    /** Let go; when nothing else holds, the game resumes and gets focus. */
    release(reason: string): void;
    /** `tell: false` records what the game itself chose, without echoing it. */
    setMuted(muted: boolean, tell?: boolean): void;
    /**
     * A message from the game's frame: its kind, as `readGameMessage`
     * (gameContract.ts) read it, and its data. True when it was one of ours.
     */
    receive(kind: string | null | undefined, data: unknown): boolean;
    /** Tell the game the current state again (it just loaded). */
    sync(): void;
    /**
     * Watch a document of the page: typing in any text field pauses the
     * game, and the page's keys work when the page has focus. `keys: false`
     * watches typing only (a parent page with its own shortcuts).
     */
    watch(document: Document, options?: { keys?: boolean }): () => void;
}

export function createGameInputHost(
    options: GameInputHostOptions
): GameInputHost {
    const prefix = `${options.game}:`;
    const holds = new Set<string>();
    let muted = options.muted === true;
    let told: string | null = null;
    const reason = () => (holds.values().next().value as string) ?? "";
    // Only changes go to the game: one message per pause, reason or resume.
    const tell = () => {
        const state = holds.size ? reason() : "";
        if (state === told) return;
        told = state;
        options.send({
            type: `${prefix}input`,
            paused: holds.size > 0,
            reason: state,
        });
    };
    const host: GameInputHost = {
        get paused() {
            return holds.size > 0;
        },
        get reason() {
            return reason();
        },
        get muted() {
            return muted;
        },
        hold(why) {
            if (!/^[a-z][a-z0-9-]{0,23}$/.test(why)) return;
            holds.add(why);
            tell();
        },
        release(why) {
            if (!holds.delete(why)) return;
            tell();
            if (!holds.size) options.focusGame();
        },
        setMuted(next, tell = true) {
            muted = next === true;
            if (tell) options.send({ type: `${prefix}muted`, muted });
        },
        receive(kind, data) {
            if (kind !== "key") return false;
            const { code, mod } = (data ?? {}) as {
                code?: unknown;
                mod?: unknown;
            };
            if (mod === true) {
                if (own(GAME_PAGE_CHORDS, code))
                    options.intent(GAME_PAGE_CHORDS[code]);
            } else if (own(GAME_RESERVED_KEYS, code)) {
                // Older builds still forward Escape on a native unlock.
                const intent = GAME_RESERVED_KEYS[code];
                if (intent !== "unlock") options.intent(intent);
            }
            return true;
        },
        sync() {
            told = null;
            tell();
            options.send({ type: `${prefix}muted`, muted });
        },
        watch(document, { keys = true } = {}) {
            const focus = () => {
                if (isTypingTarget(document.activeElement)) host.hold("typing");
                else host.release("typing");
            };
            const key = (event: KeyboardEvent) => {
                if (event.repeat || event.isComposing) return;
                if (event.code === "Tab") {
                    // A click on empty chrome can leave focus on the page.
                    // Keep Tab native on every control, including chat itself.
                    if (
                        event.defaultPrevented ||
                        event.keyCode === 229 ||
                        event.shiftKey ||
                        event.ctrlKey ||
                        event.altKey ||
                        event.metaKey ||
                        host.paused ||
                        document.documentElement.hasAttribute(
                            "data-party-chat-open"
                        ) ||
                        (event.target !== document.body &&
                            event.target !== document.documentElement) ||
                        isTypingTarget(event.target) ||
                        !options.tabToChat?.() ||
                        document.querySelector(
                            'dialog[open], [aria-modal="true"]'
                        )
                    )
                        return;
                    event.preventDefault();
                    options.intent("chat");
                    return;
                }
                const chord =
                    (event.metaKey || event.ctrlKey) &&
                    !event.altKey &&
                    own(GAME_PAGE_CHORDS, event.code);
                const modified = event.metaKey || event.ctrlKey || event.altKey;
                const intent = chord
                    ? GAME_PAGE_CHORDS[event.code]
                    : // M with another modifier is the system's.
                    modified && GAME_RESERVED_KEYS[event.code] === "mute"
                    ? undefined
                    : GAME_RESERVED_KEYS[event.code];
                if (!intent) return;
                if (isTypingTarget(event.target)) {
                    // Escape leaves the field; every other key is text.
                    if (intent !== "unlock") return;
                    event.preventDefault();
                    (event.target as HTMLElement).blur?.();
                    if (!holds.size) options.focusGame();
                    return;
                }
                if (intent === "unlock") {
                    if (document.pointerLockElement)
                        document.exitPointerLock?.();
                    return;
                }
                // Enter on a focused button presses that button.
                if (
                    intent === "chat" &&
                    (event.defaultPrevented ||
                        event.keyCode === 229 ||
                        (event.target as Element | null)?.closest?.(
                            'button, input, textarea, select, a, summary, [role="button"], dialog[open], [aria-modal="true"]'
                        ))
                )
                    return;
                event.preventDefault();
                options.intent(intent);
            };
            document.addEventListener("focusin", focus);
            document.addEventListener("focusout", focusSoon);
            if (keys) document.addEventListener("keydown", key);
            // focusout fires before the next element has focus.
            let timer: ReturnType<typeof setTimeout> | undefined;
            function focusSoon() {
                clearTimeout(timer);
                timer = setTimeout(focus, 0);
            }
            focus();
            return () => {
                clearTimeout(timer);
                document.removeEventListener("focusin", focus);
                document.removeEventListener("focusout", focusSoon);
                document.removeEventListener("keydown", key);
                host.release("typing");
            };
        },
    };
    return host;
}

/** Focuses the page's chat field, if it has one. */
export function focusGameChat(document: Document): boolean {
    // Enter forwarded by the game frame bypasses the lobby's key listener.
    // Relay it to the same window as Enter from a framed world.
    if (document.documentElement.hasAttribute("data-party-chat-open")) {
        const view = document.defaultView;
        if (!view) return false;
        return !view.dispatchEvent(
            new view.KeyboardEvent("keydown", {
                key: "Enter",
                code: "Enter",
                bubbles: true,
                cancelable: true,
            })
        );
    }
    const field = document.querySelector<HTMLElement>(
        `[${GAME_CHAT_ATTRIBUTE}]`
    );
    if (!field) return false;
    field.focus();
    return document.activeElement === field;
}
