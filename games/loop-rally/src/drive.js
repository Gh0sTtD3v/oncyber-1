// How a car drives, in the track's own coordinates: distance along it (s),
// offset across it (x) and heading against it (yaw). Glued to the road, a
// car can't fall off a bank or out of a loop as long as it is fast enough:
// each step checks the push the road needs to give (speed squared times
// how the road bends, plus gravity), and when the road would have to pull
// instead the car takes off and flies in world space until it meets the
// road again (or the ground, and is put back). No three.js scene here, only
// its maths, so the same code runs the player, the CPU racers and tests.
import * as THREE from "three/webgpu";
import { FLAG_BOOST, makeFrame } from "./track.js";

export const DRIVE = {
    gravity: 22, // toy gravity: snappier hills and jumps
    maxSpeed: 56,
    boostSpeed: 74,
    accel: 30,
    boostAccel: 46,
    brake: 46,
    reverse: 10,
    drag: 0.06, // per second, of speed
    steer: 2.1, // yaw rate at low speed, rad/s
    steerFast: 1.15, // yaw rate at top speed
    assist: 0.78, // how much the car turns with the road on its own
    centre: 1.4, // how fast the heading settles back along the road
    maxYaw: 1.1,
    driftSteer: 1.45,
    padBoost: 1.3,
    wallLoss: 0.08,
    downforce: 0.0055,
};

/** A car's driving state at distance `s` and offset `x`. */
export function createCarState({
    s = 0,
    x = 0,
    speed = 0,
    distance = 0,
    width = 2,
    length = 4.4,
} = {}) {
    return {
        s,
        x,
        yaw: 0,
        speed,
        distance, // total distance driven forward (race progress)
        width,
        length,
        air: false,
        airTime: 0,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        up: new THREE.Vector3(0, 1, 0),
        forward: new THREE.Vector3(0, 0, 1),
        boost: 0,
        drifting: false,
        driftDir: 0,
        driftCharge: 0,
        slip: 0,
        steerShown: 0,
        wheelTurn: 0,
        lastGround: s,
        respawn: 0,
        events: [],
    };
}

const F = makeFrame();
const F2 = makeFrame();
const tmp = new THREE.Vector3();
const near = {};

/** The car's world position, forward and up from its track coordinates. */
export function placeOnTrack(track, car) {
    track.frame(car.s, F);
    car.pos.copy(F.pos).addScaledVector(F.right, car.x);
    const heading = car.yaw + car.slip;
    car.forward
        .copy(F.tangent)
        .multiplyScalar(Math.cos(heading))
        .addScaledVector(F.right, Math.sin(heading));
    car.up.copy(F.up);
    return F;
}

function respawn(track, car) {
    const back = car.lastGround - 25;
    const moved = track.delta(car.s, back);
    car.distance += moved;
    car.s = track.wrap(back);
    car.x = 0;
    car.yaw = 0;
    car.speed = 24;
    car.air = false;
    car.airTime = 0;
    car.boost = 0;
    car.drifting = false;
    car.driftCharge = 0;
    car.respawn = 1.2; // seconds of blinking, no collisions
    car.events.push({ type: "respawn" });
}

/**
 * One step. `input` is { throttle 0..1, brake 0..1, steer -1..1 (right +),
 * drift boolean }. `speedScale` lets the CPU drive a little slower or
 * faster. Events (wall, boost, land, launch, respawn, drift-boost) are
 * pushed onto `car.events` for sound and effects.
 */
export function stepCar(track, car, input, dt, { speedScale = 1 } = {}) {
    if (car.respawn > 0) car.respawn = Math.max(0, car.respawn - dt);
    car.boost = Math.max(0, car.boost - dt);
    const throttle = Math.max(0, Math.min(1, input.throttle || 0));
    const brake = Math.max(0, Math.min(1, input.brake || 0));
    const steer = Math.max(-1, Math.min(1, input.steer || 0));
    car.steerShown += (steer - car.steerShown) * Math.min(1, dt * 10);

    if (car.air) return stepAir(track, car, steer, dt);

    track.frame(car.s, F);
    const top =
        (car.boost > 0 ? DRIVE.boostSpeed : DRIVE.maxSpeed) * speedScale;
    // Engine, brakes, drag and the slope.
    let a = 0;
    if (throttle > 0 && car.speed < top)
        a +=
            throttle *
            (car.boost > 0 ? DRIVE.boostAccel : DRIVE.accel) *
            (1 - Math.max(0, car.speed) / (top * 1.08));
    if (car.boost > 0 && car.speed < top) a += 12;
    if (brake > 0)
        a -=
            car.speed > 0.5
                ? brake * DRIVE.brake
                : brake * DRIVE.reverse * (car.speed > -DRIVE.reverse ? 1 : 0);
    a -= car.speed * DRIVE.drag;
    if (car.speed > top) a -= (car.speed - top) * 1.5;
    a -= DRIVE.gravity * F.tangent.y;
    if (!throttle && !brake) a -= Math.sign(car.speed) * 2;
    car.speed += a * dt;

    // Steering: a turn rate that falls off with speed; drifting turns harder.
    const v = car.speed;
    const sp = Math.min(1, Math.abs(v) / DRIVE.maxSpeed);
    let rate = DRIVE.steer + (DRIVE.steerFast - DRIVE.steer) * sp;
    const wantDrift = input.drift && Math.abs(steer) > 0.25 && v > 16;
    if (wantDrift && !car.drifting) {
        car.drifting = true;
        car.driftDir = Math.sign(steer);
        car.driftCharge = 0;
        car.events.push({ type: "drift-start" });
    }
    if (car.drifting && (!input.drift || v < 12)) {
        car.drifting = false;
        const charge = car.driftCharge;
        if (charge > 0.7) {
            car.boost = Math.max(car.boost, charge > 1.6 ? 1.2 : 0.6);
            car.events.push({
                type: "drift-boost",
                level: charge > 1.6 ? 2 : 1,
            });
        }
        car.driftCharge = 0;
    }
    let turn = steer * rate * Math.min(1, Math.abs(v) / 6) * Math.sign(v || 1);
    if (car.drifting) {
        // Steering into the drift turns harder; against it, gentler.
        turn = (car.driftDir * 0.55 + steer * 0.6) * rate * DRIVE.driftSteer;
        car.driftCharge +=
            dt * (0.6 + Math.abs(steer) * 0.6) * Math.min(1, v / 40);
        car.slip += (car.driftDir * 0.38 - car.slip) * Math.min(1, dt * 6);
        car.speed -= dt * 3;
    } else car.slip += (0 - car.slip) * Math.min(1, dt * 8);
    // The road turns under the car; the assist turns the car with it.
    const roadTurn = F.kg * v * dt;
    car.yaw += turn * dt + roadTurn * (1 - DRIVE.assist);
    if (Math.abs(steer) < 0.05 && !car.drifting)
        car.yaw -= car.yaw * Math.min(1, DRIVE.centre * dt);
    car.yaw = Math.max(-DRIVE.maxYaw, Math.min(DRIVE.maxYaw, car.yaw));

    // Move.
    const ds = v * Math.cos(car.yaw) * dt;
    car.x += v * Math.sin(car.yaw) * dt;
    if (car.drifting) car.x -= car.driftDir * Math.abs(v) * 0.05 * dt;
    car.s = track.wrap(car.s + ds);
    car.distance += ds;

    // Walls.
    const half = track.width / 2 - car.width / 2 - 0.15;
    if (Math.abs(car.x) > half) {
        const side = Math.sign(car.x);
        car.x = side * half;
        const into = Math.sin(car.yaw) * side;
        if (into > 0) {
            // A glancing touch scrapes along; a square hit bounces and costs.
            car.yaw = -car.yaw * 0.25;
            car.speed *= 1 - DRIVE.wallLoss * Math.min(1, into * 4);
            if (into > 0.06)
                car.events.push({
                    type: "wall",
                    side,
                    strength: Math.min(1, into * 2 + Math.abs(v) / 80),
                });
        }
    }

    // Boost pads.
    track.frame(car.s, F2);
    if (F2.flag & FLAG_BOOST && Math.abs(car.x) < track.width / 2 - 2.2) {
        if (car.boost < DRIVE.padBoost * 0.7)
            car.events.push({ type: "boost" });
        car.boost = Math.max(car.boost, DRIVE.padBoost);
    }

    // Does the road still hold the car? It pushes with v^2 kn + g up.y.
    // Toy cars hug their track: a little downforce that grows with speed,
    // so only sharp crests (or a boost over one) throw a car into the air.
    const hold =
        car.speed * car.speed * F2.kn +
        DRIVE.gravity * F2.up.y +
        DRIVE.downforce * car.speed * car.speed;
    placeOnTrack(track, car);
    if (hold < -1.5) {
        car.air = true;
        car.airTime = 0;
        car.vel
            .copy(F2.tangent)
            .multiplyScalar(car.speed * Math.cos(car.yaw))
            .addScaledVector(F2.right, car.speed * Math.sin(car.yaw));
        car.events.push({ type: "launch" });
        if (car.drifting) {
            car.drifting = false;
            car.driftCharge = 0;
        }
    } else car.lastGround = car.s;
    car.wheelTurn += (car.speed * dt) / 0.36;
    return car;
}

function stepAir(track, car, steer, dt) {
    car.airTime += dt;
    car.vel.y -= DRIVE.gravity * dt;
    car.pos.addScaledVector(car.vel, dt);
    // Turn in the air a little; level out slowly.
    tmp.copy(car.vel).normalize();
    car.forward.lerp(tmp, Math.min(1, dt * 2.5)).normalize();
    car.forward.applyAxisAngle(car.up, -steer * dt * 1.2);
    car.up.lerp(tmp.set(0, 1, 0), Math.min(1, dt * 0.8)).normalize();
    car.slip *= 0.9;
    track.nearest(car.pos, car.s, 50, near);
    const moved = track.delta(car.s, near.s);
    car.distance += moved;
    car.s = near.s;
    track.frame(car.s, F);
    // Steer the flight back over the road: a toy's magnet, not physics.
    const limit = track.width / 2 - 1.6;
    const across = car.vel.dot(F.right);
    const wantAcross =
        Math.abs(near.lateral) > limit
            ? -(near.lateral - Math.sign(near.lateral) * limit) * 3
            : across * 0.6;
    car.vel.addScaledVector(
        F.right,
        (wantAcross - across) * Math.min(1, dt * 3),
    );
    const into = car.vel.dot(F.up);
    if (
        Math.abs(near.lateral) < track.width / 2 + 0.4 &&
        near.height <= 0.05 &&
        near.height > -3.5 &&
        into <= 0
    ) {
        // Landed.
        car.air = false;
        const along = car.vel.dot(F.tangent);
        const across = car.vel.dot(F.right);
        car.speed = Math.hypot(along, across) * Math.sign(along || 1);
        car.yaw = Math.max(
            -DRIVE.maxYaw,
            Math.min(DRIVE.maxYaw, Math.atan2(across, Math.abs(along))),
        );
        car.x = Math.max(
            -track.width / 2 + 1,
            Math.min(track.width / 2 - 1, near.lateral),
        );
        car.lastGround = car.s;
        car.events.push({
            type: "land",
            strength: Math.min(1, -into / 25),
            airTime: car.airTime,
        });
        placeOnTrack(track, car);
        return car;
    }
    if (car.pos.y < 0.6 || car.airTime > 5) {
        respawn(track, car);
        placeOnTrack(track, car);
    }
    car.wheelTurn += (car.speed * dt) / 0.36;
    return car;
}

/** The world orientation of a car, as a quaternion (+z forward, +y up). */
const M = new THREE.Matrix4();
const X = new THREE.Vector3(),
    Y = new THREE.Vector3(),
    Z = new THREE.Vector3();
export function carQuaternion(car, out = new THREE.Quaternion()) {
    Z.copy(car.forward).normalize();
    Y.copy(car.up).addScaledVector(Z, -car.up.dot(Z)).normalize();
    X.crossVectors(Y, Z).normalize();
    M.makeBasis(X, Y, Z);
    return out.setFromRotationMatrix(M);
}

/**
 * Push two cars apart where they overlap on the road. Returns true when
 * they touched.
 */
export function collide(track, a, b) {
    if (a.air || b.air || a.respawn > 0 || b.respawn > 0) return false;
    const ds = track.delta(a.s, b.s);
    const dx = b.x - a.x;
    const reach = (a.length + b.length) / 2 - 0.3;
    const wide = (a.width + b.width) / 2;
    if (Math.abs(ds) > reach || Math.abs(dx) > wide) return false;
    const overlapX = wide - Math.abs(dx);
    const overlapS = reach - Math.abs(ds);
    if (overlapX < overlapS * 1.2) {
        // Side by side: push sideways.
        const push = (overlapX / 2 + 0.02) * (dx >= 0 ? 1 : -1);
        a.x -= push;
        b.x += push;
        a.yaw -= Math.sign(push) * 0.05;
        b.yaw += Math.sign(push) * 0.05;
    } else {
        // Nose to tail: the one behind is slowed, the one ahead nudged.
        const [back, front] = ds >= 0 ? [a, b] : [b, a];
        const sep = overlapS + 0.02;
        back.s = track.wrap(back.s - sep);
        back.distance -= sep;
        const rel = back.speed - front.speed;
        if (rel > 0) {
            back.speed -= rel * 0.6;
            front.speed += rel * 0.35;
        }
        back.x += dx >= 0 ? -0.15 : 0.15;
    }
    return true;
}
