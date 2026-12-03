import { createHash } from "node:crypto";
import { createEngine, GAMES, TICK_RATE } from "../src/engine.js";
import { stations } from "../src/games/bells.js";
import { ribbonHurdles } from "../src/games/ribbon.js";

const STEP = 1 / TICK_RATE;
const SEEDS = [17, 149, 1021, 3271];
const neutral = { x: 0, z: 0, action: false };
const round = (n) => Math.round(100 * n) / 100;
const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;

function aim(player, target, stopRadius) {
    if (!target) return { ...neutral, distance: Infinity };
    const x = target.x - player.x,
        z = target.z - player.z;
    const distance = Math.hypot(x, z);
    if (distance <= stopRadius) return { ...neutral, distance };
    return { x: x / distance, z: z / distance, action: false, distance };
}

// The beginner knows the buttons but doesn't time jumps or follow target cues.
// The reader uses the same axes and rising edges as the browser.
function playStyle(game, state, player, practiced) {
    const { elapsed } = state;
    const frame = Math.round(elapsed * TICK_RATE);
    if (game === "ribbon") {
        const runner = state.runners[player.id];
        const hurdle = ribbonHurdles[runner.hurdle];
        const gap = hurdle ? player.z - hurdle.z : Infinity;
        return {
            x: 0,
            z: practiced ? -1 : 0,
            action: practiced && gap < 3.05 && gap > 2.45 && player.y === 0,
        };
    }
    if (!practiced) {
        return {
            x: 0.65 * Math.cos(elapsed * 1.55 + player.index),
            z: 0.65 * Math.sin(elapsed * 1.55 + player.index),
            action: frame % 47 === 0,
        };
    }
    if (game === "bells") {
        const choices = state.lit.filter((id) => !(state.claimed & (1 << id)));
        const nearest = choices.sort((a, b) => {
            const distance = (i) =>
                Math.hypot(stations[i].x - player.x, stations[i].z - player.z);
            return (
                distance(a) -
                (a === state.gold ? 1.75 : 0) -
                (distance(b) - (b === state.gold ? 1.75 : 0))
            );
        })[0];
        const input = aim(player, stations[nearest], 0.72);
        input.action =
            input.distance < 1.45 &&
            elapsed >= state.opens - 0.08 &&
            frame % 4 === 0;
        return input;
    }
    const targets = state.kites.filter(
        (k) => k.caughtBy === null && elapsed < k.landing + 0.34
    );
    const target = targets.find((kite) => {
        const gap = Math.hypot(kite.x - player.x, kite.z - player.z);
        return gap < 0.85 || gap / 7 < kite.landing + 0.32 - elapsed;
    });
    const input = aim(player, target, 0.24);
    input.action =
        Number.isFinite(input.distance) &&
        input.distance > 3.5 &&
        frame % 6 === 0;
    return input;
}

/** Exercise the public room state machine, including countdown, results and replay. */
function simulate(game, seed, count, practiced, observe) {
    const engine = createEngine(seed);
    for (let i = 0; i < count; i++)
        engine.join("guest-" + i, "Guest " + (i + 1));
    if (!engine.command("guest-0", { type: "start", game }))
        throw Error("Round did not start");
    const replay = createHash("sha256");
    let snap = engine.snapshot();
    const limit = TICK_RATE * (GAMES[game].duration + 4);
    for (let frame = 0; frame <= limit && snap.phase !== "results"; frame++) {
        if (snap.phase === "playing") {
            for (const p of snap.players) {
                const experienced = count === 1 ? practiced : p.index % 2 === 0;
                engine.input(p.id, playStyle(game, snap.round, p, experienced));
            }
        }
        engine.tick(STEP);
        snap = engine.snapshot();
        if (frame % 30 === 0) {
            replay.update(
                JSON.stringify([snap.phase, snap.players, snap.round])
            );
            observe?.(snap);
        }
    }
    if (snap.phase !== "results")
        throw Error(game + " failed to finish within its declared duration");
    for (const p of snap.players) {
        if (![p.x, p.y, p.z, p.score].every(Number.isFinite))
            throw Error(game + " produced invalid final values");
    }
    replay.update(JSON.stringify(snap.standings));
    return {
        score: snap.players[0].score,
        seconds: round(snap.round.elapsed),
        participants: snap.standings.length,
        trace: replay.digest("hex").slice(0, 16),
    };
}

export function evaluatePlay(check, observe) {
    const summaries = {};
    for (const game of Object.keys(GAMES)) {
        const samples = [];
        for (const seed of SEEDS) {
            const beginner = simulate(game, seed, 1, false);
            const practiced = simulate(game, seed, 1, true);
            const six = simulate(
                game,
                seed,
                6,
                true,
                seed === SEEDS[0] ? (snap) => observe(game, snap) : null
            );
            const repeat = simulate(game, seed, 6, true);
            check(
                six.trace === repeat.trace,
                game + " deterministic six-player replay at seed " + seed
            );
            check(
                six.participants === 6,
                game + " keeps six ranked seats at seed " + seed
            );
            samples.push({ seed, beginner, practiced, six });
        }
        const beginnerScore = round(mean(samples.map((s) => s.beginner.score)));
        const practicedScore = round(
            mean(samples.map((s) => s.practiced.score))
        );
        const beginnerSeconds = round(
            mean(samples.map((s) => s.beginner.seconds))
        );
        const practicedSeconds = round(
            mean(samples.map((s) => s.practiced.seconds))
        );
        const improved =
            game === "ribbon"
                ? beginnerSeconds - practicedSeconds >= 3
                : practicedScore >= beginnerScore + (game === "bells" ? 8 : 6);
        check(
            improved,
            game + " rewards following the visible cues across four seeds"
        );
        summaries[game] = {
            beginnerScore,
            practicedScore,
            beginnerSeconds,
            practicedSeconds,
            samples,
        };
    }
    return summaries;
}
