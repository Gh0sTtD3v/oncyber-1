/**
 * A visitor's chat line over their avatar, the way the lobby shows it.
 *
 * Chat is the page's. A game is never given what anyone wrote: the page
 * says only whose line is on screen now (`speech`, room ids), the game
 * answers with where those people's name tags are drawn (`speech-at`), and
 * the page draws the line in the tag's place. The game hides its own tag
 * for a person while the page stands in for it.
 *
 * Ids are room ids: the ones in the page's `peers` and `self`.
 * See docs/games/voice-chat.md.
 */
import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

/** Page to game: `{ ids }`, everyone whose line is on screen now. */
export const SPEECH = GAME_MESSAGE_PREFIX + "speech";
/** Game to page: `{ at }`, where those people's name tags are drawn. */
export const SPEECH_AT = GAME_MESSAGE_PREFIX + "speech-at";
/** The page draws at most this many lines at once. */
export const SPEECH_MAX = 24;

/** Where one person's name tag is drawn in this frame. */
export interface SpeechPoint {
    /** Room id. */
    id: string;
    /** The tag's centre, as fractions of the viewport from the upper left. */
    x: number;
    y: number;
    /** CSS pixels per metre at the tag. */
    scale: number;
}

const ID = /^[\w:.-]{1,64}$/;
const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

/** The ids of a `speech` message; null when it is not one. */
export function readSpeechIds(data: unknown): string[] | null {
    const value = data as { type?: unknown; ids?: unknown } | null;
    if (value?.type !== SPEECH || !Array.isArray(value.ids)) return null;
    const ids: string[] = [];
    for (const id of value.ids) {
        if (ids.length >= SPEECH_MAX) break;
        if (typeof id === "string" && ID.test(id) && !ids.includes(id))
            ids.push(id);
    }
    return ids;
}

/**
 * The points safe to send or draw: known ids once each, on screen, with a
 * real scale. `allowed` limits them to the people the page asked about.
 */
export function cleanSpeechPoints(
    points: unknown,
    allowed?: (id: string) => boolean
): SpeechPoint[] {
    const out: SpeechPoint[] = [];
    if (!Array.isArray(points)) return out;
    const seen = new Set<string>();
    for (const point of points as Partial<SpeechPoint>[]) {
        if (out.length >= SPEECH_MAX) break;
        if (
            !point ||
            typeof point.id !== "string" ||
            !ID.test(point.id) ||
            seen.has(point.id) ||
            (allowed && !allowed(point.id)) ||
            !finite(point.x) ||
            !finite(point.y) ||
            !finite(point.scale) ||
            point.scale <= 0 ||
            // A tag just past an edge still shows part of the line.
            point.x < -0.25 ||
            point.x > 1.25 ||
            point.y < -0.25 ||
            point.y > 1.25
        )
            continue;
        seen.add(point.id);
        out.push({
            id: point.id,
            x: Math.round(point.x * 1e4) / 1e4,
            y: Math.round(point.y * 1e4) / 1e4,
            scale: Math.round(Math.min(point.scale, 4000) * 10) / 10,
        });
    }
    return out;
}

/**
 * Show chat lines over avatars. Each drawn frame, call `place()` with the
 * tag centre of everyone `speaking(id)` whose tag you would draw (the
 * visitor's own body too, in third person), and hide those tags: the page
 * draws the tag's twin and the line there.
 *
 *     const speech = connectSpeech({ redraw });
 *     // in the tag pass
 *     const at = [];
 *     for (const p of everyone) {
 *         const said = speech.speaking(p.id) && p.tagOnScreen;
 *         p.tag.visible = p.tagOnScreen && !said;
 *         if (said) at.push({ id: p.id, x: p.tagX, y: p.tagY, scale: p.pxPerMetre });
 *     }
 *     speech.place(at);
 */
export function connectSpeech(
    options: { window?: Window; redraw?: () => void } = {}
) {
    const win = options.window ?? window;
    const origin = pageOrigin(win.location);
    let ids = new Set<string>();
    let closed = false;
    let last = "";
    // The page said who speaks again: it may have lost where they are.
    let again = false;
    function hear(event: MessageEvent) {
        if (closed || event.source !== win.parent || event.origin !== origin)
            return;
        const next = readSpeechIds(event.data);
        if (!next) return;
        ids = new Set(next);
        again = true;
        options.redraw?.();
    }
    if (win.parent !== win) win.addEventListener("message", hear);
    function post(at: SpeechPoint[]) {
        // The same picture is not said twice; nor is "nobody" to begin with.
        const key = JSON.stringify(at);
        if (!at.length && !last) return;
        if (key === last && !again) return;
        again = false;
        last = at.length ? key : "";
        win.parent.postMessage({ type: SPEECH_AT, at }, origin);
    }
    return {
        /** True while the page shows this person's line: report their tag. */
        speaking(id: string) {
            return ids.has(id);
        },
        /** True while anyone's line is on screen. */
        get any() {
            return ids.size > 0;
        },
        /** Where the tags of the people speaking are drawn in this frame. */
        place(points: Iterable<SpeechPoint>) {
            if (closed || win.parent === win) return;
            post(
                ids.size
                    ? cleanSpeechPoints(Array.from(points), (id) => ids.has(id))
                    : []
            );
        },
        dispose() {
            if (closed) return;
            if (win.parent !== win) post([]);
            closed = true;
            ids = new Set();
            win.removeEventListener("message", hear);
        },
    };
}
