// Preview of the "b" mini games (Quick Draw, Shadow Drop, Pump Pop) on a
// cream stage on grass, players as coloured capsules driven by seeded bots.
// ?game=quick-draw|shadow-drop|pump-pop  ?phase=idle|play  ?t=<seconds>
// ?bots=N  ?seed=N  ?cam=x,y,z,tx,ty,tz (see src/dev/stage.js)
import * as tsl from "three/tsl";
import { aaBand, aaStep, inkGroup, surface } from "@oncyber/kit-look/webgpu";
import { createStage } from "../src/dev/stage.js";
import { ACCENTS, PAINT } from "../src/palette.js";
import { createRandom } from "../src/rng.js";
import { ARENA_RADIUS } from "../src/layout.js";
import quickDraw from "../src/minigames/quick-draw.js";
import shadowDrop from "../src/minigames/shadow-drop.js";
import pumpPop from "../src/minigames/pump-pop.js";
import { createBot, move, spawnMe } from "../src/minigames/b-bots.js";
import { countArena } from "../src/minigames/b-kit.js";

const GAMES = {
    "quick-draw": quickDraw,
    "shadow-drop": shadowDrop,
    "pump-pop": pumpPop,
};
const params = new URLSearchParams(location.search);
const game = GAMES[params.get("game")] ?? quickDraw;
const phase = params.get("phase") ?? "play";
const frozen = params.has("t") ? Number(params.get("t")) : null;
const botCount = Math.min(game.maxPlayers, Number(params.get("bots") ?? 6));
let seed = Number(params.get("seed") ?? 7);

const s = await createStage({ canvas: document.getElementById("c") });
const { THREE, scene } = s;

// Grass and the cream stage (top at y = 0).
const grass = new THREE.Mesh(
    new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2),
    surface({ color: PAINT.grass })
);
grass.position.y = -0.45;
grass.receiveShadow = true;
const stage = new THREE.Mesh(
    new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS + 0.15, 0.45, 64),
    surface({
        color: PAINT.stage,
        pattern: "planks",
        patternColor: PAINT.stageRim,
        scale: 1.2,
    })
);
stage.position.y = -0.225;
stage.receiveShadow = true;
scene.add(grass, stage);

const kit = {
    THREE,
    tsl,
    look: { surface, aaStep, aaBand, inkGroup },
    PAINT,
    ACCENTS,
    createRandom,
    ARENA_RADIUS,
};
const arena = game.build(kit);
scene.add(arena.group);

// Players: capsules in the slot colours.
const capsule = new THREE.CapsuleGeometry(0.3, 0.5, 4, 12);
capsule.translate(0, 0.55, 0);
const bodies = new THREE.InstancedMesh(
    capsule,
    surface({ color: 0xffffff }),
    8
);
bodies.castShadow = true;
scene.add(bodies);
const nose = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.09, 10, 6),
    surface({ color: PAINT.ink }),
    8
);
scene.add(nose);
inkGroup(bodies);

const STYLES = {
    "quick-draw": (i) => ({
        reactMs: 170 + i * 25,
        jumpy: i % 3 === 2 ? 0.6 : 0.1,
    }),
    "shadow-drop": (i) => ({ dodge: i % 4 !== 3 }),
    "pump-pop": (i) => ({ hz: 5 + (i % 4) * 0.8, careful: i % 2 === 0 }),
};

let sim;
function reset() {
    const players = Array.from({ length: botCount }, (_, i) => `p${i}`);
    const rounds = players.map((id) => game.start({ seed, players, self: id }));
    sim = {
        players,
        rounds,
        mes: players.map((id, i) => spawnMe(rounds[i], i)),
        bots: players.map((id, i) =>
            createBot(game.id, seed, i, STYLES[game.id](i))
        ),
        queue: [],
        t: 0,
    };
}
reset();

function stepSim(t, dt) {
    const { players, rounds, mes, bots, queue } = sim;
    for (let i = 0; i < players.length; i++) {
        const me = mes[i];
        const idleIn = {
            moveX: 0,
            moveZ: 0,
            jump: false,
            jumpPressed: false,
            action: false,
            actionPressed: false,
        };
        const input =
            me.out || me.stun > 0
                ? idleIn
                : bots[i].input(t, dt, me, rounds[i]);
        move(game, rounds[i], t, dt, me, input);
        for (const ev of rounds[i].step(t, dt, me, input))
            queue.push({ at: t + 0.25, from: players[i], ev });
    }
    while (queue.length && queue[0].at <= t) {
        const q = queue.shift();
        for (const r of rounds) r.receive(q.from, q.ev);
    }
}

const mat = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const col = new THREE.Color();
const up = new THREE.Vector3(0, 1, 0);
function view(t, now) {
    const play = phase !== "idle" && phase !== "gather";
    const ph = !play
        ? phase
        : t < 0
        ? "intro"
        : sim.rounds[0].over(t)
        ? "results"
        : "play";
    return {
        phase: ph,
        t,
        now,
        round: play ? sim.rounds[0] : null,
        players: sim.mes.map((me, i) => ({
            id: sim.players[i],
            x: me.x,
            y: me.y,
            z: me.z,
            out: me.out,
            score: me.score,
            self: i === 0,
        })),
    };
}
function drawPlayers() {
    bodies.count = nose.count = sim.mes.length;
    sim.mes.forEach((me, i) => {
        const squash = me.out ? 0.35 : 1;
        quat.setFromAxisAngle(up, me.h);
        bodies.setMatrixAt(
            i,
            mat.compose(
                pos.set(me.x, me.y, me.z),
                quat,
                scl.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash))
            )
        );
        bodies.setColorAt(
            i,
            col
                .set(ACCENTS[i % 8])
                .lerp(col.clone().set(0x888899), me.out ? 0.6 : 0)
        );
        pos.set(
            me.x + Math.sin(me.h) * 0.3,
            me.y + 0.85 * squash,
            me.z + Math.cos(me.h) * 0.3
        );
        nose.setMatrixAt(i, mat.compose(pos, quat, scl.set(1, 1, 1)));
    });
    bodies.instanceMatrix.needsUpdate = nose.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
}

const hud = document.getElementById("hud");
function writeHud(v) {
    const st = sim.rounds[0].standings();
    hud.textContent =
        `${game.title} (${game.id}) ${v.phase} t=${v.t.toFixed(
            2
        )} seed=${seed}\n` +
        st
            .map((r) => `${r.place}. ${r.id} ${r.score}${r.out ? " out" : ""}`)
            .join("\n");
}

const DT = 1 / 60;
if (frozen != null) {
    // Simulate up to t, updating the arena over the last two seconds so
    // bursts and smoothing look as they would live.
    const T = frozen;
    if (phase === "idle" || phase === "gather") {
        for (let k = Math.max(0, T - 2); k <= T; k += DT)
            arena.update(view(0, k));
    } else {
        for (let t = -3; t <= T; t += DT) {
            if (t >= 0) stepSim(t, DT);
            if (t > T - 2) arena.update(view(t, t + 3));
        }
    }
    drawPlayers();
    s.render();
    await new Promise((r) => setTimeout(r, 300));
    arena.update(view(phase === "idle" ? 0 : T, T + 3));
    s.render();
    const v = view(T, T + 3);
    writeHud(v);
    window.__facts = { ...countArena(arena.group), frame: s.info() };
    window.__ready = true;
} else {
    let last = null;
    let t = -3;
    let now = 0;
    function frame(ms) {
        const dt = last == null ? DT : Math.min(0.05, (ms - last) / 1000);
        last = ms;
        now += dt;
        t += dt;
        if (phase !== "idle" && t >= 0) stepSim(t, dt);
        const v = view(t, now);
        arena.update(v);
        drawPlayers();
        s.render();
        writeHud(v);
        if (t > game.seconds + 3) {
            seed += 1;
            reset();
            t = -3;
        }
        window.__facts = countArena(arena.group);
        window.__ready = true;
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
