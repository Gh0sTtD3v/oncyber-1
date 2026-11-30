/**
 * Which script froze the world.
 *
 * A script in the world's own frame (./inWorld.ts) runs on the world's
 * thread, so a loop that never ends freezes the world, and nothing on that
 * thread can stop it. The page, in its own process, hears the world go
 * silent and loads it again (features/frame/frameStall,
 * features/worlds/FramedWorld). This file is how the world, loading again,
 * knows which script not to start.
 *
 * Each time the world calls into a script it writes down which script,
 * and rubs it out when the call returns. A document cannot be unloaded in
 * the middle of a call, so a note still there when the world loads again
 * means the last one was taken down while a script held its thread: that
 * script froze it. It is set aside for the rest of the visit (the tab's
 * session), wherever it comes from: the space's saved script, a push, the
 * sidebar.
 */
const ENTERING = "oncyber.worldScript.entering";
const FROZEN = "oncyber.worldScript.frozen";
const MAX_FROZEN = 20;

export const FROZE_REASON =
    "The script froze the world (a loop that never ends?), so the world was loaded again without it.";

/** Where the notes are kept; null where there is no storage. */
export interface NoteStore {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

function sessionNotes(): NoteStore | null {
    try {
        return typeof window === "undefined" ? null : window.sessionStorage;
    } catch {
        return null;
    }
}

let store: NoteStore | null | undefined;
const notes = () => (store === undefined ? (store = sessionNotes()) : store);

/** For tests: notes kept somewhere else. */
export function setNoteStore(next: NoteStore | null | undefined) {
    store = next;
    digests.clear();
}

/** A short name for a source (FNV-1a), the same in every document. */
const digests = new Map<string, string>();
export function scriptDigest(source: string) {
    let known = digests.get(source);
    if (known) return known;
    let hash = 0x811c9dc5;
    for (let i = 0; i < source.length; i++) {
        hash ^= source.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    known = (hash >>> 0).toString(36) + "." + source.length.toString(36);
    if (digests.size > 50) digests.clear();
    digests.set(source, known);
    return known;
}

/** Calls into scripts under way (one may lead to another), innermost last. */
const entered: string[] = [];

function note(digest: string | undefined) {
    try {
        if (digest) notes()?.setItem(ENTERING, digest);
        else notes()?.removeItem(ENTERING);
    } catch {
        // No storage: a frozen script is only stopped by the reload.
    }
}

/** The world is about to run this script's code. */
export function enteringScript(source: string) {
    const digest = scriptDigest(source);
    const outer = entered[entered.length - 1];
    entered.push(digest);
    if (outer !== digest) note(digest);
}

/** The call returned. */
export function leftScript() {
    const digest = entered.pop();
    const outer = entered[entered.length - 1];
    if (digest !== outer) note(outer);
}

function frozenList(): string[] {
    try {
        const list = JSON.parse(notes()?.getItem(FROZEN) || "[]");
        return Array.isArray(list)
            ? list.filter((item) => typeof item === "string")
            : [];
    } catch {
        return [];
    }
}

/**
 * Read once as the world loads: a note left from the last load is a
 * script that froze it. Returns that script's digest, or null.
 */
export function takeFrozenNote(): string | null {
    let digest: string | null = null;
    try {
        digest = notes()?.getItem(ENTERING) || null;
        if (!digest) return null;
        notes()?.removeItem(ENTERING);
        const list = frozenList().filter((item) => item !== digest);
        list.push(digest);
        notes()?.setItem(FROZEN, JSON.stringify(list.slice(-MAX_FROZEN)));
    } catch {}
    return digest;
}

/** Whether this source froze the world earlier in this visit. */
export function froze(source: string) {
    return frozenList().includes(scriptDigest(source));
}
