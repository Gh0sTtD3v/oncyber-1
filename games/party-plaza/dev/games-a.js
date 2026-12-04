// Dev page for Spin Sweep, Tile Tumble and Gem Shower: one arena at the
// origin on a cream stage on grass, players as capsules driven by seeded
// bots through the same stand-in director the tests use (a-sim.js).
//
//   ?game=spin-sweep|tile-tumble|gem-shower
//   ?phase=idle|play         (default play)
//   ?t=<seconds>             freeze at that round time (simulated up to it)
//   ?bots=N                  players (default 4)
//   ?seed=N                  round seed (default 7)
//   ?cam=x,y,z,tx,ty,tz      camera (the stage's own switch)
import * as tsl from "three/tsl";
import { surface, aaStep, aaBand, inkGroup } from "@oncyber/kit-look/webgpu";
import { createStage } from "../src/dev/stage.js";
import { PAINT, ACCENTS } from "../src/palette.js";
import { createRandom } from "../src/rng.js";
import { ARENA_RADIUS, STAGE_HEIGHT } from "../src/layout.js";
import spinSweep from "../src/minigames/spin-sweep.js";
import tileTumble from "../src/minigames/tile-tumble.js";
import gemShower from "../src/minigames/gem-shower.js";
import {
    createMatch,
    sweepBot,
    clumsySweepBot,
    tileBot,
    gemBot,
} from "../src/minigames/a-sim.js";
import { countGroup } from "../src/minigames/a-geo.js";

const GAMES = {
    "spin-sweep": spinSweep,
    "tile-tumble": tileTumble,
    "gem-shower": gemShower,
};
const params = new URLSearchParams(location.search);
const game = GAMES[params.get("game")] ?? spinSweep;
const phase = params.get("phase") === "idle" ? "idle" : "play";
const freeze = params.has("t") ? Number(params.get("t")) : null;
const count = Math.max(
    1,
    Math.min(game.maxPlayers, Number(params.get("bots") ?? 4))
);
const seed = Number(params.get("seed") ?? 7) >>> 0;

const s = await createStage({ canvas: document.getElementById("c") });
const { THREE, scene } = s;

// Grass and the stage (the director's part, drawn here for the preview).
const grass = new THREE.Mesh(
    new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2),
    surface({ color: PAINT.grass })
);
grass.position.y = -STAGE_HEIGHT;
grass.receiveShadow = true;
scene.add(grass);
const stageMat = surface({ color: PAINT.stage, grain: 0.3 });
const rimMat = surface({ color: PAINT.stageRim });
if (game.stage === "pit") {
    // Open top: only the plinth's side and a lip; the arena brings its floor.
    const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(
            ARENA_RADIUS + 0.25,
            ARENA_RADIUS + 0.35,
            STAGE_HEIGHT,
            64,
            1,
            true
        ),
        rimMat
    );
    wall.position.y = -STAGE_HEIGHT / 2;
    const lip = new THREE.Mesh(
        new THREE.RingGeometry(
            ARENA_RADIUS - 0.02,
            ARENA_RADIUS + 0.25,
            64
        ).rotateX(-Math.PI / 2),
        stageMat
    );
    for (const m of [wall, lip]) {
        m.receiveShadow = true;
        scene.add(m);
    }
} else {
    const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(
            ARENA_RADIUS,
            ARENA_RADIUS + 0.12,
            STAGE_HEIGHT,
            64
        ),
        stageMat
    );
    plinth.position.y = -STAGE_HEIGHT / 2;
    plinth.receiveShadow = plinth.castShadow = true;
    scene.add(plinth);
}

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

// Players: capsules (1.1 m tall, 0.35 m radius) with a little visor for heading.
const players = Array.from({ length: count }, (_, i) => `p${i + 1}`);
const capsGeo = new THREE.CapsuleGeometry(0.35, 0.4, 6, 14);
capsGeo.translate(0, 0.55, 0);
const visorGeo = new THREE.BoxGeometry(0.36, 0.14, 0.14);
const caps = players.map((id, i) => {
    const body = new THREE.Mesh(
        capsGeo,
        surface({ color: ACCENTS[i % ACCENTS.length] })
    );
    const visor = new THREE.Mesh(visorGeo, surface({ color: PAINT.ink }));
    visor.position.set(0, 0.8, 0.3);
    body.add(visor);
    body.castShadow = true;
    inkGroup(body);
    scene.add(body);
    return body;
});

function botsFor() {
    return players.map((id, i) => {
        const rng = createRandom(seed * 31 + i);
        if (game === spinSweep)
            return i === 0
                ? sweepBot()
                : clumsySweepBot(rng, { lapse: 0.02 + 0.02 * i });
        if (game === tileTumble)
            return tileBot({ delay: i === 0 ? 0 : rng.range(0.2, 1.6) });
        const a = (i / count) * Math.PI * 2;
        return gemBot({
            speed: 0.7 + rng.range(0, 0.3),
            home: { x: Math.cos(a) * 2.5, z: Math.sin(a) * 2.5 },
        });
    });
}

let match =
    phase === "play"
        ? createMatch(game, { seed, players, bots: botsFor() })
        : null;
const hud = document.getElementById("hud");

function viewOf(t, now) {
    if (!match) {
        // Idle: capsules wait round the stage's edge.
        caps.forEach((c, i) => {
            const a = (i / count) * Math.PI * 2 + 0.3;
            c.position.set(Math.cos(a) * 6.2, -STAGE_HEIGHT, Math.sin(a) * 6.2);
            c.rotation.y = Math.atan2(-c.position.x, -c.position.z);
        });
        return { phase: "idle", t: 0, now, round: null, players: [] };
    }
    const list = match.mes.map((me, i) => ({
        id: players[i],
        x: me.x,
        y: me.y,
        z: me.z,
        out: me.out,
        score: me.score,
        self: i === 0,
    }));
    match.mes.forEach((me, i) => {
        const c = caps[i];
        c.visible = me.y > -3;
        c.position.set(me.x, me.y, me.z);
        c.rotation.y = me.h;
        // Squash and stretch from vertical speed; a wobble while stunned.
        const k = Math.max(-0.18, Math.min(0.18, me.vy * 0.025));
        c.scale.set(1 - k * 0.5, 1 + k, 1 - k * 0.5);
        c.rotation.z =
            me.stun > 0 ? Math.sin(now * 25) * 0.25 : me.out ? now * 6 : 0;
    });
    return { phase: "play", t, now, round: match.rounds[0], players: list };
}

function showHud(t) {
    if (!match) {
        hud.textContent = `${game.title} · idle\n${game.how}`;
        return;
    }
    const rows = match.rounds[0]
        .standings()
        .map(
            (r) =>
                `${r.place}. ${r.id}  ${
                    game.kind === "score"
                        ? r.score
                        : r.out
                        ? `out ${r.outAt.toFixed(2)}`
                        : "in"
                }`
        );
    hud.textContent = `${game.title} · T ${t.toFixed(
        1
    )} s · seed ${seed}\n${rows.join("\n")}`;
}

function facts() {
    const a = countGroup(arena.group);
    return {
        game: game.id,
        draws: a.draws,
        triangles: a.triangles,
        frame: s.info(),
    };
}

if (freeze !== null) {
    let t = 0;
    if (match) {
        while (match.t < freeze - 1e-6) {
            t = match.frame();
            arena.update(viewOf(t, t));
        }
    }
    const now = match ? match.t : freeze;
    arena.update(viewOf(now, now));
    showHud(now);
    s.render();
    await new Promise((r) => setTimeout(r, 250));
    s.render();
    window.__facts = facts();
    window.__ready = true;
} else {
    let last = null;
    let acc = 0;
    let idleNow = 0;
    let restartAt = null;
    function frame(ms) {
        const dtw = last === null ? 0 : Math.min(0.1, (ms - last) / 1000);
        last = ms;
        idleNow += dtw;
        if (match) {
            acc += dtw;
            while (acc >= match.dt) {
                acc -= match.dt;
                match.frame();
                if (
                    restartAt === null &&
                    (match.over() || match.t >= game.seconds)
                )
                    restartAt = match.t + 3;
                if (restartAt !== null && match.t >= restartAt) {
                    match = createMatch(game, {
                        seed: (seed + Math.floor(idleNow)) >>> 0,
                        players,
                        bots: botsFor(),
                    });
                    restartAt = null;
                }
            }
            arena.update(viewOf(match.t, idleNow));
            showHud(match.t);
        } else {
            arena.update(viewOf(0, idleNow));
            showHud(0);
        }
        s.render();
        if (!window.__ready) {
            window.__facts = facts();
            window.__ready = true;
        }
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}
