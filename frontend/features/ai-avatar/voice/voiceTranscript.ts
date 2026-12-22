/**
 * Spoken lines shown in the space's chat, like voice-to-text: what an AI
 * avatar heard and what it said. Each visitor adds them to their own chat
 * from the room's commands; nothing is sent through the chat itself (it
 * carries only the sender's own name).
 */
import { captionText } from "./voiceRules";

/** Marks a chat line as spoken rather than typed. */
export const SPOKEN = "🎤 ";

export interface VoiceChatMessage {
    type: "MESSAGE";
    text: string;
    /** A visitor's session id, or an id of its own for an avatar. */
    sessionId: string;
    /** Shown when the session id is no visitor's. */
    username: string;
    avatar: string;
    date: string;
    acc_date: string;
    direct: undefined;
    loading: false;
    voice: true;
}

/** The longest chat message, as for typed ones. */
export const CHAT_PART_MAX = 200;

/**
 * Text split into chat-sized parts: at sentence ends where it can, else
 * between words, else mid-word. Parts are numbered "(1/3)" when there are
 * several, and the number fits within the limit.
 */
export function splitChatText(text: string, max = CHAT_PART_MAX): string[] {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return [];
    if (clean.length <= max) return [clean];
    // Room for " (12/12)".
    const room = max - 8;
    const parts: string[] = [];
    let rest = clean;
    while (rest.length > room) {
        const window = rest.slice(0, room + 1);
        let cut = -1;
        const sentence = /[.!?…](?=\s)/g;
        let match: RegExpExecArray | null;
        while ((match = sentence.exec(window)))
            if (match.index + 1 <= room) cut = match.index + 1;
        // A sentence end too early leaves short parts: use words instead.
        if (cut < room / 2) cut = window.lastIndexOf(" ", room);
        if (cut <= 0) cut = room;
        parts.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
    }
    if (rest) parts.push(rest);
    return parts.map((part, n) => `${part} (${n + 1}/${parts.length})`);
}

let lastStamp = 0;

/** A spoken line as chat messages, oldest first; none when it's empty. */
export function voiceChatMessages(opts: {
    sessionId: string;
    username: string;
    text: unknown;
    now?: Date;
}): VoiceChatMessage[] {
    const at = opts.now ?? new Date();
    const date = `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
    return splitChatText(
        captionText(opts.text),
        CHAT_PART_MAX - SPOKEN.length
    ).map((part) => {
        // The chat keys lines by sender and time: each part its own.
        lastStamp = Math.max(at.getTime(), lastStamp + 1);
        return {
            type: "MESSAGE",
            text: SPOKEN + part,
            sessionId: opts.sessionId,
            username: opts.username,
            avatar: "",
            date,
            acc_date: new Date(lastStamp).toISOString(),
            direct: undefined,
            loading: false,
            voice: true,
        };
    });
}

/** The chat id for an avatar's own lines. */
export const avatarChatId = (avatarId: string) => `ai:${avatarId}`;
