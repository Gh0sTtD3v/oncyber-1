/**
 * A visitor arrives above the floor, is held there while the world comes
 * in, then drops onto it. A script that started then read
 * world.player.position in the air (2.8 m up in a warehouse) and built
 * everything that high: a tower of crates fell before anyone touched it.
 * So a script starts once the player has landed: the walking controls say
 * they stand on a floor and their height has held for a moment. Where the
 * controls can't say (flying, another kind of controls), holding still is
 * enough; and after a few seconds the script starts regardless (a world
 * with no floor under the spawn).
 */

/** How long the player's height must hold to count as landed. */
export const LANDED_STILL_MS = 300;
/** The longest a script waits for it. */
export const LANDING_MAX_MS = 8_000;
const STILL_METRES = 0.005;

export async function waitForLanding({
    height,
    onFloor = () => null,
    pause,
    now = Date.now,
    stop = () => false,
    still = LANDED_STILL_MS,
    max = LANDING_MAX_MS,
}: {
    /** The player's feet height now, or null while there is no player. */
    height: () => number | null;
    /** Whether they stand on a floor, or null where that is not known. */
    onFloor?: () => boolean | null;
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
        const held =
            y != null && last != null && Math.abs(y - last) <= STILL_METRES;
        if (!held || onFloor() === false) since = t;
        else if (t - since >= still) return;
        last = y;
    }
}
