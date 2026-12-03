// What a mini game is, for the booth director (src/booth/) and for anyone
// writing one. Read this whole file before writing a game.
//
// WHY IT LOOKS LIKE THIS
// The plaza holds up to 200 people in one room. The room relays each
// player's pose (x, y, z, heading, anim) about ten times a second, and a
// small packet per player about four times a second (`net`). There is no
// server simulation and no fast channel between 200 people. So a mini game
// is built so that nobody needs anybody else's simulation:
//
//   * Everything the arena does (sweepers, falling tiles, gems, lights) is
//     a pure function of the round's SEED and the round time T. Every
//     screen computes the same hazards with no packets at all.
//   * Each player simulates only themself against those hazards: where
//     they stand, whether they were hit, what they picked up. The director
//     moves them (walk, run, jump, gravity) and asks the round what the
//     ground and hazards do to them.
//   * What a player did that others must know (out at 12.4 s, scored 3,
//     claimed gem 17 at 8.2 s, reacted in 231 ms) is an EVENT. The director
//     sends events in the player's `net` packets; every screen feeds them
//     to its copy of the round with `receive`. Events are few and small.
//   * Standings come from those events, the same on every screen once the
//     events have arrived. Conflicts (two claims on one gem) are settled by
//     a rule every screen applies the same way: earliest `t` wins, ties go
//     to the smaller player id.
//
// ARENA SPACE
// A game works in its arena's own space: metres, y up, the stage top at
// y = 0, the stage a disc of radius ARENA_RADIUS (5) round the origin, and
// local -z pointing at the booth's big screen (players start facing it).
// The director places the arena group in the world and converts.
// Headings follow three.js: forward = (sin h, cos h); h = PI faces -z.
//
// TIME
// T is seconds since the round's start (after the intro countdown). Hazards
// must be smooth functions of T where they move, so a screen that is 0.1 s
// late still draws the same picture 0.1 s later.
//
// RULES FOR A GAME FILE
//   * Default export: a MiniGame (below). No module state: two rounds of the
//     same game can exist (one finishing, one starting).
//   * Seeded randomness only: `createRandom(seed)` from ../rng.js. Never
//     Math.random(), Date.now() or performance.now().
//   * `build()` makes every mesh and material the game will ever show, once,
//     in prepare. Nothing is created during play: pool and toggle `visible`
//     or instance counts. Use `surface()` from the look kit and the PAINT
//     palette (../palette.js); `noInk: true` on glows, particles, glass.
//   * Budget per arena: about 8 draw calls and 15k triangles in total,
//     whatever is happening. Six arenas are on screen at once.
//   * The simulation part (start/step/receive/standings) imports nothing
//     from three.js, so `node --test` can play whole rounds headless.
//
// THE OBJECTS
//
// MiniGame = {
//   id: "spin-sweep",            // kebab-case, unique
//   title: "Spin Sweep",         // shown on the screen
//   how: "Jump the bar. Last one standing wins.", // one line, imperative
//   kind: "survival" | "score",  // survival: ranked by time out; score: by points
//   seconds: 30,                 // the round ends at this T at the latest
//   minPlayers: 1, maxPlayers: 8,
//   controls: { move: true, jump: true, action: "Pump" | null },
//                                // action: the verb on the action button, or null
//   stage: "pit",                // optional: the plaza leaves the stage's cream
//                                // top off and the game draws its own floor
//                                // (walls and rim rings stay)
//   build(kit) -> Arena,         // visuals, made once (kit below)
//   start(setup) -> Round,       // a new round's simulation
// }
//
// kit = {
//   THREE,                       // three/webgpu
//   tsl,                         // three/tsl (TSL node functions)
//   look: { surface, aaStep, aaBand, inkGroup }, // from @oncyber/kit-look/webgpu
//   PAINT, ACCENTS,              // ../palette.js
//   createRandom,                // ../rng.js
//   ARENA_RADIUS,
// }
//
// Arena = {
//   group: THREE.Group,          // arena space; the director adds and places it
//   update(view) -> void,        // every frame, see `view` below
//   dispose() -> void,
// }
//
// view = {
//   phase: "idle" | "gather" | "intro" | "play" | "results",
//   t,                           // round time T (negative during intro, counting up to 0)
//   now,                         // seconds since the page loaded, for idle animation
//   round,                       // the Round (null while idle or gathering)
//   players: [{ id, x, y, z, out, score, self }], // arena space, from poses
// }
//
// setup = {
//   seed,                        // uint32, the same on every screen
//   players: ["id", ...],        // the round's players in slot order (max maxPlayers)
//   self: "id",                  // this screen's player (may not be in players)
// }
//
// Round = {
//   spawn(slot) -> { x, z, h },  // where slot i starts, arena space, on the stage
//
//   // The local player's turn, called by the director every frame of play
//   // for the one player this screen controls. `me` is mutable:
//   //   { x, y, z, vx, vy, vz, h, grounded, out, outAt, score, stun }
//   // The director ignores move and jump input while `me.out` is true or
//   // `me.stun > 0` (the game owns the body then: knockback, a stun hold).
//   // The director has already applied input and gravity for this frame;
//   // `step` applies the game: what the ground is at (x, z) (it may be a
//   // hole), knockback, being out, pickups, scoring. It returns the events
//   // to tell everyone (often []): each { type: string, t, ...small numbers }.
//   step(t, dt, me, input) -> Event[],
//   //   input = { moveX, moveZ, jump, jumpPressed, action, actionPressed }
//
//   // The ground under (x, z) at T: height (0 for the stage top), or null
//   // for no ground (fell off, a hole). The director uses it for gravity.
//   groundAt(t, x, z) -> number | null,
//
//   // Another player's event (or our own echoed back; ignore duplicates).
//   receive(from, event) -> void,
//
//   // True once the round is decided early (everyone out, all gems taken).
//   over(t) -> boolean,
//
//   // Ranked results, best first: [{ id, place, score, out, outAt }].
//   // `place` is 1-based; ties share a place. Same on every screen once the
//   // same events arrived.
//   standings() -> Standing[],
// }
//
// EVENTS ON THE WIRE
// Keep events small: a `type` of at most 8 letters, `t` rounded to 0.01 s,
// and a few small integers. The director packs them into net packets of at
// most ~1 kB, four a second, for all of a player's rounds at once.

export const EVENT_TYPES = {
    out: "out", // { t }: this player is out (survival games)
    score: "score", // { t, v }: this player's score is now v
};

/** Seconds of countdown before T = 0, shown on the screen. */
export const INTRO_SECONDS = 3;

/** Standings for a survival game from who went out when. Pure helper. */
export function survivalStandings(players, outs) {
    // outs: Map id -> outAt (seconds), missing = still in.
    const rows = players.map((id) => ({
        id,
        out: outs.has(id),
        outAt: outs.has(id) ? outs.get(id) : Infinity,
        score: outs.has(id) ? Math.round(outs.get(id) * 100) / 100 : 0,
    }));
    rows.sort((a, b) => b.outAt - a.outAt || (a.id < b.id ? -1 : 1));
    return placeRows(rows, (r) => r.outAt);
}

/** Standings for a score game: highest first. Pure helper. */
export function scoreStandings(players, scores) {
    const rows = players.map((id) => ({
        id,
        out: false,
        outAt: Infinity,
        score: scores.get(id) ?? 0,
    }));
    rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
    return placeRows(rows, (r) => r.score);
}

function placeRows(rows, key) {
    let place = 0;
    let last;
    rows.forEach((row, i) => {
        const k = key(row);
        if (i === 0 || k !== last) place = i + 1;
        last = k;
        row.place = place;
    });
    return rows;
}

/** Round a time for the wire. */
export const wireTime = (t) => Math.round(t * 100) / 100;
