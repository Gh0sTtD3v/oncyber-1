// Shadow Drop: soft shadows bloom on the stage, grow, and something heavy
// slams down on each (a puffy cushion, a jelly block, a beach ball, an
// iron weight). Anyone under it at the slam is squashed flat and knocked
// off. Drops get bigger and come faster; there is always open floor.
//
// The drops are a pure function of the seed: every screen draws the same
// ones. Each screen judges only its own player and sends { type: "out", t }.
import { createRandom } from "../rng.js";
import { survivalStandings, wireTime } from "./contract.js";
import { clamp, findSelf, lerp } from "./b-sim.js";
import {
    countArena,
    createBurst,
    merge,
    squircle,
    vertexSurface,
} from "./b-kit.js";

export const SECONDS = 35;
/** Seconds an object takes to fall from the sky before it lands. */
export const FALL = 0.45;
/** Seconds after landing in which anyone under it is squashed. */
export const HIT = 0.15;
/** Seconds it rests on the stage (nobody walks through it). */
export const REST = 0.75;
/** Seconds it takes to leave. */
export const LEAVE = 0.35;
/** A player's centre this far inside a footprint's edge still escapes. */
export const GRACE = -0.1;
/** At least this share of the stage is open at every slam. */
export const SAFE_SHARE = 0.4;
export const KINDS = ["cushion", "jelly", "ball", "weight"];
const STAGE = 4.6; // drops' centres and safe-share sampling stay inside this
const PLAYER_R = 0.35;
const DROP_FROM = 9;

const GRID = (() => {
    const pts = [];
    for (let x = -STAGE; x <= STAGE; x += 0.3)
        for (let z = -STAGE; z <= STAGE; z += 0.3)
            if (x * x + z * z <= STAGE * STAGE) pts.push([x, z]);
    return pts;
})();

/** Share of the stage that `drops` leave uncovered. */
export function openShare(drops) {
    if (!drops.length) return 1;
    let free = 0;
    for (const [x, z] of GRID) {
        if (
            !drops.some(
                (d) => (x - d.x) ** 2 + (z - d.z) ** 2 < (d.r + PLAYER_R) ** 2
            )
        )
            free++;
    }
    return free / GRID.length;
}

/**
 * Every drop of a round: { id, at (landing T), warn (seconds the shadow
 * shows first), x, z, r (footprint radius), kind }. Waves come faster,
 * bigger and more crowded as T goes on.
 */
export function makeDrops(seed, seconds = SECONDS) {
    const rng = createRandom(seed >>> 0).fork("shadow-drop");
    const drops = [];
    let t = 0.6;
    let wave = 0;
    for (;;) {
        const k = clamp((t - 1) / (seconds - 10), 0, 1);
        const warn = lerp(1.7, 1.05, k);
        if (t + warn > seconds - 0.8) break;
        const n = clamp(1 + Math.floor(k * 3.2 + rng.next() * 0.9), 1, 4);
        const kind0 = rng.int(0, 3);
        for (let i = 0; i < n; i++) {
            const at = t + warn + i * 0.14;
            const r = lerp(1.2, 1.8, k) * rng.range(0.88, 1.12);
            for (let tries = 0; tries < 14; tries++) {
                const a = rng.range(0, Math.PI * 2);
                const d = (STAGE - 0.3) * Math.sqrt(rng.next());
                const cand = {
                    id: drops.length,
                    at: Math.round(at * 1000) / 1000,
                    warn: Math.round(warn * 1000) / 1000,
                    x: Math.round(Math.sin(a) * d * 1000) / 1000,
                    z: Math.round(Math.cos(a) * d * 1000) / 1000,
                    r: Math.round(r * 1000) / 1000,
                    kind: (kind0 + i) % KINDS.length,
                    wave,
                };
                if (fits(drops, cand)) {
                    drops.push(cand);
                    break;
                }
            }
        }
        wave++;
        t += lerp(2.1, 1.0, k) * rng.range(0.88, 1.12);
    }
    return drops;
}

// Floor is busy with a drop from 0.6 s before it lands (too late to walk
// out from under it) until it has rested. Any two drops whose busy spans
// overlap count together, so every such window keeps SAFE_SHARE open.
const BUSY = 0.6 + REST;

function fits(drops, cand) {
    const near = drops.filter((d) => Math.abs(d.at - cand.at) < BUSY);
    for (const d of near) {
        if (
            Math.abs(d.at - cand.at) < 0.8 &&
            Math.hypot(d.x - cand.x, d.z - cand.z) < 0.55 * (d.r + cand.r)
        )
            return false;
    }
    const all = [...near, cand];
    const starts = all.filter((d) => d.at <= cand.at).map((d) => d.at);
    for (const s of starts) {
        const set = all.filter((d) => d.at >= s && d.at < s + BUSY);
        if (openShare(set) < SAFE_SHARE) return false;
    }
    return true;
}

/** The drops whose shadow shows, or that are falling or resting, at T. */
export function activeDrops(drops, t) {
    const out = [];
    for (const d of drops) {
        if (t >= d.at - d.warn && t < d.at + REST + LEAVE) out.push(d);
    }
    return out;
}

/** Spawn ring for players who move: up to 8 round the middle, facing -z. */
function ringSpawn(slot, n) {
    const count = Math.max(1, n);
    const a = (slot / count) * Math.PI * 2 + Math.PI / count;
    const rad = count === 1 ? 0 : 2.4;
    return { x: Math.sin(a) * rad, z: Math.cos(a) * rad, h: Math.PI };
}

function start(setup) {
    const players = [...setup.players];
    const drops = makeDrops(setup.seed);
    const outs = new Map();
    const spawnSlots = players.map((_, i) => ringSpawn(i, players.length));
    let self = null;
    let squash = null; // { at, x, z, dx, dz, flung }

    function record(from, ev) {
        if (!players.includes(from) || !ev || ev.type !== "out") return;
        const t = Number(ev.t);
        if (!Number.isFinite(t) || t < 0 || t > SECONDS + 1) return;
        const old = outs.get(from);
        if (old == null || t < old) outs.set(from, t);
    }

    const round = {
        drops,
        players,
        outs,
        seconds: SECONDS,
        get self() {
            return self;
        },
        spawn(slot) {
            return { ...spawnSlots[Math.min(slot, spawnSlots.length - 1)] };
        },
        /** What a careful player can see coming: shadows and resting objects. */
        threats(t) {
            return drops.filter((d) => t >= d.at - d.warn && t < d.at + REST);
        },
        step(t, dt, me, input) {
            if (!self) self = findSelf(setup, me, spawnSlots);
            if (me.out) {
                // Squashed flat for a moment, then knocked off the stage.
                if (squash && !squash.flung) {
                    if (t - squash.at < 0.55) {
                        me.vx = me.vz = 0;
                    } else {
                        squash.flung = true;
                        me.vx = squash.dx * 6;
                        me.vz = squash.dz * 6;
                        me.vy = 7.5;
                        me.grounded = false;
                        me.stun = 5;
                    }
                }
                return [];
            }
            let hitBy = null;
            for (const d of drops) {
                if (t < d.at || t >= d.at + REST) continue;
                const dx = me.x - d.x;
                const dz = me.z - d.z;
                const dist = Math.hypot(dx, dz);
                if (t < d.at + HIT) {
                    if (dist < d.r + GRACE && me.y < 1.8) hitBy = d;
                } else if (dist < d.r + PLAYER_R && dist > 1e-6) {
                    // Resting: push out to its edge.
                    const k = (d.r + PLAYER_R) / dist;
                    me.x = d.x + dx * k;
                    me.z = d.z + dz * k;
                }
            }
            const fell = me.y < -2.5;
            if (!hitBy && !fell) return [];
            me.out = true;
            me.outAt = wireTime(t);
            me.stun = fell ? 5 : 0.55;
            let dx = me.x - (hitBy ? hitBy.x : 0);
            let dz = me.z - (hitBy ? hitBy.z : 0);
            const len = Math.hypot(dx, dz);
            if (len < 0.05) {
                dx = me.x || 0.6;
                dz = me.z || 0.8;
            }
            const l2 = Math.hypot(dx, dz) || 1;
            squash = {
                at: t,
                x: me.x,
                z: me.z,
                dx: dx / l2,
                dz: dz / l2,
                flung: fell,
            };
            const ev = { type: "out", t: wireTime(t) };
            if (self) record(self.id, ev);
            return [ev];
        },
        groundAt(t, x, z) {
            return x * x + z * z <= 25 ? 0 : null;
        },
        receive(from, ev) {
            record(from, ev);
        },
        over(t) {
            if (t >= SECONDS) return true;
            const left = players.filter((id) => !outs.has(id)).length;
            return left === 0 || (players.length > 1 && left <= 1);
        },
        standings() {
            return survivalStandings(players, outs);
        },
    };
    return round;
}

// ------------------------------------------------------------------ build

const DEMO = makeDrops(20261203, 16);
const POOL = 3; // per kind: a wave never repeats a kind, two waves overlap
const SHADOWS = 12;

function beachBall(kit) {
    const { THREE, PAINT } = kit;
    const g = new THREE.SphereGeometry(1, 20, 12).toNonIndexed();
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const bands = [
        PAINT.coral,
        PAINT.white,
        PAINT.sun,
        PAINT.white,
        PAINT.sky,
        PAINT.white,
    ].map((c) => new THREE.Color(c));
    const cap = new THREE.Color(PAINT.white);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 3) {
        let x = 0,
            y = 0,
            z = 0;
        for (let k = 0; k < 3; k++) {
            x += pos.getX(i + k);
            y += pos.getY(i + k);
            z += pos.getZ(i + k);
        }
        const a = Math.atan2(z, x) + Math.PI;
        c.copy(
            Math.abs(y / 3) > 0.86
                ? cap
                : bands[Math.floor((a / (Math.PI * 2)) * 6) % 6]
        );
        for (let k = 0; k < 3; k++) colors.set([c.r, c.g, c.b], (i + k) * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.translate(0, 1, 0);
    return g;
}

function build(kit) {
    const { THREE, PAINT, tsl } = kit;
    const T = THREE;
    const group = new THREE.Group();
    group.name = "shadow-drop";

    // Shadows: soft dark discs that grow (instanced, see-through, no ink).
    const shadowMat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
    });
    {
        const d = tsl.length(tsl.uv().sub(0.5)).mul(2);
        const soft = tsl.float(1).sub(tsl.smoothstep(0.55, 1.0, d));
        shadowMat.colorNode = tsl.color(new THREE.Color(0x1d1838));
        shadowMat.opacityNode = soft.mul(tsl.instanceColor.r).mul(0.92);
        shadowMat.userData.noInk = true;
    }
    const shadowGeo = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
    const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, SHADOWS);
    shadows.position.y = 0.012;
    shadows.frustumCulled = false;
    shadows.renderOrder = 1;
    group.add(shadows);

    // Target rings: exactly where it will land, pulsing faster near the slam.
    const ringMat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
    });
    {
        // Dashes round the ring, antialiased.
        const p = tsl.positionLocal;
        const ang = tsl
            .atan(p.z, p.x)
            .div(Math.PI * 2)
            .add(0.5)
            .mul(18);
        const dash = kit.look.aaStep(0.35, tsl.fract(ang));
        ringMat.colorNode = tsl.instanceColor;
        ringMat.opacityNode = tsl.mix(tsl.float(0.55), tsl.float(1), dash);
        ringMat.userData.noInk = true;
    }
    const ringGeo = new THREE.RingGeometry(0.9, 1, 48, 1).rotateX(-Math.PI / 2);
    const rings = new THREE.InstancedMesh(ringGeo, ringMat, SHADOWS);
    rings.position.y = 0.022;
    rings.frustumCulled = false;
    rings.renderOrder = 2;
    group.add(rings);

    // The four heavy things, footprint radius 1, standing on y = 0.
    const cushion = merge(kit, [
        [
            squircle(kit, {
                w: 20,
                h: 12,
                pxz: 0.3,
                py: 0.7,
                height: 0.42,
                pinch: 0.55,
            }),
            PAINT.pink,
            { y: 0.42 },
        ],
        ...[
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
        ].map(([sx, sz]) => [
            new T.ConeGeometry(0.13, 0.42, 7),
            PAINT.sun,
            { x: sx * 0.93, y: 0.3, z: sz * 0.93, rx: sz * 2.4, rz: -sx * 2.4 },
        ]),
    ]);
    const jelly = merge(kit, [
        [
            squircle(kit, { w: 16, h: 12, pxz: 0.3, py: 0.3, height: 0.7 }),
            PAINT.teal,
            { y: 0.7 },
        ],
        [
            new T.SphereGeometry(0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
            PAINT.cream,
            { y: 1.36, sy: 0.6 },
        ],
        [new T.SphereGeometry(0.2, 10, 6), PAINT.coral, { y: 1.62 }],
    ]);
    const ball = beachBall(kit);
    const weight = merge(kit, [
        [
            new T.CylinderGeometry(0.94, 1, 0.75, 26, 1),
            PAINT.steelDark,
            { y: 0.375 },
        ],
        [
            new T.CylinderGeometry(1.01, 1.01, 0.18, 26, 1, true),
            PAINT.sun,
            { y: 0.4 },
        ],
        [
            new T.CylinderGeometry(0.55, 0.94, 0.35, 26),
            PAINT.steelDark,
            { y: 0.925 },
        ],
        [new T.TorusGeometry(0.42, 0.13, 8, 16), PAINT.steel, { y: 1.3 }],
    ]);
    const kindMeshes = [
        new THREE.InstancedMesh(
            cushion,
            vertexSurface(kit, {
                color: 0xd4d4d4,
                pattern: "dots",
                patternColor: 0xffffff,
                scale: 2.4,
                space: "local",
            }),
            POOL
        ),
        new THREE.InstancedMesh(
            jelly,
            vertexSurface(kit, {
                pattern: "ribs",
                patternColor: 0xdddddd,
                scale: 3,
                space: "local",
            }),
            POOL
        ),
        new THREE.InstancedMesh(ball, vertexSurface(kit, { soft: 0.08 }), POOL),
        new THREE.InstancedMesh(
            weight,
            vertexSurface(kit, {
                pattern: "ribs",
                patternColor: 0xbbbbbb,
                scale: 4,
                space: "local",
            }),
            POOL
        ),
    ];
    for (const mesh of kindMeshes) {
        // No sun shadow: the drop's own soft shadow is the one to read.
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        group.add(mesh);
    }

    const burst = createBurst(kit, { max: 110, size: 0.13, glow: 0.5 });
    group.add(burst.mesh);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const WARN_A = new THREE.Color(PAINT.sun);
    const WARN_B = new THREE.Color(PAINT.coral);
    for (let i = 0; i < SHADOWS; i++) {
        shadows.setColorAt(i, c.setRGB(0, 0, 0));
        rings.setColorAt(i, c.set(PAINT.sun));
    }

    let lastT = null;
    let lastKey = "";
    const wasOut = new Map();
    const DUST = [PAINT.cream, PAINT.white, PAINT.stageRim];
    const KIND_BITS = [
        [PAINT.pink, PAINT.sun],
        [PAINT.teal, PAINT.coral],
        [PAINT.coral, PAINT.sky, PAINT.sun],
        [PAINT.steel, PAINT.sun],
    ];

    function squashOf(kind, a) {
        if (a < 0) return 1.12; // stretched as it falls
        const set = [
            [0.45, 7, 17],
            [0.5, 3.6, 21],
            [0.3, 6, 14],
            [0.18, 11, 26],
        ][kind];
        return 1 - set[0] * Math.exp(-a * set[1]) * Math.cos(a * set[2]);
    }

    function update(view) {
        const idle =
            view.phase === "idle" || view.phase === "gather" || !view.round;
        const drops = idle ? DEMO : view.round.drops;
        const t = idle ? 1.5 + (view.now % 14) : view.t;
        const key = idle ? "demo" : "round";
        if (key !== lastKey || lastT == null || t < lastT) {
            lastT = t;
            lastKey = key;
            if (!idle) burst.clear();
        }
        const used = [0, 0, 0, 0];
        let si = 0;
        for (const d of drops) {
            const start = d.at - d.warn;
            if (t < start || t >= d.at + REST + LEAVE) continue;
            const a = t - d.at;
            // Shadow and ring until it has landed and rested.
            if (t < d.at + REST && si < SHADOWS) {
                const k = clamp((t - start) / d.warn, 0, 1);
                const rad = d.r * (0.3 + 0.7 * Math.pow(k, 0.7));
                const dark = a >= 0 ? 0.85 : 0.25 + 0.6 * k;
                shadows.setMatrixAt(
                    si,
                    m.compose(
                        p.set(d.x, 0, d.z),
                        q.identity(),
                        s.set(rad, 1, rad)
                    )
                );
                shadows.setColorAt(si, c.setRGB(dark, dark, dark));
                const ringOn = a < 0;
                const blink =
                    0.5 + 0.5 * Math.sin((t - start) * (6 + 22 * k * k));
                const ringR = d.r * (ringOn ? 1 : 0);
                q.setFromAxisAngle(p.set(0, 1, 0), (t - start) * 0.8);
                rings.setMatrixAt(
                    si,
                    m.compose(p.set(d.x, 0, d.z), q, s.set(ringR, 1, ringR))
                );
                rings.setColorAt(
                    si,
                    c
                        .copy(WARN_A)
                        .lerp(WARN_B, k)
                        .multiplyScalar(0.75 + 0.5 * blink)
                );
                si++;
            }
            // The object: falling, squashing, leaving.
            if (a < -FALL) continue;
            const kind = d.kind;
            if (used[kind] >= POOL) continue;
            const mesh = kindMeshes[kind];
            const slot = used[kind]++;
            let y = 0;
            let scale = d.r;
            let sq = squashOf(kind, a);
            let spin = d.id * 1.7;
            if (a < 0) {
                const u = (a + FALL) / FALL;
                y = DROP_FROM * (1 - u * u);
            } else if (a > REST) {
                const v = (a - REST) / LEAVE;
                if (kind === 2) {
                    y = 7 * v - 2 * v * v;
                    scale *= 1 - 0.5 * v;
                    sq = 1 + 0.2 * v;
                } else {
                    scale *= Math.max(0.001, (1 - v) * (1 - v));
                    sq = 1 + 0.3 * v;
                }
            }
            if (kind === 2) spin += a * 2;
            e.set(kind === 2 ? 0.4 : 0, spin, 0);
            q.setFromEuler(e);
            mesh.setMatrixAt(
                slot,
                m.compose(
                    p.set(d.x, y, d.z),
                    q,
                    s.set(
                        scale / Math.sqrt(sq),
                        scale * sq,
                        scale / Math.sqrt(sq)
                    )
                )
            );
            // Dust as it lands, a poof as it goes.
            if (lastT < d.at && t >= d.at) {
                burst.emit(view.now, {
                    x: d.x,
                    y: 0.15,
                    z: d.z,
                    ring: d.r * 0.9,
                    count: kind === 3 ? 22 : 16,
                    speed: 2.2 + d.r,
                    up: kind === 3 ? 2.2 : 1.4,
                    colors: DUST,
                    life: 0.8,
                    size: 0.18,
                });
                burst.emit(view.now, {
                    x: d.x,
                    y: 0.6,
                    z: d.z,
                    ring: d.r * 0.6,
                    count: 8,
                    speed: 2.5,
                    up: 4,
                    colors: KIND_BITS[kind],
                    life: 0.9,
                    size: 0.1,
                });
            }
            if (kind !== 2 && lastT < d.at + REST && t >= d.at + REST) {
                burst.emit(view.now, {
                    x: d.x,
                    y: 0.4,
                    z: d.z,
                    ring: d.r * 0.5,
                    count: 10,
                    speed: 1,
                    up: 1.5,
                    colors: [PAINT.white, PAINT.cream],
                    life: 0.6,
                    size: 0.2,
                    gravity: -0.3,
                });
            }
        }
        for (let i = si; i < SHADOWS; i++) {
            shadows.setMatrixAt(i, zero);
            rings.setMatrixAt(i, zero);
        }
        kindMeshes.forEach((mesh, k) => {
            for (let i = used[k]; i < POOL; i++) mesh.setMatrixAt(i, zero);
            mesh.instanceMatrix.needsUpdate = true;
        });
        shadows.instanceMatrix.needsUpdate = true;
        rings.instanceMatrix.needsUpdate = true;
        if (shadows.instanceColor) shadows.instanceColor.needsUpdate = true;
        if (rings.instanceColor) rings.instanceColor.needsUpdate = true;

        // Stars over whoever was just squashed.
        if (!idle) {
            for (const pl of view.players) {
                if (pl.out && !wasOut.get(pl.id)) {
                    burst.emit(view.now, {
                        x: pl.x,
                        y: 0.5,
                        z: pl.z,
                        count: 14,
                        speed: 2.2,
                        up: 4.5,
                        colors: [PAINT.sun, PAINT.white, PAINT.coral],
                        life: 1,
                        size: 0.12,
                    });
                }
                wasOut.set(pl.id, pl.out);
            }
        } else wasOut.clear();
        lastT = t;
        burst.update(view.now);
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
    id: "shadow-drop",
    title: "Shadow Drop",
    how: "Get out from under the shadows. Last one standing wins.",
    kind: "survival",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: true, jump: true, action: null },
    build,
    start,
};
