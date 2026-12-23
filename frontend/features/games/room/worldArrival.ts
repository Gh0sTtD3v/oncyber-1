/**
 * A game as the destination of a trip from another world (a gallery's
 * search, a portal, "take everyone"): the mirror of the lobby's arrival.
 *
 * The world the visitor left played the lobby's trip and covers the page
 * with its last frame, the visitor crouched on black
 * (utils/nativeWorldTravel.ts). The game page claims that trip, loads the
 * game under the cover, hands the game the trip's view as it would the
 * lobby's (`enter`, docs/games/contract.md), and lifts the cover when the
 * game has stood the visitor in that view. The cover never outlives a
 * failure, a stall or `WORLD_ARRIVAL_COVER_MS`.
 */
import {
    finishWorldTravel,
    pendingWorldTravel,
} from "@utils/nativeWorldTravel";
import type { LobbyTravelView } from "@features/lobby/lobbyJourneyProtocol";

/** The longest a trip's last frame stays over a game that is still loading. */
export const WORLD_ARRIVAL_COVER_MS = 25_000;
/** The cover's fade once the game stands the visitor in the trip's view. */
export const WORLD_ARRIVAL_FADE_MS = 320;

export interface WorldArrival {
    view: LobbyTravelView;
    /** Take the cover away: faded when the game is staged, at once (`now`)
     * when something went wrong. Safe to call again. */
    lift(now?: boolean): void;
}

/**
 * The trip this page is the destination of, claimed so nothing else ends
 * it, or null: no trip, one already claimed, one without a view, or a
 * page inside the lobby's own journey (the lobby stages that one).
 */
export function claimWorldArrival(
    inLobbyJourney: boolean
): WorldArrival | null {
    const trip = pendingWorldTravel();
    if (!trip || trip.claimed) return null;
    if (inLobbyJourney || !trip.view) {
        finishWorldTravel(trip);
        return null;
    }
    trip.claimed = true;
    let lifted = false;
    const end = () => finishWorldTravel(trip);
    const timer = setTimeout(() => lift(true), WORLD_ARRIVAL_COVER_MS);
    function lift(now = false) {
        if (lifted) return;
        lifted = true;
        clearTimeout(timer);
        const cover = document.querySelector<HTMLElement>(
            "[data-world-travel]"
        );
        const still =
            now ||
            !cover?.animate ||
            window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
        if (still) return end();
        const fade = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: WORLD_ARRIVAL_FADE_MS,
            easing: "ease-out",
            fill: "forwards",
        });
        // The cover no longer takes the visitor's first click.
        cover.style.pointerEvents = "none";
        fade.finished.then(end, end);
    }
    return { view: trip.view, lift };
}
