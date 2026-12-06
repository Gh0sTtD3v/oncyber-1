/**
 * An arcade motorboat: thrust and drag along the hull, grip across it, a
 * rudder that bites with speed, and springs that float the hull on the
 * waves. Pure numbers, no engine: drivableBoat.ts feeds it keys and applies
 * the result to the boat's mesh.
 *
 * Axes: the hull's bow is its local +x and starboard its local +z. `heading`
 * is the rotation about +y, so the bow points along (cos h, 0, -sin h) and a
 * positive yaw rate turns to port (left).
 */
export type BoatSpec = {
    /** Hull extent from its origin: bow, stern and half the beam. */
    bow: number;
    stern: number;
    halfBeam: number;
    /** Height of the hull's origin above the water it floats on. */
    rideHeight: number;
    /** Forward push at full throttle (units/s²); reverse is weaker. */
    thrust: number;
    reverseThrust: number;
    /** Thrust multiplier while boosting. */
    boost: number;
    /** Drag along the hull: linear (1/s) and quadratic (1/unit). */
    drag: number;
    dragSquared: number;
    /** How fast sideways slip dies (1/s): higher is less drift. */
    grip: number;
    /** Yaw rate at full rudder and cruising speed (rad/s). */
    turnRate: number;
    /** Speed at which the rudder reaches full effect (units/s). */
    rudderSpeed: number;
    /** How fast the yaw rate follows the rudder (1/s). */
    yawResponse: number;
    /** Springs that hold the hull to the water (1/s²) and their damping. */
    floatStiffness: number;
    floatDamping: number;
    /** Bow lift per unit of speed, and lean into a turn (radians). */
    planing: number;
    maxPlaning: number;
    lean: number;
    maxLean: number;
    /** Speed kept after hitting something, along the hit (0 to 1). */
    bounce: number;
};

export const SPEEDBOAT: Omit<
    BoatSpec,
    "bow" | "stern" | "halfBeam" | "rideHeight"
> = {
    thrust: 15,
    reverseThrust: 7,
    boost: 1.7,
    drag: 0.28,
    dragSquared: 0.011,
    grip: 2.6,
    turnRate: 0.85,
    rudderSpeed: 14,
    yawResponse: 2.6,
    floatStiffness: 22,
    floatDamping: 6.5,
    planing: 0.0035,
    maxPlaning: 0.09,
    lean: 0.012,
    maxLean: 0.16,
    bounce: 0.25,
};

export type BoatState = {
    x: number;
    z: number;
    heading: number;
    vx: number;
    vz: number;
    yawRate: number;
    /** Height of the hull's origin, and its vertical speed. */
    y: number;
    vy: number;
    /** Bow up is positive. */
    pitch: number;
    pitchRate: number;
    /** Starboard down is positive. */
    roll: number;
    rollRate: number;
};

export type BoatInput = {
    /** -1 (full astern) to 1 (full ahead). */
    throttle: number;
    /** -1 (starboard) to 1 (port). */
    steer: number;
    boost?: boolean;
};

export type BoatWorld = {
    /** Height of the water surface at a point, now. */
    waterHeight(x: number, z: number): number;
    /** Whether a point on the water is inside something solid. */
    blocked?(x: number, z: number): boolean;
    /** Unit vector out of the obstacle at a point, if there is one. */
    wayOut?(x: number, z: number): [number, number] | null;
    /** The boat is steered back inside this circle. */
    limit?: { x: number; z: number; radius: number };
};

export function restingBoat(
    spec: Pick<BoatSpec, "rideHeight">,
    x: number,
    z: number,
    heading: number,
    waterLevel = 0
): BoatState {
    return {
        x,
        z,
        heading,
        vx: 0,
        vz: 0,
        yawRate: 0,
        y: waterLevel + spec.rideHeight,
        vy: 0,
        pitch: 0,
        pitchRate: 0,
        roll: 0,
        rollRate: 0,
    };
}

/** Speed along the hull: positive ahead, negative astern. */
export function forwardSpeed(state: BoatState): number {
    return (
        state.vx * Math.cos(state.heading) - state.vz * Math.sin(state.heading)
    );
}

const clamp = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, value));

/** Points around the hull's waterline that are tested against obstacles. */
function hullPoints(spec: BoatSpec): [number, number][] {
    const beam = spec.halfBeam * 0.85;
    return [
        [spec.bow, 0],
        [spec.bow * 0.6, beam],
        [spec.bow * 0.6, -beam],
        [0, beam],
        [0, -beam],
        [-spec.stern * 0.7, beam],
        [-spec.stern * 0.7, -beam],
        [-spec.stern, 0],
    ];
}

function stepOnce(
    state: BoatState,
    input: BoatInput,
    world: BoatWorld,
    spec: BoatSpec,
    dt: number
): number {
    const throttle = clamp(input.throttle || 0, -1, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    const cos = Math.cos(state.heading);
    const sin = Math.sin(state.heading);
    // along the hull (bow) and across it (starboard)
    let along = state.vx * cos - state.vz * sin;
    let across = state.vx * sin + state.vz * cos;

    const push =
        throttle >= 0
            ? throttle * spec.thrust * (input.boost ? spec.boost : 1)
            : throttle * spec.reverseThrust;
    along +=
        (push - along * (spec.drag + spec.dragSquared * Math.abs(along))) * dt;
    across *= Math.exp(-spec.grip * dt);

    // the rudder turns the boat only while water flows past it; a little
    // prop wash lets it turn slowly from a standstill under throttle
    const flow = clamp(along / spec.rudderSpeed, -1, 1);
    const wash = throttle * 0.25 * (1 - Math.abs(flow));
    const wanted = steer * spec.turnRate * (flow + wash);
    state.yawRate +=
        (wanted - state.yawRate) * (1 - Math.exp(-spec.yawResponse * dt));
    state.heading += state.yawRate * dt;

    const cos2 = Math.cos(state.heading);
    const sin2 = Math.sin(state.heading);
    state.vx = along * cos2 + across * sin2;
    state.vz = -along * sin2 + across * cos2;

    if (world.limit) {
        const dx = state.x - world.limit.x;
        const dz = state.z - world.limit.z;
        const distance = Math.hypot(dx, dz);
        const over = distance - world.limit.radius;
        if (over > 0) {
            const pull = Math.min(over * 0.6, 40) * dt;
            state.vx -= (dx / distance) * pull;
            state.vz -= (dz / distance) * pull;
        }
    }

    state.x += state.vx * dt;
    state.z += state.vz * dt;

    // obstacles: push the hull out, take away the speed into them
    let impact = 0;
    if (world.blocked) {
        for (const [px, pz] of hullPoints(spec)) {
            const wx = state.x + px * cos2 + pz * sin2;
            const wz = state.z - px * sin2 + pz * cos2;
            if (!world.blocked(wx, wz)) continue;
            let normal = world.wayOut?.(wx, wz) ?? null;
            if (!normal) {
                // deep inside: back out the way the point came
                const rx = wx - state.x;
                const rz = wz - state.z;
                const length = Math.hypot(rx, rz) || 1;
                normal = [-rx / length, -rz / length];
            }
            const [nx, nz] = normal;
            // speed of this point of the hull (yaw swings the ends)
            const rx = wx - state.x;
            const rz = wz - state.z;
            const pvx = state.vx + state.yawRate * rz;
            const pvz = state.vz - state.yawRate * rx;
            const into = -(pvx * nx + pvz * nz);
            state.x += nx * 0.35;
            state.z += nz * 0.35;
            if (into <= 0) continue;
            impact = Math.max(impact, into);
            const kick = into * (1 + spec.bounce);
            state.vx += nx * kick;
            state.vz += nz * kick;
            // a hit off centre spins the hull away from the obstacle
            const lever = rz * nx - rx * nz;
            state.yawRate += clamp(
                (lever * kick) / (spec.bow * spec.bow),
                -1.5,
                1.5
            );
        }
        if (impact > 0) {
            const keep = Math.exp(-1.5 * dt);
            state.vx *= keep;
            state.vz *= keep;
        }
    }

    // float: follow the water under bow, stern and both sides
    const bowX = state.x + spec.bow * 0.7 * cos2;
    const bowZ = state.z - spec.bow * 0.7 * sin2;
    const sternX = state.x - spec.stern * 0.7 * cos2;
    const sternZ = state.z + spec.stern * 0.7 * sin2;
    const sideX = spec.halfBeam * sin2;
    const sideZ = spec.halfBeam * cos2;
    const hBow = world.waterHeight(bowX, bowZ);
    const hStern = world.waterHeight(sternX, sternZ);
    const hStarboard = world.waterHeight(state.x + sideX, state.z + sideZ);
    const hPort = world.waterHeight(state.x - sideX, state.z - sideZ);
    const speed = state.vx * cos2 - state.vz * sin2;

    const targetY =
        (hBow + hStern + hStarboard + hPort) / 4 +
        spec.rideHeight +
        Math.min(Math.abs(speed) * 0.012, 0.35);
    const targetPitch =
        Math.atan2(hBow - hStern, (spec.bow + spec.stern) * 0.7) +
        clamp(speed * spec.planing, -spec.maxPlaning * 0.4, spec.maxPlaning);
    const targetRoll =
        Math.atan2(hPort - hStarboard, spec.halfBeam * 2) -
        clamp(state.yawRate * speed * spec.lean, -spec.maxLean, spec.maxLean);

    const spring = (
        value: number,
        rate: number,
        target: number
    ): [number, number] => {
        const next =
            rate +
            ((target - value) * spec.floatStiffness -
                rate * spec.floatDamping) *
                dt;
        return [value + next * dt, next];
    };
    [state.y, state.vy] = spring(state.y, state.vy, targetY);
    [state.pitch, state.pitchRate] = spring(
        state.pitch,
        state.pitchRate,
        targetPitch
    );
    [state.roll, state.rollRate] = spring(
        state.roll,
        state.rollRate,
        targetRoll
    );
    return impact;
}

/**
 * Advances the boat by `dt` seconds, in steps short enough to stay stable
 * after a slow frame. Returns the hardest hit against an obstacle (units/s,
 * 0 when it touched nothing).
 */
export function stepBoat(
    state: BoatState,
    input: BoatInput,
    world: BoatWorld,
    spec: BoatSpec,
    dt: number
): number {
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    let left = Math.min(dt, 0.25);
    let impact = 0;
    while (left > 1e-6) {
        const step = Math.min(left, 1 / 60);
        impact = Math.max(impact, stepOnce(state, input, world, spec, step));
        left -= step;
    }
    return impact;
}
