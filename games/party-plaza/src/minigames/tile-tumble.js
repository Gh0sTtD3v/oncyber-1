// Tile Tumble: the stage is a board of coloured hex tiles over a goo pit.
// Each wave the sign (and the pit's rim) shows a colour; after a warning
// every other tile shakes, drops into the goo and rises back. Waves come
// faster. Fall in and you are out; last one standing.
//
// The board and the waves are pure functions of the seed and T. Each
// screen only checks its own player against groundAt and says "out".
//
// The board is the floor: it wants the director's stage top left open
// (the game sets `stage: "pit"`), so a dropped tile shows the goo below.
import { createRandom } from "../rng.js";
import { survivalStandings, wireTime } from "./contract.js";
import { ARENA_RADIUS } from "../layout.js";
import { mergeParts, paintMaterial, stripes } from "./a-geo.js";
import { createSparks } from "./a-fx.js";

const SECONDS = 40;
const SQ3 = Math.sqrt(3);

export const TUMBLE = {
    size: 0.62, // hex circumradius (flat-top); 61 tiles in 5 rings
    rings: 4,
    thick: 0.32, // tile thickness (top at y = 0)
    goo: -0.36, // the goo's surface
    outY: -0.3, // feet below this: in the goo, out
    colors: 6,
    first: 1.2, // T of the first call
    warn0: 2.7, // warning of the first wave, s
    warn1: 1.2, // warning of the last waves
    drop: 0.45, // seconds a tile takes to fall
    down: 1.25, // seconds tiles stay down
    rise: 0.55, // seconds to rise back
    rest0: 0.7, // pause after a wave (shrinks)
    rest1: 0.25,
};

/** Axial (q, r) of the hex under (x, z), flat-top layout. */
function hexAt(x, z) {
    const s = TUMBLE.size;
    const qf = ((2 / 3) * x) / s;
    const rf = ((-1 / 3) * x + (SQ3 / 3) * z) / s;
    // Cube rounding.
    const xf = qf;
    const zf = rf;
    const yf = -xf - zf;
    let rx = Math.round(xf);
    let ry = Math.round(yf);
    let rz = Math.round(zf);
    const dx = Math.abs(rx - xf);
    const dy = Math.abs(ry - yf);
    const dz = Math.abs(rz - zf);
    if (dx > dy && dx > dz) rx = -ry - rz;
    else if (dy > dz) ry = -rx - rz;
    else rz = -rx - ry;
    return [rx, rz];
}

const key = (q, r) => `${q},${r}`;

/** The board for a seed: tiles with position and colour index. Pure. */
export function tumbleBoard(seed) {
    const rng = createRandom((seed ^ 0x7113b0a2) >>> 0);
    const tiles = [];
    const N = TUMBLE.rings;
    for (let q = -N; q <= N; q++) {
        for (let r = Math.max(-N, -q - N); r <= Math.min(N, -q + N); r++) {
            const x = TUMBLE.size * 1.5 * q;
            const z = TUMBLE.size * SQ3 * (r + q / 2);
            tiles.push({ index: tiles.length, q, r, x, z, color: -1 });
        }
    }
    const byKey = new Map(tiles.map((t) => [key(t.q, t.r), t]));
    const dirs = [
        [1, 0],
        [1, -1],
        [0, -1],
        [-1, 0],
        [-1, 1],
        [0, 1],
    ];
    // Deal colours: in a seeded order, each tile takes the least used
    // colour its neighbours (and their neighbours, when possible) lack.
    const order = tiles.map((t) => t.index);
    for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
    }
    const used = new Array(TUMBLE.colors).fill(0);
    for (const i of order) {
        const t = tiles[i];
        const near = new Set();
        const far = new Set();
        for (const [dq, dr] of dirs) {
            const n = byKey.get(key(t.q + dq, t.r + dr));
            if (!n) continue;
            if (n.color >= 0) near.add(n.color);
            for (const [eq, er] of dirs) {
                const m = byKey.get(key(n.q + eq, n.r + er));
                if (m && m.color >= 0) far.add(m.color);
            }
        }
        let best = -1;
        let bestScore = Infinity;
        for (let c = 0; c < TUMBLE.colors; c++) {
            const score =
                (near.has(c) ? 100 : 0) +
                (far.has(c) ? 3 : 0) +
                used[c] +
                rng.next() * 0.5;
            if (score < bestScore) {
                bestScore = score;
                best = c;
            }
        }
        t.color = best;
        used[best]++;
    }
    return { tiles, byKey };
}

/** The waves for a seed: { index, color, warnAt, dropAt, downAt, upAt, endAt }. Pure. */
export function tumbleWaves(seed) {
    const rng = createRandom((seed ^ 0x3a7e5c11) >>> 0);
    const waves = [];
    let t = TUMBLE.first;
    let last = -1;
    for (let i = 0; t < SECONDS; i++) {
        const u = Math.min(1, i / 8);
        const warn = TUMBLE.warn0 + (TUMBLE.warn1 - TUMBLE.warn0) * u;
        let color = rng.int(0, TUMBLE.colors - 2);
        if (color >= last) color++;
        if (last < 0) color = rng.int(0, TUMBLE.colors - 1);
        last = color;
        const warnAt = t;
        const dropAt = warnAt + warn;
        const downAt = dropAt + TUMBLE.drop;
        const upAt = downAt + TUMBLE.down * (1 - 0.25 * u);
        const endAt = upAt + TUMBLE.rise;
        waves.push({ index: i, color, warnAt, dropAt, downAt, upAt, endAt });
        t = endAt + TUMBLE.rest0 + (TUMBLE.rest1 - TUMBLE.rest0) * u;
    }
    return waves;
}

function waveOf(waves, t) {
    // The wave whose span [warnAt, next warnAt) holds t.
    let w = null;
    for (const v of waves) {
        if (v.warnAt <= t) w = v;
        else break;
    }
    return w;
}

/**
 * Where a tile is at T: { y, shake (0..1), state } — y is its top's offset
 * (0 = up). "up", "warn", "falling", "down", "rising".
 */
function tileState(waves, tile, t) {
    const w = waveOf(waves, t);
    if (!w || tile.color === w.color || t >= w.endAt)
        return { y: 0, shake: 0, state: "up", wave: w };
    if (t < w.dropAt) {
        const left = w.dropAt - t;
        const shake = left < 0.9 ? 1 - left / 0.9 : 0;
        return { y: 0, shake, state: "warn", wave: w };
    }
    if (t < w.downAt) {
        const u = (t - w.dropAt) / TUMBLE.drop;
        return { y: -2.2 * u * u, shake: 0, state: "falling", wave: w };
    }
    if (t < w.upAt) return { y: -2.2, shake: 0, state: "down", wave: w };
    const u = (t - w.upAt) / TUMBLE.rise;
    // Ease out with a little overshoot.
    const k = 1 - Math.pow(1 - u, 3) * (1 + 2.4 * u);
    return { y: -1.4 * (1 - k), shake: 0, state: "rising", wave: w };
}

function start(setup) {
    const players = setup.players.slice(0, game.maxPlayers);
    const seed = setup.seed >>> 0;
    const { tiles, byKey } = tumbleBoard(seed);
    const waves = tumbleWaves(seed);
    const outs = new Map();
    const n = Math.max(1, players.length);
    const tileUnder = (x, z) => {
        const [q, r] = hexAt(x, z);
        return byKey.get(key(q, r)) ?? null;
    };
    function groundAt(t, x, z) {
        if (x * x + z * z > ARENA_RADIUS * ARENA_RADIUS) return null;
        const tile = tileUnder(x, z);
        if (!tile) return null;
        if (t < 0) return 0;
        const s = tileState(waves, tile, t);
        return s.state === "up" || s.state === "warn" ? 0 : null;
    }
    return {
        players,
        outs,
        tiles,
        waves,
        /** The wave in force at T (or null before the first). */
        waveAt: (t) => waveOf(waves, t),
        tileUnder,
        tileState: (i, t) => tileState(waves, tiles[i], t),
        spawn(slot) {
            // On tile centres of the second ring, spread round.
            const a = Math.PI / 2 + (slot * Math.PI * 2) / n;
            const tile = tileUnder(Math.cos(a) * 2.2, Math.sin(a) * 2.2);
            return { x: tile.x, z: tile.z, h: Math.PI };
        },
        step(t, dt, me) {
            if (me.out) return [];
            if (me.y < TUMBLE.outY) {
                me.out = true;
                me.outAt = wireTime(Math.max(0, t));
                return [{ type: "out", t: me.outAt }];
            }
            return [];
        },
        groundAt,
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
    const { THREE, PAINT, ACCENTS } = kit;
    const group = new THREE.Group();
    group.name = "tile-tumble";
    const COLORS = [
        PAINT.coral,
        PAINT.sun,
        PAINT.leaf,
        PAINT.sky,
        PAINT.grape,
        PAINT.pink,
    ].map((c) => new THREE.Color(c));

    // 1. Pit: wall, goo and a rim, plus the sign's post and frame.
    const gooDeep = new THREE.Color(PAINT.teal).multiplyScalar(0.55);
    const pitGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(
                ARENA_RADIUS - 0.02,
                ARENA_RADIUS - 0.02,
                0.5,
                64,
                1,
                true
            ),
            at: [0, -0.25, 0],
            color: PAINT.stageRim,
            shade: 0.8,
            invert: true,
        },
        {
            geo: new THREE.CircleGeometry(ARENA_RADIUS, 64),
            at: [0, TUMBLE.goo, 0],
            rot: [-Math.PI / 2, 0, 0],
            color: gooDeep,
        },
        {
            geo: new THREE.CylinderGeometry(0.07, 0.09, 2.0, 10),
            at: [-0.75, 0.95, -ARENA_RADIUS - 0.55],
            color: PAINT.wood,
        },
        {
            geo: new THREE.CylinderGeometry(0.07, 0.09, 2.0, 10),
            at: [0.75, 0.95, -ARENA_RADIUS - 0.55],
            color: PAINT.wood,
        },
        {
            geo: new THREE.CylinderGeometry(0.82, 0.82, 0.12, 6),
            at: [0, 1.75, -ARENA_RADIUS - 0.62],
            rot: [Math.PI / 2, 0, 0],
            color: PAINT.cream,
        },
    ]);
    const pitMat = paintMaterial(
        kit,
        { color: PAINT.white, vertexColors: true, side: THREE.FrontSide },
        (t, look, base) => {
            const p = t.positionGeometry;
            // Bubbles on the goo.
            const inGoo = t.float(1).sub(look.aaStep(TUMBLE.goo + 0.01, p.y));
            const cell = t.fract(t.vec2(p.x, p.z).mul(1.3)).sub(0.5);
            const bub = t.float(1).sub(look.aaStep(0.16, t.length(cell)));
            return t.mix(base, base.mul(1.7), bub.mul(inGoo).mul(0.7));
        }
    );
    const pit = new THREE.Mesh(pitGeo, pitMat);
    pit.receiveShadow = true;
    pit.castShadow = true;
    group.add(pit);

    // 2. The signal: the sign's face and the rim ring, tinted by the call.
    const sigGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(0.66, 0.66, 0.16, 6),
            at: [0, 1.75, -ARENA_RADIUS - 0.6],
            rot: [Math.PI / 2, 0, 0],
        },
        {
            geo: new THREE.TorusGeometry(ARENA_RADIUS + 0.05, 0.1, 6, 72),
            at: [0, 0.02, 0],
            rot: [Math.PI / 2, 0, 0],
        },
    ]);
    const sigMat = paintMaterial(kit, {
        color: PAINT.white,
        tintGlow: 0.35,
        vertexColors: true,
    });
    const signal = new THREE.InstancedMesh(sigGeo, sigMat, 1);
    signal.setMatrixAt(0, new THREE.Matrix4());
    signal.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(3),
        3
    );
    signal.castShadow = true;
    group.add(signal);

    // 3. Tiles: one hex prism, instanced, top white and sides darker
    // (vertex colours) times the tile's colour (instance colour).
    const s = TUMBLE.size - 0.035;
    const topGeo = new THREE.CylinderGeometry(s - 0.05, s - 0.05, 0.06, 6, 1);
    const tileGeo = mergeParts(kit, [
        {
            geo: new THREE.CylinderGeometry(
                s,
                s * 0.9,
                TUMBLE.thick - 0.06,
                6,
                1
            ),
            at: [0, -0.03 - (TUMBLE.thick - 0.06) / 2, 0],
            color: 0xffffff,
            shade: 0.72,
        },
        { geo: topGeo, at: [0, -0.03, 0], color: 0xffffff },
    ]);
    // Flat-top layout: CylinderGeometry(…, 6) has a vertex on +z; turn so a
    // flat side faces +z.
    tileGeo.rotateY(Math.PI / 6);
    const tileMat = paintMaterial(
        kit,
        { color: PAINT.white, vertexColors: true, grain: 0.3 },
        (t, look, base) => {
            const p = t.positionGeometry;
            // A ring motif inset on the top face.
            const r = t.length(t.vec2(p.x, p.z));
            const top = look.aaStep(-0.012, p.y);
            const ring = look.aaBand(0.3, 0.38, r).mul(top);
            return t.mix(base, base.mul(1.25).add(0.08), ring);
        }
    );
    const MAX_TILES = 61;
    const tilesMesh = new THREE.InstancedMesh(tileGeo, tileMat, MAX_TILES);
    tilesMesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(MAX_TILES * 3),
        3
    );
    tilesMesh.castShadow = tilesMesh.receiveShadow = true;
    tilesMesh.frustumCulled = false;
    group.add(tilesMesh);

    // 4. Sparkles.
    const sparks = createSparks(kit, { max: 110 });
    group.add(sparks.mesh);

    // A board for idle (seed 0), so the attract loop has colours.
    let board = tumbleBoard(1).tiles;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const col = new THREE.Color();
    const cream = new THREE.Color(PAINT.cream);
    const wasState = new Array(MAX_TILES).fill("up");
    let lastRound = null;
    const seen = new Map();

    function setTile(i, x, y, z, rx, rz, sy, c) {
        pos.set(x, y, z);
        e.set(rx, 0, rz);
        q.setFromEuler(e);
        sc.set(1 + (1 - sy) * 0.5, sy, 1 + (1 - sy) * 0.5);
        m.compose(pos, q, sc);
        tilesMesh.setMatrixAt(i, m);
        tilesMesh.setColorAt(i, c);
    }

    function update(view) {
        const { phase, round } = view;
        const now = view.now ?? 0;
        if (round !== lastRound) {
            lastRound = round;
            sparks.clear();
            seen.clear();
            wasState.fill("up");
            if (round) board = round.tiles;
        }
        const live =
            round &&
            (phase === "intro" || phase === "play" || phase === "results");
        const t = live ? view.t : 0;
        tilesMesh.count = board.length;
        let call = null;
        if (live) {
            const w = round.waveAt(t);
            if (w && t < w.endAt) call = w;
            board.forEach((tile, i) => {
                const st =
                    t < 0
                        ? { y: 0, shake: 0, state: "up" }
                        : round.tileState(i, t);
                const safe = call && tile.color === call.color;
                const k = st.shake;
                const jig = k > 0 ? Math.sin(now * 55 + i * 1.7) * 0.05 * k : 0;
                let sy = 1;
                if (st.state === "rising") {
                    const u = (t - call.upAt) / TUMBLE.rise;
                    if (u > 0.7)
                        sy = 1 - 0.25 * Math.sin(((u - 0.7) / 0.3) * Math.PI);
                }
                const bob =
                    safe && call && t < call.endAt
                        ? 0.04 * Math.max(0, Math.sin(now * 8 + i))
                        : 0;
                const tilt =
                    st.state === "falling"
                        ? (t - call.dropAt) * 1.3 * (i % 2 ? 1 : -1)
                        : 0;
                col.copy(COLORS[tile.color]);
                if (safe) col.multiplyScalar(1.15 + 0.15 * Math.sin(now * 10));
                else if (call && st.state === "warn") col.lerp(cream, 0.25 * k);
                setTile(
                    i,
                    tile.x,
                    st.y + bob + Math.abs(jig) * 0.5,
                    tile.z,
                    jig + tilt * 0.4,
                    -jig + tilt,
                    sy,
                    col
                );
                // A puff when a tile falls away and when it lands back.
                if (st.state !== wasState[i]) {
                    // A goo splash where every other dropped tile lands.
                    if (st.state === "down" && i % 3 === 0)
                        sparks.burst(
                            now,
                            tile.x,
                            TUMBLE.goo + 0.05,
                            tile.z,
                            [PAINT.teal, PAINT.white],
                            2,
                            {
                                speed: 1.2,
                                up: 2.6,
                                life: 0.55,
                                size: 0.55,
                                floor: TUMBLE.goo,
                            }
                        );
                    if (wasState[i] === "rising" && st.state === "up")
                        sparks.burst(
                            now,
                            tile.x,
                            0.1,
                            tile.z,
                            [PAINT.white, COLORS[tile.color].getHex()],
                            2,
                            { speed: 1.2, up: 2, life: 0.45 }
                        );
                    wasState[i] = st.state;
                }
            });
            for (const p of view.players ?? []) {
                const was = seen.get(p.id);
                if (p.out && was === false)
                    sparks.burst(
                        now,
                        p.x,
                        TUMBLE.goo + 0.1,
                        p.z,
                        [PAINT.teal, PAINT.white, PAINT.sky],
                        18,
                        { speed: 2.5, up: 5, life: 0.9, floor: TUMBLE.goo }
                    );
                seen.set(p.id, Boolean(p.out));
            }
        } else {
            // Attract: a colour ripple rolls out from the middle and tiles bob.
            board.forEach((tile, i) => {
                const r = Math.hypot(tile.x, tile.z);
                const wave = Math.sin(now * 2.2 - r * 1.3);
                const lift = Math.max(0, wave) * 0.12;
                col.copy(COLORS[tile.color]).multiplyScalar(
                    1 + Math.max(0, wave) * 0.2
                );
                setTile(i, tile.x, lift - 0.02, tile.z, 0, 0, 1, col);
            });
            const k = Math.floor(now / 1.7);
            call = { color: k % TUMBLE.colors, idle: true };
        }
        // The signal: cream between calls, the call's colour while it runs.
        if (call) {
            col.copy(COLORS[call.color]);
            if (!call.idle && t < call.dropAt) {
                const left = call.dropAt - t;
                const f = left < 1 ? 14 : 5;
                col.multiplyScalar(1.1 + 0.35 * Math.sin(now * f));
            }
        } else col.copy(cream);
        signal.setColorAt(0, col);
        signal.instanceColor.needsUpdate = true;
        tilesMesh.instanceMatrix.needsUpdate = true;
        tilesMesh.instanceColor.needsUpdate = true;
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
    id: "tile-tumble",
    title: "Tile Tumble",
    how: "Run to the colour on the sign before the other tiles drop.",
    kind: "survival",
    seconds: SECONDS,
    minPlayers: 1,
    maxPlayers: 8,
    controls: { move: true, jump: true, action: null },
    /** The board is the floor: the director leaves its stage top open. */
    stage: "pit",
    build,
    start,
};

export default game;
