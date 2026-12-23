/**
 * Who a signed-out visitor is: one id for this page, and the name others
 * see for it. The lobby, a space and a framed world's room all use the
 * same id, so a guest is the same guest through every trip between them.
 *
 * The id lives for as long as the page does and is not saved anywhere:
 * two tabs with one id would put each other out of a room. Its number is
 * saved: a guest is "Guest #234" again after a reload, until the browser
 * forgets its storage (a private window).
 */
const GUEST_ID = /^Anon-[A-Za-z0-9_-]{4,64}$/;

let id = "";

const NUMBER_KEY = "oncyber:guest-number";
const NUMBERED = /^Anon-(\d{1,4})-/;

/** This browser's guest number, 1 to 9999, kept between visits. */
export function guestNumber(
    storage: Pick<Storage, "getItem" | "setItem"> | null = localStore(),
    random: () => number = Math.random
): number {
    try {
        const kept = Number(storage?.getItem(NUMBER_KEY));
        if (Number.isInteger(kept) && kept >= 1 && kept <= 9999) return kept;
    } catch {}
    const number = 1 + Math.floor(random() * 9999);
    try {
        storage?.setItem(NUMBER_KEY, String(number));
    } catch {}
    return number;
}

function localStore(): Storage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}

// Where a page keeps its guest id for the site's own frames inside it.
const SHARED = "__oncyberGuestId";

/**
 * The guest id of the page this one is framed by, on this site: a world
 * opened from the lobby is visited by the lobby's guest, not a new one.
 * Empty when there is no such page (another site's frame is never read).
 */
function framingGuestId(): string {
    if (typeof window === "undefined") return "";
    try {
        let frame: Window = window;
        while (frame.parent && frame.parent !== frame) {
            frame = frame.parent;
            const value = (frame as any)[SHARED];
            if (typeof value === "string" && GUEST_ID.test(value)) return value;
        }
    } catch {}
    return "";
}

function share() {
    if (typeof window !== "undefined") (window as any)[SHARED] = id;
}

/** This page's guest id. */
export function guestId(): string {
    if (!id) {
        id =
            framingGuestId() ||
            `Anon-${guestNumber()}-${
                globalThis.crypto?.randomUUID?.() ||
                Math.random().toString(36).slice(2).padEnd(8, "0")
            }`;
        share();
    }
    return id;
}

/**
 * A framed world takes the guest id of the page around it, before it makes
 * one of its own. False when the id is not one, and nothing changes.
 */
export function adoptGuestId(value: unknown): boolean {
    if (typeof value !== "string" || !GUEST_ID.test(value)) return false;
    id = value;
    share();
    return true;
}

export function isGuestId(value: unknown): value is string {
    return typeof value === "string" && value.startsWith("Anon-");
}

/**
 * The name a guest goes by: "Guest #234", the number their id carries. An
 * id from an older page has none: "Guest" and the end of the id.
 */
export function guestName(guest: string): string {
    const number = NUMBERED.exec(guest)?.[1];
    if (number) return `Guest #${Number(number)}`;
    const tail = guest
        .replace(/[^a-z0-9]/gi, "")
        .slice(-4)
        .toUpperCase();
    return tail ? `Guest ${tail}` : "Guest";
}

/** The name others see: the account's, or the guest's own. */
export function visitorName(
    username: string | null | undefined,
    userId: string | null | undefined
): string {
    if (username) return username;
    return isGuestId(userId) ? guestName(userId) : userId || "";
}

/**
 * A name as it is drawn. A visitor on an older page still sends their
 * guest id as their name: they read as a guest too.
 */
export function shownName(name: string): string {
    return isGuestId(name) ? guestName(name) : name;
}

/** Test seam: forget this page's guest. */
export function resetGuestIdentity() {
    id = "";
    if (typeof window !== "undefined") delete (window as any)[SHARED];
}
