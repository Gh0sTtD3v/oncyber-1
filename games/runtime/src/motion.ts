/**
 * The lobby's own animation clips, from the page: the game's side.
 *
 * Oncyber's walk, run, jump, wave and emotes are Oncyber's files. A game
 * does not carry a copy: it asks the page, which hands over the very clips
 * the lobby plays, already in the visitor's cache from the lobby and shared
 * by every game. When the lobby's motion changes, every game moves with it
 * without being published again.
 *
 *     const lobbyMotion = connectMotion({
 *         offered: () => page.identity().then((who) => who.motion),
 *     });
 *     // The avatar kit asks through its services:
 *     createAvatarKit({ services: { identity, avatar, motion: lobbyMotion.clips } });
 *
 * Only a page that said it hands clips over (`motion` in its `identity`) is
 * asked, so a page that does not, and a game opened on its own, answer
 * null at once and the game plays its stand-in clips. Nothing here throws.
 *
 * No imports of the DOM beyond `window`: pure readers first, then the
 * connection. The page's side is frontend/features/games/motion. See
 * docs/games/avatar-kit.md.
 */
import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

/** What a game says to ask for a set of clips, and what the page answers with. */
export const MOTION_KIND = "motion";
/** The sets a page hands over: the lobby's locomotion, and its emotes. */
export const MOTION_SETS = ["locomotion", "emotes"] as const;
export type MotionSet = (typeof MOTION_SETS)[number];

/** One clip, in the lobby's format (the avatar kit's `ClipData`). */
export interface MotionClip {
    name: string;
    duration: number;
    tracks: Array<{
        name: string;
        type?: string;
        times: number[];
        values: number[];
    }>;
}
export type MotionClips = Record<string, MotionClip>;

const MAX_CLIPS = 64;
const MAX_TRACKS = 256;
const CLIP_NAME = /^[A-Z][A-Z0-9_]{0,31}$/;
const numbers = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((n) => typeof n === "number");

/**
 * The clips in a `motion` answer, or null. A clip the kit could not play
 * (no tracks, a track without keys) is left out; an answer with none left
 * is no answer. The same rules as the page's own writer.
 */
export function readMotionClips(value: unknown): MotionClips | null {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const clips: MotionClips = {};
    for (const [name, clip] of Object.entries(value).slice(0, MAX_CLIPS)) {
        if (!CLIP_NAME.test(name) || !clip || typeof clip !== "object")
            continue;
        const { duration, tracks } = clip as MotionClip;
        if (
            typeof duration !== "number" ||
            !(duration > 0) ||
            !Array.isArray(tracks) ||
            !tracks.length ||
            tracks.length > MAX_TRACKS
        )
            continue;
        if (
            !tracks.every(
                (track) =>
                    track &&
                    typeof track.name === "string" &&
                    track.name.length <= 80 &&
                    numbers(track.times) &&
                    track.times.length > 0 &&
                    numbers(track.values)
            )
        )
            continue;
        clips[name] = { ...(clip as MotionClip), name };
    }
    return Object.keys(clips).length ? clips : null;
}

/**
 * The game's connection to the page's clips. `clips(set)` resolves with
 * the lobby's clips for that set, or null when the page hands none: each
 * set is asked for once, however many callers want it.
 */
export function connectMotion(
    options: {
        /**
         * Whether the page said it hands clips over: `motion` of the
         * identity it sent (`() => page.identity().then((who) => who.motion)`).
         * Asked when the first set is wanted, not before.
         */
        offered?: boolean | (() => boolean | Promise<boolean>);
        /** How long an answer may take before the game goes without. */
        timeoutMs?: number;
        /** The form the game speaks; the one prefix unless it is an old build's. */
        prefix?: string;
        /** For tests: the window to talk through. */
        window?: Window;
    } = {}
) {
    const win = options.window ?? window;
    const prefix = options.prefix ?? GAME_MESSAGE_PREFIX;
    const embedded = win.parent !== win;
    const origin = pageOrigin(win.location);
    const asked = new Map<MotionSet, Promise<MotionClips | null>>();
    const waiting = new Map<number, (clips: MotionClips | null) => void>();
    let nonce = 0;
    // The frame's address shares the page's origin even though its own
    // origin is opaque: only the page is heard, and only it is asked.
    const receive = (event: MessageEvent) => {
        if (event.source !== win.parent || event.origin !== origin) return;
        if (event.data?.type !== prefix + MOTION_KIND) return;
        const done = waiting.get(event.data.nonce);
        if (!done) return;
        waiting.delete(event.data.nonce);
        done(readMotionClips(event.data.clips));
    };
    if (embedded) win.addEventListener("message", receive);
    const ask = async (set: MotionSet): Promise<MotionClips | null> => {
        if (!embedded || !MOTION_SETS.includes(set)) return null;
        let offered = false;
        try {
            offered =
                (await (typeof options.offered === "function"
                    ? options.offered()
                    : options.offered)) === true;
        } catch {
            /* a page that never said: not offered */
        }
        if (!offered) return null;
        return new Promise((resolve) => {
            const id = ++nonce;
            const timer = setTimeout(() => {
                waiting.delete(id);
                resolve(null);
            }, options.timeoutMs ?? 8000);
            waiting.set(id, (clips) => {
                clearTimeout(timer);
                resolve(clips);
            });
            win.parent.postMessage(
                { type: prefix + MOTION_KIND, set, nonce: id },
                origin
            );
        });
    };
    return {
        /** False when there is no page to ask. */
        available: embedded,
        /** The lobby's clips for `set`, or null. Hand this to the avatar kit as `services.motion`. */
        clips(set: MotionSet): Promise<MotionClips | null> {
            let pending = asked.get(set);
            if (!pending) {
                pending = ask(set);
                asked.set(set, pending);
                // A set the page could not hand over may be asked for again.
                void pending.then(
                    (clips) =>
                        !clips &&
                        asked.get(set) === pending &&
                        asked.delete(set)
                );
            }
            return pending;
        },
        dispose() {
            for (const done of [...waiting.values()]) done(null);
            waiting.clear();
            if (embedded) win.removeEventListener("message", receive);
        },
    };
}
export type GameMotionClient = ReturnType<typeof connectMotion>;
