import { createEngine, ROOM_CAPACITY } from "./engine.js";
import { encodeCheckpoint, decodeCheckpoint } from "./network-codec.js";

const EMPTY = { self: "", host: "", members: [], online: false };
const NEUTRAL = { x: 0, z: 0, action: false };
const CHUNK = 1060; // base64 is JSON-safe, leaving room for the native packet envelope
const defaultFormats = [
    { id: "duel", sizes: [2] },
    { id: "festival", sizes: [3, 4, 5, 6, 7, 8] },
    { id: "solo", sizes: [1, 2, 3, 4, 5, 6, 7, 8] },
];
const sameInput = (a, b) => a.x === b.x && a.z === b.z && a.action === b.action;
const axis = (x) =>
    Number.isFinite(x)
        ? Math.round(Math.max(-1, Math.min(1, x)) * 100) / 100
        : 0;

export function createFairNetwork({
    link,
    name = "You",
    seed = (Math.random() * 0x100000000) >>> 0,
    partySpec,
} = {}) {
    let trip = null,
        roster = link?.roster ?? EMPTY;
    let self = roster.self || "self",
        owner = self,
        shared = createEngine(seed),
        personal = null;
    let checkpoint = null,
        partial = null,
        packetNumber = 0,
        lastPacket = -1;
    let hidden = new Set(),
        lastInput = { ...NEUTRAL },
        guestInputDue = 0,
        snapshotDue = 0,
        sinceOwner = 0;
    let selfHidden = false,
        synced = false,
        transferred = false;
    let soloSerial = 0;
    const lastInputs = new Map(),
        off = [];
    shared.join(self, name);
    let sharedSnapshot = shared.snapshot(),
        visible = sharedSnapshot;

    const connected = () =>
        Boolean(
            roster.self && roster.members.length && roster.online !== false
        );
    const here = (id) =>
        roster.members.some((m) => m.id === id && m.state === "here");
    const eligible = () =>
        roster.members
            .filter(
                (m) =>
                    m.state === "here" &&
                    m.seat !== "spectator" &&
                    !hidden.has(m.id)
            )
            .slice(0, ROOM_CAPACITY);
    const send = (value, to) => link?.channel.event(value, to);
    const isOwner = () => !connected() || self === owner;
    const soloSpec = partySpec?.solo ?? "solo";

    function reconcile() {
        const seats = eligible();
        const keep = new Set(seats.map((m) => m.id));
        for (const p of shared.snapshot().players)
            if (!keep.has(p.id)) shared.leave(p.id);
        // The native roster's elected host must also own lobby commands.
        for (const m of [...seats].sort(
            (a, b) => Number(b.id === owner) - Number(a.id === owner)
        ))
            shared.join(m.id, m.name);
        const s = shared.snapshot();
        if (keep.has(owner) && s.hostId !== owner) {
            s.hostId = owner;
            shared = createEngine(seed, s);
        }
        sharedSnapshot = shared.snapshot();
        snapshotDue = 0;
    }

    function elect(force = false) {
        const seats = eligible();
        const next = !connected()
            ? self
            : transferred && seats.some((m) => m.id === owner)
            ? owner
            : seats.find((m) => m.id === roster.host)?.id ??
              seats[0]?.id ??
              roster.host;
        if (next !== owner || force) {
            if (next !== owner && checkpoint)
                shared = createEngine(seed, checkpoint);
            if (next !== owner) {
                partial = null;
                lastPacket = -1;
                lastInputs.clear();
                sinceOwner = 0;
            }
            owner = next;
            if (connected() && next === self) synced = true;
            if (next !== self) synced = false;
        }
        if (connected() && self === owner) reconcile();
    }

    function onRoster(next) {
        const old = roster;
        for (const m of next.members) {
            if (
                m.state === "here" &&
                old.members.find((x) => x.id === m.id)?.state === "away"
            )
                hidden.delete(m.id);
        }
        for (const id of hidden)
            if (!next.members.some((m) => m.id === id)) hidden.delete(id);
        const newSelf = next.self || trip?.self || self;
        if (newSelf !== self) {
            if (sharedSnapshot.phase === "lobby" || !synced) {
                shared = createEngine(seed);
                shared.join(newSelf, name);
                sharedSnapshot = shared.snapshot();
            }
            self = newSelf;
        }
        roster = next;
        if (old.host !== next.host) transferred = false;
        if (old.online === false && next.online === true) {
            partial = null;
            lastPacket = -1;
            synced = false;
        }
        if (!next.self && old.self) {
            const s = shared.snapshot();
            s.hostId = self;
            shared = createEngine(seed, s);
            for (const p of s.players) if (p.id !== self) shared.leave(p.id);
            shared.join(self, name);
            sharedSnapshot = shared.snapshot();
            checkpoint = null;
        }
        elect(true);
        visible = personal?.snapshot() ?? sharedSnapshot;
    }

    function applyCheckpoint(src, data) {
        const [, n, i, count, fragment] = data;
        if (
            src !== owner ||
            src === self ||
            !Number.isSafeInteger(n) ||
            n <= lastPacket ||
            !Number.isInteger(i) ||
            !Number.isInteger(count) ||
            count < 1 ||
            count > 12 ||
            i < 0 ||
            i >= count ||
            typeof fragment !== "string" ||
            !fragment.length ||
            fragment.length > CHUNK
        )
            return;
        if (!partial || n > partial.n)
            partial = { n, count, parts: Array(count).fill(null) };
        if (n !== partial.n || count !== partial.count) return;
        partial.parts[i] = fragment;
        if (partial.parts.some((s) => s === null)) return;
        const next = decodeCheckpoint(partial.parts.join(""));
        partial = null;
        if (!next || next.hostId !== src) return;
        // Members can be a roster patch ahead of this browser. Wait for the next
        // checkpoint in that case, without creating unverified players.
        if (next.players.some((p) => !here(p.id))) return;
        checkpoint = next;
        lastPacket = n;
        sinceOwner = 0;
        synced = true;
        shared = createEngine(seed, next);
        sharedSnapshot = shared.snapshot();
        if (!personal) visible = sharedSnapshot;
    }

    function receive({ from, data }) {
        if (
            !connected() ||
            !here(from) ||
            from === self ||
            !Array.isArray(data)
        )
            return;
        if (data[0] === "wf:s") return applyCheckpoint(from, data);
        if (data[0] === "wf:a" && (data[1] === 0 || data[1] === 1)) {
            if (data[1]) hidden.add(from);
            else hidden.delete(from);
            if (from === owner && data[1]) transferred = true;
            elect();
            return;
        }
        if (
            data[0] !== "wf:i" ||
            self !== owner ||
            !eligible().some((m) => m.id === from)
        )
            return;
        const [, x, z, held] = data;
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(z) ||
            (held !== 0 && held !== 1)
        )
            return;
        shared.input(from, { x: axis(x), z: axis(z), action: held === 1 });
        lastInputs.set(from, 0);
    }

    function publish() {
        const text = encodeCheckpoint(sharedSnapshot),
            n = ++packetNumber;
        const count = Math.ceil(text.length / CHUNK);
        for (let i = 0; i < count; i++)
            send(["wf:s", n, i, count, text.slice(i * CHUNK, (i + 1) * CHUNK)]);
        // At most 22 native packets/second, with headroom for lifecycle events.
        snapshotDue = Math.max(
            sharedSnapshot.phase === "results" ? 0.3 : 1 / 15,
            count / 22
        );
    }

    function input(next) {
        const c = {
            x: axis(next?.x),
            z: axis(next?.z),
            action: next?.action === true,
        };
        if (personal) return personal.input(self, c);
        if (selfHidden) return false;
        shared.input(self, c);
        if (
            connected() &&
            self !== owner &&
            eligible().some((m) => m.id === self)
        ) {
            // Buttons get a directed, ordered edge; the stick refreshes with the latest value.
            if (c.action !== lastInput.action || guestInputDue <= 0) {
                send(["wf:i", c.x, c.z, +c.action], owner);
                guestInputDue = 0.08;
            } else if (!sameInput(c, lastInput))
                guestInputDue = Math.min(guestInputDue, 0.025);
        }
        lastInput = c;
        return true;
    }

    function command(request, { solo = false } = {}) {
        if (!request || selfHidden) return false;
        if (request.type === "lobby" && personal) {
            personal = null;
            visible = sharedSnapshot;
            return true;
        }
        if (solo && connected() && !personal) {
            personal = createEngine((seed + ++soloSerial * 65537) >>> 0);
            personal.join(self, name);
            shared.input(self, NEUTRAL);
            if (owner !== self) send(["wf:i", 0, 0, 0], owner);
            lastInput = { ...NEUTRAL };
        }
        if (!personal && !isOwner()) return false;
        const engine = personal ?? shared;
        const ok = engine.command(self, request);
        if (ok) {
            visible = engine.snapshot();
            if (!personal) {
                sharedSnapshot = visible;
                snapshotDue = 0;
            }
        }
        return ok;
    }

    function tick(seconds) {
        const dt = Number.isFinite(seconds)
            ? Math.min(0.25, Math.max(0, seconds))
            : 0;
        guestInputDue -= dt;
        if (!selfHidden && (!connected() || self === owner)) {
            if (connected()) {
                for (const [id, age] of lastInputs) {
                    if (age + dt > 0.55) {
                        shared.input(id, NEUTRAL);
                        lastInputs.delete(id);
                    } else lastInputs.set(id, age + dt);
                }
            }
            shared.tick(dt);
            sharedSnapshot = shared.snapshot();
            if (connected() && roster.members.length > 1) {
                snapshotDue -= dt;
                if (snapshotDue <= 0) publish();
            }
        } else if (!selfHidden && connected() && self !== owner) {
            sinceOwner += dt;
            if (sinceOwner > 3.1 && synced) {
                hidden.add(owner);
                transferred = true;
                elect();
            } else if (
                synced &&
                sinceOwner < 0.2 &&
                sharedSnapshot.phase !== "results"
            ) {
                // Predict poses between checkpoints. Only the authoritative copy can
                // move phases, award points or confirm a catch on the board.
                shared.tick(dt);
                const predicted = shared.snapshot();
                const base = checkpoint;
                if (base && predicted.phase === base.phase) {
                    for (const p of predicted.players) {
                        const original = base.players.find(
                            (other) => other.id === p.id
                        );
                        if (original) p.score = original.score;
                    }
                    predicted.standings = sharedSnapshot.standings;
                    predicted.round = {
                        ...base.round,
                        elapsed: predicted.round.elapsed,
                    };
                    sharedSnapshot = predicted;
                }
            }
        }
        link?.channel.pump();
        if (personal) {
            personal.tick(dt);
            visible = personal.snapshot();
        } else visible = sharedSnapshot;
    }

    function party(next) {
        trip = next;
        onRoster(link?.roster?.self ? link.roster : next?.roster ?? EMPTY);
    }
    function away(v) {
        selfHidden = !!v;
        if (!connected()) return;
        if (v) {
            hidden.add(self);
            if (owner === self) transferred = true;
        } else {
            hidden.delete(self);
            partial = null;
            lastPacket = -1;
            sinceOwner = 0;
        }
        send(["wf:a", +!!v]);
        link.channel.flush();
        elect();
    }
    function report() {
        const size = Math.max(
            1,
            Math.min(
                8,
                trip?.size || link?.party?.size || roster.members.length || 1
            )
        );
        const options = (partySpec?.formats ?? defaultFormats)
            .filter((f) => f.sizes.includes(size))
            .map((f) => ({ id: f.id, solo: f.id === soloSpec }));
        const practice = !!personal || !connected();
        return {
            options,
            phase:
                visible.phase === "lobby"
                    ? "menu"
                    : visible.phase === "results"
                    ? "results"
                    : "match",
            match:
                visible.phase === "lobby"
                    ? null
                    : {
                          format: practice
                              ? soloSpec
                              : size === 2
                              ? "duel"
                              : "festival",
                          players: visible.players
                              .filter((p) => !p.spectating)
                              .map((p) => p.id),
                          authority: practice ? self : owner,
                          role: practice
                              ? "solo"
                              : self === owner
                              ? "authority"
                              : visible.players.some(
                                    (p) => p.id === self && !p.spectating
                                )
                              ? "guest"
                              : "spectator",
                          progress: visible.frame / 60,
                          standIns: [],
                      },
        };
    }

    if (link) {
        off.push(link.on("roster", onRoster), link.on("match", receive));
        link.report(report);
    }
    if (!link || roster.self) onRoster(roster);
    return {
        get selfId() {
            return self;
        },
        get versus() {
            return (
                connected() &&
                !personal &&
                visible.phase !== "lobby" &&
                visible.players.filter((p) => !p.spectating).length > 1
            );
        },
        get practicing() {
            return !!personal;
        },
        get matchId() {
            return visible.game
                ? "fair-" +
                      visible.seed.toString(36) +
                      "-" +
                      visible.roundNumber.toString(36)
                : null;
        },
        input,
        command,
        tick,
        snapshot: () => visible,
        party,
        away,
        report,
        save() {
            return { v: 1, self, practice: !!personal, state: visible };
        },
        restore(saved) {
            if (
                !saved ||
                saved.v !== 1 ||
                saved.self !== self ||
                !saved.state ||
                (connected() && !saved.practice)
            )
                return false;
            try {
                if (!decodeCheckpoint(encodeCheckpoint(saved.state)))
                    return false;
                if (saved.practice && connected())
                    personal = createEngine(seed, saved.state);
                else {
                    shared = createEngine(seed, saved.state);
                    sharedSnapshot = shared.snapshot();
                    personal = null;
                }
                visible = personal?.snapshot() ?? sharedSnapshot;
                return true;
            } catch {
                return false;
            }
        },
        dispose() {
            for (const fn of off) fn();
            off.length = 0;
        },
    };
}
