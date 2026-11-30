import { useEffect, useRef } from "react";

/** How often the page reads the game's data route again. */
const EVERY_MS = 30_000;

/**
 * Data the site reads for a game: the route its game.json names in
 * `page.data` (a path under /api/ on this site). A game's frame has an
 * opaque origin and may be served from a release host, so it cannot reach
 * the site's routes itself; the page reads the route and passes the JSON
 * on as the `data` message, once the game has greeted and after each read.
 */
export function useGameData({
    path,
    post,
    greeted,
}: {
    path: string | undefined;
    post: (kind: string, data: object) => void;
    greeted: () => boolean;
}) {
    const latest = useRef<{ data: unknown; sent: boolean } | null>(null);
    const postRef = useRef(post);
    postRef.current = post;
    const greetedRef = useRef(greeted);
    greetedRef.current = greeted;
    useEffect(() => {
        if (!path || !/^\/api\//.test(path)) return;
        let stopped = false;
        const flush = () => {
            const next = latest.current;
            if (!next || next.sent || !greetedRef.current()) return;
            next.sent = true;
            postRef.current("data", { data: next.data });
        };
        const read = async () => {
            try {
                const response = await fetch(path, { cache: "no-store" });
                if (!response.ok) return;
                const data = await response.json();
                if (stopped) return;
                latest.current = { data, sent: false };
                flush();
            } catch {
                // The game keeps what it had; the next read may work.
            }
        };
        void read();
        const reading = setInterval(read, EVERY_MS);
        // The game may greet after the first read lands.
        const sending = setInterval(flush, 500);
        return () => {
            stopped = true;
            clearInterval(reading);
            clearInterval(sending);
        };
    }, [path]);
}
