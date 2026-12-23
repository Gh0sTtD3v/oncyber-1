/**
 * A visitor's chat line over their avatar in a game, the way the lobby
 * shows it (features/lobby/speechBubbles.ts). The page owns chat and never
 * gives a game what anyone wrote: it tells the game whose line is on screen
 * (`speech`, room ids), the game says where those people's name tags are
 * drawn (`speech-at`), and the page draws the line in the tag's place.
 *
 * The game's side is games/runtime/src/speech.ts. See
 * docs/games/voice-chat.md.
 */
import { activeSpeech, type SpeechLine } from "@features/lobby/speechBubbles";

/** As many lines as the shared bubbles draw at once. */
export const SPEECH_MAX = 24;
/** The ids are said again this often, for a game that began listening late. */
export const SPEECH_REPEAT_MS = 1000;

/** Where the game draws one person's name tag. */
export interface SpeechAnchor {
    /** The tag's centre, as fractions of the game's frame from the upper left. */
    x: number;
    y: number;
    /** CSS pixels per metre at the tag. */
    scale: number;
}

const ID = /^[\w:.-]{1,64}$/;
const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

/**
 * The newest public line of each person in the room that is still on
 * screen. Lines carried from the lobby have no one to stand over, and a
 * private line is never shown in the world.
 */
export function visitorLines(
    messages: readonly {
        sessionId: string;
        text: string;
        sentAt: number;
        recipientId?: string;
    }[],
    known: (id: string) => boolean,
    now = Date.now()
): Record<string, SpeechLine> {
    const all = activeSpeech(
        messages.filter(
            (message) => ID.test(message.sessionId) && known(message.sessionId)
        ),
        now
    );
    const ids = Object.keys(all);
    if (ids.length <= SPEECH_MAX) return all;
    // A crowd all talking at once: the newest lines win.
    const kept: Record<string, SpeechLine> = {};
    for (const id of ids
        .sort((a, b) => all[b].at - all[a].at)
        .slice(0, SPEECH_MAX))
        kept[id] = all[id];
    return kept;
}

/** The people speaking, in one order, to tell a change from a repeat. */
export const speechIds = (lines: Record<string, SpeechLine>) =>
    Object.keys(lines).sort();

/**
 * The game's `speech-at` message: a place per person the page asked about.
 * Anything else in it is dropped; a game cannot put a line over someone
 * who said nothing.
 */
export function readSpeechAnchors(
    data: unknown,
    speaking: (id: string) => boolean
): Map<string, SpeechAnchor> {
    const anchors = new Map<string, SpeechAnchor>();
    const list = (data as { at?: unknown } | null)?.at;
    if (!Array.isArray(list)) return anchors;
    for (const point of list as Array<Partial<SpeechAnchor & { id: string }>>) {
        if (anchors.size >= SPEECH_MAX) break;
        if (
            !point ||
            typeof point.id !== "string" ||
            !ID.test(point.id) ||
            anchors.has(point.id) ||
            !speaking(point.id) ||
            !finite(point.x) ||
            !finite(point.y) ||
            !finite(point.scale) ||
            point.scale <= 0 ||
            point.x < -0.25 ||
            point.x > 1.25 ||
            point.y < -0.25 ||
            point.y > 1.25
        )
            continue;
        anchors.set(point.id, {
            x: point.x,
            y: point.y,
            scale: Math.min(point.scale, 4000),
        });
    }
    return anchors;
}
