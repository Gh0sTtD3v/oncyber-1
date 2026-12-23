/** @jest-environment jsdom */
import {
    adoptGuestId,
    guestNumber,
    guestId,
    guestName,
    isGuestId,
    resetGuestIdentity,
    shownName,
    visitorName,
} from "./guestIdentity";

beforeEach(resetGuestIdentity);

test("a page has one guest id, however often it is asked", () => {
    const first = guestId();
    expect(isGuestId(first)).toBe(true);
    expect(guestId()).toBe(first);
});

test("a guest goes by Guest and the end of their id", () => {
    expect(guestName("Anon-0b1c2d3e-aaaa-bbbb-cccc-0123456789ab")).toBe(
        "Guest 89AB"
    );
    // An older id may end in a dash or an underscore: letters and digits.
    expect(guestName("Anon-Xy_9-")).toBe("Guest NXY9");
    expect(guestName("")).toBe("Guest");
});

test("an account's name wins; a guest id is never shown as a name", () => {
    expect(visitorName("rae", "0xabc")).toBe("rae");
    expect(visitorName("", "Anon-12345678")).toBe("Guest 5678");
    expect(visitorName(undefined, "0xabc")).toBe("0xabc");
    expect(visitorName(null, "")).toBe("");
    expect(shownName("Anon-12345678")).toBe("Guest 5678");
    expect(shownName("rae")).toBe("rae");
});

test("a framed world takes the page's guest id, and only a real one", () => {
    expect(adoptGuestId("Anon-pagepage1234")).toBe(true);
    expect(guestId()).toBe("Anon-pagepage1234");
    for (const bad of [
        "rae",
        "Anon-",
        "Anon-<b>",
        7,
        null,
        "Anon-" + "a".repeat(80),
    ])
        expect(adoptGuestId(bad)).toBe(false);
    expect(guestId()).toBe("Anon-pagepage1234");
});

test("a page of the site framed by another takes that page's guest", () => {
    // The lobby keeps its guest where a world it frames can find it.
    const lobby = guestId();
    expect((window as any).__oncyberGuestId).toBe(lobby);
    const parent = { __oncyberGuestId: "Anon-lobbylobby42" } as any;
    parent.parent = parent;
    const spy = jest.spyOn(window, "parent", "get").mockReturnValue(parent);
    try {
        resetGuestIdentity();
        expect(guestId()).toBe("Anon-lobbylobby42");
        // Another site's frame cannot be read: a guest of its own.
        spy.mockReturnValue({
            get parent(): Window {
                throw new Error("cross-origin");
            },
            get __oncyberGuestId(): string {
                throw new Error("cross-origin");
            },
        } as any);
        resetGuestIdentity();
        expect(guestId()).not.toBe("Anon-lobbylobby42");
        expect(isGuestId(guestId())).toBe(true);
    } finally {
        spy.mockRestore();
    }
});

test("a guest is Guest and a number that outlives a reload", () => {
    const kept = new Map<string, string>();
    const storage = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => void kept.set(key, value),
    };
    const first = guestNumber(storage, () => 0.0234);
    expect(first).toBe(234);
    expect(guestNumber(storage, () => 0.9)).toBe(234);
    expect(guestNumber(null, () => 0)).toBe(1);
    expect(guestName("Anon-234-0b1c2d3e-aaaa")).toBe("Guest #234");
    expect(shownName("Anon-7-x1y2")).toBe("Guest #7");
});

test("a new page's guest id carries this browser's number", () => {
    localStorage.setItem("oncyber:guest-number", "4821");
    const id = guestId();
    expect(id.startsWith("Anon-4821-")).toBe(true);
    expect(isGuestId(id)).toBe(true);
    expect(adoptGuestId(id)).toBe(true);
    expect(guestName(id)).toBe("Guest #4821");
    localStorage.removeItem("oncyber:guest-number");
});
