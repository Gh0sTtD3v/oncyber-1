// Self-contained checkpoints. The native channel has a 1,200-character packet budget.
// Position precision is one millimetre; the active authority keeps full precision.
const phases = ["lobby", "countdown", "playing", "results"];
const games = [null, "ribbon", "bells", "kites"];
const motions = [
    "",
    "idle",
    "walk",
    "run",
    "jump",
    "strike",
    "dash",
    "catch",
    "stumble",
    "celebrate",
];
const actorFields = [
    "x",
    "y",
    "z",
    "vx",
    "vy",
    "vz",
    "facing",
    "actionTime",
    "score",
    "index",
    "color",
];
const roundFields = {
    ribbon: ["hurdle", "speed", "stun", "buffer", "finish", "clears", "bumps"],
    bells: ["ready", "buffered", "combo", "lastBeat"],
    kites: ["dash", "rest", "dx", "dz"],
};
const membersKey = { ribbon: "runners", bells: "players", kites: "motion" };
const kiteFields = [
    "id",
    "x",
    "z",
    "birth",
    "landing",
    "wind",
    "color",
    "value",
    "caughtAt",
];
const bellFields = [
    "rng",
    "beat",
    "gold",
    "claimed",
    "waveStart",
    "opens",
    "waveEnd",
];
const kiteRoundFields = ["seed", "lastBerth", "nextId", "nextLaunch"];
const q = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
const row = (o, fields) => fields.map((k) => q(o[k]));
const shape = (r, fields, nullable = "") => {
    if (!Array.isArray(r) || r.length !== fields.length) throw Error("row");
    return Object.fromEntries(
        fields.map((k, i) => {
            if (
                !(Number.isFinite(r[i]) && Math.abs(r[i]) <= 2 ** 40) &&
                !(k === nullable && r[i] === null)
            )
                throw Error("number");
            return [k, r[i]];
        })
    );
};
const validId = (id) =>
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 160 &&
    !Object.hasOwn(Object.prototype, id);
const ints = (r, min, max, count) =>
    Array.isArray(r) &&
    r.length <= count &&
    r.every((v) => Number.isInteger(v) && v >= min && v <= max);
const need = (ok) => {
    if (!ok) throw Error("checkpoint");
};

export function encodeCheckpoint(s) {
    const controls = new Map(s.controls);
    const actors = [...s.players, ...s.departed.map(([, p]) => p)].slice(0, 14);
    const round = s.round;
    const people = actors.map((p) => {
        const c = controls.get(p.id);
        const dynamic = round[membersKey[s.game]]?.[p.id];
        return [
            p.id,
            p.name,
            +p.spectating,
            motions.indexOf(p.action),
            row(p, actorFields),
            c ? [q(c.x), q(c.z), +c.held, +c.pending] : null,
            dynamic ? row(dynamic, roundFields[s.game]) : null,
        ];
    });
    let detail = null;
    if (s.game === "bells")
        detail = [row(round, bellFields), round.lit, round.hits.map(q)];
    if (s.game === "kites")
        detail = [
            row(round, kiteRoundFields),
            round.berths,
            round.kites.map((k) => [row(k, kiteFields), k.caughtBy]),
        ];
    const data = [
        phases.indexOf(s.phase),
        games.indexOf(s.game),
        s.seed,
        s.frame,
        s.phaseFrame,
        s.roundNumber,
        q(s.remaining),
        q(round.elapsed),
        s.players.length,
        s.hostId,
        people,
        detail,
    ];
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return btoa(String.fromCharCode(...bytes));
}

export function decodeCheckpoint(text) {
    try {
        if (typeof text !== "string" || text.length > 12000) return null;
        const v = JSON.parse(
            new TextDecoder().decode(
                Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
            )
        );
        const [
            ph,
            gm,
            seed,
            frame,
            phaseFrame,
            roundNumber,
            remaining,
            elapsed,
            count,
            hostId,
            people,
            detail,
        ] = v;
        need(
            ints([ph], 0, 3, 1) &&
                ints([gm], 0, 3, 1) &&
                (ph === 0) === (gm === 0)
        );
        need(
            ints([seed, frame, phaseFrame, roundNumber], 0, 2 ** 32 - 1, 4) &&
                phaseFrame <= frame
        );
        need(
            Number.isFinite(remaining) &&
                remaining >= 0 &&
                remaining <= 120 &&
                Number.isFinite(elapsed) &&
                elapsed >= 0 &&
                elapsed <= 120
        );
        need(
            Array.isArray(people) &&
                people.length <= 14 &&
                ints([count], 1, 6, 1) &&
                count <= people.length &&
                validId(hostId)
        );
        const game = games[gm],
            phase = phases[ph],
            round = { elapsed };
        if (game) round[membersKey[game]] = Object.create(null);
        const departed = [],
            controls = [],
            players = [],
            ids = new Set();
        for (const [i, data] of people.entries()) {
            const [id, name, spectator, a, fields, c, dyn] = data;
            need(
                validId(id) &&
                    !ids.has(id) &&
                    typeof name === "string" &&
                    name.length <= 24 &&
                    ints([a], -1, motions.length - 1, 1)
            );
            ids.add(id);
            const p = {
                id,
                name,
                spectating: spectator === 1,
                action: motions[a] ?? "idle",
                ...shape(fields, actorFields),
            };
            if (i < count) {
                need(
                    Array.isArray(c) &&
                        c.length === 4 &&
                        c
                            .slice(0, 2)
                            .every(
                                (n) => Number.isFinite(n) && Math.abs(n) <= 1
                            )
                );
                controls.push([
                    id,
                    {
                        x: c[0],
                        z: c[1],
                        held: !!c[2],
                        pending: !!c[3],
                        seq: -1,
                    },
                ]);
                players.push(p);
            } else departed.push([id, p]);
            if (game && dyn)
                round[membersKey[game]][id] = shape(
                    dyn,
                    roundFields[game],
                    "finish"
                );
        }
        need(players.some((p) => p.id === hostId));
        if (game === "bells") {
            const [fields, lit, hits] = detail;
            Object.assign(round, shape(fields, bellFields));
            need(
                round.waveEnd >= 0 &&
                    round.waveEnd <= 130 &&
                    ints(lit, 0, 6, 7) &&
                    Array.isArray(hits) &&
                    hits.length === 7 &&
                    hits.every(Number.isFinite)
            );
            Object.assign(round, { lit, hits });
        }
        if (game === "kites") {
            const [fields, berths, kites] = detail;
            Object.assign(round, shape(fields, kiteRoundFields));
            need(
                round.nextLaunch >= 0 &&
                    ints(berths, 0, 8, 9) &&
                    Array.isArray(kites) &&
                    kites.length <= 16
            );
            round.berths = berths;
            round.kites = kites.map(([r, caughtBy]) => {
                need(caughtBy === null || validId(caughtBy));
                return { ...shape(r, kiteFields), caughtBy };
            });
        }
        return {
            phase,
            game,
            seed,
            frame,
            time: frame / 60,
            phaseFrame,
            roundNumber,
            remaining,
            round,
            players,
            departed,
            controls,
            hostId,
            carry: 0,
        };
    } catch {
        return null;
    }
}
