// Observe the same page samples as the renderer. No ping, position log, extra
// socket or per-frame timer. Only this bounded summary crosses into analytics.
export type MultiplayerWindow = {
    kind: "multiplayer";
    roomType: "party" | "social";
    occupancy: "2-4" | "5-8" | "9-12" | "13+";
    intervals: number;
    lateIntervals: number;
    variationP95Ms: number | null;
    drops: number;
    recoveries: number;
    recoveryMaxMs: number | null;
};

type Peer = { id: string; fresh: boolean; moveMs?: number };
type Stamp = { arrival: number; server: number; seen: number };
const WINDOW = 30_000;
const MAX_WINDOWS = 20;
const MAX_TRACKED = 32;
const BUCKET = 5;

// The server stamps only changed poses with a wrapping uint16. Compare
// INTERVALS, never absolute clocks. Silence, roster changes and long gaps
// are not evidence of loss. This includes scheduling delays in the browser.
export function observeMultiplayer(
    roomType: MultiplayerWindow["roomType"],
    send: (event: MultiplayerWindow) => void,
    now: () => number = () => performance.now()
) {
    const previous = new Map<string, Stamp>();
    const histogram = new Uint32Array(401);
    let started: number | null = null;
    let lostAt: number | null = null;
    let lastPlayers = 0;
    let peak = 0;
    let generation = 0;
    let intervals = 0;
    let late = 0;
    let drops = 0;
    let recoveries = 0;
    let longest: number | null = null;
    let windows = 0;

    function clearWindow() {
        started = longest = null;
        peak = intervals = late = drops = recoveries = 0;
        histogram.fill(0);
    }
    function reset() {
        previous.clear();
        lastPlayers = 0;
        lostAt = null;
        clearWindow();
    }
    function percentile() {
        let rank = Math.ceil(intervals * 0.95);
        if (!rank) return null;
        for (let i = 0; i < histogram.length; i++)
            if ((rank -= histogram[i]) <= 0) return i * BUCKET;
        return null;
    }
    function flush() {
        const event: MultiplayerWindow = {
            kind: "multiplayer",
            roomType,
            occupancy:
                peak <= 4
                    ? "2-4"
                    : peak <= 8
                    ? "5-8"
                    : peak <= 12
                    ? "9-12"
                    : "13+",
            intervals,
            lateIntervals: late,
            variationP95Ms: percentile(),
            drops,
            recoveries,
            recoveryMaxMs: longest,
        };
        windows++;
        clearWindow();
        if (windows >= MAX_WINDOWS) reset();
        send(event);
    }

    return {
        reset,
        // Only the room's retry state counts as a drop. Closing a page or
        // replacing another tab's seat does not enter that state.
        connection(status: "connecting" | "connected" | "error") {
            if (windows >= MAX_WINDOWS) return;
            if (
                status === "connecting" &&
                lostAt === null &&
                lastPlayers >= 2
            ) {
                lostAt = now();
                started ??= lostAt;
                drops++;
                peak = Math.max(peak, lastPlayers);
                previous.clear();
            } else if (status === "connected" && lostAt !== null) {
                const t = now();
                started ??= t;
                recoveries++;
                peak = Math.max(peak, lastPlayers);
                longest = Math.max(
                    longest ?? 0,
                    Math.round(Math.min(600000, t - lostAt))
                );
                lostAt = null;
            } else if (status === "error") reset();
        },
        sample(peers: readonly Peer[], players: number) {
            if (windows >= MAX_WINDOWS) return;
            const t = now();
            if (started !== null && t - started >= WINDOW) flush();
            if (windows >= MAX_WINDOWS || lostAt !== null) return;
            lastPlayers = players;
            if (players < 2) {
                previous.clear();
                return;
            }
            started ??= t;
            peak = Math.max(peak, players);
            generation++;
            for (let i = 0; i < Math.min(peers.length, MAX_TRACKED); i++) {
                const { id, fresh, moveMs } = peers[i];
                const prior = previous.get(id);
                if (prior) prior.seen = generation;
                if (!fresh) continue;
                if (!Number.isInteger(moveMs) || moveMs < 0 || moveMs > 65535) {
                    previous.delete(id);
                    continue;
                }
                if (!prior) {
                    previous.set(id, {
                        arrival: t,
                        server: moveMs,
                        seen: generation,
                    });
                    continue;
                }
                const local = t - prior.arrival;
                const server = (moveMs - prior.server) & 0xffff;
                prior.arrival = t;
                prior.server = moveMs;
                if (server === 0 || server > 500 || local < 0 || local > 2000)
                    continue;
                const delta = local - server;
                histogram[Math.round(Math.abs(delta) / BUCKET)]++;
                intervals++;
                if (delta > 150) late++;
            }
            for (const [id, stamp] of previous)
                if (stamp.seen !== generation) previous.delete(id);
        },
    };
}
