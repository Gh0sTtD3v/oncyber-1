import React, { useSyncExternalStore } from "react";
import type { TravelDestination } from "./travelAll";

/**
 * Asked in the chat when a moderator travels from a room with other people
 * in it: take the whole room along, or go alone. The place that started
 * the trip (a space's dock, a game's dock) puts the question here; the
 * chat shows it as a notice beside voice requests and party invites.
 */
export type TravelChoiceAsk = {
    destination: TravelDestination;
    /** Other people in the room now. */
    others: number;
    onEveryone(): void;
    onAlone(): void;
};

let current: TravelChoiceAsk | null = null;
const listeners = new Set<() => void>();
const publish = (next: TravelChoiceAsk | null) => {
    current = next;
    listeners.forEach((listener) => listener());
};

/** Put the question in the chat, replacing any earlier one. */
export function askTravelChoice(ask: TravelChoiceAsk) {
    publish(ask);
}
/** Take the question away (answered, cancelled, or the room changed). */
export function clearTravelChoice() {
    if (current) publish(null);
}
export function useTravelChoice() {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => current,
        () => null
    );
}

/**
 * When a moderator's pick asks first: a moderator, someone else in the
 * room, a destination the room may be sent to, and not already chosen as
 * "for everyone".
 */
export function asksTravelChoice({
    moderator,
    others,
    destination,
    forEveryone,
}: {
    moderator: boolean;
    others: number;
    destination: TravelDestination | null;
    forEveryone: boolean;
}) {
    return moderator && others > 0 && !!destination && !forEveryone;
}

/** The question as a chat notice: the same card as a summon or an invite. */
export default function TravelChoiceNotice() {
    const ask = useTravelChoice();
    if (!ask) return null;
    const { destination, others } = ask;
    const answer = (choose: () => void) => {
        clearTravelChoice();
        choose();
    };
    return (
        <article
            className="group-notice voice-request-notice"
            aria-label={`Take everyone to ${destination.title}?`}
            onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                clearTravelChoice();
            }}
        >
            <small>MODERATOR · {others + 1} HERE</small>
            <p>
                <span>
                    Going to <strong>{destination.title}</strong>. Take everyone
                    along? They get five seconds to stay behind.
                </span>
            </p>
            <div>
                <button
                    type="button"
                    className="notice-primary"
                    autoFocus
                    onClick={() => answer(ask.onEveryone)}
                >
                    Take everyone ({others})
                </button>
                <button type="button" onClick={() => answer(ask.onAlone)}>
                    Just me
                </button>
                <button type="button" onClick={clearTravelChoice}>
                    Cancel
                </button>
            </div>
        </article>
    );
}
