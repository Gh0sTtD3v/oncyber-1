/**
 * Direct messages with AI avatars: who can be messaged in this space (the
 * name tags report each AI avatar's name and picture), each visitor's typed
 * conversation with them, and requests to open one in the chat. Kept in the
 * page only: a conversation lasts until the visitor leaves the space.
 *
 * Browser only.
 */
import { useSyncExternalStore } from "react";
import { tx } from "@components/context/I18nContext";
import { readActions, type AvatarAction } from "./avatarTools";

export interface AiContact {
    /** The placed avatar's id. */
    avatarId: string;
    name: string;
    picture: string;
}

export interface AiDirectMessage {
    id: string;
    avatarId: string;
    from: "visitor" | "bot";
    text: string;
    sentAt: number;
    /** A note from the page, not something the bot said ("can't answer"). */
    notice?: boolean;
}

/** Chat ids for AI avatars, kept apart from players' session ids. */
export const AI_CHAT_PREFIX = "ai:";
export const aiChatId = (avatarId: string) => `${AI_CHAT_PREFIX}${avatarId}`;
export const avatarIdOfChat = (id: string | undefined) =>
    id?.startsWith(AI_CHAT_PREFIX) ? id.slice(AI_CHAT_PREFIX.length) : null;

/** Messages sent along with a new one, as the server allows. */
const HISTORY = 20;

const REFUSALS: Record<string, string> = {
    "no-bot": "it has no bot yet",
    bot: "its bot is gone, or its owner doesn't edit this world",
    "no-key": "its bot's owner hasn't set an OpenAI key",
    key: "OpenAI refused its owner's key",
    limit: "its owner's OpenAI spending limit is reached",
    busy: "too many messages right now, try again in a few minutes",
    "sign-in": "sign in to message it",
    restricted: "this space is locked",
    off: "its AI is off",
};

/** Why an AI avatar didn't answer, for the conversation. */
export function refusalLine(reason: string, name: string) {
    return tx("{name} can't answer: {why}", {
        name,
        why: tx(REFUSALS[reason] ?? "its AI service is unavailable"),
    });
}

type Send = (args: {
    exhibitId: string;
    avatarId: string;
    history: Array<{ from: "visitor" | "bot"; text: string }>;
}) => Promise<any>;

interface State {
    contacts: AiContact[];
    messages: AiDirectMessage[];
    /** Avatars waiting for a reply. */
    pending: string[];
    /** Open this avatar's conversation when `nonce` changes. */
    request: { id: string; nonce: number } | null;
}

const initial: State = {
    contacts: [],
    messages: [],
    pending: [],
    request: null,
};
let state: State = initial;
const listeners = new Set<() => void>();
let counter = 0;

function update(next: Partial<State>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const snapshot = () => state;

/** The AI contacts, conversations and open requests, as React state. */
export function useAiDirectMessages(): State {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function getAiDirectState(): State {
    return state;
}

/** Sets who can be messaged; the same list keeps the same state. */
export function setAiContacts(contacts: AiContact[]) {
    const same =
        contacts.length === state.contacts.length &&
        contacts.every((contact, i) => {
            const was = state.contacts[i];
            return (
                was.avatarId === contact.avatarId &&
                was.name === contact.name &&
                was.picture === contact.picture
            );
        });
    if (!same) update({ contacts });
}

/** Asks the chat to open this avatar's conversation. */
export function requestAiDirect(avatarId: string) {
    update({
        request: {
            id: aiChatId(avatarId),
            nonce: (state.request?.nonce ?? 0) + 1,
        },
    });
}

function add(message: Omit<AiDirectMessage, "id" | "sentAt">) {
    counter += 1;
    update({
        messages: [
            ...state.messages,
            { ...message, id: `ai-dm-${counter}`, sentAt: Date.now() },
        ],
    });
}

/**
 * Sends the visitor's message and adds the avatar's reply, or why it
 * couldn't answer. Returns false when it wasn't sent (one at a time).
 */
export async function sendAiDirect(
    send: Send,
    exhibitId: string | undefined,
    avatarId: string,
    text: string
): Promise<boolean> {
    const message = text.trim();
    if (!exhibitId || !message || state.pending.includes(avatarId))
        return false;
    const name =
        state.contacts.find((contact) => contact.avatarId === avatarId)?.name ||
        tx("This character");
    add({ avatarId, from: "visitor", text: message });
    const history = state.messages
        .filter((m) => m.avatarId === avatarId && !m.notice)
        .slice(-HISTORY)
        .map(({ from, text }) => ({ from, text }));
    update({ pending: [...state.pending, avatarId] });
    try {
        const res = await send({ exhibitId, avatarId, history });
        const actions = res?.type === "reply" ? readActions(res.actions) : [];
        if (res?.type === "reply" && res.text)
            add({ avatarId, from: "bot", text: res.text });
        if (actions.length) actionHandler?.(avatarId, actions);
        if (res?.type !== "reply" || (!res.text && !actions.length))
            add({
                avatarId,
                from: "bot",
                notice: true,
                text: refusalLine(res?.reason ?? "", name),
            });
    } catch {
        add({
            avatarId,
            from: "bot",
            notice: true,
            text: refusalLine("", name),
        });
    } finally {
        update({ pending: state.pending.filter((id) => id !== avatarId) });
    }
    return true;
}

/** Carries out what a reply asks the avatar to do (walk, animate). */
export type AiDirectActionHandler = (
    avatarId: string,
    actions: AvatarAction[]
) => void;
let actionHandler: AiDirectActionHandler | null = null;

/**
 * Sets who carries out replies' actions (the voice hook, which knows the
 * room's host); returns how to unset it.
 */
export function setAiDirectActions(handler: AiDirectActionHandler) {
    actionHandler = handler;
    return () => {
        if (actionHandler === handler) actionHandler = null;
    };
}

/** Forgets everything (leaving the space, and tests). */
export function resetAiDirectMessages() {
    state = initial;
    listeners.forEach((listener) => listener());
}
