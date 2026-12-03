// The plaza's one packet, sent on the room's slow relay (at most one every
// SEND_EVERY seconds, 8 kB at most): booth announcements from hosts and the
// visitor's own mini-game events. Most visitors send nothing at all: only
// hosts (about once a second) and players (when something happens).
//
// Events are repeated: every packet carries all of the visitor's events
// for the rounds they are playing, for as long as the round is on. The
// relay can drop a packet (rate limits, a reconnect), and a screen that
// arrives mid-round has missed the earlier ones; rounds ignore an event
// they already have (contract.js), so repeating costs only bytes.

export const SEND_EVERY = 0.3;
/** Events kept per round; a game sends far fewer. */
const MAX_EVENTS = 48;
const MAX_BYTES = 7000;

export function createOutbox() {
    let sentAt = -Infinity;
    let announcements = [];
    // key "booth:n:seed" -> { booth, n, seed, events: [] }
    const rounds = new Map();
    let dirty = false;
    let repeatAt = -Infinity;

    return {
        announce(list) {
            if (!list.length) return;
            // Only the newest per booth matters.
            for (const a of list) {
                announcements = announcements.filter((b) => b[0] !== a[0]);
                announcements.push(a);
            }
            dirty = true;
        },
        event(booth, n, seed, event) {
            const key = `${booth}:${n}:${seed}`;
            let r = rounds.get(key);
            if (!r) rounds.set(key, (r = { booth, n, seed, events: [] }));
            if (r.events.length >= MAX_EVENTS) r.events.shift();
            r.events.push(event);
            dirty = true;
        },
        /** Forget rounds that are over (the director says which are on). */
        keep(isLive) {
            for (const [key, r] of rounds)
                if (!isLive(r.booth, r.n, r.seed)) rounds.delete(key);
        },
        /**
         * The packet to send now, or null. Sends when there is news, and
         * repeats the events every two seconds while a round is on.
         */
        packet(now) {
            if (now - sentAt < SEND_EVERY) return null;
            const repeat = rounds.size > 0 && now - repeatAt >= 2;
            if (!dirty && !repeat) return null;
            const packet = { pp: 1 };
            if (announcements.length) packet.a = announcements;
            if (rounds.size)
                packet.e = [...rounds.values()].map((r) => [
                    r.booth,
                    r.n,
                    r.seed,
                    r.events,
                ]);
            let text = JSON.stringify(packet);
            while (
                text.length > MAX_BYTES &&
                packet.e?.some((r) => r[3].length > 1)
            ) {
                for (const r of packet.e)
                    if (r[3].length > 1)
                        r[3] = r[3].slice(-Math.ceil(r[3].length / 2));
                text = JSON.stringify(packet);
            }
            announcements = [];
            dirty = false;
            sentAt = now;
            if (repeat || packet.e) repeatAt = now;
            return packet;
        },
    };
}

/**
 * Read a packet from someone else. Calls `onAnnounce(booth, array)` and
 * `onEvents(booth, n, seed, events)` for what is in it, after checking shapes.
 */
export function readPacket(data, { onAnnounce, onEvents }) {
    if (!data || typeof data !== "object" || data.pp !== 1) return;
    if (Array.isArray(data.a))
        for (const a of data.a.slice(0, 6))
            if (
                Array.isArray(a) &&
                Number.isInteger(a[0]) &&
                a[0] >= 0 &&
                a[0] < 6
            )
                onAnnounce(a[0], a);
    if (Array.isArray(data.e))
        for (const r of data.e.slice(0, 6)) {
            if (
                !Array.isArray(r) ||
                !Number.isInteger(r[0]) ||
                r[0] < 0 ||
                r[0] > 5
            )
                continue;
            const events = Array.isArray(r[3]) ? r[3].slice(-MAX_EVENTS) : [];
            onEvents(
                r[0],
                r[1] | 0,
                Number(r[2]) >>> 0,
                events.filter(
                    (e) =>
                        e &&
                        typeof e === "object" &&
                        typeof e.type === "string" &&
                        e.type.length <= 8
                )
            );
        }
}
