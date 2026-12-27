// Limits of the party match channel, enforced here per sender. The clients
// pace themselves to the same numbers; mirror any change in
// games/runtime/src/match.ts and frontend/features/games/room/gameMatch.ts.

/** Packets a second a member may send, averaged (the clients send 30). */
export const MATCH_RATE = 32;
/** How far ahead of the average a member may briefly get. */
export const MATCH_BURST = 16;
/** Characters of JSON in one packet. */
export const MATCH_MAX_BYTES = 1200;
/** Members with a player seat: they may send. The rest only receive. */
export const MATCH_PLAYER_SEATS = 8;
/** Members a room keeps on its roster at all, watchers included. */
export const MATCH_ROSTER_MAX = 32;
/** How long a dropped member's seat (and place in the order) is held. */
export const MATCH_AWAY_MS = 20_000;

/** Party rooms are the only rooms with a roster and a match channel. */
export const isPartyRoom = (label: unknown) => typeof label === "string" && /^oncyber-[a-z0-9][a-z0-9-]{0,62}-party-[A-Za-z0-9_-]{16,80}$/.test(label);

export const isGameRoom = (label: unknown) => isPartyRoom(label) || (typeof label === "string" && /^oncyber-[a-z0-9][a-z0-9-]{0,62}-social-v1$/.test(label));

/** Game rooms patch faster than a walker sends (about 21 poses a second),
 * so each pose leaves on the next patch instead of waiting for it: at 15 Hz
 * a 20 Hz walker arrived as uneven 50 and 100 ms steps, and a ball carried
 * in a referee's pose waited up to 67 ms at each of its two hops.
 *
 * In rooms using the default full fanout, one patch carries
 * every mover to every visitor, so a visitor receives occupants x rate
 * poses a second. Hold that near 600 (about 16 KB a second) and let the
 * rate taper as the room fills, instead of dropping to the gallery rate at
 * fifteen visitors: a park with 33 people in was back at 5 Hz, 200 ms
 * steps. This is a cap on boosted pose deliveries, not a bandwidth
 * guarantee. */
export const ROOM_PATCH_MAX_HZ = 30;
export const ROOM_PATCH_BUDGET = 600;
// Only these public rooms coalesce distant movement. Party rooms keep
// their existing match transport, and unrelated worlds keep their budget.
export const isLunaPark = (label: unknown) =>
    typeof label === "string" && /^oncyber-luna-luna-1987(?:--dev(?:-commerce)?-[a-f0-9]{16})?-social-v1$/.test(label);

export function roomPatchHz(label: unknown, occupants: number) {
    if (occupants < 2 || !isGameRoom(label)) return 5;
    // Run full rate through 100. Bound total work in larger rooms as well
    // as adapting movement delivery individually in LunaMovement.
    if (isLunaPark(label)) return Math.max(5, Math.min(ROOM_PATCH_MAX_HZ, Math.floor(3000 / occupants)));
    return Math.max(5, Math.min(ROOM_PATCH_MAX_HZ, Math.floor(ROOM_PATCH_BUDGET / occupants)));
}
