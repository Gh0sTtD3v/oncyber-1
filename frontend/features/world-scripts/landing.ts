/**
 * A visitor arrives a little above the floor and drops onto it. A script
 * that started then would read world.player.position in the air (about
 * 2.8 m up in a warehouse) and build everything that high: a tower of
 * crates fell apart before anyone touched it. So a script starts once the
 * player has landed: their height has held still for a moment, or a few
 * seconds have passed (a world with no floor under the spawn).
 */

/** How long the player's height must hold to count as landed. */
export const LANDED_STILL_MS = 300;
/** The longest a script waits for it. */
export const LANDING_MAX_MS = 3_000;
const STILL_METRES = 0.005;

export async function waitForLanding({
    height,
    pause,
    now = Date.now,
    stop = () => false,
    still = LANDED_STILL_MS,
    max = LANDING_MAX_MS,
}: {
    /** The player's feet height now, or null while there is no player. */
    height: () => number | null;
    /** Waits a short while (a frame or a few). */
    pause: () => Promise<unknown>;
    now?: () => number;
    stop?: () => boolean;
    still?: number;
    max?: number;
}): Promise<void> {
    const deadline = now() + max;
    let last = height();
    let since = now();
    while (!stop() && now() < deadline) {
        await pause();
        const y = height();
        const t = now();
        if (y == null || last == null || Math.abs(y - last) > STILL_METRES)
            since = t;
        else if (t - since >= still) return;
        last = y;
    }
}
