import { WORLD_TRAVEL_MAX_TRAVELLERS } from "@features/lobby/worldToWorldTravel";
import type { LobbyTravelPeer } from "@features/lobby/lobbyJourneyProtocol";
import type {
    WorldTravelCompanion,
    WorldTravelCompanions,
} from "./worldTravelDeparture";

type Point = { x: number; y: number; z: number };

/** What lobbyTravelPeers.ts gives: temporary rigs, never multiplayer players. */
export interface TravelPartyPeers {
    prepare(
        snapshots: readonly LobbyTravelPeer[],
        origin: Point,
        reducedMotion: boolean
    ): void;
    depart(elapsedMs: number, origin: Point): void;
    show(visible: boolean): void;
    dispose(): void;
}

/** A party never draws more companions than this on a phone. */
export const WORLD_TRAVEL_PHONE_COMPANIONS = 15;
/** A prepared party nobody left with is let go after this. */
export const WORLD_TRAVEL_PARTY_KEEP_MS = 20_000;

const asset = (value: unknown) =>
    typeof value === "string" &&
    value.length <= 2048 &&
    (/^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value))
        ? value
        : undefined;

/** One of the room's players as someone to draw on the trip, or null. */
export function travelCompanionOf(
    other: any,
    index: number
): WorldTravelCompanion | null {
    if (!other) return null;
    const id = String(
        other.sessionId || other.userData?.walletId || `player-${index}`
    ).slice(0, 128);
    const name = String(other.userData?.username ?? "").slice(0, 120);
    return {
        id,
        name,
        avatar: asset(other.userData?.avatar),
        vrmUrl: asset(
            other.userData?.HIGH_VRM ||
                other.userData?.VRM ||
                other.avatar3D?.vrmName
        ),
    };
}

/**
 * The room leaving together ("take everyone to another world"): everyone
 * else in the room as temporary rigs, loaded out of sight while the
 * countdown runs so the trip can start with all of them in place.
 *
 * Only what this visitor's screen draws. Each visitor's screen composes its
 * own line-up, with that visitor in the middle.
 */
export function createWorldTravelParty(options: {
    /** The room's players, the visitor included. */
    players(): readonly any[];
    main(): any;
    createPeers(): Promise<TravelPartyPeers>;
    max?: number;
}): WorldTravelCompanions & { readonly disposed: boolean } {
    const max = Math.max(
        0,
        Math.min(WORLD_TRAVEL_MAX_TRAVELLERS - 1, options.max ?? Infinity)
    );
    let disposed = false;
    let peers: TravelPartyPeers | undefined;
    let placed: { peers: LobbyTravelPeer[]; origin: Point } | undefined;
    let departing: { elapsedMs: number; origin: Point } | undefined;
    const members = () => {
        const main = options.main();
        if (!main) return [];
        const feet = main.position;
        const seen = new Set<string>();
        return options
            .players()
            .map((other, index) => {
                if (other === main) return null;
                const companion = travelCompanionOf(other, index);
                if (!companion || seen.has(companion.id)) return null;
                seen.add(companion.id);
                const at = other.position;
                return {
                    companion,
                    distance: at
                        ? Math.hypot(
                              at.x - feet.x,
                              at.y - feet.y,
                              at.z - feet.z
                          )
                        : Infinity,
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.distance - b.distance)
            .slice(0, max)
            .map(({ companion }) => companion);
    };
    // Loads start now, out of sight: where each stands is only known when
    // the trip starts, and `prepare` keeps a load when only that changes.
    const early: LobbyTravelPeer[] = members().map((companion) => ({
        ...companion,
        offset: { x: 0, y: 0, z: 0 },
        rotation: 0,
    }));
    const origin = () => {
        const feet = options.main()?.position;
        return feet
            ? { x: feet.x, y: feet.y, z: feet.z }
            : { x: 0, y: 0, z: 0 };
    };
    void options
        .createPeers()
        .then((created) => {
            if (disposed) {
                created.dispose();
                return;
            }
            peers = created;
            if (placed) {
                created.prepare(placed.peers, placed.origin, false);
                created.show(true);
                if (departing)
                    created.depart(departing.elapsedMs, departing.origin);
            } else {
                created.show(false);
                if (early.length) created.prepare(early, origin(), false);
            }
        })
        .catch(() => undefined);
    return {
        get disposed() {
            return disposed;
        },
        members,
        place(next, at) {
            if (disposed) return;
            placed = {
                peers: next.map((peer) => ({
                    ...peer,
                    offset: { ...peer.offset },
                })),
                origin: { x: at.x, y: at.y, z: at.z },
            };
            peers?.prepare(placed.peers, placed.origin, false);
            peers?.show(true);
        },
        depart(elapsedMs, at) {
            if (disposed) return;
            departing = { elapsedMs, origin: { x: at.x, y: at.y, z: at.z } };
            peers?.depart(elapsedMs, departing.origin);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            peers?.dispose();
            peers = undefined;
        },
    };
}

let prepared:
    | { party: ReturnType<typeof createWorldTravelParty>; timer: any }
    | undefined;

/**
 * Called when a "take everyone" countdown starts in a native world: begin
 * loading the room as travel companions. Safe to call again; does nothing
 * outside a world with a visitor in it.
 */
export async function prepareWorldTravelParty(keepMs: number) {
    if (prepared && !prepared.party.disposed) return;
    const [{ default: Players }, { default: Scene }] = await Promise.all([
        import("../factory/player"),
        import("@3scene"),
    ]);
    if (!Players.main || (prepared && !prepared.party.disposed)) return;
    const phone = window.matchMedia?.("(pointer: coarse)")?.matches;
    const party = createWorldTravelParty({
        players: () => Players.instances || [],
        main: () => Players.main,
        max: phone ? WORLD_TRAVEL_PHONE_COMPANIONS : undefined,
        createPeers: async () => {
            const [{ createAvatar }, { createLobbyTravelPeers }] =
                await Promise.all([
                    import("@features/lobby/webgpu/avatarAdapter"),
                    import("./lobbyTravelPeers"),
                ]);
            return createLobbyTravelPeers(Scene, createAvatar);
        },
    });
    const entry = {
        party,
        timer: setTimeout(() => {
            if (prepared === entry) cancelWorldTravelParty();
        }, keepMs + WORLD_TRAVEL_PARTY_KEEP_MS),
    };
    prepared = entry;
}

/** The party for the trip that starts now, if one was prepared. Taken once:
 * the trip owns it from here and lets it go when it ends. */
export function takeWorldTravelParty(): WorldTravelCompanions | undefined {
    const entry = prepared;
    prepared = undefined;
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    return entry.party.disposed ? undefined : entry.party;
}

/** The visitor stays: nobody is drawn. */
export function cancelWorldTravelParty() {
    const entry = prepared;
    prepared = undefined;
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.party.dispose();
}
