// One visitor's whole plaza, with no drawing: their body, the six booths'
// directors, their packet outbox, and their part in any round. The game
// runs one for the visitor; `?bots=N` runs N more on the same page, wired
// through an in-memory relay, so the multiplayer protocol is exercised
// exactly as 200 real visitors would exercise it.
//
// A client knows other people only by their poses (`seePeer`) and their
// packets (`hear`), as a real screen does.

import {
    BOOTHS,
    ARENA_RADIUS,
    STAGE_HEIGHT,
    arenaToWorld,
    worldToArena,
} from "../layout.js";
import { createBody, stepBody } from "../controller.js";
import { createDirector } from "../booth/director.js";
import { createOutbox, readPacket } from "../booth/net.js";
import { seedOf } from "../rng.js";
import { wireTime } from "../minigames/contract.js";

/** Pose `a`: the avatar's state (crowd states, 0..8). */
export const STATE = {
    idle: 0,
    walk: 1,
    run: 2,
    jump: 3,
    cheer: 4,
    knocked: 5,
    action: 6,
    wave: 7,
    sad: 8,
    crouch: 9,
};

/** Which booth's stage (x, z) is on, or -1. */
export function stageAt(x, z, margin = 0) {
    for (const b of BOOTHS) {
        const dx = x - b.arena.x;
        const dz = z - b.arena.z;
        if (dx * dx + dz * dz <= (ARENA_RADIUS + margin) ** 2) return b.index;
    }
    return -1;
}

/**
 * @param {object} o
 * @param {string} o.id
 * @param {object[]} o.games the six MiniGames, booth order
 * @param {(x:number,z:number)=>number} o.groundAt the plaza's ground
 * @param {{x,z,r}[]} o.colliders
 * @param {{x,z,r}} o.bounds
 * @param {{x,z,h}} o.spawn
 */
export function createClient({
    id,
    games,
    groundAt,
    colliders,
    bounds,
    spawn,
}) {
    const body = createBody(spawn.x, spawn.z, spawn.h);
    body.y = groundAt(spawn.x, spawn.z);
    const me = {
        out: false,
        outAt: 0,
        score: 0,
        booth: -1,
        n: 0,
        seed: 0,
        actionAt: -10,
        emote: null,
        emoteUntil: 0,
    };
    const peers = new Map(); // id -> { x, y, z, h, a, at }
    const outbox = createOutbox();
    const directors = games.map((game, index) =>
        createDirector({
            index,
            game,
            self: id,
            seedFor: (n) =>
                seedOf(`${id}:${index}:${n}:${Math.round(clock * 1000)}`),
        })
    );
    const lastPhase = directors.map(() => "idle");
    const events = []; // what happened to us this frame, for sounds and HUD
    let clock = 0;

    /** Ground for our own body: the round's where we play, else the plaza's. */
    function ground(x, z) {
        const b = me.booth;
        if (b >= 0) {
            const d = directors[b];
            const a = BOOTHS[b].arena;
            if (
                (x - a.x) ** 2 + (z - a.z) ** 2 <= ARENA_RADIUS ** 2 &&
                d.round &&
                (d.phase === "play" || d.phase === "intro")
            ) {
                const l = worldToArena(b, x, z);
                const g = d.round.groundAt(Math.max(0, d.t()), l.x, l.z);
                return g == null ? null : STAGE_HEIGHT + g;
            }
        }
        return groundAt(x, z);
    }

    /** Stages we may not walk onto: those running a round we are not in. */
    function blocked() {
        const list = [];
        directors.forEach((d, i) => {
            const live = d.phase === "intro" || d.phase === "play";
            if (live && (me.booth !== i || me.out)) {
                const a = BOOTHS[i].arena;
                list.push({ x: a.x, z: a.z, r: ARENA_RADIUS + 0.1 });
            }
        });
        return list;
    }

    function toLocal(b) {
        const l = worldToArena(b, body.x, body.z);
        const f = BOOTHS[b].arena && BOOTHS[b].facing;
        const c = Math.cos(f);
        const s = Math.sin(f);
        return {
            x: l.x,
            y: body.y - STAGE_HEIGHT,
            z: l.z,
            vx: body.vx * c - body.vz * s,
            vy: body.vy,
            vz: body.vx * s + body.vz * c,
            h: body.h - f,
            grounded: body.grounded,
            out: me.out,
            outAt: me.outAt,
            score: me.score,
            stun: body.stun,
        };
    }

    function fromLocal(b, m) {
        const f = BOOTHS[b].facing;
        const c = Math.cos(f);
        const s = Math.sin(f);
        const w = arenaToWorld(b, m.x, m.z);
        body.x = w.x;
        body.z = w.z;
        body.y = m.y + STAGE_HEIGHT;
        body.vx = m.vx * c + m.vz * s;
        body.vz = -m.vx * s + m.vz * c;
        body.vy = m.vy;
        body.h = m.h + f;
        body.grounded = m.grounded;
        body.stun = m.stun;
        me.out = m.out;
        me.outAt = m.outAt;
        me.score = m.score;
    }

    /** Somewhere on the grass just off stage `b`, facing it. */
    function besideStage(b) {
        const a = BOOTHS[b].arena;
        const w = arenaToWorld(b, 0, ARENA_RADIUS + 1.6);
        const dx = w.x - a.x;
        const dz = w.z - a.z;
        body.x = w.x;
        body.z = w.z;
        body.y = groundAt(w.x, w.z);
        body.vx = body.vy = body.vz = 0;
        body.h = Math.atan2(-dx, -dz);
    }

    function onPhase(b, from, to) {
        const d = directors[b];
        const playing = d.players.includes(id);
        if (to === "intro" && playing) {
            me.booth = b;
            me.n = d.n;
            me.seed = d.seed;
            me.out = false;
            me.outAt = 0;
            me.score = 0;
            const slot = d.players.indexOf(id);
            const s = d.round.spawn(slot);
            const w = arenaToWorld(b, s.x, s.z);
            body.x = w.x;
            body.z = w.z;
            body.y = STAGE_HEIGHT;
            body.vx = body.vy = body.vz = 0;
            body.h = s.h + BOOTHS[b].facing;
            events.push({ kind: "intro", booth: b });
        } else if (to === "intro" && stageAt(body.x, body.z) === b) {
            // On the stage but not in the round (it was full): step off.
            besideStage(b);
            events.push({ kind: "full", booth: b });
        }
        if (to === "results" && me.booth === b) {
            const rows = d.results || [];
            const mine = rows.find((r) => r.id === id);
            me.emote =
                mine?.place === 1
                    ? "cheer"
                    : mine && mine.place === rows.length && rows.length > 1
                    ? "sad"
                    : "wave";
            me.emoteUntil = clock + 4;
            events.push({
                kind: "results",
                booth: b,
                place: mine?.place ?? 0,
                of: rows.length,
            });
        }
        if (to === "play" && me.booth === b)
            events.push({ kind: "go", booth: b });
        if ((to === "idle" || to === "gather") && me.booth === b) {
            me.booth = -1;
        }
    }

    return {
        id,
        body,
        me,
        peers,
        directors,
        events,
        get clock() {
            return clock;
        },
        /** Which booth's round we are in (intro or play), else -1. */
        playingBooth() {
            const b = me.booth;
            if (b < 0) return -1;
            const p = directors[b].phase;
            return p === "intro" || p === "play" ? b : -1;
        },
        seePeer(peerId, pose) {
            if (peerId === id) return;
            let p = peers.get(peerId);
            if (!p) peers.set(peerId, (p = {}));
            p.x = pose.x;
            p.y = pose.y;
            p.z = pose.z;
            p.h = pose.h;
            p.a = pose.a;
            p.at = clock;
        },
        forget(peerId) {
            peers.delete(peerId);
        },
        hear(from, data) {
            if (from === id) return;
            readPacket(data, {
                onAnnounce: (b, a) => directors[b].hear(from, a, clock),
                onEvents: (b, n, seed, list) => {
                    const d = directors[b];
                    if (
                        d.round &&
                        d.n === n &&
                        d.seed === seed &&
                        d.players.includes(from)
                    ) {
                        for (const e of list) d.round.receive(from, e);
                        d.refresh();
                    }
                },
            });
        },

        /**
         * One frame. `input` = { moveX, moveZ (world wish), run, jump,
         * jumpPressed, action, actionPressed }. Returns the pose to send.
         */
        update(dt, input) {
            clock += dt;
            events.length = 0;
            // Peers that stopped moving long ago have left.
            for (const [pid, p] of peers)
                if (clock - p.at > 10) peers.delete(pid);

            // Who stands on each stage, as this screen sees it.
            const onStage = directors.map(() => []);
            const mine = stageAt(body.x, body.z);
            if (mine >= 0 && body.y > -1) onStage[mine].push(id);
            for (const [pid, p] of peers) {
                const s = stageAt(p.x, p.z);
                if (s >= 0 && p.y > STAGE_HEIGHT - 0.3) onStage[s].push(pid);
            }
            directors.forEach((d, i) => {
                d.tick(clock, onStage[i]);
                outbox.announce(d.take());
                if (d.phase !== lastPhase[i]) {
                    const from = lastPhase[i];
                    lastPhase[i] = d.phase;
                    onPhase(i, from, d.phase);
                }
            });
            // A new round (a host took over with another seed): follow it.
            if (me.booth >= 0) {
                const d = directors[me.booth];
                if (d.n !== me.n || d.seed !== me.seed) {
                    if (!d.players.includes(id)) me.booth = -1;
                    else {
                        me.n = d.n;
                        me.seed = d.seed;
                    }
                }
            }

            const b = this.playingBooth();
            const d = b >= 0 ? directors[b] : null;
            const game = d ? games[b] : null;
            const t = d ? d.t() : 0;
            const frozen =
                d &&
                (d.phase === "intro" ||
                    !game.controls.move ||
                    me.out ||
                    body.stun > 0);
            const wish = frozen ? { moveX: 0, moveZ: 0 } : input;
            const what = stepBody(
                body,
                {
                    ...input,
                    moveX: wish.moveX,
                    moveZ: wish.moveZ,
                    jumpPressed:
                        input.jumpPressed &&
                        !(
                            d &&
                            (d.phase === "intro" || me.out || body.stun > 0)
                        ),
                },
                dt,
                {
                    ground,
                    colliders: colliders.concat(blocked()),
                    bounds,
                    canJump: !d || (game.controls.jump && d.phase === "play"),
                }
            );
            if (what) events.push({ kind: what });
            if (input.actionPressed) me.actionAt = clock;

            if (d && d.phase === "play" && !me.out) {
                const local = toLocal(b);
                const f = BOOTHS[b].facing;
                const c = Math.cos(f);
                const s = Math.sin(f);
                const linput = {
                    moveX: wish.moveX * c - wish.moveZ * s,
                    moveZ: wish.moveX * s + wish.moveZ * c,
                    jump: input.jump,
                    jumpPressed: input.jumpPressed,
                    action: input.action,
                    actionPressed: input.actionPressed,
                };
                const wasOut = local.out;
                const said = d.round.step(t, dt, local, linput) || [];
                fromLocal(b, local);
                for (const e of said) {
                    const ev = { ...e, t: wireTime(e.t ?? t) };
                    outbox.event(b, d.n, d.seed, ev);
                    d.round.receive(id, ev);
                    events.push({ kind: "event", booth: b, event: ev });
                }
                if (!wasOut && me.out) {
                    events.push({ kind: "out", booth: b });
                    me.emote = "knocked";
                    me.emoteUntil = clock + 1.2;
                }
            }
            // Fallen below the world: back on the grass beside the stage.
            if (body.y < -4) {
                besideStage(
                    me.booth >= 0
                        ? me.booth
                        : Math.max(0, stageAt(body.x, body.z, 3))
                );
                events.push({ kind: "respawn" });
            }
            outbox.keep((bb, n, seed) => {
                const dd = directors[bb];
                return dd.n === n && dd.seed === seed && dd.phase !== "idle";
            });
            return this.pose();
        },

        /** Crouch (the end of a trip from the lobby) until called with false. */
        crouch(on) {
            me.crouching = Boolean(on);
        },

        /** The avatar state for drawing and for the pose's `a`. */
        state() {
            if (me.crouching) return STATE.crouch;
            if (me.emote && clock < me.emoteUntil) return STATE[me.emote];
            if (body.stun > 0) return STATE.knocked;
            if (!body.grounded) return STATE.jump;
            if (clock - me.actionAt < 0.25) return STATE.action;
            if (body.speed > 5) return STATE.run;
            if (body.speed > 0.4) return STATE.walk;
            return STATE.idle;
        },

        pose() {
            const r = (v) => Math.round(v * 100) / 100;
            return {
                x: r(body.x),
                y: r(body.y),
                z: r(body.z),
                h: r(body.h),
                a: this.state(),
            };
        },

        packet() {
            return outbox.packet(clock);
        },
    };
}
