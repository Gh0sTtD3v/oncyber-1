/**
 * The page's origin, as a game addresses its messages and checks the
 * page's.
 *
 * A build is served from the page's own site (/game-builds/<id>/), so its
 * address shares the page's origin even though the frame's own origin is
 * opaque. A dev frame (`/games/<id>?dev=<port>`, docs/games/live-dev.md) is
 * the game's development server on the visitor's machine instead: the page
 * names its own origin in the frame's address (`#oncyber-page=<origin>`),
 * and only a frame served from loopback takes it from there. Anywhere else
 * the address's own origin stands, whatever its fragment says.
 */
export const PAGE_ORIGIN_KEY = "oncyber-page";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function pageOrigin(
    location: Pick<Location, "origin" | "hostname" | "hash">
): string {
    if (!LOOPBACK.has(location.hostname)) return location.origin;
    const named = new URLSearchParams(location.hash.replace(/^#/, "")).get(
        PAGE_ORIGIN_KEY
    );
    if (!named) return location.origin;
    try {
        const url = new URL(named);
        if (
            (url.protocol === "http:" || url.protocol === "https:") &&
            url.origin === named
        )
            return named;
    } catch {
        // Not an address: the frame's own stands.
    }
    return location.origin;
}
