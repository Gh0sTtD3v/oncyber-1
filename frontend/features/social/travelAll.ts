/**
 * A moderator's "move everyone to a world": one destination for everyone
 * in the room (a space, a game or the lobby). Each visitor gets a short
 * countdown and can stay; the moderator goes along.
 *
 * Rooms on the arena carry it as an RTM command that the server relays from
 * moderators only (multiplayer ChatEventsHandler, MOD_ONLY_RTM_COMMANDS);
 * receivers still check the sender is a moderator in the room's state. The
 * lobby carries it as `lobby-travel-all`, sent by the lobby server.
 */

/** Mirrors the arena's mod-only RTM command of the same name. */
export const TRAVEL_ALL_COMMAND = "TRAVEL_ALL_COMMAND";

/** Same as a summon: five seconds to stay put, then you go. */
export const TRAVEL_ALL_COUNTDOWN_S = 5;

/** How long the moderator's own trip waits, so the room has the message. */
export const TRAVEL_ALL_LEAD_MS = 400;

export type TravelDestination = { href: string; title: string; id?: string };

/**
 * In a space the moderator counts down with the room instead of leaving
 * first, so everyone's trip starts together (one clap for the whole room,
 * features/lobby/worldToWorldTravel.ts). The space's notice answers this
 * event by cancelling it; unanswered, the moderator leaves after the lead.
 */
export const TRAVEL_ALL_OWN_EVENT = "oncyber:travel-all-own";

export type TravelAll = {
    /** The moderator's own countdown, on their screen. */
    own?: boolean;
    /** The moderator who sent it. */
    sessionId: string;
    name: string;
    avatar: string;
    destination: TravelDestination;
    receivedAt: number;
};

/**
 * A destination a moderator may send people to: a path on this site, never
 * another origin, and a short title. Null for anything else. The lobby
 * server applies the same rule (multiplayer/src/world/gateway.ts).
 */
export function readTravelDestination(data: any): TravelDestination | null {
    const href = data?.href;
    if (
        typeof href !== "string" ||
        href.length > 512 ||
        !/^\/(?![\\/])[\x21-\x7e]*$/.test(href) ||
        href.includes("\\")
    )
        return null;
    const title =
        typeof data?.title === "string" ? data.title.trim().slice(0, 80) : "";
    const id =
        typeof data?.id === "string" && /^[\w:.@-]{1,128}$/.test(data.id)
            ? data.id
            : undefined;
    return { href, title: title || "another world", ...(id ? { id } : {}) };
}

/** What the moderator chose in the search panel, as it goes on the wire. */
export function travelDestinationOf(destination: {
    href?: string;
    title?: string;
    id?: string;
}): TravelDestination | null {
    return readTravelDestination(destination);
}

/** True when the destination is the page the visitor is already on. */
export function isHere(destination: TravelDestination, pathname: string) {
    const path = destination.href.split(/[?#]/)[0].replace(/\/+$/, "");
    return path === (pathname || "").replace(/\/+$/, "");
}

/**
 * The notice for a received command, or null when it should be ignored:
 * not a valid destination, sent by this visitor, sent by someone who is
 * not a moderator, or the page they're already on.
 */
export function readTravelAll(
    data: any,
    sender: { sessionId: string; self: string; moderator: boolean },
    profile: { name: string; avatar: string },
    pathname: string,
    now = Date.now()
): TravelAll | null {
    const destination = readTravelDestination(data?.destination ?? data);
    if (
        !destination ||
        !sender.sessionId ||
        sender.sessionId === sender.self ||
        !sender.moderator ||
        isHere(destination, pathname)
    )
        return null;
    return {
        sessionId: sender.sessionId,
        name: (profile.name || "A moderator").slice(0, 40),
        avatar: /^(https:\/\/|\/(?!\/))/i.test(profile.avatar || "")
            ? profile.avatar
            : "",
        destination,
        receivedAt: now,
    };
}

/** The RTM packet for a room on the arena. */
export function travelAllCommand(destination: TravelDestination) {
    return {
        type: "RTM_COMMAND",
        command: { type: TRAVEL_ALL_COMMAND, data: { destination } },
    };
}

/** The command's data when `packet` is a travel-all RTM command, else null. */
export function readTravelAllPacket(packet: unknown): unknown | null {
    let value: any = packet;
    for (let i = 0; typeof value === "string" && i < 3; i++) {
        try {
            value = JSON.parse(value);
        } catch {
            return null;
        }
    }
    return value?.type === "RTM_COMMAND" &&
        value.command?.type === TRAVEL_ALL_COMMAND
        ? value.command.data ?? null
        : null;
}
