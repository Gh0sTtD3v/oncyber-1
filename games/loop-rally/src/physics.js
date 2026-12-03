// The cars as tumble rigid bodies (docs/games/physics.md). Each car is a
// box with four wheels: every step, each wheel looks for the road below it
// (the track's own surface, read from its samples, so loops and banks are
// exact and there are no seams) and pushes the body up with a spring and a
// damper. Where the wheels touch, the engine drives the car along the road,
// the tyres grip it sideways and the steering turns it about the road's up.
// Everything else is the engine's: the car's weight and momentum, a crest
// that throws it, a landing that bounces it, a loop it is too slow for, a
// knock from another car, a wall it scrapes along. The walls, the ground
// and the other cars are tumble bodies, so those contacts are solved by the
// engine, not faked.
//
// Gravity is the toy's (DRIVE.gravity), applied here, so only the cars feel
// it and it can be read in the same units as the old drive model's.
import * as THREE from "three/webgpu";
// Imported by path (not the kit alias) so the tests run it in Node too.
import { createPhysicsWorld, STEP } from "../../kits/physics/src/world.ts";
import { DRIVE } from "./drive.js";
import { FLAG_BOOST, makeFrame } from "./track.js";

export { STEP };

/** How a car's body and wheels are put together, in the car's own frame. */
export const RIG = {
    height: 0.7, // the body box (its floor rides well above the road)
    /** Body centre above the road at rest (the model's origin is on the road). */
    ride: 0.72,
    /** Wheel anchors below the body centre, and the spring's free length. */
    anchorY: -0.2,
    rest: 0.7,
    /** Spring and damper per wheel, per kg of the car. */
    spring: 70, // plus a stiff cubic term, so loops don't bottom out
    stiff: 2500,
    damper: 7,
    /** Tyre grip: sideways speed taken off each step, and a cap from load. */
    grip: 0.85,
    driftGrip: 0.12,
    friction: 2.4,
    /** Wall height of the collider (above the visible lip, so no hopping). */
    wall: 1.9,
    mass: 900,
    /** How hard a car on its wheels turns back upright, 1/s^2. */
    righting: 6,
    /** How quickly a grounded car's turning follows the road's, 1/s. */
    follow: 18,
};

const WALL_ID = "wall";
const GROUND_ID = "ground";
const carId = (index) => `car:${index}`;

const v3 = (v) => [v.x, v.y, v.z];

/**
 * The race's physics: a tumble world holding the walls, the ground and a
 * body for each car. `tumble` is the loaded engine (`await tumble.init()`).
 */
export function createRacePhysics(tumble, track) {
    const world = createPhysicsWorld(tumble, { gravity: [0, 0, 0] });
    // The walls: both sides, from under the road to above the lip, one
    // quad every two samples. One static mesh.
    const d = track.data;
    const n = track.count;
    const every = 2;
    const tris = [];
    const P = new THREE.Vector3(),
        U = new THREE.Vector3(),
        R = new THREE.Vector3();
    const corner = (i, side, y, out) => {
        P.fromArray(d.p, i * 3);
        U.fromArray(d.u, i * 3);
        R.fromArray(d.r, i * 3);
        return out
            .copy(P)
            .addScaledVector(R, side * (track.width / 2))
            .addScaledVector(U, y);
    };
    const a = new THREE.Vector3(),
        b = new THREE.Vector3(),
        c = new THREE.Vector3(),
        e = new THREE.Vector3();
    for (let k = 0; k < n; k += every) {
        const i = k,
            j = (k + every) % n;
        for (const side of [-1, 1]) {
            corner(i, side, -0.6, a);
            corner(j, side, -0.6, b);
            corner(j, side, RIG.wall, c);
            corner(i, side, RIG.wall, e);
            // Both windings: a wall stops a car from either side.
            tris.push(...v3(a), ...v3(b), ...v3(c));
            tris.push(...v3(a), ...v3(c), ...v3(e));
            tris.push(...v3(a), ...v3(c), ...v3(b));
            tris.push(...v3(a), ...v3(e), ...v3(c));
        }
        // The road itself, under the wheels' springs: the body only meets
        // it when a car lands on its roof, but nothing falls through it.
        // A little under the surface, so a body skimming the road on its
        // springs never catches the mesh's seams.
        corner(i, -1, -0.2, a);
        corner(j, -1, -0.2, b);
        corner(j, 1, -0.2, c);
        corner(i, 1, -0.2, e);
        tris.push(...v3(a), ...v3(c), ...v3(b));
        tris.push(...v3(a), ...v3(e), ...v3(c));
    }
    world.add({
        id: WALL_ID,
        shape: "mesh",
        triangles: tris,
        motion: "static",
        friction: 0.05,
    });
    world.add({
        id: GROUND_ID,
        shape: "box",
        size: [4000, 2, 4000],
        motion: "static",
        position: [0, -1, 0],
        friction: 0.8,
    });

    const contacts = [];
    world.onContact((contact) => contacts.push(contact));

    return {
        world,
        track,
        contacts,
        pending: 0,
        handles: new Map(), // car state -> handle
        dispose() {
            world.dispose();
        },
    };
}

const F = makeFrame();
const FW = makeFrame();
const near = {};
const q = new THREE.Quaternion();
const fwd = new THREE.Vector3();
const up = new THREE.Vector3();
const right = new THREE.Vector3();
const centre = new THREE.Vector3();
const vel = new THREE.Vector3();
const spin = new THREE.Vector3();
const anchor = new THREE.Vector3();
const arm = new THREE.Vector3();
const pointVel = new THREE.Vector3();
const tmp = new THREE.Vector3();
const roadFwd = new THREE.Vector3();
const roadRight = new THREE.Vector3();
const roadUp = new THREE.Vector3();
const M = new THREE.Matrix4();
const BUF3 = [0, 0, 0];
const BUF4 = [0, 0, 0, 1];

/** The rotation of a car whose forward and up are given. */
const BX = new THREE.Vector3(),
    BY = new THREE.Vector3(),
    BZ = new THREE.Vector3();
function basisQuat(forward, upv, out) {
    const z = BZ.copy(forward).normalize();
    const y = BY.copy(upv).addScaledVector(z, -upv.dot(z)).normalize();
    const x = BX.crossVectors(y, z).normalize();
    M.makeBasis(x, y, z);
    return out.setFromRotationMatrix(M);
}

/** Put a car's body on the road at its state's s and x, moving at speed. */
export function addCarBody(physics, car, index) {
    const st = car.state;
    physics.track.frame(st.s, F);
    centre
        .copy(F.pos)
        .addScaledVector(F.right, st.x)
        .addScaledVector(F.up, RIG.ride);
    basisQuat(F.tangent, F.up, q);
    const handle = physics.world.add({
        id: carId(index),
        shape: "box",
        size: [st.width * 0.92, RIG.height, st.length * 0.94],
        position: v3(centre),
        rotation: [q.x, q.y, q.z, q.w],
        mass: RIG.mass,
        friction: 0.15,
        bounce: 0.1,
        gravity: 0,
        fast: true,
        velocity: v3(tmp.copy(F.tangent).multiplyScalar(st.speed)),
    });
    physics.handles.set(st, handle);
    st.body = handle;
    st.wheels = [];
    const hx = st.width * 0.4,
        hz = st.length * 0.34;
    for (const [x, z] of [
        [-hx, hz],
        [hx, hz],
        [-hx, -hz],
        [hx, -hz],
    ])
        st.wheels.push({
            local: new THREE.Vector3(x, RIG.anchorY, z),
            front: z > 0,
            touching: false,
            compression: 0,
        });
    st.grounded = 0; // wheels on the road
    st.groundTime = 0;
    st.flipped = 0;
    readCar(physics, st, true);
    return handle;
}

/** Body pose and speed from the engine into the car state. */
function readBody(physics, st) {
    const w = physics.world;
    const h = st.body;
    w.position(h, BUF3);
    centre.fromArray(BUF3);
    w.rotation(h, BUF4);
    q.set(BUF4[0], BUF4[1], BUF4[2], BUF4[3]);
    fwd.set(0, 0, 1).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    right.crossVectors(fwd, up).normalize();
    w.velocity(h, BUF3);
    vel.fromArray(BUF3);
    w.spin(h, BUF3);
    spin.fromArray(BUF3);
}

/**
 * The car state from its body: where it is along the track and across it,
 * its heading against the road, speed, and the drawing pose.
 */
function readCar(physics, st, first = false) {
    const track = physics.track;
    readBody(physics, st);
    track.nearest(centre, st.s, first ? 30 : 20, near);
    if (!first) st.distance += track.delta(st.s, near.s);
    st.s = near.s;
    track.frame(st.s, F);
    st.x = near.lateral;
    st.height = near.height;
    st.speed = vel.dot(fwd);
    st.vel.copy(vel);
    const along = fwd.dot(F.tangent),
        across = fwd.dot(F.right);
    st.yaw = Math.atan2(across, Math.max(1e-3, Math.abs(along)));
    st.forward.copy(fwd);
    st.up.copy(up);
    // The model's origin is on the road, between the wheels.
    st.pos.copy(centre).addScaledVector(up, -RIG.ride);
    st.quaternion = st.quaternion ?? new THREE.Quaternion();
    st.quaternion.copy(q);
    const sideways = vel.dot(right);
    st.slipAngle =
        Math.abs(st.speed) > 4 ? Math.atan2(sideways, Math.abs(st.speed)) : 0;
    // How far the nose points off the way the car is going (the camera
    // and the lean read it), positive with the nose to the right.
    st.slip += (-st.slipAngle - st.slip) * 0.2;
}

/**
 * One fixed step for one car: wheels, engine, brakes, grip, steering and
 * gravity, as impulses on its body. The engine steps afterwards.
 */
export function driveCar(physics, st, input, { speedScale = 1 } = {}) {
    const dt = STEP;
    const w = physics.world;
    const track = physics.track;
    const h = st.body;
    const m = RIG.mass;
    if (st.respawn > 0) st.respawn = Math.max(0, st.respawn - dt);
    st.boost = Math.max(0, st.boost - dt);
    const throttle = Math.max(0, Math.min(1, input.throttle || 0));
    const brake = Math.max(0, Math.min(1, input.brake || 0));
    const steer = Math.max(-1, Math.min(1, input.steer || 0));
    st.steerShown += (steer - st.steerShown) * Math.min(1, dt * 10);
    readBody(physics, st);

    // Gravity, the toy's.
    w.push(h, [0, -DRIVE.gravity * m * dt, 0]);

    // Wheels: each finds the road under it along the road's own up.
    let touching = 0;
    roadUp.set(0, 0, 0);
    let load = 0;
    for (const wheel of st.wheels) {
        anchor.copy(wheel.local).applyQuaternion(q).add(centre);
        track.frame(st.s, F);
        const sAt = st.s + tmp.copy(anchor).sub(F.pos).dot(F.tangent);
        track.frame(sAt, FW);
        tmp.copy(anchor).sub(FW.pos);
        const height = tmp.dot(FW.up);
        const lateral = tmp.dot(FW.right);
        wheel.touching = false;
        wheel.compression = 0;
        // The wheel must point at the road (not a car on its roof) and be
        // over it, not far under it.
        const facing = up.dot(FW.up);
        if (
            Math.abs(lateral) > track.width / 2 + 0.3 ||
            height > RIG.rest ||
            height < -1.2 ||
            facing < 0.25
        )
            continue;
        const compression = RIG.rest - height;
        arm.copy(anchor).sub(centre);
        pointVel.crossVectors(spin, arm).add(vel);
        const into = pointVel.dot(FW.up); // < 0: moving into the road
        let force =
            (RIG.spring * compression + RIG.stiff * compression ** 3) * m -
            RIG.damper * m * into;
        // Bottomed out: a hard stop, so no wheel goes through the road.
        if (height < 0.08 && into < 0) force += (-into * m) / dt / 4;
        force = Math.max(0, force);
        w.push(h, v3(tmp.copy(FW.up).multiplyScalar(force * dt)), v3(anchor));
        wheel.touching = true;
        wheel.compression = compression;
        touching++;
        load += force;
        roadUp.addScaledVector(FW.up, force + 1e-3);
    }
    const wasGrounded = st.grounded > 0;
    st.grounded = touching;

    if (touching) {
        roadUp.normalize();
        roadFwd.copy(fwd).addScaledVector(roadUp, -fwd.dot(roadUp));
        if (roadFwd.lengthSq() < 1e-6) roadFwd.copy(F.tangent);
        roadFwd.normalize();
        roadRight.crossVectors(roadFwd, roadUp).normalize();
        const v = vel.dot(roadFwd);
        const top =
            (st.boost > 0 ? DRIVE.boostSpeed : DRIVE.maxSpeed) * speedScale;
        const share = touching / 4;
        // Engine, brakes, drag.
        let a = 0;
        if (throttle > 0 && v < top)
            a +=
                throttle *
                (st.boost > 0 ? DRIVE.boostAccel : DRIVE.accel) *
                (1 - Math.max(0, v) / (top * 1.08));
        if (st.boost > 0 && v < top) a += 12;
        if (brake > 0)
            a -=
                v > 0.5
                    ? brake * DRIVE.brake
                    : brake * DRIVE.reverse * (v > -DRIVE.reverse ? 1 : 0);
        a -= v * DRIVE.drag;
        if (v > top) a -= (v - top) * 1.5;
        if (!throttle && !brake) a -= Math.sign(v) * 2;
        // Held on the grid: wheels locked.
        if (input.hold) a = -v / dt / 2;
        w.push(h, v3(tmp.copy(roadFwd).multiplyScalar(m * a * dt * share)));

        // Drifting.
        const wantDrift = input.drift && Math.abs(steer) > 0.25 && v > 16;
        if (wantDrift && !st.drifting) {
            st.drifting = true;
            st.driftDir = Math.sign(steer);
            st.driftCharge = 0;
            st.events.push({ type: "drift-start" });
        }
        if (st.drifting && (!input.drift || v < 12)) endDrift(st, true);
        if (st.drifting)
            st.driftCharge +=
                dt * (0.6 + Math.abs(steer) * 0.6) * Math.min(1, v / 40);

        // Tyres: take most of the sideways speed off, as far as the load
        // lets them (a light car on a crest slides).
        const side = vel.dot(roadRight);
        const grip = st.drifting ? RIG.driftGrip : RIG.grip;
        let dv = -side * grip;
        const cap = (RIG.friction * load * dt) / m;
        dv = Math.max(-cap, Math.min(cap, dv));
        w.push(h, v3(tmp.copy(roadRight).multiplyScalar(m * dv)));

        // Toy downforce: grows with speed, presses the car into its track.
        w.push(
            h,
            v3(
                tmp
                    .copy(roadUp)
                    .multiplyScalar(-DRIVE.downforce * v * v * m * dt * share),
            ),
        );

        // Steering: a yaw rate about the road's up. The road turns under
        // the car; the assist turns the car with it.
        const sp = Math.min(1, Math.abs(v) / DRIVE.maxSpeed);
        const rate = DRIVE.steer + (DRIVE.steerFast - DRIVE.steer) * sp;
        let turn =
            steer * rate * Math.min(1, Math.abs(v) / 6) * Math.sign(v || 1);
        if (st.drifting)
            turn = (st.driftDir * 0.55 + steer * 0.6) * rate * DRIVE.driftSteer;
        track.frame(st.s, F);
        let wantSpin = -turn + DRIVE.assist * F.kg * v;
        if (Math.abs(steer) < 0.05 && !st.drifting)
            wantSpin += st.yaw * DRIVE.centre;
        if (Math.abs(st.yaw) > DRIVE.maxYaw)
            wantSpin += (st.yaw - Math.sign(st.yaw) * DRIVE.maxYaw) * 6;
        // Pitch and roll follow the road as it bends and banks under the
        // car at this speed (the road's own turning, read from two frames),
        // with a pull back to the road's up: on its wheels a toy car keeps
        // to its track's shape, so loops and twists hold. Knocks from cars
        // and walls still rock it; in the air it tumbles freely.
        roadSpin(track, st.s, v, dt, omega);
        omega.addScaledVector(roadUp, -omega.dot(roadUp));
        omega.addScaledVector(tmp.crossVectors(up, roadUp), RIG.righting);
        omega.addScaledVector(roadUp, wantSpin);
        const blend = Math.min(1, dt * RIG.follow) * share;
        spin.lerp(omega, blend);
        w.setSpin(h, v3(spin));

        st.lastGround = st.s;
        if (!wasGrounded && st.air) {
            st.events.push({
                type: "land",
                strength: Math.min(1, load / m / 400),
                airTime: st.airTime,
            });
        }
        st.air = false;
        st.airTime = 0;
        st.groundTime += dt;
        // Boost pads.
        track.frame(st.s, F);
        if (F.flag & FLAG_BOOST && Math.abs(st.x) < track.width / 2 - 2.2) {
            if (st.boost < DRIVE.padBoost * 0.7)
                st.events.push({ type: "boost" });
            st.boost = Math.max(st.boost, DRIVE.padBoost);
        }
    } else {
        st.airTime += dt;
        st.groundTime = 0;
        if (!st.air && st.airTime > 0.12) {
            st.air = true;
            if (Math.abs(st.speed) > 12) st.events.push({ type: "launch" });
            if (st.drifting) endDrift(st, false);
        }
        flyHome(physics, st, steer, dt);
    }

    // A car on its roof, or off the track on the ground, goes back.
    track.frame(st.s, F);
    const upright = up.dot(F.up);
    st.flipped =
        upright < 0.2 && Math.abs(st.speed) < 6 && !st.grounded
            ? st.flipped + dt
            : 0;
    const offTrack =
        centre.y < 1.6 &&
        (Math.abs(near.lateral ?? 0) > track.width / 2 + 1 || st.height < -2);
    // Wedged (on a wall, in a loop it is too slow for) with the throttle on.
    st.stuck =
        throttle > 0.5 && Math.abs(st.speed) < 2.5 ? (st.stuck ?? 0) + dt : 0;
    st.why =
        st.flipped > 1.2
            ? "flipped"
            : st.airTime > 5
              ? "air"
              : offTrack
                ? "off"
                : "stuck";
    if (st.flipped > 0.8 && Math.abs(st.height) < 2.5)
        uprightInPlace(physics, st);
    else if (st.flipped > 1.2 || st.airTime > 5 || offTrack || st.stuck > 2.5)
        respawn(physics, st);
    st.wheelTurn += (st.speed * dt) / 0.36;
}

const QA = new THREE.Quaternion();
const QB = new THREE.Quaternion();
const FA = makeFrame();
const FB = makeFrame();
const omega = new THREE.Vector3();
const frameQuat = (f, out) => basisQuat(f.tangent, f.up, out);
/** The road's angular velocity under a car at distance s moving at v. */
function roadSpin(track, s, v, dt, out) {
    track.frame(s, FA);
    track.frame(s + v * dt, FB);
    frameQuat(FA, QA);
    frameQuat(FB, QB);
    QB.multiply(QA.invert()); // world rotation from A to B
    if (QB.w < 0) QB.set(-QB.x, -QB.y, -QB.z, -QB.w);
    const angle = 2 * Math.acos(Math.min(1, QB.w));
    const sin = Math.sqrt(Math.max(0, 1 - QB.w * QB.w));
    if (sin < 1e-6 || dt <= 0) return out.set(0, 0, 0);
    return out
        .set(QB.x / sin, QB.y / sin, QB.z / sin)
        .multiplyScalar(angle / dt);
}

/** In the air: a light hand steers the flight back over the road. */
function flyHome(physics, st, steer, dt) {
    const w = physics.world;
    const track = physics.track;
    const h = st.body;
    track.nearest(centre, st.s, 30, near);
    track.frame(near.s, F);
    if (near.height > -2 && near.height < 25 && Math.abs(near.lateral) < 30) {
        const limit = track.width / 2 - 1.6;
        const across = vel.dot(F.right);
        let want =
            Math.abs(near.lateral) > limit
                ? -(near.lateral - Math.sign(near.lateral) * limit) * 3
                : across * 0.6;
        want = Math.max(across - 12, Math.min(across + 12, want));
        w.push(
            h,
            v3(
                tmp
                    .copy(F.right)
                    .multiplyScalar(
                        (want - across) * Math.min(1, dt * 3) * RIG.mass,
                    ),
            ),
        );
        // Turn the wheels toward the road, slowly, like a toy's balance.
        tmp.crossVectors(up, F.up);
        // And the nose round toward the road's direction, so a car lands
        // pointing down the track, not across it.
        const yaw = Math.atan2(
            fwd.dot(F.right),
            Math.max(1e-3, Math.abs(fwd.dot(F.tangent))),
        );
        spin.multiplyScalar(0.985)
            .addScaledVector(tmp, dt * 6)
            .addScaledVector(F.up, (yaw * 2.5 - steer * 1.5) * dt);
        w.setSpin(h, v3(spin));
    }
}

function endDrift(st, reward) {
    st.drifting = false;
    const charge = st.driftCharge;
    if (reward && charge > 0.7) {
        st.boost = Math.max(st.boost, charge > 1.6 ? 1.2 : 0.6);
        st.events.push({ type: "drift-boost", level: charge > 1.6 ? 2 : 1 });
    }
    st.driftCharge = 0;
}

/** Back on the road 25 m before where the car last had its wheels down. */
export function respawn(physics, st) {
    const track = physics.track;
    const back = track.wrap(st.lastGround - 25);
    st.distance += track.delta(st.s, back);
    st.s = back;
    track.frame(back, F);
    centre.copy(F.pos).addScaledVector(F.up, RIG.ride + 0.1);
    basisQuat(F.tangent, F.up, q);
    const w = physics.world;
    w.teleport(st.body, v3(centre), [q.x, q.y, q.z, q.w]);
    w.setVelocity(st.body, v3(tmp.copy(F.tangent).multiplyScalar(24)));
    w.setSpin(st.body, [0, 0, 0]);
    st.air = false;
    st.airTime = 0;
    st.flipped = 0;
    st.stuck = 0;
    st.boost = 0;
    st.drifting = false;
    st.driftCharge = 0;
    st.respawn = 1.2;
    st.events.push({ type: "respawn", why: st.why });
}

/** A car on its roof on the road: turned back onto its wheels where it is. */
function uprightInPlace(physics, st) {
    const track = physics.track;
    track.frame(st.s, F);
    const x = Math.max(
        -track.width / 2 + 1.4,
        Math.min(track.width / 2 - 1.4, st.x),
    );
    centre
        .copy(F.pos)
        .addScaledVector(F.right, x)
        .addScaledVector(F.up, RIG.ride + 0.3);
    basisQuat(F.tangent, F.up, q);
    const w = physics.world;
    w.teleport(st.body, v3(centre), [q.x, q.y, q.z, q.w]);
    w.setVelocity(st.body, v3(tmp.copy(F.tangent).multiplyScalar(8)));
    w.setSpin(st.body, [0, 0, 0]);
    st.flipped = 0;
    st.stuck = 0;
    st.respawn = 0.6;
    st.events.push({ type: "upright" });
}

/**
 * After the engine stepped: read every car back, and turn the engine's
 * contacts into the race's events (walls, bumps).
 */
export function afterStep(physics, cars, raceEvents) {
    for (const car of cars) readCar(physics, car.state);
    const byHandle = new Map();
    for (const car of cars) byHandle.set(car.state.body, car);
    for (const c of physics.contacts.splice(0)) {
        const A = byHandle.get(c.a),
            B = byHandle.get(c.b);
        if (A && B) {
            raceEvents?.push({
                type: "bump",
                a: A.id,
                b: B.id,
                speed: c.speed,
            });
            for (const car of [A, B])
                if (c.speed > 2)
                    car.state.events.push({
                        type: "bump",
                        strength: Math.min(1, c.speed / 20),
                    });
            continue;
        }
        const car = A ?? B;
        const other = A ? c.idB : c.idA;
        if (car && other === WALL_ID && c.speed > 0.6)
            car.state.events.push({
                type: "wall",
                side: Math.sign(car.state.x) || 1,
                strength: Math.min(
                    1,
                    c.speed / 12 + Math.abs(car.state.speed) / 80,
                ),
            });
    }
}
