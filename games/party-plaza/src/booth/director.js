// One booth's flow, on every screen: idle → gather → intro → play → results
// → idle. Pure (no three.js, no clock of its own, no randomness of its
// own): the game calls `tick(now, seen)` each frame with the time and who
// stands on the stage, and feeds it the booth's packets with `hear`.
//
// Who decides: the HOST, the smallest id among the people a screen sees on
// the stage (itself included). Every screen runs the same rule, so screens
// that see the same stage agree; when two disagree for a moment (one hasn't
// had the other's pose yet), the smaller id wins as soon as its
// announcement arrives. Hosts announce every phase change and once a
// second while anything is on, and every screen also moves through the
// phases on its own deadlines, so a lost packet changes nothing and a host
// who leaves mid-round is replaced by the next smallest id with no gap.
//
// What a round needs on every screen is only its seed, its players and
// when T = 0 (see ../minigames/contract.js): an announcement carries those,
// with the time left in the phase instead of a clock reading.

import { INTRO_SECONDS } from "../minigames/contract.js";

export const GATHER_SECONDS = 8;
export const RESULTS_SECONDS = 7;
/** A host that hasn't been heard for this long is replaced. */
export const HOST_SILENCE = 3.5;
/** Hosts repeat their announcement this often while a round is on. */
export const ANNOUNCE_EVERY = 1;

export const PHASES = ["idle", "gather", "intro", "play", "results"];

/**
 * @param {object} o
 * @param {number} o.index the booth
 * @param {object} o.game the MiniGame (contract.js)
 * @param {string} o.self this screen's player id
 * @param {(n: number) => number} o.seedFor a seed for round n hosted here
 */
export function createDirector({ index, game, self, seedFor }) {
    const s = {
        phase: "idle",
        until: 0, // when the phase ends (screen time, seconds)
        n: 0, // round number: grows by one per round; newer rounds win
        seed: 0,
        players: [], // ids in slot order, fixed at the end of gather
        host: self,
        heardAt: -Infinity, // when the host last spoke (if not us)
        round: null, // the Round (made at intro)
        results: null, // standings, at results
        announceAt: -Infinity,
        outbox: [], // announcements to send (the game packs them)
        now: 0,
        seen: [],
        // When each id now on the stage stepped on (this screen's view).
        // Seats go to the earliest arrivals; who just played goes to the
        // back of the line, so a crowded booth takes turns.
        arrived: new Map(),
    };

    const isHost = () => s.host === self;

    function enter(phase, now, seconds) {
        s.phase = phase;
        s.until = now + seconds;
        if (phase === "intro") {
            s.round = game.start({
                seed: s.seed,
                players: s.players.slice(),
                self,
            });
            s.results = null;
        } else if (phase === "results") {
            s.results = s.round ? s.round.standings() : [];
        } else if (phase === "idle" || phase === "gather") {
            s.round = phase === "gather" ? null : s.round;
            if (phase === "idle") s.round = null;
        }
        if (isHost()) s.announceAt = -Infinity; // say so now
    }

    /** The phase's own end: what every screen does when time runs out. */
    function advance(now) {
        if (s.phase === "gather") {
            const on = queue().slice(0, game.maxPlayers);
            if (on.length < game.minPlayers) return enter("idle", now, 0);
            // Only the host fixes who plays; others wait for its word
            // (briefly: they also fix it themselves if the host is silent).
            if (isHost() || now - s.heardAt > 1) {
                s.players = sortedPlayers(on);
                if (isHost()) s.seed = seedFor(s.n) >>> 0;
                return enter("intro", now, INTRO_SECONDS);
            }
            s.until = now + 0.25;
            return;
        }
        if (s.phase === "intro") return enter("play", now, game.seconds);
        if (s.phase === "play") return enter("results", now, RESULTS_SECONDS);
        if (s.phase === "results") {
            for (const id of s.players)
                if (s.arrived.has(id)) s.arrived.set(id, now);
            return enter("idle", now, 0);
        }
    }

    /** Who is on the stage, in seating order: first come, then id. */
    function queue() {
        return s.seen
            .slice()
            .sort(
                (a, b) =>
                    s.arrived.get(a) - s.arrived.get(b) || (a < b ? -1 : 1)
            );
    }

    function electHost(now) {
        const candidates = s.seen.length ? s.seen : [];
        const smallest = candidates.length ? candidates[0] : null;
        const silent = now - s.heardAt > HOST_SILENCE;
        if (s.host !== self && !silent) {
            // Keep a host we hear, unless we are smaller and on the stage.
            if (smallest === self && self < s.host) s.host = self;
            return;
        }
        // Nobody heard: the smallest on the stage hosts; during a round,
        // the smallest player still here.
        const pool =
            s.phase === "intro" || s.phase === "play"
                ? s.players.filter((id) => id === self || s.seen.includes(id))
                : candidates;
        const pick = pool.length ? pool.slice().sort()[0] : self;
        if (pick !== s.host) {
            s.host = pick;
            if (pick !== self) s.heardAt = now; // give it time to speak
        }
    }

    return {
        get phase() {
            return s.phase;
        },
        get round() {
            return s.round;
        },
        get players() {
            return s.players;
        },
        get results() {
            return s.results;
        },
        get seed() {
            return s.seed;
        },
        get n() {
            return s.n;
        },
        get host() {
            return s.host;
        },
        isHost,
        /** Seconds left in the phase. */
        left: () => Math.max(0, s.until - s.now),
        /** Round time T: negative during intro, from 0 in play. */
        t() {
            if (s.phase === "intro") return -(s.until - s.now);
            if (s.phase === "play") return game.seconds - (s.until - s.now);
            if (s.phase === "results") return game.seconds;
            return 0;
        },
        playing: (id) =>
            (s.phase === "intro" || s.phase === "play") &&
            s.players.includes(id),

        /**
         * Once a frame. `seen`: ids standing on this booth's stage now
         * (this screen's own player included when it is there).
         */
        tick(now, seen) {
            s.now = now;
            s.seen = sortedPlayers(seen);
            for (const id of s.seen)
                if (!s.arrived.has(id)) s.arrived.set(id, now);
            if (s.arrived.size > s.seen.length)
                for (const id of s.arrived.keys())
                    if (!s.seen.includes(id)) s.arrived.delete(id);
            electHost(now);
            if (s.phase === "idle") {
                if (s.seen.length && isHost()) {
                    s.n += 1;
                    s.players = [];
                    enter("gather", now, GATHER_SECONDS);
                }
            } else if (s.phase === "play" && s.round?.over(this.t())) {
                if (isHost()) enter("results", now, RESULTS_SECONDS);
            } else if (now >= s.until) advance(now);
            if (
                isHost() &&
                s.phase !== "idle" &&
                now - s.announceAt >= ANNOUNCE_EVERY
            ) {
                s.announceAt = now;
                s.outbox.push(this.announcement());
            }
        },

        /** What a host tells everyone: a small array (see `hear`). */
        announcement() {
            return [
                index,
                PHASES.indexOf(s.phase),
                s.n,
                s.seed,
                Math.round(Math.max(0, s.until - s.now) * 100) / 100,
                s.phase === "gather" ? [] : s.players,
            ];
        },

        /** Announcements waiting to be sent; the game empties it. */
        take() {
            return s.outbox.splice(0);
        },

        /** An announcement from `from` about this booth. */
        hear(from, a, now) {
            if (!Array.isArray(a) || a[0] !== index) return;
            const phase = PHASES[a[1]];
            const n = a[2] | 0;
            const seed = a[3] >>> 0;
            const left = Math.max(0, Math.min(120, Number(a[4]) || 0));
            const players = Array.isArray(a[5])
                ? a[5]
                      .filter((id) => typeof id === "string")
                      .slice(0, game.maxPlayers)
                : [];
            if (!phase) return;
            // An older round, or a rival host bigger than ours on the same
            // round: ignore.
            if (n < s.n) return;
            if (
                n === s.n &&
                from > s.host &&
                s.host !== self &&
                now - s.heardAt < HOST_SILENCE
            )
                return;
            if (n === s.n && from > self && isHost() && s.phase !== "idle")
                return;
            s.host = from;
            s.heardAt = now;
            const sameRound = n === s.n && s.seed === seed && s.round;
            s.n = n;
            s.seed = seed;
            if (phase === "intro" || phase === "play" || phase === "results")
                s.players = players;
            if (
                phase !== s.phase ||
                (!sameRound && (phase === "intro" || phase === "play"))
            ) {
                // Catch up: make the round if we have none for this seed.
                if ((phase === "play" || phase === "results") && !sameRound) {
                    s.round = game.start({
                        seed,
                        players: s.players.slice(),
                        self,
                    });
                }
                if (phase === "intro") enter("intro", now, left);
                else {
                    s.phase = phase;
                    s.until = now + left;
                    if (phase === "results")
                        s.results = s.round ? s.round.standings() : [];
                    if (phase === "idle") s.round = null;
                }
            } else {
                // Same phase: follow the host's clock if we drifted.
                const until = now + left;
                if (Math.abs(until - s.until) > 0.15) s.until = until;
            }
        },

        /** Results again after late events. */
        refresh() {
            if (s.phase === "results" && s.round)
                s.results = s.round.standings();
        },
    };
}

function sortedPlayers(ids) {
    return [...new Set(ids)].sort();
}
