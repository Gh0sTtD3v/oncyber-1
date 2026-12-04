// Gem Shower: gems drop from the sky at seeded spots and times (their
// shadow grows before they land); big gold ones are worth 3. Now and then
// a spiky ball drops instead and rolls across the stage: touch it and you
// are stunned for a moment and drop a gem. Touch a landed gem to claim it.
// Most gems wins.
//
// The shower is a pure function of the seed, T and the player count. A
// screen claims for its own player at once ("claim" { t, g }) and hides the
// gem; every screen settles two claims on one gem the same way (earliest
// t, then the smaller id) and recomputes scores from the claims it has.
import { createRandom } from "../rng.js";
import { scoreStandings, wireTime } from "./contract.js";
import { ARENA_RADIUS } from "../layout.js";
import { mergeParts, paintMaterial, stripes, tri } from "./a-geo.js";
import { createSparks } from "./a-fx.js";

const SECONDS = 30;

export const SHOWER = {
    fall: 1.3, // seconds from appearing high up to landing
    fallH: 9, // metres it falls
    life: 5, // seconds a landed gem waits
    blink: 1.2, // the last seconds of its life it blinks
    reach: 0.75, // centre distance for a claim
    claimY: 1.0, // feet below this can claim
    spikyR: 0.4, // the ball's radius
    hitR: 0.72, // centre distance for a stun
    roll: 2.2, // seconds a ball rolls
    rollSpeed: 2.6,
    stun: 1.2,
    big: 3, // a big gem's value
    spawnR: 2.4,
};

/** The shower for a seed and a player count. Pure data. */
export function showerPlan(seed, count) {
    const rng = createRandom((seed ^ 0x6e3a5b77) >>> 0);
    const n = Math.max(18, Math.min(44, 14 + 4 * Math.max(1, count)));
    const first = 1.2;
    const last = 26.5;
    const span = last - first;
    const times = [];
    for (let i = 0; i < n; i++)
        times.push(first + (span * (i + 0.5 + rng.range(-0.4, 0.4))) / n);
    // A few showers: some gems come in a burst at the same moment.
    for (const at of [
        8 + rng.range(-1, 1),
        16 + rng.range(-1, 1),
        23 + rng.range(-1, 1),
    ]) {
        for (let k = 0; k < 3; k++) {
            const i = rng.int(0, n - 1);
            times[i] = at + k * 0.18;
        }
    }
    times.sort((a, b) => a - b);
    const gems = [];
    times.forEach((landAt, index) => {
        let kind = "gem";
        const roll = rng.next();
        if (landAt > 4 && roll < 0.13) kind = "spiky";
        else if (roll > 0.83) kind = "big";
        // A spot clear of gems that are about at the same time.
        let x = 0;
        let z = 0;
        for (let tries = 0; tries < 24; tries++) {
            const a = rng.range(0, Math.PI * 2);
            const r = 4.0 * Math.sqrt(rng.range(0.02, 1));
            x = Math.cos(a) * r;
            z = Math.sin(a) * r;
            const clash = gems.some(
                (g) =>
                    Math.abs(g.landAt - landAt) < SHOWER.life &&
                    Math.hypot(g.x - x, g.z - z) < 1.3
            );
            if (!clash) break;
        }
        const g = {
            index,
            kind,
            spiky: kind === "spiky",
            value: kind === "big" ? SHOWER.big : kind === "gem" ? 1 : 0,
            landAt,
            x,
            z,
            life: SHOWER.life,
            hue: rng.int(0, 3),
        };
        if (g.spiky) {
            // Roll toward a point near the middle; stop at the edge.
            const a = rng.range(0, Math.PI * 2);
            const tx = Math.cos(a) * rng.range(0, 1.5);
            const tz = Math.sin(a) * rng.range(0, 1.5);
            let dx = tx - x;
            let dz = tz - z;
            const d = Math.hypot(dx, dz) || 1;
            dx /= d;
            dz /= d;
            if (d < 0.5) {
                dx = Math.cos(a);
                dz = Math.sin(a);
            }
            g.dx = dx;
            g.dz = dz;
            // Time to reach r = 4.7 along the line, if sooner than roll.
            const b = x * dx + z * dz;
            const c = x * x + z * z - 4.7 * 4.7;
            const s = -b + Math.sqrt(Math.max(0, b * b - c));
            g.life = Math.min(SHOWER.roll, s / SHOWER.rollSpeed);
        }
        gems.push(g);
    });
    return { gems, endAt: Math.max(...gems.map((g) => g.landAt + g.life)) };
}

/** A gem's height above its spot at T (falling), or 0 once landed; null if not out. */
function fallY(g, t) {
    if (t < g.landAt - SHOWER.fall) return null;
    if (t >= g.landAt) return 0;
    const u = (g.landAt - t) / SHOWER.fall;
    return SHOWER.fallH * u * u;
}

/** A ball's centre (x, z) at T while it is out on the stage, else null. */
function ballOf(g, t) {
    if (!g.spiky || t < g.landAt || t > g.landAt + g.life) return null;
    const s = (t - g.landAt) * SHOWER.rollSpeed;
    return { x: g.x + g.dx * s, z: g.z + g.dz * s, s };
}

/** Settle claims and stuns into scores. claims: Map g -> [{id, t}]. */
export function settleScores(gems, claims, stuns, players) {
    const list = [];
    for (const [g, cs] of claims) {
        let win = null;
        for (const c of cs)
            if (!win || c.t < win.t || (c.t === win.t && c.id < win.id))
                win = c;
        if (win) list.push({ id: win.id, t: win.t, v: gems[g].value, k: 0 });
    }
    for (const [id, ts] of stuns)
        for (const t of ts) list.push({ id, t, v: -1, k: 1 });
    list.sort(
        (a, b) =>
            a.t - b.t || a.k - b.k || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
    const scores = new Map(players.map((id) => [id, 0]));
    const owner = new Map();
    for (const [g, cs] of claims) {
        let win = null;
        for (const c of cs)
            if (!win || c.t < win.t || (c.t === win.t && c.id < win.id))
                win = c;
        owner.set(g, win.id);
    }
    for (const e of list) {
        if (!scores.has(e.id)) continue;
        scores.set(e.id, Math.max(0, scores.get(e.id) + e.v));
    }
    return { scores, owner };
}

function start(setup) {
    const players = setup.players.slice(0, game.maxPlayers);
    const n = Math.max(1, players.length);
    const plan = showerPlan(setup.seed >>> 0, players.length);
    const { gems } = plan;
    const claims = new Map(); // g -> [{ id, t }]
    const stuns = new Map(); // id -> [t]
    const pending = new Map(); // g -> t: our own claims not echoed yet
    let pendingStuns = []; // our own stuns not echoed yet
    let selfId = setup.self ?? null;
    let immuneUntil = -1;
    let settled = null; // cache
    const feed = []; // received events in order, for the arena's bursts
    const settle = () =>
        (settled ??= settleScores(gems, claims, stuns, players));

    function addClaim(id, g, t) {
        let cs = claims.get(g);
        if (!cs) claims.set(g, (cs = []));
        if (cs.some((c) => c.id === id)) return false;
        cs.push({ id, t });
        settled = null;
        return true;
    }
    function addStun(id, t) {
        let ts = stuns.get(id);
        if (!ts) stuns.set(id, (ts = []));
        if (ts.includes(t)) return false;
        ts.push(t);
        settled = null;
        return true;
    }
    function myScore() {
        let s = selfId ? settle().scores.get(selfId) ?? 0 : 0;
        for (const g of pending.keys()) s += gems[g].value;
        s = Math.max(0, s - pendingStuns.length);
        return s;
    }

    return {
        players,
        plan,
        gems,
        feed,
        /** True if any claim on gem g is known here (ours included). */
        taken: (g) => claims.has(g) || pending.has(g),
        /** Who holds gem g as far as this screen knows (null: nobody / us, pending). */
        owner: (g) => settle().owner.get(g) ?? null,
        fallY,
        /** A spiky ball's centre at T, or null. */
        ballAt: (g, t) => ballOf(gems[g], t),
        scores: () => settle().scores,
        spawn(slot) {
            const a = Math.PI / 2 + (slot * Math.PI * 2) / n;
            return {
                x: Math.cos(a) * SHOWER.spawnR,
                z: Math.sin(a) * SHOWER.spawnR,
                h: Math.PI,
            };
        },
        step(t, dt, me) {
            const events = [];
            if (selfId == null && me.id != null && players.includes(me.id))
                selfId = me.id;
            // Off the edge: back in from above the middle.
            if (me.y < -2.5) {
                me.x = 0;
                me.z = 0;
                me.y = 3;
                me.vx = me.vy = me.vz = 0;
            }
            if (me.stun > 0) {
                me.stun = Math.max(0, me.stun - dt);
                me.vx = 0;
                me.vz = 0;
            }
            if (t < 0 || t > SECONDS) {
                me.score = myScore();
                return events;
            }
            const tw = wireTime(t);
            // Spiky balls.
            if (t >= immuneUntil && !(me.stun > 0) && me.y < 0.8) {
                for (const g of gems) {
                    if (!g.spiky) continue;
                    const b = ballOf(g, t);
                    if (!b) continue;
                    if (Math.hypot(b.x - me.x, b.z - me.z) < SHOWER.hitR) {
                        me.stun = SHOWER.stun;
                        me.vx = me.vz = 0;
                        me.vy = 4.5;
                        me.grounded = false;
                        immuneUntil = t + SHOWER.stun + 0.6;
                        pendingStuns.push(tw);
                        if (selfId) {
                            addStun(selfId, tw);
                            pendingStuns = pendingStuns.filter((x) => x !== tw);
                        }
                        events.push({ type: "stun", t: tw });
                        break;
                    }
                }
            }
            // Claims.
            if (!(me.stun > 0) && me.y < SHOWER.claimY) {
                for (const g of gems) {
                    if (g.spiky || t < g.landAt || t > g.landAt + g.life)
                        continue;
                    if (claims.has(g.index) || pending.has(g.index)) continue;
                    if (Math.hypot(g.x - me.x, g.z - me.z) > SHOWER.reach)
                        continue;
                    if (selfId) addClaim(selfId, g.index, tw);
                    else pending.set(g.index, tw);
                    events.push({ type: "claim", t: tw, g: g.index });
                }
            }
            me.score = myScore();
            return events;
        },
        groundAt(t, x, z) {
            return x * x + z * z <= ARENA_RADIUS * ARENA_RADIUS ? 0 : null;
        },
        receive(from, event) {
            if (!event || !players.includes(from)) return;
            const t = Number(event.t);
            if (!Number.isFinite(t)) return;
            if (event.type === "claim") {
                const g = event.g | 0;
                const gem = gems[g];
                if (!gem || gem.spiky || g !== event.g) return;
                if (t < gem.landAt - 0.05 || t > gem.landAt + gem.life + 0.05)
                    return;
                if (pending.get(g) === t) {
                    pending.delete(g);
                    selfId ??= from;
                }
                if (addClaim(from, g, t))
                    feed.push({ from, type: "claim", t, g });
            } else if (event.type === "stun") {
                const i = pendingStuns.indexOf(t);
                if (i >= 0) {
                    pendingStuns.splice(i, 1);
                    selfId ??= from;
                }
                if (addStun(from, t)) feed.push({ from, type: "stun", t });
            }
        },
        over(t) {
            if (t >= SECONDS) return true;
            if (t < plan.endAt - SHOWER.life) return false;
            return gems.every((g) =>
                g.spiky
                    ? t > g.landAt + g.life
                    : claims.has(g.index) ||
                      pending.has(g.index) ||
                      t > g.landAt + g.life
            );
        },
        standings() {
            return scoreStandings(players, settle().scores);
        },
    };
}

// ----------------------------------------------------------------- arena

function build(kit) {
    const { THREE, PAINT } = kit;
    const group = new THREE.Group();
    group.name = "gem-shower";
    const HUES = [PAINT.teal, PAINT.sky, PAINT.pink, PAINT.leaf].map(
        (c) => new THREE.Color(c)
    );
    const GOLD = new THREE.Color(PAINT.sun);

    // 1. Floor: a sunburst with a ring of dots.
    const floorGeo = new THREE.CircleGeometry(ARENA_RADIUS - 0.02, 96);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = paintMaterial(
        kit,
        { color: PAINT.stage, grain: 0.3 },
        (t, look, base) => {
            const p = t.positionGeometry;
            const r = t.length(t.vec2(p.x, p.z));
            const a = t.atan(p.z, p.x).div(Math.PI * 2);
            const rays = stripes(t, look, a.mul(20), 0.5).mul(
                look.aaStep(1.2, r)
            );
            const ring = look.aaBand(4.35, 4.95, r);
            const dots = t
                .float(1)
                .sub(
                    look.aaStep(
                        0.14,
                        t.length(
                            t.vec2(tri(t, a.mul(36)).mul(0.81), r.sub(4.65))
                        )
                    )
                );
            const mid = t.float(1).sub(look.aaStep(1.05, r));
            let c = t.mix(
                base,
                t.color(new THREE.Color(PAINT.horizon)),
                rays.mul(0.7)
            );
            c = t.mix(c, t.color(new THREE.Color(PAINT.sky)), ring);
            c = t.mix(c, t.color(new THREE.Color(PAINT.white)), dots.mul(ring));
            c = t.mix(
                c,
                t.color(new THREE.Color(PAINT.sun)).mul(1.05),
                mid.mul(0.6)
            );
            return c;
        }
    );
    floorMat.polygonOffset = true;
    floorMat.polygonOffsetFactor = -2;
    floorMat.polygonOffsetUnits = -2;
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0.006;
    floor.receiveShadow = true;
    group.add(floor);

    // 2. Gems: a faceted brilliant, instanced; colour per instance.
    const gemGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(0.24, 0.4, 0.17, 8, 1),
            at: [0, 0.085, 0],
            flat: true,
        },
        {
            geo: new THREE.ConeGeometry(0.4, 0.52, 8, 1),
            at: [0, -0.26, 0],
            rot: [Math.PI, 0, 0],
            flat: true,
        },
    ]);
    const gemMat = paintMaterial(
        kit,
        {
            color: PAINT.white,
            tintGlow: 0.3,
            vertexColors: true,
            grain: 0.1,
            soft: 0.02,
        },
        (t, look, base) => {
            // A bright facet streak.
            const p = t.positionGeometry;
            const glint = look.aaBand(0.02, 0.09, p.y).mul(0.6);
            return t.mix(base, t.vec3(1.3, 1.3, 1.3), glint);
        }
    );
    const MAX_GEMS = 48;
    const gemMesh = new THREE.InstancedMesh(gemGeo, gemMat, MAX_GEMS);
    gemMesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_GEMS * 3),
        3
    );
    gemMesh.castShadow = true;
    gemMesh.frustumCulled = false;
    group.add(gemMesh);

    // 3. Spiky balls.
    const spikes = [];
    const ico = new THREE.IcosahedronGeometry(1, 0);
    const ip = ico.attributes.position;
    const dirs = [];
    for (let i = 0; i < ip.count; i++) {
        const v = new THREE.Vector3(
            ip.getX(i),
            ip.getY(i),
            ip.getZ(i)
        ).normalize();
        if (!dirs.some((d) => d.distanceTo(v) < 1e-3)) dirs.push(v);
    }
    ico.dispose();
    for (const d of dirs) {
        const g = new THREE.ConeGeometry(0.1, 0.24, 6);
        g.translate(0, SHOWER.spikyR + 0.06, 0);
        g.applyQuaternion(
            new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, 1, 0),
                d
            )
        );
        spikes.push({ geo: g, color: PAINT.sun });
    }
    const ballGeo = mergeParts(kit, [
        {
            geo: new THREE.IcosahedronGeometry(SHOWER.spikyR, 1),
            color: PAINT.coral,
            flat: true,
        },
        ...spikes,
    ]);
    const ballMat = paintMaterial(kit, {
        color: PAINT.white,
        vertexColors: true,
        grain: 0.2,
    });
    const MAX_BALLS = 6;
    const ballMesh = new THREE.InstancedMesh(ballGeo, ballMat, MAX_BALLS);
    ballMesh.castShadow = true;
    ballMesh.frustumCulled = false;
    group.add(ballMesh);

    // 4. Landing marks: a soft shadow that grows (dark for gems, red for balls).
    const markGeo = mergeParts(kit, [
        { geo: new THREE.CircleGeometry(0.42, 28), rot: [-Math.PI / 2, 0, 0] },
        {
            geo: new THREE.RingGeometry(0.5, 0.58, 28),
            rot: [-Math.PI / 2, 0, 0],
            shade: 1.6,
        },
    ]);
    const markMat = new THREE.MeshBasicNodeMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        vertexColors: true,
    });
    markMat.userData.noInk = true;
    const MAX_MARKS = 16;
    const markMesh = new THREE.InstancedMesh(markGeo, markMat, MAX_MARKS);
    markMesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_MARKS * 3),
        3
    );
    markMesh.frustumCulled = false;
    markMesh.renderOrder = 1;
    group.add(markMesh);

    // 5. Sparkles.
    const sparks = createSparks(kit, { max: 120 });
    group.add(sparks.mesh);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const shadowCol = new THREE.Color(PAINT.ink).lerp(
        new THREE.Color(PAINT.grape),
        0.3
    );
    const dangerCol = new THREE.Color(PAINT.coral);
    let lastRound = null;
    let fed = 0;
    let shown = new Uint8Array(64);
    let landed = new Uint8Array(64);
    const where = new Map(); // player id -> last position

    const gemColor = (g) => (g.kind === "big" ? GOLD : HUES[g.hue]);

    function put(mesh, i, x, y, z, rx, ry, rz, sx, sy, sz) {
        pos.set(x, y, z);
        e.set(rx, ry, rz);
        q.setFromEuler(e);
        sc.set(sx, sy, sz);
        m.compose(pos, q, sc);
        mesh.setMatrixAt(i, m);
    }

    function update(view) {
        const { phase, round } = view;
        const now = view.now ?? 0;
        if (round !== lastRound) {
            lastRound = round;
            fed = 0;
            shown = new Uint8Array(64);
            landed = new Uint8Array(64);
            sparks.clear();
        }
        for (const p of view.players ?? []) where.set(p.id, p);
        const live =
            round &&
            (phase === "intro" || phase === "play" || phase === "results");
        let nG = 0;
        let nB = 0;
        let nM = 0;
        if (live) {
            const t = view.t;
            for (const g of round.gems) {
                const y = fallY(g, t);
                const gone = y === null || t > g.landAt + g.life;
                if (g.spiky) {
                    if (y === null || t > g.landAt + g.life) {
                        if (
                            landed[g.index] === 1 &&
                            t > g.landAt + g.life &&
                            t < g.landAt + g.life + 0.2
                        ) {
                            const b = ballOf(g, g.landAt + g.life);
                            sparks.burst(
                                now,
                                b.x,
                                0.4,
                                b.z,
                                [PAINT.coral, PAINT.sun, PAINT.white],
                                14,
                                { speed: 3, up: 3 }
                            );
                            landed[g.index] = 2;
                        }
                        continue;
                    }
                    if (y > 0 && nM < MAX_MARKS) {
                        const u = 1 - y / SHOWER.fallH;
                        const s = 0.35 + 0.75 * u;
                        put(markMesh, nM, g.x, 0.02, g.z, 0, 0, 0, s, 1, s);
                        markMesh.setColorAt(nM++, dangerCol);
                    }
                    if (nB >= MAX_BALLS) continue;
                    if (y > 0) {
                        put(
                            ballMesh,
                            nB++,
                            g.x,
                            y + SHOWER.spikyR + 0.06,
                            g.z,
                            now * 3,
                            now * 2,
                            0,
                            1,
                            1,
                            1
                        );
                    } else {
                        if (!landed[g.index]) {
                            landed[g.index] = 1;
                            sparks.burst(
                                now,
                                g.x,
                                0.1,
                                g.z,
                                [PAINT.cream, PAINT.coral],
                                10,
                                { speed: 3.5, up: 2, life: 0.5 }
                            );
                        }
                        const b = ballOf(g, t);
                        const roll = b.s / SHOWER.spikyR;
                        const age = t - g.landAt;
                        const squash =
                            age < 0.25
                                ? 1 - 0.3 * Math.sin((age / 0.25) * Math.PI)
                                : 1;
                        // Roll about the axis across the motion.
                        axis.set(g.dz, 0, -g.dx);
                        q.setFromAxisAngle(axis, roll);
                        pos.set(b.x, (SHOWER.spikyR + 0.06) * squash, b.z);
                        sc.set(2 - squash, squash, 2 - squash);
                        m.compose(pos, q, sc);
                        ballMesh.setMatrixAt(nB++, m);
                    }
                    continue;
                }
                const taken = round.taken(g.index);
                const visible = !gone && !taken;
                if (shown[g.index] && !visible && y === 0) {
                    // Claimed (or faded): a burst in its colour.
                    if (taken)
                        sparks.burst(
                            now,
                            g.x,
                            0.5,
                            g.z,
                            [gemColor(g).getHex(), PAINT.white, PAINT.sun],
                            g.kind === "big" ? 20 : 12,
                            { speed: 3, up: 4 }
                        );
                    else
                        sparks.burst(now, g.x, 0.4, g.z, [PAINT.white], 4, {
                            speed: 1,
                            up: 1.5,
                            life: 0.4,
                        });
                }
                shown[g.index] = visible ? 1 : 0;
                if (!visible) continue;
                const big = g.kind === "big" ? 1.55 : 1;
                if (y > 0) {
                    if (nM < MAX_MARKS) {
                        const u = 1 - y / SHOWER.fallH;
                        const s = (0.3 + 0.7 * u) * big;
                        put(markMesh, nM, g.x, 0.02, g.z, 0, 0, 0, s, 1, s);
                        markMesh.setColorAt(nM++, shadowCol);
                    }
                    if (nG < MAX_GEMS) {
                        put(
                            gemMesh,
                            nG,
                            g.x,
                            y + 0.45 * big,
                            g.z,
                            0,
                            now * 9 + g.index,
                            0,
                            big,
                            big * 1.15,
                            big
                        );
                        gemMesh.setColorAt(nG++, gemColor(g));
                    }
                } else {
                    if (!landed[g.index]) {
                        landed[g.index] = 1;
                        sparks.burst(
                            now,
                            g.x,
                            0.15,
                            g.z,
                            [gemColor(g).getHex(), PAINT.white],
                            6,
                            { speed: 2.2, up: 2.5, life: 0.5 }
                        );
                    }
                    const age = t - g.landAt;
                    const left = g.landAt + g.life - t;
                    if (left < SHOWER.blink && Math.sin(now * 22) < -0.2)
                        continue;
                    // Squash on landing, then hover and turn.
                    const k =
                        age < 0.35
                            ? Math.sin((age / 0.35) * Math.PI) *
                              Math.max(0, 1 - age / 0.35)
                            : 0;
                    const sy = 1 - 0.45 * k;
                    const sxz = 1 + 0.3 * k;
                    const hover =
                        age < 0.35
                            ? 0.3 + 0.15 * (age / 0.35)
                            : 0.45 + 0.07 * Math.sin(now * 3 + g.index);
                    if (nG < MAX_GEMS) {
                        put(
                            gemMesh,
                            nG,
                            g.x,
                            hover * big,
                            g.z,
                            0,
                            now * 1.8 + g.index,
                            0,
                            big * sxz,
                            big * sy * 1.15,
                            big * sxz
                        );
                        gemMesh.setColorAt(nG++, gemColor(g));
                    }
                    if (nM < MAX_MARKS) {
                        put(
                            markMesh,
                            nM,
                            g.x,
                            0.02,
                            g.z,
                            0,
                            0,
                            0,
                            0.75 * big,
                            1,
                            0.75 * big
                        );
                        markMesh.setColorAt(nM++, shadowCol);
                    }
                }
            }
            // Stuns: the player drops a gem.
            while (fed < round.feed.length) {
                const ev = round.feed[fed++];
                if (ev.type !== "stun") continue;
                const p = where.get(ev.from);
                if (p)
                    sparks.burst(
                        now,
                        p.x,
                        (p.y ?? 0) + 1.1,
                        p.z,
                        [PAINT.sun, PAINT.coral, PAINT.white],
                        14,
                        { speed: 2.5, up: 4.5 }
                    );
            }
        } else {
            // Attract: six gems hover round the middle; one sparkles at a time.
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2 + now * 0.25;
                const x = Math.cos(a) * 2.6;
                const z = Math.sin(a) * 2.6;
                const big = i % 3 === 0 ? 1.4 : 1;
                put(
                    gemMesh,
                    nG,
                    x,
                    0.6 + 0.15 * Math.sin(now * 2 + i),
                    z,
                    0,
                    now * 1.5 + i,
                    0,
                    big,
                    big * 1.15,
                    big
                );
                gemMesh.setColorAt(nG++, i % 3 === 0 ? GOLD : HUES[i % 4]);
                put(markMesh, nM, x, 0.02, z, 0, 0, 0, 0.7 * big, 1, 0.7 * big);
                markMesh.setColorAt(nM++, shadowCol);
            }
            const k = Math.floor(now * 1.5);
            if (k !== Math.floor((now - 1 / 60) * 1.5)) {
                const i = k % 6;
                const a = (i / 6) * Math.PI * 2 + now * 0.25;
                sparks.burst(
                    now,
                    Math.cos(a) * 2.6,
                    0.8,
                    Math.sin(a) * 2.6,
                    [PAINT.white, PAINT.sun],
                    6,
                    { speed: 1.4, up: 2, life: 0.6, gravity: 3 }
                );
            }
        }
        gemMesh.count = nG;
        ballMesh.count = nB;
        markMesh.count = nM;
        for (const mesh of [gemMesh, ballMesh, markMesh]) {
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        sparks.update(now);
    }

    return {
        group,
        update,
        dispose() {
            group.traverse((o) => {
                if (o.isMesh) {
                    o.geometry.dispose();
                    o.material.dispose();
                }
            });
        },
    };
}

const game = {
    id: "gem-shower",
    title: "Gem Shower",
    how: "Grab the falling gems, dodge the spiky balls. Most gems wins.",
    kind: "score",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: true, jump: true, action: null },
    build,
    start,
};

export default game;
