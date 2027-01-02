/**
 * M is Oncyber's sound key, in galleries, the lobby and games alike: it
 * turns the sound of the place off and on, as the sound button does. A
 * game never gets it (games/runtime/src/keys.ts reserves it). Voice chat is
 * not touched: the microphone and other people's voices have their own
 * controls.
 */
import { soundStore } from "@features/games/contract/gameAudio";
import { isTypingTarget } from "@features/games/contract/gameInput";
import { flashSoundState } from "./soundHintStore";

export const MUTE_SOUND_KEY = "KeyM";

/** M on its own, pressed outside a text field. */
export function isMuteSoundKey(event: {
    code: string;
    target?: EventTarget | null;
    repeat?: boolean;
    isComposing?: boolean;
    defaultPrevented?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
}) {
    return (
        event.code === MUTE_SOUND_KEY &&
        !event.repeat &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isTypingTarget(event.target)
    );
}

/** Turn the sound off or on, and say so for a moment. */
export function toggleSound() {
    const sound = soundStore();
    const { muted } = sound.set({ muted: !sound.get().muted });
    flashSoundState(muted);
    return muted;
}

/** Listens for M on this window. Returns its undo. */
export function watchMuteSoundKey(target: Window = window) {
    const key = (event: KeyboardEvent) => {
        if (!isMuteSoundKey(event)) return;
        event.preventDefault();
        toggleSound();
    };
    target.addEventListener("keydown", key);
    return () => target.removeEventListener("keydown", key);
}
