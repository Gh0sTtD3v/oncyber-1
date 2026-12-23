import type { GameHealthEvent } from "./gameHealth";

// The dev branch has a game-only public ingest token. Do not turn on general
// page tracking, replay or identity stitching for the rest of a preview.
export function previewHealthEnabled() {
    return (
        process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" &&
        !!process.env.NEXT_PUBLIC_GAME_HEALTH_KEY
    );
}

export function capturePreviewHealth(event: GameHealthEvent, visit: string) {
    if (!previewHealthEnabled()) return;
    // A sandboxed game's exception can contain anything, including player
    // input. Only report the failure category in the preview.
    const safe =
        event.kind === "error" || event.kind === "stage-failed"
            ? { ...event, message: "Details withheld", where: "" }
            : event;
    // PostHog capture via the same-origin rewrite. A fresh random identifier
    // groups this visit's windows without sending a URL, account or room id.
    void fetch("/ingest/i/v0/e", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
        body: JSON.stringify({
            api_key: process.env.NEXT_PUBLIC_GAME_HEALTH_KEY,
            event: "game health",
            properties: {
                ...safe,
                gameEnvironment: "dev",
                gameBuild:
                    process.env.NEXT_PUBLIC_GAME_HEALTH_BUILD || "unknown",
                distinct_id: visit,
                $process_person_profile: false,
                $geoip_disable: true,
                $ip: null,
            },
        }),
    }).catch(() => {});
}
