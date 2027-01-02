/**
 * @jest-environment jsdom
 */
import { soundStore } from "@features/games/contract/gameAudio";
import { isMuteSoundKey, watchMuteSoundKey } from "./soundKey";
import {
    heardSound,
    resetSoundHint,
    soundHintState,
    SOUND_HINT_MS,
} from "./soundHintStore";

beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    soundStore().set({ muted: false });
    resetSoundHint();
    document.body.innerHTML = "";
});
afterEach(() => jest.useRealTimers());

const press = (target: EventTarget, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
        code: "KeyM",
        bubbles: true,
        cancelable: true,
        ...init,
    });
    target.dispatchEvent(event);
    return event;
};

test("M on its own, outside a text field, is the sound key", () => {
    expect(isMuteSoundKey({ code: "KeyM" })).toBe(true);
    expect(isMuteSoundKey({ code: "KeyM", ctrlKey: true })).toBe(false);
    expect(isMuteSoundKey({ code: "KeyM", metaKey: true })).toBe(false);
    expect(isMuteSoundKey({ code: "KeyM", repeat: true })).toBe(false);
    expect(isMuteSoundKey({ code: "KeyN" })).toBe(false);
    const input = document.createElement("input");
    expect(isMuteSoundKey({ code: "KeyM", target: input })).toBe(false);
});

test("M toggles the shared sound setting and says what it did", () => {
    const stop = watchMuteSoundKey();
    expect(press(document.body).defaultPrevented).toBe(true);
    expect(soundStore().get().muted).toBe(true);
    expect(soundHintState()).toEqual({ kind: "state", muted: true });
    press(document.body);
    expect(soundStore().get().muted).toBe(false);
    // Typing an M in chat is just a letter.
    document.body.innerHTML = "<input id=chat>";
    press(document.getElementById("chat")!);
    expect(soundStore().get().muted).toBe(false);
    stop();
    press(document.body);
    expect(soundStore().get().muted).toBe(false);
});

test("the Mute Sound label shows once per place, and not while muted", () => {
    heardSound("/spaces/a");
    expect(soundHintState()).toEqual({ kind: "hint" });
    jest.advanceTimersByTime(SOUND_HINT_MS);
    expect(soundHintState()).toBe(null);
    heardSound("/spaces/a");
    expect(soundHintState()).toBe(null);
    // A new visit to the same place: still remembered.
    resetSoundHint();
    heardSound("/spaces/a");
    expect(soundHintState()).toBe(null);
    soundStore().set({ muted: true });
    heardSound("/spaces/b");
    expect(soundHintState()).toBe(null);
    soundStore().set({ muted: false });
    heardSound("/luna-luna");
    expect(soundHintState()).toEqual({ kind: "hint" });
});
