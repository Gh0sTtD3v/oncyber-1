// Spin Sweep: a padded bar sweeps round the stage from a central hub, low
// enough to jump. It speeds up, and it turns back at seeded moments. Now
// and then a second, higher bar slides out opposite it: stay on the floor
// and it passes over you; jump into it and you fly. Last one standing.
//
// Everything the hub does is a pure function of the seed and T (an angle
// table integrated once in start()). Each screen tests only its own player
// against the bars and tells the others "out" with the time.
import { createRandom } from "../rng.js";
import { survivalStandings, wireTime } from "./contract.js";
import { ARENA_RADIUS } from "../layout.js";
import { mergeParts, paintMaterial, stripes } from "./a-geo.js";
import { createSparks } from "./a-fx.js";

const SECONDS = 30;
const TAU = Math.PI * 2;

/** Sizes, in metres. */
export const SWEEP = {
    hubR: 0.55, // the post; players are pushed out of hubR + bodyR
    bodyR: 0.3, // a player's radius for hits (avatars are ~0.35)
    bodyH: 1.1, // a player's height
    armLen: 5.35, // from the hub's axis to the bar's end
    lowY: 0.33, // the low bar's centre height
    lowR: 0.2, // the low bar's pad radius (top at 0.53)
    highY: 1.42, // the high bar's centre (bottom at 1.24)
    highR: 0.18,
    spawnR: 3.2,
    w0: 1.1, // rad/s at T = 0
    w1: 2.9, // rad/s at the end
    flip: 0.65, // half the time a reversal takes, s
    slide: 0.8, // seconds for the high bar to slide out (or in)
    warn: 1.4, // seconds of siren before the high bar slides out
};
const LOW_TOP = SWEEP.lowY + SWEEP.lowR;
const HIGH_BOTTOM = SWEEP.highY - SWEEP.highR;
const TABLE_HZ = 240;

const wrap = (a) => {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
};
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** The hub's plan for one round: pure data from the seed and player count. */
export function sweepPlan(seed, count) {
    const rng = createRandom((seed ^ 0x5e17ab1e) >>> 0);
    const dir0 = rng.chance(0.5) ? 1 : -1;
    const flips = [];
    for (const [a, b] of [
        [7, 10.5],
        [14, 18],
        [21.5, 25.5],
    ]) {
        if (rng.chance(0.75) || (flips.length === 0 && a > 14))
            flips.push(rng.range(a, b));
    }
    const high = [];
    {
        const s1 = rng.range(9, 12);
        high.push([s1, s1 + rng.range(3.5, 5)]);
        const s2 = rng.range(17.5, 20);
        high.push([s2, s2 + rng.range(4, 5.5)]);
        if (rng.chance(0.6)) {
            const s3 = rng.range(25, 26.5);
            high.push([s3, SECONDS + 1]);
        }
    }
    const n = Math.max(1, count);
    const theta0 = Math.PI / 2 + (n === 1 ? Math.PI : Math.PI / n);
    // Integrate the angle once; T in [0, SECONDS + 2].
    const len = (SECONDS + 2) * TABLE_HZ + 1;
    const table = new Float64Array(len);
    let th = theta0;
    table[0] = th;
    const dt = 1 / TABLE_HZ;
    for (let i = 1; i < len; i++) {
        const t = (i - 0.5) * dt;
        th += omegaOf(t, dir0, flips) * dt;
        table[i] = th;
    }
    return { seed, dir0, flips, high, theta0, table };
}

/** Signed angular speed at T (rad/s). */
function omegaOf(t, dir0, flips) {
    const u = Math.min(1, Math.max(0, t / SECONDS));
    const w = SWEEP.w0 + (SWEEP.w1 - SWEEP.w0) * Math.pow(u, 1.3);
    let s = dir0;
    for (const f of flips) {
        const k = (t - (f - SWEEP.flip)) / (2 * SWEEP.flip);
        if (k <= 0) continue;
        s *= k >= 1 ? -1 : Math.cos(Math.PI * k);
    }
    return w * s;
}

/** The low bar's angle at T: the bar points along (cos a, sin a) in (x, z). */
function angleAt(plan, t) {
    if (t <= 0) return plan.theta0;
    const f = t * TABLE_HZ;
    const i = Math.floor(f);
    const tb = plan.table;
    if (i >= tb.length - 1) {
        const last = tb[tb.length - 1];
        return (
            last +
            omegaOf(t, plan.dir0, plan.flips) * (t - (tb.length - 1) / TABLE_HZ)
        );
    }
    return tb[i] + (tb[i + 1] - tb[i]) * (f - i);
}

/** How far out the high bar reaches, 0..1, at T. */
function reachAt(plan, t) {
    let e = 0;
    for (const [a, b] of plan.high) {
        const k = Math.min(
            smooth((t - a) / SWEEP.slide),
            1 - smooth((t - b) / SWEEP.slide)
        );
        if (k > e) e = k;
    }
    return e;
}

/** 0..1: how strongly the siren is calling at T (before and while the high bar is out). */
function sirenAt(plan, t) {
    let s = 0;
    for (const [a, b] of plan.high) {
        if (t >= a - SWEEP.warn && t < b) s = Math.max(s, t < a ? 1 : 0.5);
    }
    return s;
}

/**
 * Which bar hits a body at (x, y, z) at T, or null. `dt` sweeps the low
 * bar back over the last frame so a fast bar cannot skip a player.
 */
function hazardOf(plan, t, x, y, z, dt = 0) {
    if (t < 0 || t > SECONDS) return null;
    const r = Math.hypot(x, z);
    if (r < SWEEP.hubR * 0.5) return null;
    const phi = Math.atan2(z, x);
    const a = angleAt(plan, t);
    // Low bar: anything below its top.
    if (y < LOW_TOP && r < SWEEP.armLen + SWEEP.bodyR) {
        const hw = Math.asin(Math.min(1, (SWEEP.bodyR + SWEEP.lowR) / r));
        const d = wrap(phi - a);
        if (Math.abs(d) < hw) return "low";
        if (dt > 0) {
            const d0 = wrap(phi - angleAt(plan, t - dt));
            if (
                Math.sign(d0) !== Math.sign(d) &&
                Math.abs(d0) < 1 &&
                Math.abs(d) < 1
            )
                return "low";
        }
    }
    // High bar: a body whose head rises into it (feet above bottom - height).
    const e = reachAt(plan, t);
    if (e > 0) {
        const reach = SWEEP.hubR + e * (SWEEP.armLen - SWEEP.hubR);
        if (
            r < reach + SWEEP.bodyR &&
            y > HIGH_BOTTOM - SWEEP.bodyH &&
            y < SWEEP.highY + SWEEP.highR
        ) {
            const hw = Math.asin(Math.min(1, (SWEEP.bodyR + SWEEP.highR) / r));
            const d = wrap(phi - (a + Math.PI));
            if (Math.abs(d) < hw) return "high";
            if (dt > 0) {
                const d0 = wrap(phi - (angleAt(plan, t - dt) + Math.PI));
                if (
                    Math.sign(d0) !== Math.sign(d) &&
                    Math.abs(d0) < 1 &&
                    Math.abs(d) < 1
                )
                    return "high";
            }
        }
    }
    return null;
}

function start(setup) {
    const players = setup.players.slice(0, game.maxPlayers);
    const plan = sweepPlan(setup.seed >>> 0, players.length);
    const outs = new Map();
    const n = Math.max(1, players.length);
    let knock = null; // the local player's flight off the stage
    return {
        plan,
        players,
        outs,
        /** Low bar angle (rad) at T; the bar points along (cos, sin) in (x, z). */
        angle: (t) => angleAt(plan, t),
        /** Signed rad/s at T. */
        omega: (t) => (t < 0 ? 0 : omegaOf(t, plan.dir0, plan.flips)),
        /** High bar extension 0..1 at T. */
        reach: (t) => reachAt(plan, t),
        siren: (t) => sirenAt(plan, t),
        /** "low", "high" or null for a body with feet at (x, y, z). Pure. */
        hazardAt: (t, x, y, z, dt = 0) => hazardOf(plan, t, x, y, z, dt),
        spawn(slot) {
            const a = Math.PI / 2 + (slot * TAU) / n;
            return {
                x: Math.cos(a) * SWEEP.spawnR,
                z: Math.sin(a) * SWEEP.spawnR,
                h: Math.PI,
            };
        },
        step(t, dt, me, input) {
            const events = [];
            if (me.out) {
                if (knock) {
                    me.vx = knock.vx;
                    me.vz = knock.vz;
                    if (Math.hypot(me.x, me.z) > ARENA_RADIUS + 2) knock = null;
                }
                return events;
            }
            // Fell off the edge.
            if (me.y < -0.8) {
                me.out = true;
                me.outAt = wireTime(Math.max(0, t));
                events.push({ type: "out", t: me.outAt });
                return events;
            }
            // The post is solid.
            const r = Math.hypot(me.x, me.z);
            const minR = SWEEP.hubR + 0.35;
            if (r < minR) {
                const ux = r > 1e-4 ? me.x / r : 0;
                const uz = r > 1e-4 ? me.z / r : 1;
                me.x = ux * minR;
                me.z = uz * minR;
                const vr = me.vx * ux + me.vz * uz;
                if (vr < 0) {
                    me.vx -= vr * ux;
                    me.vz -= vr * uz;
                }
            }
            const hit = hazardOf(plan, t, me.x, me.y, me.z, dt);
            if (hit) {
                const phi = Math.atan2(me.z, me.x);
                const w = Math.sign(omegaOf(t, plan.dir0, plan.flips)) || 1;
                // Along the bar's motion, and outward.
                let kx = -Math.sin(phi) * w + Math.cos(phi) * 0.7;
                let kz = Math.cos(phi) * w + Math.sin(phi) * 0.7;
                const kl = Math.hypot(kx, kz) || 1;
                const speed =
                    9 + Math.abs(omegaOf(t, plan.dir0, plan.flips)) * 1.5;
                kx = (kx / kl) * speed;
                kz = (kz / kl) * speed;
                knock = { vx: kx, vz: kz };
                me.vx = kx;
                me.vz = kz;
                me.vy = hit === "low" ? 6.5 : 2.5;
                me.grounded = false;
                me.out = true;
                me.outAt = wireTime(t);
                events.push({ type: "out", t: me.outAt });
            }
            return events;
        },
        groundAt(t, x, z) {
            return x * x + z * z <= ARENA_RADIUS * ARENA_RADIUS ? 0 : null;
        },
        receive(from, event) {
            if (!event || event.type !== "out" || !players.includes(from))
                return;
            const t = Number(event.t);
            if (!Number.isFinite(t)) return;
            if (!outs.has(from) || t < outs.get(from)) outs.set(from, t);
        },
        over(t) {
            if (t >= SECONDS) return true;
            const left = players.filter((id) => !outs.has(id)).length;
            return players.length > 1 ? left <= 1 : left === 0;
        },
        standings() {
            return survivalStandings(players, outs);
        },
    };
}

// ----------------------------------------------------------------- arena

function build(kit) {
    const { THREE, tsl, PAINT } = kit;
    const group = new THREE.Group();
    group.name = "spin-sweep";

    // 1. Floor: a clock of wedges, a ring where the bar sweeps, a red rim.
    const floorGeo = new THREE.RingGeometry(
        SWEEP.hubR + 0.35,
        ARENA_RADIUS - 0.02,
        96,
        1
    );
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = paintMaterial(
        kit,
        { color: PAINT.stage, grain: 0.3 },
        (t, look, base) => {
            const p = t.positionGeometry;
            const r = t.length(t.vec2(p.x, p.z));
            const a = t.atan(p.z, p.x).div(Math.PI * 2);
            const wedge = stripes(t, look, a.mul(16), 0.5);
            const band = look.aaBand(4.45, 5.2, r);
            const dash = stripes(t, look, a.mul(48), 0.5);
            const inner = look.aaBand(0.88, 1.05, r);
            let c = t.mix(
                base,
                t.color(new THREE.Color(PAINT.stageRim)),
                wedge.mul(0.85)
            );
            c = t.mix(
                c,
                t.mix(
                    t.color(new THREE.Color(PAINT.coral)),
                    t.color(new THREE.Color(PAINT.white)),
                    dash
                ),
                band
            );
            c = t.mix(c, t.color(new THREE.Color(PAINT.sun)), inner);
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

    // 2. Hub: drum, post, collar for the high bar, a crown.
    const hubGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(0.92, 1.02, 0.18, 40),
            at: [0, 0.09, 0],
            color: PAINT.coral,
        },
        {
            geo: new THREE.CylinderGeometry(0.5, 0.56, 1.95, 32),
            at: [0, 1.0, 0],
            color: PAINT.cream,
        },
        {
            geo: new THREE.TorusGeometry(0.56, 0.07, 8, 32),
            at: [0, 0.72, 0],
            rot: [Math.PI / 2, 0, 0],
            color: PAINT.sun,
        },
        {
            geo: new THREE.TorusGeometry(0.56, 0.07, 8, 32),
            at: [0, 1.82, 0],
            rot: [Math.PI / 2, 0, 0],
            color: PAINT.grape,
        },
        {
            geo: new THREE.CylinderGeometry(0.62, 0.5, 0.18, 32),
            at: [0, 2.04, 0],
            color: PAINT.grape,
        },
    ]);
    const hubMat = paintMaterial(
        kit,
        { color: PAINT.white, vertexColors: true },
        (t, look, base) => {
            const p = t.positionGeometry;
            const a = t.atan(p.z, p.x).div(Math.PI * 2);
            // Vertical candy ribs on the post only.
            const onPost = look
                .aaBand(0.2, 1.7, p.y)
                .mul(look.aaStep(0.45, t.length(t.vec2(p.x, p.z))));
            return t.mix(
                base,
                base.mul(t.color(new THREE.Color(PAINT.pink))),
                stripes(t, look, a.mul(10), 0.5).mul(onPost)
            );
        }
    );
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.castShadow = hub.receiveShadow = true;
    group.add(hub);

    // 3. Siren on top: a dome that flashes before the high bar comes.
    const sirenGeo = mergeParts(kit, [
        {
            geo: new THREE.SphereGeometry(0.42, 20, 10, 0, TAU, 0, Math.PI / 2),
            at: [0, 2.12, 0],
        },
        { geo: new THREE.ConeGeometry(0.12, 0.3, 10), at: [0, 2.66, 0] },
    ]);
    const sirenMat = paintMaterial(kit, {
        color: PAINT.white,
        tintGlow: 0.3,
        vertexColors: true,
    });
    const siren = new THREE.InstancedMesh(sirenGeo, sirenMat, 1);
    siren.setMatrixAt(0, new THREE.Matrix4());
    siren.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(3),
        3
    );
    siren.castShadow = true;
    group.add(siren);

    // 4. The low bar: a padded candy pole with a bumper, round a collar.
    const L = SWEEP.armLen - 0.25;
    const lowGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(
                SWEEP.lowR,
                SWEEP.lowR,
                L - SWEEP.hubR,
                18,
                1,
                true
            ),
            at: [(L + SWEEP.hubR) / 2, SWEEP.lowY, 0],
            rot: [0, 0, Math.PI / 2],
        },
        {
            geo: new THREE.SphereGeometry(0.27, 18, 12),
            at: [L + 0.02, SWEEP.lowY, 0],
            color: PAINT.coral,
        },
        {
            geo: new THREE.CylinderGeometry(0.66, 0.66, 0.3, 32),
            at: [0, SWEEP.lowY, 0],
            color: PAINT.sun,
        },
        {
            geo: new THREE.CylinderGeometry(0.24, 0.24, 0.06, 18),
            at: [SWEEP.hubR + 0.1, SWEEP.lowY, 0],
            rot: [0, 0, Math.PI / 2],
            color: PAINT.coral,
        },
    ]);
    const lowMat = paintMaterial(
        kit,
        { color: PAINT.white, vertexColors: true, grain: 0.25 },
        (t, look, base) => {
            const p = t.positionGeometry;
            const onPole = look
                .aaStep(0.7, p.x)
                .mul(t.float(1).sub(look.aaStep(L - 0.15, p.x)));
            const band = stripes(
                t,
                look,
                p.x.mul(1.4).add(p.y.mul(0.9)).add(p.z.mul(0.9)),
                0.5
            );
            const sun = t.color(new THREE.Color(PAINT.sun));
            const coral = t.color(new THREE.Color(PAINT.coral));
            return t.mix(base, base.mul(t.mix(sun, coral, band)), onPole);
        }
    );
    const low = new THREE.Mesh(lowGeo, lowMat);
    low.castShadow = low.receiveShadow = true;
    group.add(low);

    // 5. The high bar: a grape pole that slides out (scaled along x).
    const highLen = SWEEP.armLen - 0.2 - SWEEP.hubR;
    const highGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(
                SWEEP.highR,
                SWEEP.highR,
                highLen,
                16,
                1,
                true
            ),
            at: [highLen / 2, 0, 0],
            rot: [0, 0, Math.PI / 2],
        },
        {
            geo: new THREE.SphereGeometry(0.28, 16, 10),
            at: [highLen, 0, 0],
            color: PAINT.pink,
        },
        {
            geo: new THREE.ConeGeometry(0.1, 0.32, 8),
            at: [highLen * 0.35, 0.3, 0],
            color: PAINT.pink,
        },
        {
            geo: new THREE.ConeGeometry(0.1, 0.32, 8),
            at: [highLen * 0.65, 0.3, 0],
            color: PAINT.pink,
        },
        {
            geo: new THREE.ConeGeometry(0.1, 0.32, 8),
            at: [highLen * 0.95, 0.3, 0],
            color: PAINT.pink,
        },
    ]);
    const highMat = paintMaterial(
        kit,
        { color: PAINT.white, vertexColors: true },
        (t, look, base) => {
            const p = t.positionGeometry;
            const band = stripes(t, look, p.x.mul(1.4).sub(p.y.mul(0.9)), 0.5);
            const onPole = t
                .float(1)
                .sub(look.aaStep(highLen - 0.1, p.x))
                .mul(t.float(1).sub(look.aaStep(0.2, p.y)));
            return t.mix(
                base,
                base.mul(t.color(new THREE.Color(PAINT.grape))),
                t.float(1).sub(band.mul(0.35)).mul(onPole)
            );
        }
    );
    const highPivot = new THREE.Group();
    const high = new THREE.Mesh(highGeo, highMat);
    high.position.set(SWEEP.hubR, SWEEP.highY, 0);
    high.castShadow = true;
    highPivot.add(high);
    group.add(highPivot);

    // 6. Sparkles.
    const sparks = createSparks(kit, { max: 96 });
    group.add(sparks.mesh);

    const sirenOff = new THREE.Color(PAINT.cream);
    const sirenOn = new THREE.Color(PAINT.grape).multiplyScalar(1.6);
    const sirenCol = new THREE.Color();
    const seen = new Map();
    let lastRound = null;
    let bump = -10; // when the low bar last hit someone (for its squash)

    function update(view) {
        const { phase, round } = view;
        const now = view.now ?? 0;
        if (round !== lastRound) {
            lastRound = round;
            seen.clear();
            sparks.clear();
        }
        const live =
            round &&
            (phase === "intro" || phase === "play" || phase === "results");
        const t = live ? Math.min(view.t, SECONDS) : 0;
        let a;
        let e = 0;
        let s = 0;
        if (live) {
            a = round.angle(t);
            e = round.reach(t);
            s = round.siren(t);
        } else {
            // Attract: the bar strolls round, the high bar peeks out and back.
            a = now * 0.55;
            e =
                0.5 -
                0.5 *
                    Math.cos(
                        Math.min(
                            1,
                            Math.max(0, Math.sin(now * 0.4) * 1.6 - 0.6)
                        ) * Math.PI
                    );
            s = e > 0.02 ? 0.5 : 0;
        }
        low.rotation.y = -a;
        highPivot.rotation.y = -(a + Math.PI);
        high.visible = e > 0.01;
        high.scale.set(Math.max(0.01, e), 1, 1);
        // Squash the pad when it smacks someone.
        const k = Math.max(0, 1 - (now - bump) / 0.35);
        const wob = 1 + 0.35 * k * Math.cos((now - bump) * 40);
        low.scale.set(1, wob, 2 - wob);
        const blink =
            s > 0
                ? s >= 1
                    ? Math.sin(now * 18) > 0
                        ? 1
                        : 0.15
                    : 0.5 + 0.5 * Math.sin(now * 6)
                : 0;
        sirenCol.copy(sirenOff).lerp(sirenOn, blink);
        siren.setColorAt(0, sirenCol);
        siren.instanceColor.needsUpdate = true;
        siren.scale.setScalar(1 + 0.12 * blink);

        // Bursts where players went out.
        if (live) {
            for (const p of view.players ?? []) {
                const was = seen.get(p.id);
                if (p.out && was === false) {
                    sparks.burst(
                        now,
                        p.x,
                        p.y + 0.5,
                        p.z,
                        [PAINT.sun, PAINT.coral, PAINT.white],
                        18,
                        { speed: 4, up: 4 }
                    );
                    bump = now;
                }
                seen.set(p.id, Boolean(p.out));
            }
        } else if (Math.floor(now * 1.2) !== Math.floor((now - 1 / 60) * 1.2)) {
            // Idle: a little twinkle off the bumper now and then.
            const x = Math.cos(a) * (SWEEP.armLen - 0.2);
            const z = Math.sin(a) * (SWEEP.armLen - 0.2);
            sparks.burst(
                now,
                x,
                SWEEP.lowY + 0.3,
                z,
                [PAINT.sun, PAINT.white],
                5,
                { speed: 1.5, up: 2, life: 0.6 }
            );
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
    id: "spin-sweep",
    title: "Spin Sweep",
    how: "Jump the low bar, stay down for the high one. Last one standing wins.",
    kind: "survival",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: true, jump: true, action: null },
    build,
    start,
};

export default game;
