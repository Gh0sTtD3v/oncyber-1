// The plane's flight along the route: the route carries it forward, the
// player steers it about the route inside a corridor (left/right, up/down)
// and can open the throttle. Pure numbers, stepped with a fixed rule, so
// the bot, the tests and the game see the same flight.
//
// What makes it feel good is all in the easing: inputs set a target
// velocity that the plane reaches with exponential smoothing (quick to
// respond, slow to settle), banking follows the turn it is making (the
// route's curve and the player's own sideways speed), and the corridor
// pushes back softly instead of stopping the plane dead.
import { FINISH_BEFORE, START_AT, clamp, smooth } from "./route.js";

export const FLIGHT = {
    cruise: 34, // m/s along the route
    boost: 54,
    slowest: 18,
    steer: 15, // sideways m/s at full stick (plus a part of the speed)
    climb: 10,
    respond: 3.6, // 1/s, how fast velocity follows the stick
    settle: 2.2, // 1/s, how fast it eases back with no stick
    boostRise: 2.2,
    boostFall: 1.2,
    boostTank: 1, // seconds of boost are counted in `charge` (0..1)
    boostUse: 0.22, // charge per second while boosting
    boostRefill: 0.09,
    above: 20, // highest above the route, m
    groundGap: 5, // nearest the ground, m
};

const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export function createFlight(route, land) {
    const state = {
        s: START_AT,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        speed: FLIGHT.cruise,
        boost: 0,
        charge: 1,
        roll: 0,
        pitch: 0,
        yaw: 0,
        turn: 0,
        bump: 0,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        forward: { x: 0, y: 0, z: -1 },
        done: false,
        time: 0,
        ground: 0,
    };
    const r = {};
    const ahead = {};

    function reset(s = START_AT) {
        Object.assign(state, {
            s,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            speed: FLIGHT.cruise,
            boost: 0,
            charge: 1,
            roll: 0,
            pitch: 0,
            turn: 0,
            bump: 0,
            done: false,
            time: 0,
        });
        place(0);
    }

    /** One step. `input`: { steer -1..1 (right +), climb -1..1, boost bool }. */
    function step(dt, input = {}, flying = true) {
        const steer = flying ? clamp(input.steer ?? 0, -1, 1) : 0;
        const climb = flying ? clamp(input.climb ?? 0, -1, 1) : 0;
        const wantBoost = flying && input.boost && state.charge > 0.02;
        state.boost +=
            ((wantBoost ? 1 : 0) - state.boost) *
            ease(wantBoost ? FLIGHT.boostRise : FLIGHT.boostFall, dt);
        state.charge = clamp(
            state.charge +
                (wantBoost ? -FLIGHT.boostUse : FLIGHT.boostRefill) * dt,
        );
        const end = route.length - FINISH_BEFORE;
        // Ease to a gentle glide after the finish line.
        const after = smooth(end, end + 60, state.s);
        const target =
            (FLIGHT.cruise + (FLIGHT.boost - FLIGHT.cruise) * state.boost) *
                (1 - 0.35 * state.bump) *
                (1 - 0.35 * after) +
            // Diving gains speed, climbing costs a little.
            -state.vy * 0.25;
        state.speed +=
            (Math.max(FLIGHT.slowest, target) - state.speed) * ease(1.4, dt);
        if (flying || state.s < end + 140) state.s += state.speed * dt;
        state.s = Math.min(state.s, route.length - 2);
        if (!state.done && state.s >= end) state.done = true;
        state.time += flying && !state.done ? dt : 0;
        state.bump = Math.max(0, state.bump - dt * 1.5);

        route.at(state.s, r);
        // Sideways and vertical speed follow the stick.
        const side = FLIGHT.steer + state.speed * 0.18;
        state.vx +=
            (steer * side - state.vx) *
            ease(steer ? FLIGHT.respond : FLIGHT.settle, dt);
        state.vy +=
            (climb * FLIGHT.climb - state.vy) *
            ease(climb ? FLIGHT.respond * 0.9 : FLIGHT.settle, dt);
        // After the finish line the plane drifts back to the middle.
        if (state.done) {
            state.vx += -state.x * 0.6 * dt;
            state.vy += (6 - state.y) * 0.4 * dt;
        }
        state.x += state.vx * dt;
        state.y += state.vy * dt;
        // The corridor: soft walls.
        const lane = r.lane;
        const over = Math.abs(state.x) - lane * 0.8;
        if (over > 0) {
            state.vx -= Math.sign(state.x) * over * 9 * dt;
            state.x = clamp(state.x, -lane * 1.15, lane * 1.15);
        }
        const top = FLIGHT.above;
        if (state.y > top) {
            state.vy -= (state.y - top) * 8 * dt;
            state.y = Math.min(state.y, top + 6);
        }
        place(dt);
        // The ground: never closer than groundGap; skimming it shakes.
        const ground = Math.max(
            land.height(state.pos.x, state.pos.z),
            land.waterLevel(state.s) - 0.5,
        );
        state.ground = state.pos.y - ground;
        const gap = FLIGHT.groundGap;
        if (state.ground < gap) {
            const push = gap - state.ground;
            state.y += push;
            state.vy = Math.max(state.vy, 2);
            if (push > 0.4 && flying)
                state.bump = Math.min(1, state.bump + push * 0.08);
            place(0);
            state.ground = gap;
        }
        return state;
    }

    const prev = { x: 0, y: 0, z: 0 };
    function place(dt) {
        route.at(state.s, r);
        prev.x = state.pos.x;
        prev.y = state.pos.y;
        prev.z = state.pos.z;
        state.pos.x = r.x + r.rx * state.x;
        state.pos.z = r.z + r.rz * state.x;
        state.pos.y = r.y + state.y;
        if (dt > 0) {
            state.vel.x = (state.pos.x - prev.x) / dt;
            state.vel.y = (state.pos.y - prev.y) / dt;
            state.vel.z = (state.pos.z - prev.z) / dt;
        }
        // Heading: the route's, turned by the sideways speed.
        const yaw =
            r.heading - Math.atan2(state.vx, Math.max(state.speed, 10)) * 0.9;
        state.yaw = yaw;
        state.forward.x = -Math.sin(yaw);
        state.forward.z = -Math.cos(yaw);
        // Bank into the turn: the route's curve at this speed (a
        // coordinated turn) and the player's own swerve.
        route.at(state.s + state.speed * 0.6, ahead);
        const lateral =
            state.speed * state.speed * (r.curve * 0.4 + ahead.curve * 0.6);
        const bank = clamp(
            Math.atan2(lateral, 9.81) * 0.8 - state.vx * 0.045,
            -1.15,
            1.15,
        );
        state.roll += (bank - state.roll) * ease(5, dt || 1);
        const climbAngle = Math.atan2(
            r.fy * state.speed + state.vy,
            state.speed,
        );
        state.pitch += (climbAngle * 0.9 - state.pitch) * ease(6, dt || 1);
        state.turn = clamp(state.roll * 0.8, -1, 1);
        state.forward.y = Math.sin(state.pitch);
    }

    reset();
    return { state, step, reset, place: () => place(0) };
}
