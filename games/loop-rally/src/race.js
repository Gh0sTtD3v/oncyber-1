// A race: the grid, the countdown, the CPU drivers, laps, standings and the
// finish. Pure rules over the drive model; the game draws it and feeds the
// player's input. Every racer is a car state from drive.js plus who drives
// it (the player, the CPU, or someone in the party).
import { createCarState } from "./drive.js";
import {
    STEP,
    addCarBody,
    afterStep,
    createRacePhysics,
    driveCar,
} from "./physics.js";
import { createRandom } from "./rng.js";

export const COUNTDOWN = 3;
export const LAPS = 3;

const CPU_NAMES = [
    "Bolt",
    "Pip",
    "Comet",
    "Sprocket",
    "Zuzu",
    "Rocket",
    "Marbles",
    "Nova",
    "Turbo",
    "Biscuit",
    "Fizz",
    "Dash",
];

/** The racing line: towards the inside of each curve, eased, per sample. */
export function racingLine(track) {
    const n = track.count;
    const raw = new Float32Array(n);
    const reach = Math.round(40 / track.step);
    // Curvature averaged over the next stretch, so the line turns in early.
    for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = -reach / 2; k < reach; k += 4)
            sum += track.data.kg[(i + k + n) % n];
        raw[i] = sum / ((reach * 1.5) / 4);
    }
    const limit = track.width / 2 - 2.6;
    const line = new Float32Array(n);
    for (let i = 0; i < n; i++)
        line[i] = Math.max(-limit, Math.min(limit, -raw[i] * 260));
    return (s) => line[Math.floor(track.wrap(s) / track.step) % n];
}

/** Where each car starts: two columns behind the line, staggered. */
export function gridSlot(track, index) {
    const row = Math.floor(index / 2);
    const side = index % 2 ? 1 : -1;
    return {
        s: track.wrap(-8 - row * 9 - (index % 2) * 3),
        x: side * 3.2,
        distance: -8 - row * 9 - (index % 2) * 3,
    };
}

/**
 * Create a race. `racers` is a list of { id, name, kind: "player" | "cpu" |
 * "remote", design, skill }. Options: `laps`, `seed`, and `tumble`, the
 * loaded physics engine: every car is a tumble body (physics.js).
 */
export function createRace(
    track,
    racers,
    { laps = LAPS, seed = 1, tumble } = {},
) {
    if (!tumble) throw new Error("createRace needs the tumble engine");
    const rng = createRandom(`race:${seed}`);
    const line = racingLine(track);
    const cars = racers.map((r, i) => {
        const slot = gridSlot(track, i);
        const state = createCarState({
            s: slot.s,
            x: slot.x,
            distance: slot.distance,
            width: r.width ?? 2,
            length: r.length ?? 4.4,
        });
        return {
            ...r,
            index: i,
            state,
            lap: 0,
            lapStart: 0,
            lapTimes: [],
            best: null,
            finished: false,
            finishTime: null,
            place: i + 1,
            // CPU personality: how fast, how wide, how brave.
            pace:
                r.kind === "cpu"
                    ? (r.skill ?? 0.95) * rng.range(0.97, 1.02)
                    : 1,
            lane: rng.range(-1.6, 1.6),
            wobble: rng.range(0, 10),
        };
    });
    const race = {
        track,
        laps,
        cars,
        phase: "countdown", // countdown, racing, finished
        clock: -COUNTDOWN,
        finishOrder: [],
        events: [],
        physics: createRacePhysics(tumble, track),
    };
    cars.forEach((car, i) => addCarBody(race.physics, car, i));
    return race;
}

/** Free the race's physics world. */
export function disposeRace(race) {
    race?.physics?.dispose();
    if (race) race.physics = null;
}

/** The CPU's input for one car this step. */
export function cpuInput(race, car, dt) {
    const { track } = race;
    const st = car.state;
    const v = Math.max(0, st.speed);
    const look = 10 + v * 0.45;
    let target = race.lineAt ? race.lineAt(st.s + look) : 0;
    target += car.lane + Math.sin(race.clock * 0.3 + car.wobble) * 0.8;
    // Go round a car just ahead.
    for (const other of race.cars) {
        if (other === car || other.state.air) continue;
        const ds = track.delta(st.s, other.state.s);
        if (
            ds > 0 &&
            ds < 14 + v * 0.2 &&
            Math.abs(other.state.x - target) < 2.6
        ) {
            const room = track.width / 2 - 2.4;
            const pass = other.state.x > 0 ? -1 : 1;
            target = Math.max(
                -room,
                Math.min(room, other.state.x + pass * 3.2),
            );
        }
    }
    const limit = track.width / 2 - 1.8;
    target = Math.max(-limit, Math.min(limit, target));
    const wantYaw = Math.atan2(target - st.x, look);
    const steer = Math.max(
        -1,
        Math.min(1, (wantYaw - st.yaw) * 3.2 - st.yaw * 0.4),
    );
    // Keep up with the player: a little faster far behind, easier far ahead.
    let scale = car.pace;
    if (race.leaderGap != null) {
        const gap = race.leaderGap(car);
        if (gap < -60) scale *= 1.05;
        else if (gap > 80) scale *= 0.93;
    }
    return { throttle: 1, brake: 0, steer, drift: false, speedScale: scale };
}

/** Standing order: finished first (by finish), then by distance driven. */
export function standings(race) {
    const order = race.cars.slice().sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.state.distance - a.state.distance;
    });
    order.forEach((c, i) => (c.place = i + 1));
    return order;
}

/**
 * Advance the race. `inputFor(car)` returns the input for player and remote
 * cars (remote cars may instead be moved by the caller: return null).
 */
export function stepRace(race, dt, inputFor) {
    const { track } = race;
    race.events.length = 0;
    race.clock += dt;
    if (!race.lineAt) race.lineAt = racingLine(track);
    if (race.phase === "countdown") {
        if (race.clock >= 0) {
            race.phase = "racing";
            race.events.push({ type: "go" });
            for (const c of race.cars) c.lapStart = 0;
        }
    }
    const waiting = race.phase === "countdown";
    const inputs = new Map();
    for (const car of race.cars) {
        car.state.events.length = 0;
        if (car.kind === "remote") continue;
        if (waiting) {
            // On the grid: brakes on, settled on the springs.
            inputs.set(car, { throttle: 0, brake: 0, steer: 0, hold: true });
            continue;
        }
        let input;
        if (car.finished && car.kind !== "remote") {
            // After the line, cars cruise on with the CPU's hands.
            input = cpuInput(race, car, dt);
            input.throttle = 0.5;
        } else if (car.kind === "cpu") input = cpuInput(race, car, dt);
        else input = inputFor(car) ?? { throttle: 0, brake: 0, steer: 0 };
        inputs.set(car, input);
    }
    // The engine steps at its fixed rate; a frame takes as many steps as
    // its time holds (at most four, so a stall doesn't run away).
    const physics = race.physics;
    physics.pending = Math.min(physics.pending + dt, STEP * 4);
    while (physics.pending >= STEP - 1e-9) {
        physics.pending -= STEP;
        for (const [car, input] of inputs)
            driveCar(physics, car.state, input, {
                speedScale: input.speedScale ?? 1,
            });
        physics.world.step();
        afterStep(physics, race.cars, race.events);
    }
    if (waiting) {
        for (const c of race.cars) c.state.events.length = 0;
        race.events.length = 0;
        return race;
    }
    // Laps: lap 1 starts on crossing the line, lap laps+1 is the finish.
    for (const car of race.cars) {
        const d = car.state.distance;
        const lap = d >= 0 ? Math.floor(d / track.length) + 1 : 0;
        if (lap <= car.lap) continue;
        if (car.lap >= 1) {
            const time = race.clock - car.lapStart;
            car.lapTimes.push(time);
            if (car.best == null || time < car.best) car.best = time;
        }
        car.lapStart = Math.max(0, race.clock);
        car.lap = lap;
        if (lap > race.laps && !car.finished) {
            car.finished = true;
            car.finishTime = race.clock;
            race.finishOrder.push(car.id);
            race.events.push({
                type: "finish",
                id: car.id,
                place: race.finishOrder.length,
            });
        } else if (lap > 1) race.events.push({ type: "lap", id: car.id, lap });
    }
    standings(race);
    const humans = race.cars.filter((c) => c.kind !== "cpu");
    const waitFor = humans.length ? humans : race.cars;
    if (race.phase === "racing" && waitFor.every((c) => c.finished)) {
        race.phase = "finished";
        race.events.push({ type: "over" });
    }
    return race;
}

/** The lap a car is on, for the HUD (1 to laps). */
export function lapOf(race, car) {
    return Math.max(1, Math.min(race.laps, car.lap));
}

export function cpuName(rng) {
    return rng.pick(CPU_NAMES);
}

export function pickCpuNames(seed, count) {
    const rng = createRandom(`names:${seed}`);
    const pool = CPU_NAMES.slice();
    const out = [];
    for (let i = 0; i < count; i++)
        out.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
    return out;
}
