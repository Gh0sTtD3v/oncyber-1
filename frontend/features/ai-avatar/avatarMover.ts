/**
 * How an AI avatar gets from where it stands to where it should be. Pure (no
 * three.js) so the stepping is pinned by tests.
 *
 * Routes come from a `PathPlanner`. Today that is a straight line; a
 * planner that knows the space (a graph between guide spots checked against
 * the collision octree, or a navmesh) can replace it with `setPathPlanner`
 * without touching the walking itself.
 */

export interface Point3 {
    x: number;
    y: number;
    z: number;
}

export interface PathPlanner {
    /** Waypoints from `from` (excluded) to `to` (included), or null if unreachable. */
    plan(from: Point3, to: Point3): Point3[] | null | Promise<Point3[] | null>;
}

/** Walks straight there. */
export const straightLinePlanner: PathPlanner = {
    plan: (_from, to) => [{ x: to.x, y: to.y, z: to.z }],
};

let planner: PathPlanner = straightLinePlanner;

export function getPathPlanner() {
    return planner;
}

/** Use another planner for every avatar (pass nothing to go back to straight lines). */
export function setPathPlanner(next: PathPlanner = straightLinePlanner) {
    planner = next;
}

/** Walking pace (m/s) and how fast it turns (rad/s). */
export const WALK_SPEED = 1.3;
export const TURN_SPEED = 7;
/** Closer than this counts as arrived (m). */
export const ARRIVE_DISTANCE = 0.05;

export interface PathProgress {
    position: Point3;
    /** The next waypoint to reach. */
    index: number;
    /** Yaw of the way it is walking (0 = +Z), or null when it didn't move. */
    heading: number | null;
    done: boolean;
}

/**
 * Moves `distance` metres along the waypoints from `position`, passing
 * waypoints as it reaches them.
 */
export function stepAlongPath(
    position: Point3,
    path: Point3[],
    index: number,
    distance: number
): PathProgress {
    const pos = { ...position };
    let heading: number | null = null;
    let left = Math.max(0, distance);
    while (index < path.length) {
        const target = path[index];
        const dx = target.x - pos.x;
        const dy = target.y - pos.y;
        const dz = target.z - pos.z;
        const span = Math.hypot(dx, dy, dz);
        if (Math.hypot(dx, dz) > 1e-6) heading = Math.atan2(dx, dz);
        if (span <= left || span < ARRIVE_DISTANCE) {
            pos.x = target.x;
            pos.y = target.y;
            pos.z = target.z;
            left -= span;
            index++;
            continue;
        }
        if (left <= 0) break;
        const t = left / span;
        pos.x += dx * t;
        pos.y += dy * t;
        pos.z += dz * t;
        left = 0;
        break;
    }
    return { position: pos, index, heading, done: index >= path.length };
}

/** The shortest signed turn from `from` to `to`, in (-PI, PI]. */
export function angleDelta(from: number, to: number) {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d <= -Math.PI) d += Math.PI * 2;
    return d;
}

/** Turns `current` toward `target` by at most `maxStep` radians. */
export function turnToward(current: number, target: number, maxStep: number) {
    const d = angleDelta(current, target);
    if (Math.abs(d) <= maxStep) return current + d;
    return current + Math.sign(d) * maxStep;
}
