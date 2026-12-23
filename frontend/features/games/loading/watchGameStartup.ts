type StartupObstacle = "checkpoint" | "unavailable";

// Only this site's immutable release endpoint promises HEAD support.
// A checkpoint can replace the release before the game executes. The
// opaque frame cannot report that failure and its load event has no status.
const releaseEntry =
    /^\/api\/games\/releases\/[a-z0-9][a-z0-9-]{0,62}\/[0-9a-f]{16}\/index\.html$/;

/**
 * A direct visit can outlive the tab's foreground time. A loaded iframe
 * that never greets us (for example a failed module request) needs a new
 * document. Never restart a game that has begun to prepare its world.
 */
export function watchGameStartup(
    frame: HTMLIFrameElement,
    direct: boolean,
    stalled: (obstacle?: StartupObstacle) => void
) {
    let heard = false;
    let retried = false;
    let closed = false;
    let high = 0;
    let silence: ReturnType<typeof setTimeout>;
    let idle: ReturnType<typeof setTimeout>;

    let check: ReturnType<typeof setTimeout>;
    let probe: AbortController | undefined;
    let checked = false;
    function cancelCheck() {
        clearTimeout(check);
        probe?.abort();
        probe = undefined;
    }
    function cancel() {
        cancelCheck();
        clearTimeout(silence);
        clearTimeout(idle);
    }
    function stop() {
        closed = true;
        cancel();
        frame.removeEventListener("load", loaded);
        document.removeEventListener("visibilitychange", visible);
    }
    function arm() {
        clearTimeout(idle);
        if (closed || (direct && document.hidden)) return;
        idle = setTimeout(
            () => {
                stop();
                stalled();
            },
            direct ? 25000 : 120000
        );
    }
    async function inspect() {
        if (closed || heard || document.hidden) return;
        const src = frame.src;
        const { origin } = window.location;
        if (
            !src.startsWith(origin) ||
            !releaseEntry.test(src.slice(origin.length))
        )
            return;
        checked = true;
        const controller = new AbortController();
        probe = controller;
        // Leave the regular reload and watchdog deadlines untouched.
        check = setTimeout(cancelCheck, 3000);
        let response: Response;
        try {
            response = await fetch(src, {
                method: "HEAD",
                mode: "same-origin",
                credentials: "omit",
                redirect: "error",
                cache: "no-store",
                referrerPolicy: "no-referrer",
                signal: controller.signal,
            });
        } catch {
            // No evidence: retain the usual silent-frame retry.
            return;
        }
        if (controller.signal.aborted || document.hidden || frame.src !== src)
            return;
        // A 403 or 429 alone doesn't identify a browser check.
        if (response.headers.get("x-vercel-mitigated") === "challenge") {
            stop();
            stalled("checkpoint");
        } else if (response.status === 404 || response.status === 410) {
            stop();
            stalled("unavailable");
        }
    }
    let loadedDocument = false;
    function loaded() {
        loadedDocument = true;
        if (closed || heard || document.hidden) return;
        cancelCheck();
        if (!retried && !checked) check = setTimeout(inspect, 2000);
        if (!direct) return;
        clearTimeout(silence);
        // Module execution precedes load, but postMessage and load can
        // arrive in either order. Allow time for the SDK's hello retries.
        silence = setTimeout(
            () => {
                if (closed || heard || document.hidden) return;
                if (retried) {
                    stop();
                    stalled();
                    return;
                }
                cancelCheck();
                retried = true;
                loadedDocument = false;
                arm();
                // Navigate just the silent frame. Keep the exact release URL,
                // sandbox and ref policy, and the page's existing listeners.
                frame.src = frame.src;
            },
            retried ? 10000 : 5000
        );
    }
    function visible() {
        cancel();
        if (document.hidden) return;
        arm();
        if (loadedDocument) loaded();
    }
    frame.addEventListener("load", loaded);
    if (direct) document.addEventListener("visibilitychange", visible);
    arm();
    return {
        stop,
        activity(value?: number) {
            if (closed) return;
            if (!heard) cancelCheck();
            clearTimeout(silence);
            const advanced =
                Number.isFinite(value) && value > high && value <= 1;
            if (direct && (!heard || advanced)) arm();
            if (advanced) high = value;
            heard = true;
        },
    };
}
