// Pump Pop: every player has a balloon on a pump. Mash the action to
// pump it up; each balloon pops at its own seeded size, and the first to
// pop wins. Every few seconds the light turns amber, then red: pumping on
// red lets air out. The others are ranked by how big their balloon got.
//
// Each screen pumps only its own balloon and tells the others how full it
// is ({ type: "score", t, v }, v = air 0..100, at most four a second) and
// when it popped ({ type: "pop", t }). The light is a pure function of
// the seed and T.
import { createRandom, seedOf } from "../rng.js";
import { wireTime } from "./contract.js";
import { arcSlots, byId, findSelf } from "./b-sim.js";
import {
    approach,
    countArena,
    createBurst,
    frameClock,
    glowInstances,
    glowUniform,
    merge,
    vertexSurface,
} from "./b-kit.js";

export const SECONDS = 20;
/** Air one pump adds; air the balloon leaks per second; air a red pump lets out. */
export const PUMP = 1.6;
export const LEAK = 0.8;
export const RED_LOSS = 2.5;
/** Seconds between score events at most (four a second). */
export const SEND_EVERY = 0.25;
/** Seconds the round runs on after the first pop, for second places. */
export const AFTER_POP = 2.5;
const SLOT_LAYOUT = { spacing: 1.2, radius: 6.6, centerZ: -4.8 };

/** The light's schedule: [{ warn, red, end }] (amber from warn, red from red). */
export function wobbles(seed) {
    const rng = createRandom(seed >>> 0).fork("pump-pop");
    const list = [];
    let t = rng.range(3.5, 5);
    while (t < SECONDS - 1.5) {
        const red = t + 0.7;
        const end = red + rng.range(1.2, 1.8);
        list.push({ warn: t, red, end });
        t = end + rng.range(2.5, 4);
    }
    return list;
}

/** "calm", "warn" or "red" at T. */
export function wobbleAt(list, t) {
    for (const w of list) {
        if (t < w.warn) return "calm";
        if (t < w.red) return "warn";
        if (t < w.end) return "red";
    }
    return "calm";
}

/** The air at which slot `slot`'s balloon pops this round. */
export function popAirFor(seed, slot) {
    return createRandom(
        ((seed >>> 0) ^ seedOf(`pump-pop:${slot}`)) >>> 0
    ).range(74, 98);
}

/**
 * Standings from pops and last scores, the same whatever order the events
 * came in: popped balloons first by pop time, then the rest by air.
 */
export function pumpStandings(players, pops, scores) {
    const rows = players.map((id) => ({
        id,
        out: false,
        outAt: Infinity,
        popAt: pops.has(id) ? pops.get(id) : Infinity,
        score: pops.has(id) ? 100 : scores.get(id)?.v ?? 0,
    }));
    rows.sort(
        (a, b) => a.popAt - b.popAt || b.score - a.score || byId(a.id, b.id)
    );
    let place = 0;
    rows.forEach((row, i) => {
        const prev = rows[i - 1];
        if (
            i === 0 ||
            row.popAt !== prev.popAt ||
            (row.popAt === Infinity && row.score !== prev.score)
        )
            place = i + 1;
        row.place = place;
    });
    return rows;
}

function start(setup) {
    const players = [...setup.players];
    const seed = setup.seed >>> 0;
    const light = wobbles(seed);
    const slots = arcSlots(players.length, SLOT_LAYOUT);
    const pops = new Map(); // id -> t
    const scores = new Map(); // id -> { t, v }
    let self = null;
    const local = {
        air: 0,
        popped: false,
        popAir: 100,
        sentT: -1,
        sentV: 0,
        pumps: 0,
        lets: 0,
    };

    function record(from, ev) {
        if (!players.includes(from) || !ev) return;
        const t = Number(ev.t);
        if (!Number.isFinite(t) || t < 0 || t > SECONDS + 1) return;
        if (ev.type === "pop") {
            const old = pops.get(from);
            if (old == null || t < old) pops.set(from, t);
        } else if (ev.type === "score") {
            const v = Math.max(0, Math.min(100, Math.round(Number(ev.v))));
            if (!Number.isFinite(v)) return;
            const old = scores.get(from);
            if (!old || t > old.t || (t === old.t && v > old.v))
                scores.set(from, { t, v });
        }
    }

    const firstPop = () => {
        let best = Infinity;
        for (const t of pops.values()) best = Math.min(best, t);
        return best;
    };

    const round = {
        players,
        light,
        local,
        seconds: SECONDS,
        get self() {
            return self;
        },
        wobbleAt: (t) => wobbleAt(light, t),
        popAirOf: (slot) => popAirFor(seed, slot),
        spawn(slot) {
            const s = slots[Math.min(slot, slots.length - 1)];
            return { x: s.x, z: s.z, h: s.h };
        },
        step(t, dt, me, input) {
            if (!self) {
                self = findSelf(setup, me, slots);
                if (self) local.popAir = popAirFor(seed, self.slot);
            }
            const events = [];
            if (local.popped || t >= SECONDS) return events;
            local.air = Math.max(0, local.air - LEAK * dt);
            if (input?.actionPressed) {
                if (wobbleAt(light, t) === "red") {
                    local.air = Math.max(0, local.air - RED_LOSS);
                    local.lets++;
                } else {
                    local.air += PUMP;
                    local.pumps++;
                }
            }
            if (local.air >= local.popAir) {
                local.popped = true;
                local.air = local.popAir;
                const v = Math.round(local.air);
                events.push(
                    { type: "score", t: wireTime(t), v },
                    { type: "pop", t: wireTime(t) }
                );
                local.sentT = t;
                local.sentV = v;
            } else {
                const v = Math.min(100, Math.round(local.air));
                if (v !== local.sentV && t - local.sentT >= SEND_EVERY) {
                    events.push({ type: "score", t: wireTime(t), v });
                    local.sentT = t;
                    local.sentV = v;
                }
            }
            if (me) me.score = local.popped ? 100 : Math.round(local.air);
            if (self) for (const ev of events) record(self.id, ev);
            return events;
        },
        groundAt(t, x, z) {
            return x * x + z * z <= 25 ? 0 : null;
        },
        receive(from, ev) {
            record(from, ev);
        },
        over(t) {
            if (t >= SECONDS) return true;
            if (pops.size >= players.length) return true;
            return t >= firstPop() + AFTER_POP;
        },
        /** Air to draw for a player: our own live, the others as received. */
        airOf(id) {
            if (self && id === self.id) return local.air;
            if (pops.has(id)) return 100;
            return scores.get(id)?.v ?? 0;
        },
        poppedAt(id) {
            if (self && id === self.id && local.popped)
                return pops.get(id) ?? 0;
            return pops.has(id) ? pops.get(id) : null;
        },
        standings() {
            return pumpStandings(players, pops, scores);
        },
    };
    return round;
}

// ------------------------------------------------------------------ build

const POST_LOW = 1.35;
const POST_HIGH = 2.05;
const LIGHT_Z = -4.15;
const LIGHT_Y = 3.4;
const balloonRadius = (air) =>
    0.16 + 0.52 * Math.sqrt(Math.max(0, Math.min(100, air)) / 100);

function build(kit) {
    const { THREE, PAINT, ACCENTS } = kit;
    const T = THREE;
    const group = new THREE.Group();
    group.name = "pump-pop";
    const clock = frameClock();

    // 1. The signal tower at the back: pole, housing, visor, base.
    const tower = merge(kit, [
        [
            new T.CylinderGeometry(0.9, 1.05, 0.3, 24),
            PAINT.woodDark,
            { y: 0.15, z: LIGHT_Z },
        ],
        [
            new T.CylinderGeometry(0.14, 0.18, LIGHT_Y - 0.6, 10),
            PAINT.steelDark,
            { y: (LIGHT_Y - 0.6) / 2 + 0.3, z: LIGHT_Z - 0.1 },
        ],
        [
            new T.BoxGeometry(2.0, 1.75, 0.5),
            PAINT.ink,
            { y: LIGHT_Y, z: LIGHT_Z - 0.15 },
        ],
        [
            new T.TorusGeometry(0.72, 0.12, 8, 32),
            PAINT.sun,
            { y: LIGHT_Y, z: LIGHT_Z + 0.1 },
        ],
        [
            new T.CylinderGeometry(
                0.85,
                0.85,
                0.5,
                24,
                1,
                true,
                -Math.PI / 2,
                Math.PI
            ),
            PAINT.coral,
            { y: LIGHT_Y + 0.05, z: LIGHT_Z + 0.25, rx: Math.PI / 2 },
        ],
        // Little balloon-cluster ornaments either side of the housing.
        [
            new T.SphereGeometry(0.32, 12, 8),
            PAINT.pink,
            { x: -1.25, y: LIGHT_Y + 0.6, z: LIGHT_Z - 0.1 },
        ],
        [
            new T.SphereGeometry(0.28, 12, 8),
            PAINT.sky,
            { x: -1.4, y: LIGHT_Y + 0.05, z: LIGHT_Z - 0.1 },
        ],
        [
            new T.SphereGeometry(0.32, 12, 8),
            PAINT.sun,
            { x: 1.25, y: LIGHT_Y + 0.6, z: LIGHT_Z - 0.1 },
        ],
        [
            new T.SphereGeometry(0.28, 12, 8),
            PAINT.leaf,
            { x: 1.4, y: LIGHT_Y + 0.05, z: LIGHT_Z - 0.1 },
        ],
    ]);
    const towerMesh = new THREE.Mesh(tower, vertexSurface(kit));
    towerMesh.castShadow = towerMesh.receiveShadow = true;
    group.add(towerMesh);

    // 2. The big light.
    const lamp = glowUniform(kit, PAINT.leaf, 1.0);
    const lampGeo = new THREE.SphereGeometry(
        0.66,
        32,
        10,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2
    );
    lampGeo.rotateX(Math.PI / 2);
    lampGeo.scale(1, 1, 0.45);
    const lampMesh = new THREE.Mesh(lampGeo, lamp.material);
    lampMesh.position.set(0, LIGHT_Y, LIGHT_Z + 0.1);
    group.add(lampMesh);

    // 3. Pump bodies with their hose and balloon post (one per slot). Two
    // post heights alternate so neighbouring balloons don't collide.
    const pumpParts = (postH) => [
        [new T.BoxGeometry(0.62, 0.1, 0.36), PAINT.woodDark, { y: 0.05 }],
        [new T.CylinderGeometry(0.11, 0.13, 0.62, 12), PAINT.coral, { y: 0.4 }],
        [new T.CylinderGeometry(0.15, 0.15, 0.08, 12), PAINT.ink, { y: 0.73 }],
        // Hose: along the floor to the post.
        [
            new T.CylinderGeometry(0.045, 0.045, 0.55, 6),
            PAINT.ink,
            { y: 0.06, z: -0.28, rx: Math.PI / 2 },
        ],
        [
            new T.CylinderGeometry(0.06, 0.08, postH, 8),
            PAINT.steelDark,
            { y: postH / 2, z: -0.55 },
        ],
        [
            new T.CylinderGeometry(0.11, 0.06, 0.16, 10),
            PAINT.ink,
            { y: postH, z: -0.55 },
        ],
    ];
    const pumpLow = merge(kit, pumpParts(POST_LOW));
    const pumpHigh = merge(kit, pumpParts(POST_HIGH));
    // Low and high posts are two tiny instanced draws sharing one material.
    const pumpMat = vertexSurface(kit, {
        pattern: "ribs",
        patternColor: 0xdddddd,
        scale: 8,
        space: "local",
    });
    const pumpsLow = new THREE.InstancedMesh(pumpLow, pumpMat, 4);
    const pumpsHigh = new THREE.InstancedMesh(pumpHigh, pumpMat, 4);
    for (const mesh of [pumpsLow, pumpsHigh]) {
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
    }

    // 4. Handles: a rod and a T-bar, moving with each pump.
    const handleGeo = merge(kit, [
        [
            new T.CylinderGeometry(0.035, 0.035, 0.5, 6),
            PAINT.steel,
            { y: 0.25 },
        ],
        [
            new T.CylinderGeometry(0.06, 0.06, 0.56, 10),
            PAINT.sun,
            { y: 0.5, rz: Math.PI / 2 },
        ],
    ]);
    const handles = new THREE.InstancedMesh(handleGeo, vertexSurface(kit), 8);
    handles.castShadow = true;
    group.add(handles);

    // 5. Balloons: a slightly teardrop sphere and a knot, in slot colours.
    const balloonGeo = (() => {
        const g = new T.SphereGeometry(1, 22, 14);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const y = pos.getY(i);
            const k = y < 0 ? 1 - 0.22 * y * y : 1;
            pos.setXYZ(i, pos.getX(i) * k, y * 1.12, pos.getZ(i) * k);
        }
        g.computeVertexNormals();
        g.translate(0, 1.12, 0);
        return g;
    })();
    const knot = new T.ConeGeometry(0.16, 0.2, 8).translate(0, 0.02, 0);
    const balloonAll = merge(kit, [
        [balloonGeo, 0xffffff],
        [knot, 0xdddddd],
    ]);
    const balloons = new THREE.InstancedMesh(
        balloonAll,
        vertexSurface(kit, { soft: 0.06 }),
        8
    );
    balloons.castShadow = true;
    group.add(balloons);

    // 6. Slot bulbs on the pump caps (mirror the light) — glow.
    const bulbs = new THREE.InstancedMesh(
        new T.SphereGeometry(0.1, 10, 6),
        glowInstances(kit, 1.2),
        8
    );
    group.add(bulbs);

    // 7. Particles.
    const burst = createBurst(kit, { max: 120, size: 0.1, glow: 0.6 });
    group.add(burst.mesh);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const LIGHTS = {
        calm: new THREE.Color(PAINT.leaf),
        warn: new THREE.Color(PAINT.sun),
        red: new THREE.Color(PAINT.coral),
    };
    for (let i = 0; i < 8; i++) {
        balloons.setColorAt(i, c.set(ACCENTS[i]));
        bulbs.setColorAt(i, c.set(PAINT.leaf));
    }

    const shown = new Float32Array(8); // drawn air per slot (smoothed)
    const stroke = new Float32Array(8); // handle stroke 0..1
    const lastAir = new Float32Array(8);
    const popped = new Array(8).fill(false);
    let lastPumps = 0;
    let lastLets = 0;
    let laidFor = -1;
    let slots = arcSlots(8, SLOT_LAYOUT);
    let roundSeen = null;

    function layout(n) {
        if (n === laidFor) return;
        laidFor = n;
        slots = arcSlots(n, SLOT_LAYOUT);
        let lo = 0;
        let hi = 0;
        for (let i = 0; i < 8; i++) {
            if (i >= n) continue;
            const sl = slots[i];
            q.setFromAxisAngle(up, sl.h + Math.PI);
            const f = fwd(sl, 0.55);
            m.compose(p.set(f.x, 0, f.z), q, s.set(1, 1, 1));
            if (i % 2) pumpsHigh.setMatrixAt(hi++, m);
            else pumpsLow.setMatrixAt(lo++, m);
        }
        pumpsLow.count = lo;
        pumpsHigh.count = hi;
        pumpsLow.instanceMatrix.needsUpdate =
            pumpsHigh.instanceMatrix.needsUpdate = true;
    }
    // Forward from a slot (toward its heading).
    function fwd(sl, d) {
        return { x: sl.x + Math.sin(sl.h) * d, z: sl.z + Math.cos(sl.h) * d };
    }

    function update(view) {
        const dt = clock(view.now);
        const now = view.now;
        const round =
            view.phase === "idle" || view.phase === "gather"
                ? null
                : view.round;
        const n = round ? round.players.length : 8;
        layout(n);
        if (round !== roundSeen) {
            roundSeen = round;
            shown.fill(0);
            lastAir.fill(0);
            popped.fill(false);
            lastPumps = lastLets = 0;
            burst.clear();
        }
        let mode = "calm";
        if (round) mode = round.wobbleAt(view.t);
        else {
            const k = now % 9;
            mode = k < 6 ? "calm" : k < 7 ? "warn" : "red";
        }
        const blink = mode === "warn" ? (Math.sin(now * 16) > 0 ? 1 : 0.35) : 1;
        lamp.tint.copy(LIGHTS[mode]);
        lamp.strength.value = (mode === "calm" ? 0.7 : 1.4) * blink;

        for (let i = 0; i < 8; i++) {
            if (i >= n) {
                balloons.setMatrixAt(i, zero);
                handles.setMatrixAt(i, zero);
                bulbs.setMatrixAt(i, zero);
                continue;
            }
            const sl = slots[i];
            let target;
            let isSelf = false;
            let popAt = null;
            if (round) {
                const id = round.players[i];
                isSelf = Boolean(round.self && round.self.id === id);
                target = round.airOf(id);
                popAt = round.poppedAt(id);
            } else {
                // Attract: balloons breathe up and down out of step.
                target = 35 + 30 * (0.5 + 0.5 * Math.sin(now * 0.9 + i * 1.3));
            }
            // Our own balloon follows every pump; the others glide.
            const was = shown[i];
            shown[i] = isSelf ? target : approach(shown[i], target, 6, dt);
            if (round && !isSelf && shown[i] > lastAir[i] + 0.4) stroke[i] = 1;
            if (!round && Math.sin(now * 5 + i) > 0.97) stroke[i] = 1;
            lastAir[i] = shown[i];
            const post = i % 2 ? POST_HIGH : POST_LOW;
            const f = fwd(sl, 0.55 + 0.55);
            const fPump = fwd(sl, 0.55);
            if (popAt != null && !popped[i]) {
                popped[i] = true;
                const r = balloonRadius(was);
                burst.emit(now, {
                    x: f.x,
                    y: post + r * 1.1,
                    z: f.z,
                    ring: r * 0.6,
                    count: 40,
                    speed: 5,
                    up: 4,
                    colors: [ACCENTS[i % 8], PAINT.white, PAINT.sun],
                    life: 1.3,
                    size: 0.16,
                });
                // Rubber scraps: a few big pieces in the balloon's colour.
                burst.emit(now, {
                    x: f.x,
                    y: post + r,
                    z: f.z,
                    count: 8,
                    speed: 2.5,
                    up: 2,
                    colors: [ACCENTS[i % 8]],
                    life: 1.1,
                    size: 0.26,
                });
            }
            const r = balloonRadius(shown[i]);
            if (popped[i]) balloons.setMatrixAt(i, zero);
            else {
                // Near its pop size it trembles.
                const near = round ? shown[i] / round.popAirOf(i) : 0;
                const shake =
                    near > 0.82
                        ? (near - 0.82) * 0.25 * Math.sin(now * 40 + i)
                        : 0;
                const sway = 0.06 * Math.sin(now * 1.7 + i * 2.1);
                q.setFromAxisAngle(
                    p.set(Math.cos(sl.h), 0, -Math.sin(sl.h)),
                    sway
                );
                balloons.setMatrixAt(
                    i,
                    m.compose(
                        p.set(f.x, post - 0.02, f.z),
                        q,
                        s.set(r * (1 + shake), r * (1 - shake), r * (1 + shake))
                    )
                );
            }
            // Handle stroke.
            stroke[i] = Math.max(0, stroke[i] - dt * 7);
            const down =
                Math.sin(Math.min(1, stroke[i]) * Math.PI * 0.5) * 0.28;
            q.setFromAxisAngle(up, sl.h);
            handles.setMatrixAt(
                i,
                m.compose(
                    p.set(fPump.x, 0.72 - down, fPump.z),
                    q,
                    s.set(1, 1, 1)
                )
            );
            // Bulb on the pump.
            const b = mode === "calm" ? 0.08 : 0.12;
            bulbs.setMatrixAt(
                i,
                m.compose(
                    p.set(
                        fPump.x + Math.cos(sl.h) * 0.24,
                        0.16,
                        fPump.z - Math.sin(sl.h) * 0.24
                    ),
                    q.identity(),
                    s.set(b / 0.1, b / 0.1, b / 0.1)
                )
            );
            bulbs.setColorAt(i, c.copy(LIGHTS[mode]).multiplyScalar(blink));
        }
        // Our own pumps: a stroke each, a puff out of the nozzle on red.
        if (round && round.self) {
            const j = round.self.slot;
            const sl = slots[j];
            if (round.local.pumps !== lastPumps) {
                stroke[j] = 1;
                lastPumps = round.local.pumps;
            }
            if (round.local.lets !== lastLets) {
                lastLets = round.local.lets;
                stroke[j] = 1;
                const f = fwd(sl, 1.1);
                const post = j % 2 ? POST_HIGH : POST_LOW;
                burst.emit(now, {
                    x: f.x,
                    y: post,
                    z: f.z,
                    count: 6,
                    speed: 1.4,
                    up: 1,
                    colors: [PAINT.white, PAINT.cloudShade],
                    life: 0.6,
                    size: 0.14,
                    gravity: -0.4,
                });
            }
        }
        balloons.instanceMatrix.needsUpdate = true;
        handles.instanceMatrix.needsUpdate = true;
        bulbs.instanceMatrix.needsUpdate = true;
        if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
        burst.update(now);
    }

    return {
        group,
        update,
        facts: () => countArena(group),
        dispose() {
            group.traverse((o) => {
                if (o.isMesh) {
                    o.geometry.dispose();
                    if (o.material !== pumpMat) o.material.dispose();
                }
            });
            pumpMat.dispose();
        },
    };
}

export default {
    id: "pump-pop",
    title: "Pump Pop",
    how: "Mash Pump to blow up your balloon. Stop on red!",
    kind: "score",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: false, jump: false, action: "Pump" },
    build,
    start,
};
