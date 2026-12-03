// Quick Draw: players stand on pedestals facing a big lamp. Five rounds:
// after a seeded wait the lamp turns green (GO) and the fastest press wins
// the round. From round three the lamp also flickers a fake colour first;
// pressing before GO, on a fake or not, costs points for that round.
//
// Everything the lamp does is a pure function of the seed and T. Each
// screen judges only its own player's press and sends one event per round:
// { type: "react", t, r, ms } or { type: "fault", t, r }. Points per round
// come from the rank among the reactions received.
import { createRandom } from "../rng.js";
import { scoreStandings, wireTime } from "./contract.js";
import { arcSlots, byId, findSelf } from "./b-sim.js";
import {
    countArena,
    createBurst,
    frameClock,
    glowInstances,
    glowUniform,
    merge,
    vertexSurface,
} from "./b-kit.js";

export const ROUNDS = 5;
/** Seconds after GO in which a press counts. */
export const REACT = 1.3;
/** Seconds between a round's end and the next round's start. */
const GAP = 0.7;
const FIRST = 0.6;
const FAKE_LIFE = 0.32;
/** Points by rank among the round's reactions; a fault costs FAULT. */
export const POINTS = [5, 3, 2, 1];
export const FAULT = -2;
export const PEDESTAL_TOP = 0.3;
const PEDESTAL_R = 0.48;
const SECONDS = 25;

/** The lamp's whole show for a seed: rounds with start, GO, end, fakes. */
export function schedule(seed) {
    const rng = createRandom(seed >>> 0).fork("quick-draw");
    const rounds = [];
    let s = FIRST;
    for (let r = 0; r < ROUNDS; r++) {
        const fakesN = r < 2 ? 0 : r === 2 ? 1 : r === 3 ? rng.int(1, 2) : 2;
        const wait = fakesN ? rng.range(2.0, 2.8) : rng.range(1.2, 2.6);
        const go = s + wait;
        const fakes = [];
        const a = s + 0.35;
        const b = go - 0.5;
        const part = (b - a) / Math.max(1, fakesN);
        for (let k = 0; k < fakesN; k++) {
            const at =
                a +
                part * k +
                rng.range(0, Math.max(0, part - FAKE_LIFE - 0.12));
            fakes.push({
                at,
                until: at + FAKE_LIFE,
                hue: rng.int(0, FAKE_HUES.length - 1),
            });
        }
        rounds.push({ r, start: s, go, end: go + REACT, fakes });
        s = go + REACT + GAP;
    }
    return { rounds, end: rounds[ROUNDS - 1].end + 0.4 };
}

/** The fake colours (never green): coral, grape, sky. */
export const FAKE_HUES = ["coral", "grape", "sky"];

/**
 * What the lamp shows at T: { r, mode, fake } where mode is "pre" (before
 * the first round), "wait", "fake", "go", "gap" (between rounds) or "done".
 */
export function lampAt(sched, t) {
    if (t < sched.rounds[0].start) return { r: -1, mode: "pre" };
    for (const round of sched.rounds) {
        if (t < round.start) return { r: round.r - 1, mode: "gap" };
        if (t < round.go) {
            const fake = round.fakes.find((f) => t >= f.at && t < f.until);
            return fake
                ? { r: round.r, mode: "fake", fake }
                : { r: round.r, mode: "wait" };
        }
        if (t < round.end) return { r: round.r, mode: "go" };
    }
    return { r: ROUNDS - 1, mode: "done" };
}

/** Points per player for one round from its entries (pure, order-free). */
export function roundPoints(entries) {
    // entries: Map id -> { kind: "react"|"fault", ms }
    const out = new Map();
    const reacts = [];
    for (const [id, e] of entries) {
        if (e.kind === "fault") out.set(id, FAULT);
        else reacts.push({ id, ms: e.ms });
    }
    reacts.sort((a, b) => a.ms - b.ms || byId(a.id, b.id));
    for (const r of reacts) {
        // Equal times share the better rank.
        const rank = reacts.findIndex((o) => o.ms === r.ms);
        out.set(r.id, POINTS[Math.min(rank, POINTS.length - 1)]);
    }
    return out;
}

function start(setup) {
    const players = [...setup.players];
    const sched = schedule(setup.seed);
    const slots = arcSlots(players.length);
    // entries[r]: Map id -> { kind, t, ms }
    const entries = Array.from({ length: ROUNDS }, () => new Map());
    const mine = new Array(ROUNDS).fill(null);
    let self = null;

    function record(from, ev) {
        if (!players.includes(from) || !ev) return false;
        const r = ev.r;
        if (!Number.isInteger(r) || r < 0 || r >= ROUNDS) return false;
        const t = Number(ev.t);
        if (!Number.isFinite(t)) return false;
        let entry;
        if (ev.type === "fault") entry = { kind: "fault", t, ms: 0 };
        else if (ev.type === "react") {
            const ms = Math.round(Number(ev.ms));
            if (!Number.isFinite(ms) || ms < 0 || ms > REACT * 1000)
                return false;
            entry = { kind: "react", t, ms };
        } else return false;
        const old = entries[r].get(from);
        // One result per player per round, whatever order events arrive in:
        // the earliest wins; at the same t a fault wins.
        if (old && (old.t < t || (old.t === t && old.kind === "fault")))
            return false;
        entries[r].set(from, entry);
        return true;
    }

    function totals() {
        const sum = new Map(players.map((id) => [id, 0]));
        for (let r = 0; r < ROUNDS; r++) {
            for (const [id, p] of roundPoints(entries[r]))
                sum.set(id, sum.get(id) + p);
        }
        return sum;
    }

    const round = {
        schedule: sched,
        players,
        entries,
        mine,
        get self() {
            return self;
        },
        seconds: SECONDS,
        spawn(slot) {
            const s = slots[Math.min(slot, slots.length - 1)];
            return { x: s.x, z: s.z, h: s.h };
        },
        step(t, dt, me, input) {
            if (!self) self = findSelf(setup, me, slots);
            if (self && me) me.score = totals().get(self.id) ?? 0;
            if (!input?.actionPressed) return [];
            const lamp = lampAt(sched, t);
            if (
                lamp.mode !== "wait" &&
                lamp.mode !== "fake" &&
                lamp.mode !== "go"
            )
                return [];
            const r = lamp.r;
            if (mine[r]) return [];
            let ev;
            if (lamp.mode === "go") {
                const ms = Math.max(
                    0,
                    Math.round((t - sched.rounds[r].go) * 1000)
                );
                ev = { type: "react", t: wireTime(t), r, ms };
                mine[r] = { kind: "react", ms, at: t };
            } else {
                ev = { type: "fault", t: wireTime(t), r };
                mine[r] = {
                    kind: "fault",
                    ms: 0,
                    at: t,
                    onFake: lamp.mode === "fake",
                };
            }
            if (self) {
                record(self.id, ev);
                if (me) me.score = totals().get(self.id) ?? 0;
            }
            return [ev];
        },
        groundAt(t, x, z) {
            for (let i = 0; i < players.length; i++) {
                const s = slots[i];
                if ((x - s.x) ** 2 + (z - s.z) ** 2 < PEDESTAL_R * PEDESTAL_R)
                    return PEDESTAL_TOP;
            }
            return x * x + z * z <= 25 ? 0 : null;
        },
        receive(from, ev) {
            record(from, ev);
        },
        over(t) {
            return t >= sched.end;
        },
        /** Who won round r (best reaction), or null; for the lamp. */
        winnerOf(r) {
            let best = null;
            for (const [id, e] of entries[r]) {
                if (e.kind !== "react") continue;
                if (
                    !best ||
                    e.ms < best.ms ||
                    (e.ms === best.ms && byId(id, best.id) < 0)
                )
                    best = { id, ms: e.ms };
            }
            return best;
        },
        totals,
        standings() {
            return scoreStandings(players, totals());
        },
    };
    return round;
}

// ------------------------------------------------------------------ build

const RIG_Z = -3.3; // the lamp rig's stand
const LAMP_Y = 3.3;
const LAMP_R = 1.45;

function build(kit) {
    const { THREE, PAINT, ACCENTS } = kit;
    const group = new THREE.Group();
    group.name = "quick-draw";
    const clock = frameClock();

    // 1. The rig: a stand, a ring frame round the lamp, side fins, a base.
    const T = THREE;
    const L = { y: LAMP_Y, z: RIG_Z }; // the lamp's centre
    const rig = merge(kit, [
        [
            new T.CylinderGeometry(1.5, 1.7, 0.35, 28),
            PAINT.woodDark,
            { y: 0.175, z: RIG_Z },
        ],
        [
            new T.CylinderGeometry(1.35, 1.5, 0.12, 28),
            PAINT.sun,
            { y: 0.41, z: RIG_Z },
        ],
        [
            new T.CylinderGeometry(0.22, 0.3, LAMP_Y - 0.4, 12),
            PAINT.steelDark,
            { y: (LAMP_Y - 0.4) / 2 + 0.4, z: RIG_Z - 0.3 },
        ],
        [
            new T.TorusGeometry(LAMP_R + 0.12, 0.2, 10, 40),
            PAINT.coral,
            { ...L },
        ],
        [
            new T.CylinderGeometry(LAMP_R + 0.1, LAMP_R + 0.25, 0.32, 40),
            PAINT.ink,
            { y: L.y, z: L.z - 0.18, rx: Math.PI / 2 },
        ],
        // Fins: two zig blades either side, like a cartoon "zap".
        [
            new T.BoxGeometry(0.9, 0.34, 0.16),
            PAINT.sun,
            { x: -LAMP_R - 0.7, y: L.y + 0.25, z: L.z, rz: 0.35 },
        ],
        [
            new T.BoxGeometry(0.9, 0.34, 0.16),
            PAINT.sun,
            { x: LAMP_R + 0.7, y: L.y + 0.25, z: L.z, rz: -0.35 },
        ],
        [
            new T.BoxGeometry(0.7, 0.28, 0.16),
            PAINT.sun,
            { x: -LAMP_R - 0.62, y: L.y - 0.3, z: L.z, rz: -0.3 },
        ],
        [
            new T.BoxGeometry(0.7, 0.28, 0.16),
            PAINT.sun,
            { x: LAMP_R + 0.62, y: L.y - 0.3, z: L.z, rz: 0.3 },
        ],
        // The round-counter bar under the lamp.
        [
            new T.BoxGeometry(2.7, 0.46, 0.3),
            PAINT.ink,
            { y: L.y - LAMP_R - 0.55, z: L.z },
        ],
    ]);
    const rigMesh = new THREE.Mesh(
        rig,
        vertexSurface(kit, { pattern: "none" })
    );
    rigMesh.castShadow = rigMesh.receiveShadow = true;
    group.add(rigMesh);

    // 2. The lamp face: one glowing disc whose colour is the game's voice.
    const lamp = glowUniform(kit, PAINT.cream, 0.3);
    const face = new THREE.Mesh(
        new THREE.CircleGeometry(LAMP_R, 48),
        lamp.material
    );
    face.position.set(0, LAMP_Y, RIG_Z + 0.001);
    group.add(face);
    // A dome over it so it reads as a bulb from the side too.
    // (Same material: the dome is the face, drawn as a flattened sphere.)
    const dome = new THREE.SphereGeometry(
        LAMP_R,
        40,
        12,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2
    );
    dome.rotateX(Math.PI / 2);
    dome.scale(1, 1, 0.35);
    face.geometry.dispose();
    face.geometry = dome;

    // 3. Pedestals with their press post (one instanced draw, 8 slots).
    const pedestalGeo = merge(kit, [
        [
            new T.CylinderGeometry(0.45, 0.52, PEDESTAL_TOP, 20),
            PAINT.cream,
            { y: PEDESTAL_TOP / 2 },
        ],
        [
            new T.CylinderGeometry(0.47, 0.47, 0.06, 20),
            PAINT.woodDark,
            { y: PEDESTAL_TOP - 0.02 },
        ],
        [
            new T.CylinderGeometry(0.07, 0.09, 0.62, 10),
            PAINT.steelDark,
            { y: PEDESTAL_TOP + 0.31, z: -0.6 },
        ],
        [
            new T.CylinderGeometry(0.2, 0.22, 0.12, 16),
            PAINT.ink,
            { y: PEDESTAL_TOP + 0.66, z: -0.6 },
        ],
    ]);
    const pedestals = new THREE.InstancedMesh(
        pedestalGeo,
        vertexSurface(kit, {
            pattern: "stripes",
            patternColor: 0xeeeeee,
            scale: 6,
        }),
        8
    );
    pedestals.castShadow = pedestals.receiveShadow = true;
    group.add(pedestals);

    // 4. Press buttons: a big cap per pedestal in the slot's colour.
    const buttonGeo = new THREE.SphereGeometry(
        0.19,
        18,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2
    );
    buttonGeo.scale(1, 0.75, 1);
    const buttons = new THREE.InstancedMesh(
        buttonGeo,
        kit.look.surface({ color: 0xffffff, pattern: "none" }),
        8
    );
    buttons.castShadow = true;
    group.add(buttons);

    // 5. Bulbs: 5 round counters on the rig + 8 result bulbs on the posts.
    const bulbs = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 14, 8),
        glowInstances(kit, 1.1),
        ROUNDS + 8
    );
    group.add(bulbs);

    // 6. A ray burst ring behind the lamp that flares on GO.
    const rayGeo = new THREE.BufferGeometry();
    {
        const N = 16;
        const pos = [];
        for (let i = 0; i < N; i++) {
            const a0 = (i / N) * Math.PI * 2;
            const a1 = a0 + (Math.PI * 2) / N / 2.2;
            const am = (a0 + a1) / 2;
            const r0 = 1.0;
            const r1 = 1.75;
            pos.push(
                Math.cos(a0) * r0,
                Math.sin(a0) * r0,
                0,
                Math.cos(am) * r1,
                Math.sin(am) * r1,
                0,
                Math.cos(a1) * r0,
                Math.sin(a1) * r0,
                0
            );
        }
        rayGeo.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(pos, 3)
        );
        rayGeo.computeVertexNormals();
        rayGeo.scale(LAMP_R, LAMP_R, 1);
    }
    const rays = glowUniform(kit, PAINT.leaf, 1.4);
    rays.material.side = THREE.DoubleSide;
    const rayMesh = new THREE.Mesh(rayGeo, rays.material);
    rayMesh.position.set(0, LAMP_Y, RIG_Z - 0.25);
    group.add(rayMesh);

    // 7. Particles: confetti for wins, sparks on GO, smoke on faults.
    const burst = createBurst(kit, { max: 120, size: 0.1 });
    group.add(burst.mesh);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const GREEN = new THREE.Color(PAINT.leaf);
    const DIM = new THREE.Color(0xfff0c8);
    const FAKES = FAKE_HUES.map((k) => new THREE.Color(PAINT[k]));

    let laidFor = -1;
    let slots = arcSlots(8);
    const press = new Float32Array(8); // button sink 0..1
    let seen = { key: "", mine: [] }; // which results we already celebrated
    let lastMode = "";
    let lastR = -2;

    function layout(n) {
        if (n === laidFor) return;
        laidFor = n;
        slots = arcSlots(n);
        for (let i = 0; i < 8; i++) {
            if (i >= n) {
                pedestals.setMatrixAt(i, zero);
                continue;
            }
            const sl = slots[i];
            // The geometry's post points down local -z; turn it to the rig.
            q.setFromAxisAngle(p.set(0, 1, 0), sl.h + Math.PI);
            pedestals.setMatrixAt(
                i,
                m.compose(p.set(sl.x, 0, sl.z), q, s.set(1, 1, 1))
            );
            buttons.setColorAt(i, c.set(ACCENTS[i % 8]));
        }
        pedestals.instanceMatrix.needsUpdate = true;
        if (buttons.instanceColor) buttons.instanceColor.needsUpdate = true;
    }
    // Colours exist before the first draw.
    for (let i = 0; i < 8; i++) buttons.setColorAt(i, c.set(ACCENTS[i]));
    for (let i = 0; i < ROUNDS + 8; i++) bulbs.setColorAt(i, c.set(0x555566));

    function forward(sl, d) {
        // Toward the rig along the slot's heading.
        return { x: sl.x + Math.sin(sl.h) * d, z: sl.z + Math.cos(sl.h) * d };
    }

    function update(view) {
        const dt = clock(view.now);
        const round =
            view.phase === "idle" || view.phase === "gather"
                ? null
                : view.round;
        const n = round ? round.players.length : 8;
        layout(n);
        const now = view.now;
        let lampColor = DIM;
        let lampGlow = 0.25;
        let rayK = 0;
        const roundColors = new Array(ROUNDS).fill(null);
        let current = -1;
        const results = new Array(8).fill(null); // per slot: "win" | "ok" | "fault"

        if (!round) {
            // Attract: the lamp cycles the accents, the counter chases.
            const k = now * 0.6;
            const i = Math.floor(k) % ACCENTS.length;
            c.set(ACCENTS[i]).lerp(
                DIM,
                0.25 + 0.25 * Math.cos((k % 1) * Math.PI * 2)
            );
            lampColor = c.clone();
            lampGlow = 0.6 + 0.4 * Math.sin(now * 3);
            rayK = 0.35 + 0.15 * Math.sin(now * 2);
            rays.tint.copy(lampColor);
            current = Math.floor(now * 3) % ROUNDS;
            for (let r = 0; r < ROUNDS; r++)
                roundColors[r] = r === current ? ACCENTS[(i + r) % 8] : null;
            for (let j = 0; j < 8; j++)
                results[j] = Math.floor(now * 2 + j) % 4 === 0 ? "ok" : null;
        } else {
            const t = view.t;
            const lamp = lampAt(round.schedule, t);
            current = lamp.r;
            if (lamp.mode === "wait") {
                lampColor = DIM;
                lampGlow = 0.15 + 0.05 * Math.sin(t * 9);
            } else if (lamp.mode === "fake") {
                const f = lamp.fake;
                const k = (t - f.at) / (f.until - f.at);
                lampColor = FAKES[f.hue];
                lampGlow = 1.2 * (Math.sin(k * Math.PI * 3) > -0.2 ? 1 : 0.2);
            } else if (lamp.mode === "go") {
                const k = (t - round.schedule.rounds[lamp.r].go) / REACT;
                lampColor = GREEN;
                lampGlow = 1.6 - 0.6 * k;
                rayK = 1 - 0.5 * k;
                rays.tint.copy(GREEN);
            } else if (lamp.mode === "gap" || lamp.mode === "done") {
                const w = lamp.r >= 0 ? round.winnerOf(lamp.r) : null;
                const slot = w ? round.players.indexOf(w.id) : -1;
                // The lamp rests; the winner's colour spins round it.
                lampColor = DIM;
                lampGlow = 0.2;
                rayK = slot >= 0 ? 0.55 + 0.1 * Math.sin(t * 10) : 0;
                if (slot >= 0) rays.tint.set(ACCENTS[slot % 8]);
            } else if (lamp.mode === "pre") {
                // Intro countdown: three blinks.
                lampGlow = t < 0 && t * 2 - Math.floor(t * 2) < 0.5 ? 0.7 : 0.2;
                lampColor = DIM;
            }
            for (let r = 0; r < ROUNDS; r++) {
                const done =
                    r < current ||
                    (r === current &&
                        (lamp.mode === "gap" || lamp.mode === "done"));
                if (done) {
                    const w = round.winnerOf(r);
                    const slot = w ? round.players.indexOf(w.id) : -1;
                    roundColors[r] =
                        slot >= 0 ? ACCENTS[slot % 8] : PAINT.steel;
                } else if (r === current)
                    roundColors[r] = Math.sin(t * 12) > 0 ? PAINT.cream : null;
            }
            // Per-slot results for the current round.
            if (current >= 0) {
                const entries = round.entries[current];
                const w = round.winnerOf(current);
                for (let j = 0; j < round.players.length; j++) {
                    const id = round.players[j];
                    let e = entries.get(id);
                    if (
                        !e &&
                        round.self &&
                        round.self.slot === j &&
                        round.mine[current]
                    )
                        e = round.mine[current];
                    if (!e) continue;
                    results[j] =
                        e.kind === "fault"
                            ? "fault"
                            : w && w.id === id && lamp.mode !== "go"
                            ? "win"
                            : "ok";
                }
            }
            // Bursts on what just happened.
            const key = `${lamp.r}:${lamp.mode}`;
            if (key !== lastMode) {
                if (lamp.mode === "go") {
                    burst.emit(now, {
                        x: 0,
                        y: LAMP_Y,
                        z: RIG_Z + 0.4,
                        count: 26,
                        speed: 4.5,
                        up: 3,
                        colors: [PAINT.leaf, PAINT.sun, PAINT.white],
                        life: 0.9,
                        size: 0.13,
                    });
                }
                if (
                    (lamp.mode === "gap" || lamp.mode === "done") &&
                    lastR === lamp.r
                ) {
                    const w = round.winnerOf(lamp.r);
                    const slot = w ? round.players.indexOf(w.id) : -1;
                    if (slot >= 0) {
                        const sl = slots[slot];
                        burst.emit(now, {
                            x: sl.x,
                            y: 1.4,
                            z: sl.z,
                            count: 30,
                            speed: 2.2,
                            up: 5,
                            colors: [ACCENTS[slot % 8], PAINT.sun, PAINT.white],
                            life: 1.3,
                            size: 0.1,
                        });
                    }
                }
                lastMode = key;
                lastR = lamp.r;
            }
        }

        // Faults and presses as they arrive.
        const pressKey = round
            ? round.schedule.rounds.length + ":" + current
            : "idle";
        if (pressKey !== seen.key) seen = { key: pressKey, mine: [] };
        for (let j = 0; j < 8; j++) {
            const r = results[j];
            const target = r ? 1 : 0;
            press[j] = target
                ? Math.min(1, press[j] + dt * 14)
                : Math.max(0, press[j] - dt * 4);
            if (round && r && !seen.mine[j] && j < n) {
                seen.mine[j] = true;
                const sl = slots[j];
                const f = forward(sl, 0.6);
                if (r === "fault")
                    burst.emit(now, {
                        x: f.x,
                        y: PEDESTAL_TOP + 0.75,
                        z: f.z,
                        count: 10,
                        speed: 0.8,
                        up: 2,
                        colors: [PAINT.steelDark, PAINT.steel, PAINT.coral],
                        life: 0.8,
                        size: 0.12,
                        gravity: -0.2,
                    });
                else
                    burst.emit(now, {
                        x: f.x,
                        y: PEDESTAL_TOP + 0.75,
                        z: f.z,
                        count: 8,
                        speed: 1.2,
                        up: 2.5,
                        colors: [ACCENTS[j % 8], PAINT.white],
                        life: 0.6,
                        size: 0.07,
                    });
            }
        }

        // Lamp, rays.
        lamp.tint.copy(lampColor);
        lamp.strength.value = lampGlow;
        rayMesh.visible = rayK > 0.01;
        const pulse = 1 + 0.08 * Math.sin(now * 14);
        rayMesh.scale.setScalar(Math.max(0.01, (0.85 + 0.35 * rayK) * pulse));
        rayMesh.rotation.z = now * 0.6;
        rays.strength.value = 0.6 + 1.2 * rayK;

        // Buttons sink when pressed; bulbs show rounds and results.
        for (let j = 0; j < 8; j++) {
            if (j >= n) {
                buttons.setMatrixAt(j, zero);
                bulbs.setMatrixAt(ROUNDS + j, zero);
                continue;
            }
            const sl = slots[j];
            const f = forward(sl, 0.6);
            buttons.setMatrixAt(
                j,
                m.compose(
                    p.set(f.x, PEDESTAL_TOP + 0.72 - press[j] * 0.08, f.z),
                    q.identity(),
                    s.set(1, 1 - press[j] * 0.35, 1)
                )
            );
            const r = results[j];
            const col =
                r === "fault"
                    ? PAINT.coral
                    : r === "win"
                    ? PAINT.sun
                    : r === "ok"
                    ? PAINT.leaf
                    : 0x3a3850;
            const big = r === "win" ? 0.14 + 0.03 * Math.sin(now * 12) : 0.1;
            // Result bulb on a little stalk side of the post.
            const side = { x: f.x + Math.cos(sl.h) * 0.0, z: f.z };
            bulbs.setMatrixAt(
                ROUNDS + j,
                m.compose(
                    p.set(side.x, PEDESTAL_TOP + 0.92, side.z),
                    q.identity(),
                    s.set(big, big, big)
                )
            );
            bulbs.setColorAt(ROUNDS + j, c.set(col));
        }
        for (let r = 0; r < ROUNDS; r++) {
            const x = (r - (ROUNDS - 1) / 2) * 0.48;
            const col = roundColors[r];
            const sz = col ? 0.17 : 0.13;
            bulbs.setMatrixAt(
                r,
                m.compose(
                    p.set(x, LAMP_Y - LAMP_R - 0.55, RIG_Z + 0.16),
                    q.identity(),
                    s.set(sz, sz, sz * 0.6)
                )
            );
            bulbs.setColorAt(r, c.set(col ?? 0x3a3850));
        }
        buttons.instanceMatrix.needsUpdate = true;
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
                    o.material.dispose();
                }
            });
        },
    };
}

export default {
    id: "quick-draw",
    title: "Quick Draw",
    how: "Press when the lamp turns green. Not before, not on a fake.",
    kind: "score",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: false, jump: false, action: "Press" },
    build,
    start,
};
