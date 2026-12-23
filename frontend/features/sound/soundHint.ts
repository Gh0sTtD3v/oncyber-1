/**
 * The "Mute Sound [M]" label: shown the first time a visitor hears sound in
 * a place (a video or audio artwork in range, a game that starts playing),
 * once per place in this browser, so people learn the key where it helps.
 * Pressing M shows the new state for a moment ("Sound off" / "Sound on").
 */
import { soundStore } from "@features/games/contract/gameAudio";

export type SoundHintState =
    | null
    | { kind: "hint" }
    | { kind: "state"; muted: boolean };

/** How long the first-time label stays. */
export const SOUND_HINT_MS = 6000;
/** How long the label after a press stays. */
export const SOUND_STATE_MS = 1600;
export const SOUND_HINT_STORAGE_KEY = "oncyber:sound-hint";

let state: SoundHintState = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Places already hinted during this visit, for when storage is blocked. */
const hinted = new Set<string>();
const watchers = new Set<() => void>();

function show(next: SoundHintState, ms: number) {
    clearTimeout(timer);
    state = next;
    watchers.forEach((watch) => watch());
    if (next)
        timer = setTimeout(() => {
            state = null;
            watchers.forEach((watch) => watch());
        }, ms);
}

function readPlaces(): string[] {
    try {
        const list = JSON.parse(
            localStorage.getItem(SOUND_HINT_STORAGE_KEY) || "[]"
        );
        return Array.isArray(list)
            ? list.filter((x) => typeof x === "string")
            : [];
    } catch {
        return [];
    }
}

/** The place a hint is remembered for: the page's path. */
export function soundPlace(path = globalThis.location?.pathname ?? "") {
    return path.replace(/\/+$/, "") || "/";
}

/**
 * Sound is heard here now. Shows the label if this place never showed it
 * and sound is on. Cheap to call every frame: it does nothing after once.
 */
export function heardSound(place = soundPlace()) {
    if (hinted.has(place)) return;
    hinted.add(place);
    if (soundStore().get().muted) return;
    const places = readPlaces();
    if (places.includes(place)) return;
    try {
        // Keep the list short: the most recent places only.
        localStorage.setItem(
            SOUND_HINT_STORAGE_KEY,
            JSON.stringify([...places, place].slice(-200))
        );
    } catch {
        /* this visit still remembers it */
    }
    show({ kind: "hint" }, SOUND_HINT_MS);
}

/** M was pressed: say what it did. */
export function flashSoundState(muted: boolean) {
    show({ kind: "state", muted }, SOUND_STATE_MS);
}

export function soundHintState() {
    return state;
}

export function subscribeSoundHint(watch: () => void) {
    watchers.add(watch);
    return () => void watchers.delete(watch);
}

/** Tests only. */
export function resetSoundHint() {
    clearTimeout(timer);
    state = null;
    hinted.clear();
}
