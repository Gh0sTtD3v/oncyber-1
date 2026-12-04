// The visitor's body: walk, run, jump, gravity, circles to bump into and a
// ground that may have holes. Pure maths on a plain object, so tests and
// the mini games' own sims can drive it.
//
// body = { x, y, z, vx, vy, vz, h, grounded, stun, speed }
// input = { moveX, moveZ (world-space wish, length <= 1), run, jumpPressed }

export const WALK = 4.2;
export const RUN = 6.6;
export const GRAVITY = 20;
export const JUMP = 7.2;
export const RADIUS = 0.35;
const ACCEL = 30; // m/s² toward the wished velocity on the ground
const AIR = 9; // in the air
const STEP = 0.5; // a ledge this high is walked up

export function createBody(x = 0, z = 0, h = 0) {
    return {
        x,
        y: 0,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        h,
        grounded: true,
        stun: 0,
        speed: 0,
        coyote: 0,
        buffer: 0,
    };
}

/**
 * One step. `ground(x, z)` gives the height under (x, z), or null for none.
 * `colliders` are { x, z, r } circles. `bounds` is { x, z, r } to stay in.
 * Returns "landed" | "jumped" | null for sounds and squash.
 */
export function stepBody(
    body,
    input,
    dt,
    { ground, colliders = [], bounds = null, canJump = true }
) {
    let what = null;
    body.stun = Math.max(0, body.stun - dt);
    const control = body.stun > 0 ? 0 : 1;
    const top = input.run ? RUN : WALK;
    let wx = (input.moveX || 0) * control;
    let wz = (input.moveZ || 0) * control;
    const len = Math.hypot(wx, wz);
    if (len > 1) {
        wx /= len;
        wz /= len;
    }
    const accel = (body.grounded ? ACCEL : AIR) * dt;
    const tx = wx * top;
    const tz = wz * top;
    const dvx = tx - body.vx;
    const dvz = tz - body.vz;
    const dv = Math.hypot(dvx, dvz);
    // Knockback (set by a game) keeps its speed above walking pace and only
    // fades with ground friction.
    const k = dv > accel ? accel / dv : 1;
    body.vx += dvx * k;
    body.vz += dvz * k;
    if (len > 0.05 && control) {
        const want = Math.atan2(wx, wz);
        let d = want - body.h;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        body.h += d * Math.min(1, dt * 14);
    }

    // Jump: a small buffer before landing and a little grace after a ledge.
    body.buffer = input.jumpPressed ? 0.12 : Math.max(0, body.buffer - dt);
    body.coyote = body.grounded ? 0.1 : Math.max(0, body.coyote - dt);
    if (canJump && control && body.buffer > 0 && body.coyote > 0) {
        body.vy = JUMP;
        body.grounded = false;
        body.coyote = 0;
        body.buffer = 0;
        what = "jumped";
    }

    body.vy -= GRAVITY * dt;
    let nx = body.x + body.vx * dt;
    let nz = body.z + body.vz * dt;

    // Circles: slide round them.
    for (const c of colliders) {
        const dx = nx - c.x;
        const dz = nz - c.z;
        const r = c.r + RADIUS;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            const ux = dx / d;
            const uz = dz / d;
            nx = c.x + ux * r;
            nz = c.z + uz * r;
            // Keep only the part of the velocity along the circle.
            const into = body.vx * ux + body.vz * uz;
            if (into < 0) {
                body.vx -= into * ux;
                body.vz -= into * uz;
            }
        }
    }
    if (bounds) {
        const dx = nx - bounds.x;
        const dz = nz - bounds.z;
        const d = Math.hypot(dx, dz);
        if (d > bounds.r - RADIUS) {
            nx = bounds.x + (dx / d) * (bounds.r - RADIUS);
            nz = bounds.z + (dz / d) * (bounds.r - RADIUS);
        }
    }
    // A wall (ground much higher than the feet) stops the move.
    const g = ground(nx, nz);
    if (g != null && g > body.y + STEP) {
        nx = body.x;
        nz = body.z;
    }
    body.x = nx;
    body.z = nz;
    body.y += body.vy * dt;
    const under = ground(body.x, body.z);
    if (
        under != null &&
        body.y <= under + (body.grounded ? 0.08 : 0) &&
        body.vy <= 0.01
    ) {
        if (!body.grounded && body.vy < -2) what = "landed";
        body.y = under;
        body.vy = 0;
        body.grounded = true;
        // Ground friction takes knockback away.
        if (!len) {
            const f = Math.max(0, 1 - dt * 10);
            body.vx *= f;
            body.vz *= f;
        }
    } else
        body.grounded =
            under != null && Math.abs(body.y - under) < 0.02 && body.vy <= 0;
    body.speed = Math.hypot(body.vx, body.vz);
    return what;
}

/** Turn a stick (x right, y forward) into a world wish for a camera yaw. */
export function cameraWish(stickX, stickY, yaw) {
    // Camera looks along (-sin yaw, -cos yaw) on the ground.
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    return { x: fx * stickY + rx * stickX, z: fz * stickY + rz * stickX };
}
