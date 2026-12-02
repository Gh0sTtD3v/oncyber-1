/**
 * Getting around a world that isn't flat: steps, drops, walls, ledges and
 * gaps. Pure numbers and rays: no renderer, so a game's simulation, a bot
 * and the tests run it the same.
 *
 * The walker (the locomotion kit) keeps walking, running and jumping as
 * the lobby does, with its height above "the ground". This file says
 * where the ground is, stops the walker at walls, lands it on what it
 * jumps onto, and when the visitor heads into something they could get
 * over, takes the body through it:
 *
 * | Mode     | When                                                           |
 * | -------- | -------------------------------------------------------------- |
 * | `walk`   | On the ground: steps up to `stepHeight` are walked up          |
 * | `air`    | Jumping or falling; lands on whatever is under the feet        |
 * | `vault`  | A low, thin obstacle (a fence, a bench) is jumped at           |
 * | `mantle` | A low, deep one (a ledge, a crate) is jumped or pushed against |
 * | `leap`   | Up to a ledge too high to step on, to hang from it             |
 * | `hang`   | Hanging from a ledge: shimmy sideways, climb up, or drop       |
 * | `climb`  | From hanging, up onto the top                                  |
 * | `jump`   | `jumpTo(point)`: an arc to a chosen spot                       |
 *
 * The output says where the body is and where hands and feet go; the
 * avatar's IK puts them there (`applyTraversal`). The transitions live in
 * `step()`, one place, as docs/state-machines.md asks.
 */
import type { GroundProbe } from "../../../../frontend/features/lobby/proceduralRig.ts";
import type { RayWorld } from "./ground.ts";

export interface Vec {
    x: number;
    y: number;
    z: number;
}
export type TraversalMode =
    | "walk"
    | "air"
    | "vault"
    | "mantle"
    | "leap"
    | "hang"
    | "climb"
    | "jump";

/** A ledge in front of the body. */
export interface Ledge {
    /** On the top surface, at the wall's edge, in front of the body. */
    edge: Vec;
    /** Horizontal, out of the wall toward the body. */
    normal: Vec;
    /** Along the wall, to the body's left as it faces the wall. */
    along: Vec;
    /** Top over the feet. */
    height: number;
    /** How far the top goes back from the edge (capped at `deep`). */
    depth: number;
    /** Where the feet land beyond a thin obstacle, when there is ground there. */
    beyond: Vec | null;
    /** Room over the top to stand (or crouch) on it. */
    room: number;
}

export interface TraversalOptions {
    /** Rays into the world. The physics kit's world fits. */
    world: RayWorld;
    /** Bodies that are not ground or wall (the player's own body, a ball). */
    skip?: (handle: number) => boolean;
    /** The avatar's height, metres. Default 1.75. */
    height?: number;
    /** Walked up without a jump. Default 0.42. */
    stepHeight?: number;
    /** The body's radius against walls. Default 0.28. */
    radius?: number;
}

export interface TraversalInput {
    /** Where the walker has the feet (its `x`, `z`) and its height over the ground (`y`). */
    x: number;
    z: number;
    lift: number;
    /** Vertical speed, m/s (the walker's `vy` times its scale). */
    vy: number;
    /** Ground velocity, m/s. */
    vx: number;
    vz: number;
    /** The way the body faces: radians, 0 faces +z. */
    heading: number;
    /** The way the stick points, in the world (length 0..1). */
    intent: { x: number; z: number };
    /** Jump pressed this frame (not held). */
    jump: boolean;
}

export interface TraversalOutput {
    mode: TraversalMode;
    /** Where to draw the feet (the avatar's root). */
    position: Vec;
    heading: number;
    /** True while traversal moves the body, not the walker. */
    driving: boolean;
    /** IK goals, world positions, or null to leave a limb to the clips. */
    hands: { left: Vec | null; right: Vec | null };
    feet: { left: Vec | null; right: Vec | null };
    /** 0 standing .. 1 tucked. */
    crouch: number;
    /** Where the eyes go, or null. */
    look: Vec | null;
    /** The clip family to play: on the ground, in the air, or hanging still. */
    motion: "ground" | "air" | "hang" | "walk";
    /** Set once when an action ends: put the walker here with this velocity. */
    release: null | {
        x: number;
        z: number;
        lift: number;
        vx: number;
        vy: number;
        vz: number;
        /**
         * Only the ground changed under a body in the air, by this much
         * (old ground minus new): the walker keeps its own position and
         * speed and is that much higher over it.
         */
        rebase?: number;
    };
    /** The ground under the feet, world y (what the walker's `y` is over). */
    base: number;
    /**
     * The action under way (a vault, a mantle, a climb, a leap, a jump):
     * seconds into it and how long it lasts. Null while walking or hanging.
     */
    action: null | { time: number; duration: number };
}

const v = (x = 0, y = 0, z = 0): Vec => ({ x, y, z });
const add = (a: Vec, b: Vec, k = 1): Vec =>
    v(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
const lerp = (a: Vec, b: Vec, t: number): Vec =>
    v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const clamp = (x: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, x));
const smooth = (t: number) => {
    t = clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
};
const flatLength = (a: { x: number; z: number }) => Math.hypot(a.x, a.z);
/** Quadratic Bézier: a start, a control and an end. */
/** The hips over the feet when standing, in avatar heights of 1.8 m. */
const HIPS = 0.95;
const curve = (a: Vec, c: Vec, b: Vec, t: number) =>
    lerp(lerp(a, c, t), lerp(c, b, t), t);

/**
 * The ledge in front of `feet` along `forward`, between `min` and `max`
 * over the feet and within `reach`, or null.
 */
export function findLedge(
    ray: (o: Vec, d: Vec, length: number) => Vec | null,
    feet: Vec,
    forward: Vec,
    options: {
        min: number;
        max: number;
        reach?: number;
        deep?: number;
    }
): Ledge | null {
    const reach = options.reach ?? 0.8;
    const deep = options.deep ?? 1.4;
    const f = norm(v(forward.x, 0, forward.z));
    if (!f) return null;
    // The lowest part of the wall, rising until something is in the way.
    let wall: Vec | null = null;
    for (let h = 0.15; h <= options.max + 1e-6; h += 0.12) {
        const hit = ray(v(feet.x, feet.y + h, feet.z), f, reach);
        if (hit) {
            wall = hit;
            break;
        }
    }
    if (!wall) return null;
    // The wall's face from two rays beside the first.
    const side = v(-f.z, 0, f.x);
    const left = ray(
        add(v(feet.x, wall.y, feet.z), side, -0.12),
        f,
        reach + 0.3
    );
    const right = ray(
        add(v(feet.x, wall.y, feet.z), side, 0.12),
        f,
        reach + 0.3
    );
    let normal = v(-f.x, 0, -f.z);
    if (left && right) {
        const along = v(right.x - left.x, 0, right.z - left.z);
        const n = norm(v(along.z, 0, -along.x));
        if (n) normal = n.x * f.x + n.z * f.z > 0 ? v(-n.x, 0, -n.z) : n;
    }
    const inward = v(-normal.x, 0, -normal.z);
    // The top: straight down just past the face.
    const above = feet.y + options.max + 0.35;
    const topHit = ray(
        add(v(wall.x, above, wall.z), inward, 0.1),
        v(0, -1, 0),
        above - (feet.y + options.min) + 0.02
    );
    if (!topHit) return null;
    const height = topHit.y - feet.y;
    if (height < options.min || height > options.max) return null;
    // Room to get onto it.
    const roomHit = ray(add(topHit, v(0, 0.02, 0)), v(0, 1, 0), 2.2);
    const room = roomHit ? roomHit.y - topHit.y : 2.2;
    // How deep the top goes: until it drops away.
    let depth = deep;
    for (let d = 0.25; d <= deep + 1e-6; d += 0.2) {
        const p = add(v(wall.x, topHit.y + 0.3, wall.z), inward, d);
        const down = ray(p, v(0, -1, 0), 0.6);
        if (!down || down.y < topHit.y - 0.25) {
            depth = d;
            break;
        }
    }
    let beyond: Vec | null = null;
    if (depth < deep) {
        const p = add(v(wall.x, topHit.y + 0.3, wall.z), inward, depth + 0.45);
        const down = ray(p, v(0, -1, 0), height + 1.6);
        if (down && down.y <= topHit.y - 0.1) beyond = down;
    }
    return {
        edge: v(wall.x, topHit.y, wall.z),
        normal,
        along: v(-normal.z, 0, normal.x),
        height,
        depth,
        beyond,
        room,
    };
}

function norm(a: Vec): Vec | null {
    const l = Math.hypot(a.x, a.y, a.z);
    return l > 1e-9 ? v(a.x / l, a.y / l, a.z / l) : null;
}

/** Where the stairs' ramp is sampled, in spans behind and ahead. */
const RAMP = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
export function createTraversal(options: TraversalOptions) {
    const height = options.height ?? 1.75;
    const stepHeight = options.stepHeight ?? 0.42;
    const radius = options.radius ?? 0.28;
    const k = height / 1.75;
    // Feet to fingertips with the arms straight up.
    const armsUp = 2.0 * k;
    // How far from the wall the body hangs: room for the knees.
    const hangOff = 0.36 * k;

    const ray = (o: Vec, d: Vec, length: number): Vec | null => {
        let from = o;
        for (let tries = 0; tries < 3; tries++) {
            const hit = options.world.ray(
                [from.x, from.y, from.z],
                [d.x, d.y, d.z],
                length
            );
            if (!hit) return null;
            const p = v(hit.point[0], hit.point[1], hit.point[2]);
            if (
                options.skip &&
                typeof hit.handle === "number" &&
                options.skip(hit.handle)
            ) {
                length -= Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z);
                from = add(p, d, 0.02);
                continue;
            }
            return p;
        }
        return null;
    };
    const groundAt = (x: number, z: number, top: number, depth = 4) => {
        const hit = ray(v(x, top, z), v(0, -1, 0), depth);
        return hit ? hit.y : null;
    };
    /** For the feet: the ground probe the avatar's rig takes. */
    const ground: GroundProbe = (x, z, top) => groundAt(x, z, top, 3);

    let mode: TraversalMode = "walk";
    let base = 0,
        started = false,
        time = 0,
        duration = 0,
        heading = 0,
        pushing = 0;
    // In the air from a jump, not from walking off an edge: only a jump
    // reaches for ledges on its own. Stepping off the side of a stair
    // shouldn't grab the stair.
    let jumped = false;
    // A landing gives at the knees by how hard it came down.
    let fell = 0,
        absorb = 0,
        absorbAge = 9;
    let ledge: Ledge | null = null;
    let from = v(),
        to = v(),
        control = v(),
        hangAt = v(),
        velocity = v();
    let target: Vec | null = null;
    let crossing = 0.5,
        shimmyPhase = 0,
        // The pace a vault was entered at.
        carried = 0,
        drawY = NaN,
        // How fast the body has been moving lately (the hips' rate up stairs).
        pace = 0;
    const lastFeet = { x: 0, z: 0 },
        way = { x: 0, z: 0 };
    const output: TraversalOutput = {
        mode,
        position: v(),
        heading: 0,
        driving: false,
        hands: { left: null, right: null },
        feet: { left: null, right: null },
        crouch: 0,
        look: null,
        motion: "ground",
        release: null,
        base: 0,
        action: null,
    };

    const forwardOf = (h: number) => v(Math.sin(h), 0, Math.cos(h));
    const headingOf = (d: Vec) => Math.atan2(d.x, d.z);

    function begin(next: TraversalMode, seconds: number) {
        mode = next;
        time = 0;
        duration = seconds;
    }
    /** Where the hands hold a ledge: either side of the body's line. */
    const grips = (l: Ledge, at: Vec, spread = 0.2 * k) => {
        // The point on the edge nearest `at`, then out along the wall.
        const rel = v(at.x - l.edge.x, 0, at.z - l.edge.z);
        const s = rel.x * l.along.x + rel.z * l.along.z;
        const centre = add(l.edge, l.along, s);
        const hold = add(centre, l.normal, -0.03);
        hold.y = l.edge.y + 0.02;
        return {
            // Facing the wall, the body's left is +along.
            left: add(hold, l.along, spread),
            right: add(hold, l.along, -spread),
            centre,
        };
    };
    const hangFeet = (l: Ledge, edgeAt: Vec) =>
        add(v(edgeAt.x, l.edge.y - armsUp + 0.04, edgeAt.z), l.normal, hangOff);

    /**
     * Getting onto a top from below it, for a mantle and for the pull-up
     * from a hang. The body is where its feet would stand, so it stays
     * under the top while the legs are folded on it:
     *
     * 1. up beside the wall on the hands until the hips pass the edge,
     *    legs hanging long;
     * 2. one foot onto the top, then the other, while the body comes in
     *    over them;
     * 3. standing up out of that squat, hands off the edge.
     */
    function mount(l: Ledge, g: ReturnType<typeof grips>, t: number) {
        const a = 0.56;
        // Beside the wall, close enough that the hips are over the hands.
        const near = add(v(g.centre.x, 0, g.centre.z), l.normal, 0.17 * k);
        const squat = Math.max(from.y, l.edge.y - 0.66 * k);
        const up = smooth(t / a);
        const on = smooth((t - a) / (1 - a));
        const along = smooth((t - 0.1) / (a - 0.1));
        const y =
            t < a
                ? from.y + (squat - from.y) * up
                : squat + (to.y - squat) * on;
        const x0 = from.x + (near.x - from.x) * along,
            z0 = from.z + (near.z - from.z) * along;
        output.position = v(x0 + (to.x - x0) * on, y, z0 + (to.z - z0) * on);
        // The hands press on the top until the body stands over its feet,
        // a little apart and in from the edge so the arms show.
        if (t < 0.86) {
            const press = Math.min(1, t / a);
            const wide = (s: number) =>
                add(
                    add(
                        v(g.centre.x, l.edge.y + 0.02, g.centre.z),
                        l.along,
                        s * (0.2 + 0.08 * press) * k
                    ),
                    l.normal,
                    -(0.03 + 0.07 * press) * k
                );
            output.hands.left = wide(1);
            output.hands.right = wide(-1);
        }
        // Until the feet are on the top the body hangs from its hands.
        // Standing up, the body is already on its way if it is going on.
        output.motion =
            t < a ? "hang" : t > 0.8 && onward() > 0 ? "walk" : "ground";
        // A foot's place on the top, at the ankle's height over it.
        const place = (side: number, inward: number) => {
            const p = add(
                add(
                    v(g.centre.x, l.edge.y + 0.09 * k, g.centre.z),
                    l.along,
                    side * 0.11 * k
                ),
                l.normal,
                -inward
            );
            return p;
        };
        const reach = Math.hypot(to.x - g.centre.x, to.z - g.centre.z);
        // Until a foot has its place on the top it hangs long under the
        // body, clear of the wall, not tucked as in a jump.
        // One foot a little up the face as if pushing off it, the other
        // lower: two legs that hang alike read as a plank.
        // The ankle a foot's length off the face, so the toes meet the
        // wall and don't go into it.
        const under = (side: number) =>
            add(
                add(
                    // Beside the wall where the body went up, not under
                    // a body that has since moved in over the top.
                    v(x0, y + (side > 0 ? 0.3 : 0.12) * k, z0),
                    l.along,
                    side * 0.1 * k
                ),
                l.normal,
                (side > 0 ? 0.1 : 0.14) * k
            );
        // From under the body to its place on the top a foot goes out
        // round the edge and over it. Straight there is through the corner.
        const round = (side: number, onTop: Vec, s: number) => {
            const low = under(side);
            if (s <= 0) return low;
            if (s >= 1) return onTop;
            const corner = add(
                add(
                    v(g.centre.x, l.edge.y + 0.45 * k, g.centre.z),
                    l.along,
                    side * 0.11 * k
                ),
                l.normal,
                0.26 * k
            );
            return curve(low, corner, onTop, s);
        };
        // The lead foot goes up as soon as the leg can reach the top; the
        // other follows it over the edge and on to where the body will stand.
        output.feet.left = round(
            1,
            place(1, Math.min(0.3 * k, reach * 0.6)),
            smooth((y - (l.edge.y - 0.8 * k)) / (0.3 * k))
        );
        output.feet.right = round(
            -1,
            place(-1, 0.06 * k + (reach - 0.06 * k) * on),
            smooth((t - (a + 0.04)) / 0.22)
        );
        output.crouch = 0;
    }
    /** The pace out of a climb: walking on when that is where the player is headed. */
    let wish: Vec | null = null;
    const onward = () => {
        const f = forwardOf(heading);
        return wish && wish.x * f.x + wish.z * f.z > 0.3 ? 1.8 : 0;
    };
    function startVault(l: Ledge, at: Vec, speed: number) {
        ledge = l;
        heading = headingOf(v(-l.normal.x, 0, -l.normal.z));
        from = v(at.x, at.y, at.z);
        const land = l.beyond
            ? add(v(l.beyond.x, l.beyond.y, l.beyond.z), l.normal, -0.25)
            : add(l.edge, l.normal, -(l.depth + 0.7));
        to = land;
        const over = add(l.edge, l.normal, -l.depth * 0.5);
        // The hips clear the top by a hand, lowest over the obstacle that
        // lets them: a vault goes over on the hands with the legs brought
        // up in front, it doesn't lift the whole standing body over.
        control = v(
            over.x,
            Math.max(
                Math.max(from.y, land.y) + 0.02 * k,
                l.edge.y + (0.17 - HIPS) * k
            ),
            over.z
        );
        const all = Math.hypot(to.x - from.x, to.z - from.z) || 1;
        crossing = clamp(
            Math.hypot(over.x - from.x, over.z - from.z) / all,
            0.2,
            0.8
        );
        carried = speed;
        begin("vault", clamp(0.75 - speed * 0.05, 0.5, 0.75));
    }
    function startMantle(l: Ledge, at: Vec) {
        ledge = l;
        heading = headingOf(v(-l.normal.x, 0, -l.normal.z));
        from = v(at.x, at.y, at.z);
        const g = grips(l, at);
        to = add(v(g.centre.x, l.edge.y, g.centre.z), l.normal, -0.45 * k);
        // As long as it takes to get up that far: a second and a third
        // onto a chest-high box from the ground, less when a jump has
        // already carried the body part of the way.
        begin("mantle", 0.5 + (Math.max(0, l.edge.y - at.y) / k) * 0.75);
    }
    /**
     * Leap up to hang from a ledge. False when there is no hanging from it:
     * hanging would put the feet in the ground under it.
     */
    function startLeap(l: Ledge, at: Vec, y: number) {
        const g = grips(l, at);
        const hang = hangFeet(l, g.centre);
        const floor = groundAt(hang.x, hang.z, l.edge.y - 0.1, 30);
        if (floor !== null && hang.y < floor + 0.03) return false;
        ledge = l;
        heading = headingOf(v(-l.normal.x, 0, -l.normal.z));
        from = v(at.x, y, at.z);
        hangAt = hang;
        to = hangAt;
        begin("leap", clamp(0.25 + Math.abs(hangAt.y - y) * 0.12, 0.2, 0.45));
        return true;
    }
    /** Hang from a ledge, or climb straight onto one too low to hang from. */
    function climbOnto(l: Ledge, at: Vec, y: number) {
        if (startLeap(l, at, y)) return;
        if (l.height <= armsUp - 0.2 * k && l.room > 0.9 * k)
            startMantle(l, v(at.x, y, at.z));
    }

    // The heart of it: one frame of transitions.
    function step(seconds: number, input: TraversalInput): TraversalOutput {
        const dt = clamp(Number.isFinite(seconds) ? seconds : 0, 0, 0.1);
        output.release = null;
        if (!started) {
            started = true;
            base = groundAt(input.x, input.z, input.lift + 50, 200) ?? 0;
            heading = input.heading;
        }
        const feet = v(input.x, base + input.lift, input.z);
        const intent = flatLength(input.intent) > 0.2 ? input.intent : null;
        const towards = intent ? norm(v(intent.x, 0, intent.z)) : null;
        wish = towards;

        if (mode === "walk" || mode === "air") {
            heading = input.heading;
            // What is under the feet now.
            const under = groundAt(
                feet.x,
                feet.z,
                feet.y + stepHeight + 0.05,
                stepHeight + 6
            );
            if (mode === "walk") {
                if (under === null || under < base - stepHeight) {
                    mode = "air"; // walked off an edge
                    jumped = false;
                    output.release = {
                        x: feet.x,
                        z: feet.z,
                        lift: base - (under ?? base - 30),
                        vx: input.vx,
                        vy: 0,
                        vz: input.vz,
                    };
                    base = under ?? base - 30;
                } else base = under;
                if (input.lift > 0.01 || input.vy > 0.01) {
                    mode = "air";
                    jumped = input.vy > 0.01;
                }
            } else {
                // In the air: land on what comes up under the feet, fall
                // past edges.
                if (input.jump) jumped = true;
                fell = Math.min(fell, input.vy);
                if (under !== null && input.vy <= 0 && feet.y <= under + 0.02) {
                    base = under;
                    mode = "walk";
                    jumped = false;
                    absorb =
                        Math.max(0, Math.min(1, (-fell / k - 3.4) / 4)) * 0.55;
                    absorbAge = 0;
                    fell = 0;
                    output.release = {
                        x: feet.x,
                        z: feet.z,
                        lift: 0,
                        vx: input.vx,
                        vy: 0,
                        vz: input.vz,
                    };
                } else if (under !== null && Math.abs(under - base) > 1e-4) {
                    const y = feet.y;
                    const was = base;
                    base = under;
                    output.release = {
                        x: feet.x,
                        z: feet.z,
                        lift: Math.max(0, y - base),
                        vx: input.vx,
                        vy: input.vy,
                        vz: input.vz,
                        rebase: was - base,
                    };
                }
                // Catch a ledge on the way: hands at its edge.
                if (jumped && input.vy < 2.5 && towards) {
                    const l = findLedge(ray, feet, towards, {
                        min: armsUp - 0.55 * k,
                        max: armsUp + 0.25 * k,
                        reach: radius + 0.35,
                    });
                    if (l) climbOnto(l, feet, feet.y);
                }
            }
            // Something to get over, straight ahead.
            if ((mode === "walk" || mode === "air") && towards) {
                const facing = forwardOf(input.heading);
                const aligned =
                    towards.x * facing.x + towards.z * facing.z > 0.5;
                const speed = flatLength({ x: input.vx, z: input.vz });
                const l = aligned
                    ? findLedge(ray, feet, towards, {
                          // A jump lands on steps it could walk up; taller things are climbed.
                          min: stepHeight,
                          max: armsUp + 0.2 * k,
                          reach: radius + 0.35 + speed * 0.22,
                      })
                    : null;
                const near = l
                    ? Math.hypot(l.edge.x - feet.x, l.edge.z - feet.z)
                    : Infinity;
                // Pushed against it for a moment, jumped at it, or flying
                // into it: over it goes.
                // Head on, not brushing past it (the side of a stair).
                const square =
                    !!l &&
                    -(towards.x * l.normal.x + towards.z * l.normal.z) > 0.8;
                pushing =
                    l && square && mode === "walk" && near < radius + 0.2
                        ? pushing + dt
                        : 0;
                const low = !!l && l.height <= 1.25 * k && l.room > 0.9 * k;
                if (
                    l &&
                    (input.jump ||
                        pushing > 0.35 ||
                        (mode === "air" && jumped && near < radius + 0.3))
                ) {
                    pushing = 0;
                    if (low && (mode === "walk" || l.height <= 0.95 * k)) {
                        if (l.depth < 0.6 && l.beyond && speed > 1.2)
                            startVault(l, feet, speed);
                        else startMantle(l, feet);
                    } else if (
                        (mode === "walk" && input.jump && !low) ||
                        (mode === "air" && l.height > 0.95 * k)
                    )
                        climbOnto(l, feet, feet.y);
                }
            } else pushing = 0;
        }

        // The actions move the body along their path.
        const acted = mode !== "walk" && mode !== "air";
        if (acted) {
            time += dt;
            const t = duration > 0 ? clamp(time / duration, 0, 1) : 1;
            const l = ledge as Ledge;
            const g = l
                ? grips(l, mode === "hang" ? hangAt : from)
                : { left: from, right: from, centre: from };
            output.hands.left = output.hands.right = null;
            output.feet.left = output.feet.right = null;
            output.look = null;
            output.crouch = 0;
            output.motion = "ground";
            if (mode === "vault") {
                // Across at a steady pace, up and over in two arcs that
                // meet at the top.
                const u = smooth(Math.min(1, t * 1.05));
                const tc = crossing;
                const y =
                    u < tc
                        ? from.y +
                          (control.y - from.y) * (1 - ((tc - u) / tc) ** 2)
                        : to.y +
                          (control.y - to.y) * (1 - ((u - tc) / (1 - tc)) ** 2);
                const p = v(
                    from.x + (to.x - from.x) * u,
                    y,
                    from.z + (to.z - from.z) * u
                );
                output.position = p;
                // A side vault: both hands take the top, the legs swing
                // over together to one side, and that side's hand lets
                // go as they pass. Knees apart over the bar is a frog.
                const swing = -1;
                if (t > 0.15 && t < 0.66) {
                    const hold = (side: number) =>
                        add(
                            v(g.centre.x, l.edge.y + 0.02, g.centre.z),
                            l.along,
                            side * 0.24 * k
                        );
                    if (swing < 0 || t < 0.36) output.hands.left = hold(1);
                    if (swing > 0 || t < 0.36) output.hands.right = hold(-1);
                }
                // Up by the fifth, down from two thirds.
                const up = smooth(t / 0.2) * (1 - smooth((t - 0.66) / 0.3));
                if (up > 0.05) {
                    const f = forwardOf(heading);
                    const leg = (side: number) => {
                        const down = add(
                            v(p.x, p.y + 0.09 * k, p.z),
                            l.along,
                            side * 0.1 * k
                        );
                        // Nearly straight out to the side, one foot a
                        // little ahead of the other, clear of the top.
                        const reach = (0.2 + side * swing * 0.09) * k;
                        const out = add(
                            v(
                                p.x + f.x * reach,
                                Math.max(
                                    p.y + (HIPS - 0.22) * k,
                                    l.edge.y + 0.1 * k
                                ),
                                p.z + f.z * reach
                            ),
                            l.along,
                            swing * (0.68 + side * swing * 0.04) * k
                        );
                        return v(
                            down.x + (out.x - down.x) * up,
                            down.y + (out.y - down.y) * up,
                            down.z + (out.z - down.z) * up
                        );
                    };
                    output.feet.left = leg(1);
                    output.feet.right = leg(-1);
                }
                // Landing on bent legs, not locked ones.
                output.crouch = t > 0.7 ? 0.3 : 0;
                output.motion = "air";
                if (t >= 1) {
                    // Out at the pace it came in: a run stays a run.
                    finish(
                        to,
                        v(0, 0, 0),
                        forwardOf(heading),
                        Math.max(2.2, carried)
                    );
                }
            } else if (mode === "mantle") {
                // Hands on the edge, a short dip, then up and onto the top.
                mount(l, g, t);
                if (t < 0.2)
                    output.crouch = Math.sin((Math.PI * t) / 0.2) * 0.35;
                output.look = add(l.edge, l.normal, -0.6);
                if (t >= 1)
                    finish(to, v(0, 0, 0), forwardOf(heading), onward());
            } else if (mode === "leap") {
                const c = v(
                    (from.x + to.x) / 2,
                    Math.max(from.y, to.y) + 0.25,
                    (from.z + to.z) / 2
                );
                output.position = curve(from, c, to, smooth(t));
                const hold = grips(l, to);
                if (t > 0.4) {
                    output.hands.left = hold.left;
                    output.hands.right = hold.right;
                }
                output.motion = "air";
                output.look = l.edge;
                if (t >= 1) {
                    hangAt = to;
                    begin("hang", 0);
                }
            } else if (mode === "hang") {
                output.motion = "hang";
                // Shimmy along the wall while the ledge goes on.
                const side = towards
                    ? towards.x * l.along.x + towards.z * l.along.z
                    : 0;
                const up = towards
                    ? -(towards.x * l.normal.x + towards.z * l.normal.z)
                    : 0;
                if (Math.abs(side) > 0.5 && Math.abs(side) > Math.abs(up)) {
                    const dir = Math.sign(side);
                    const next = add(hangAt, l.along, dir * 0.9 * k * dt);
                    const probe = add(
                        add(
                            v(next.x, l.edge.y + 0.3, next.z),
                            l.along,
                            dir * 0.3
                        ),
                        l.normal,
                        -(hangOff + 0.12)
                    );
                    const top = groundAt(probe.x, probe.z, probe.y, 0.5);
                    const wallThere = ray(
                        add(
                            v(next.x, l.edge.y - 0.15, next.z),
                            l.along,
                            dir * 0.3
                        ),
                        v(-l.normal.x, 0, -l.normal.z),
                        hangOff + 0.4
                    );
                    if (
                        top !== null &&
                        Math.abs(top - l.edge.y) < 0.12 &&
                        wallThere
                    ) {
                        hangAt = next;
                        shimmyPhase += dt * 3.2;
                    }
                }
                const hold = grips(l, hangAt);
                // Hands take turns while shimmying.
                const lift =
                    Math.max(0, Math.sin(shimmyPhase * Math.PI)) * 0.06;
                output.hands.left = add(hold.left, v(0, 1, 0), lift);
                output.hands.right = add(
                    hold.right,
                    v(0, 1, 0),
                    Math.max(0, -Math.sin(shimmyPhase * Math.PI)) * 0.06
                );
                // Feet against the wall.
                const wallFoot = (s: number) =>
                    add(
                        add(
                            v(
                                hangAt.x,
                                hangAt.y + (s > 0 ? 0.32 : 0.12) * k,
                                hangAt.z
                            ),
                            l.along,
                            s * 0.13 * k
                        ),
                        l.normal,
                        -0.22 * k
                    );
                output.feet.left = wallFoot(1);
                output.feet.right = wallFoot(-1);
                output.crouch = 0;
                output.position = hangAt;
                output.look = add(l.edge, l.normal, -0.5);
                if (input.jump && up > -0.5 && l.room > 0.9 * k) {
                    from = hangAt;
                    to = add(
                        v(hold.centre.x, l.edge.y, hold.centre.z),
                        l.normal,
                        // Far enough in that the trailing foot, once the
                        // walk takes it back, still lands on the top.
                        -0.6 * k
                    );
                    // A pull-up and a leg over: nobody does it in under
                    // a second and a half.
                    begin("climb", 1.6);
                } else if (up < -0.6 || (input.jump && up <= -0.5)) {
                    // Let go: fall from here, a little away from the wall.
                    const at = add(hangAt, l.normal, 0.08);
                    finish(
                        at,
                        v(l.normal.x * 1.2, 0, l.normal.z * 1.2),
                        null,
                        0,
                        true
                    );
                }
            } else if (mode === "climb") {
                mount(l, grips(l, from), t);
                output.look = add(l.edge, l.normal, -0.8);
                if (t >= 1)
                    finish(to, v(0, 0, 0), forwardOf(heading), onward());
            } else if (mode === "jump") {
                output.position = curve(from, control, to, t);
                output.motion = "air";
                output.crouch = Math.sin(Math.PI * t) * 0.35;
                output.look = to;
                if (t >= 1) finish(to, velocity, null, 0);
            }
            output.heading = heading;
            const now = mode as TraversalMode; // finish() may have handed back
            output.driving = now !== "walk" && now !== "air";
            output.action =
                output.driving && now !== "hang" && duration > 0
                    ? { time, duration }
                    : null;
        } else {
            output.position = feet;
            output.heading = input.heading;
            output.driving = false;
            output.action = null;
            output.hands.left = output.hands.right = null;
            output.feet.left = output.feet.right = null;
            absorbAge += dt;
            output.crouch =
                mode === "walk" && absorbAge < 0.5
                    ? absorb *
                      smooth(absorbAge / 0.07) *
                      (1 - smooth((absorbAge - 0.12) / 0.38))
                    : 0;
            output.look = null;
            output.motion = mode === "air" ? "air" : "ground";
        }
        // Steps lift the body over a few frames rather than in one: the
        // feet's IK has the step already, so the hips glide up after them.
        if (mode === "walk" && !output.driving && !acted) {
            if (!Number.isFinite(drawY)) drawY = feet.y;
            // On stairs, the ground a little behind and ahead averages into
            // a ramp, so the hips rise steadily instead of a jolt a step.
            // How the feet really moved: pushing into a wall goes nowhere.
            const mx = feet.x - lastFeet.x,
                mz = feet.z - lastFeet.z;
            const moved = Math.hypot(mx, mz);
            const speed = dt > 0 ? moved / dt : 0;
            if (speed > 0.2 && moved < 0.5) {
                way.x = mx / moved;
                way.z = mz / moved;
            }
            // Standing still keeps the last way it went: the feet stay on
            // their two steps, and the hips between them.
            let goal = feet.y;
            if (way.x || way.z) {
                const span = 0.3 * k;
                const dx = way.x * span,
                    dz = way.z * span;
                let sum = 0;
                for (const s of RAMP) {
                    const g = groundAt(
                        feet.x + dx * s,
                        feet.z + dz * s,
                        base + stepHeight + 0.05,
                        stepHeight * 2 + 0.1
                    );
                    sum +=
                        g === null
                            ? base
                            : clamp(g, base - stepHeight, base + stepHeight);
                }
                goal = sum / RAMP.length + input.lift;
            }
            // Faster when moving faster: at a fixed rate a runner's hips
            // trail the stairs by a whole step and the feet land inside it.
            pace += (speed - pace) * Math.min(1, 6 * dt);
            drawY += (goal - drawY) * Math.min(1, (10 + 12 * pace) * dt);
            drawY = clamp(drawY, feet.y - 0.3, feet.y + 0.3);
            output.position = v(feet.x, drawY, feet.z);
        } else drawY = output.position.y;
        lastFeet.x = feet.x;
        lastFeet.z = feet.z;
        output.mode = mode;
        output.base = base;
        return output;
    }

    /** End an action: the walker takes over from here. */
    function finish(
        at: Vec,
        vel: Vec,
        push: Vec | null,
        speed: number,
        falling = false
    ) {
        const under = groundAt(at.x, at.z, at.y + 0.3, 30);
        base = under ?? at.y;
        const lift = Math.max(0, at.y - base);
        const kick = push ? v(push.x * speed, 0, push.z * speed) : v();
        output.release = {
            x: at.x,
            z: at.z,
            lift,
            vx: vel.x + kick.x,
            vy: vel.y,
            vz: vel.z + kick.z,
        };
        mode = lift > 0.02 || falling ? "air" : "walk";
        jumped = false;
        ledge = null;
        // The walker is somewhere new: walls count from here.
        lastReal = { x: at.x, z: at.z };
        seen = new WeakMap();
        output.position = at;
        output.driving = false;
    }

    /**
     * Keep the walker out of walls: give it as its `constrain`. Steps up to
     * `stepHeight` are fine; anything taller stops the body at `radius`.
     */
    let seen = new WeakMap<object, { x: number; z: number }>();
    let lastReal: { x: number; z: number } | null = null;
    function constrain(
        state: { x: number; z: number; y: number; vx?: number; vz?: number },
        given?: { x: number; z: number }
    ) {
        // The walker calls this for its own state each step, and for a
        // copy it draws between steps: both start from where the state was.
        const known = seen.get(state);
        const previous = given ?? known ?? lastReal;
        if (previous) blockWalls(state, previous);
        const p = { x: state.x, z: state.z };
        if (known || given) lastReal = p;
        if (!given) seen.set(state, p);
        if (!lastReal) lastReal = p;
    }
    function blockWalls(
        state: { x: number; z: number; y: number; vx?: number; vz?: number },
        previous: { x: number; z: number }
    ) {
        if (mode !== "walk" && mode !== "air") {
            state.x = previous.x;
            state.z = previous.z;
            return;
        }
        const dx = state.x - previous.x,
            dz = state.z - previous.z;
        const moved = Math.hypot(dx, dz);
        if (moved < 1e-6) return;
        const dir = v(dx / moved, 0, dz / moved);
        const feetY = base + state.y;
        // Backing up, the trailing foot and hand reach further behind the
        // hips than the body's radius: keep them out of what's behind.
        const facing = forwardOf(heading);
        const back = -(dir.x * facing.x + dir.z * facing.z);
        const reach = radius + 0.16 * k * clamp((back - 0.2) / 0.5, 0, 1);
        // A wall is anything the knees, waist or head would meet.
        for (const h of [stepHeight + 0.05, 0.9 * k, 1.6 * k]) {
            const hit = ray(
                v(previous.x, feetY + h, previous.z),
                dir,
                moved + reach
            );
            if (hit) {
                const keep = Math.max(
                    0,
                    Math.hypot(hit.x - previous.x, hit.z - previous.z) - reach
                );
                // Slide along it: keep the part of the move across the wall.
                const across = v(-dir.z, 0, dir.x);
                const slide = dx * across.x + dz * across.z;
                const sx = previous.x + dir.x * keep + across.x * slide * 0.85;
                const sz = previous.z + dir.z * keep + across.z * slide * 0.85;
                const blocked = ray(
                    v(previous.x, feetY + h, previous.z),
                    norm(v(sx - previous.x, 0, sz - previous.z)) ?? dir,
                    Math.hypot(sx - previous.x, sz - previous.z) + reach
                );
                if (blocked) {
                    state.x = previous.x + dir.x * keep;
                    state.z = previous.z + dir.z * keep;
                } else {
                    state.x = sx;
                    state.z = sz;
                }
                // The legs walk only as fast as the body really goes:
                // against a wall they slow to a stand instead of treading
                // on the spot with the front foot in the wall.
                const went =
                    Math.hypot(state.x - previous.x, state.z - previous.z) /
                    moved;
                if (typeof state.vx === "number") state.vx *= went;
                if (typeof state.vz === "number") state.vz *= went;
                return;
            }
        }
    }

    return {
        step,
        constrain,
        /** The ground probe for the avatar's feet (`avatar.setGround`). */
        ground,
        findLedge: (feet: Vec, forward: Vec, min: number, max: number) =>
            findLedge(ray, feet, forward, { min, max }),
        /**
         * Jump to a spot: an arc over whatever is between, `apex` metres
         * over the higher end. For games that place where to go (a
         * stepping stone, a rooftop).
         */
        jumpTo(point: Vec, current: Vec, apex = 0.8) {
            from = { ...current };
            to = { ...point };
            const top = Math.max(from.y, to.y) + apex * k;
            // A quadratic's control point sits twice as high as its peak.
            control = v(
                (from.x + to.x) / 2,
                2 * top - (from.y + to.y) / 2,
                (from.z + to.z) / 2
            );
            const distance = Math.hypot(to.x - from.x, to.z - from.z);
            heading = headingOf(v(to.x - from.x, 0, to.z - from.z));
            velocity = v(0, 0, 0);
            begin("jump", clamp(0.45 + distance * 0.09, 0.5, 1.3));
        },
        get mode() {
            return mode;
        },
        get base() {
            return base;
        },
        get ledge() {
            return ledge;
        },
        /** Put the body somewhere, on the ground under it. */
        place(x: number, z: number, top = 50) {
            base = groundAt(x, z, top, 200) ?? 0;
            lastReal = { x, z };
            seen = new WeakMap();
            mode = "walk";
            ledge = null;
            started = true;
        },
    };
}

export type Traversal = ReturnType<typeof createTraversal>;

/** What `walkTraversal` needs of the locomotion kit's walker. */
export interface WalkerLike {
    readonly state: {
        x: number;
        y: number;
        z: number;
        rotation: number;
        vx: number;
        vy: number;
        vz: number;
        floor: boolean;
        jumpCount: number;
    };
    scale: number;
    advance(
        seconds: number,
        input: {
            strafe: number;
            forward: number;
            yaw: number;
            running: boolean;
            jump: boolean;
        }
    ): {
        x: number;
        y: number;
        z: number;
        rotation: number;
        vx: number;
        vy: number;
        vz: number;
        floor: boolean;
    };
}

/**
 * The walker and traversal together, once a frame: the walker walks,
 * traversal says where the ground is and takes over for a vault, a climb
 * or a hang, then hands the walker back. Give the walker
 * `traversal.constrain` as its `constrain` so walls stop it.
 */
export function walkTraversal(walker: WalkerLike, traversal: Traversal) {
    let jumpWas = false;
    const toWorld = (yaw: number, x: number, z: number) => ({
        x: Math.cos(yaw) * x + Math.sin(yaw) * z,
        z: -Math.sin(yaw) * x + Math.cos(yaw) * z,
    });
    const toCamera = (yaw: number, x: number, z: number) => ({
        x: Math.cos(yaw) * x - Math.sin(yaw) * z,
        z: Math.sin(yaw) * x + Math.cos(yaw) * z,
    });
    return function update(
        seconds: number,
        input: {
            strafe: number;
            forward: number;
            yaw: number;
            running: boolean;
            jump: boolean;
        }
    ): TraversalOutput {
        const pressed = input.jump && !jumpWas;
        jumpWas = input.jump;
        const driving = traversal.mode !== "walk" && traversal.mode !== "air";
        const scale = walker.scale || 1;
        // While an action moves the body, the walker holds still.
        const shown = driving ? walker.state : walker.advance(seconds, input);
        const velocity = toWorld(input.yaw, shown.vx * scale, shown.vz * scale);
        const intent = toWorld(input.yaw, input.strafe, input.forward);
        const out = traversal.step(seconds, {
            x: shown.x,
            z: shown.z,
            lift: shown.y,
            vy: shown.vy * scale,
            vx: velocity.x,
            vz: velocity.z,
            heading: shown.rotation + Math.PI,
            intent,
            jump: pressed,
        });
        if (out.release && typeof out.release.rebase === "number") {
            // Falling past an edge: what the frame drew is ahead of the
            // walker's own step, so taking its speed back would count
            // gravity twice. Only the height over the new ground changes.
            const s = walker.state;
            s.y = Math.max(0, s.y + out.release.rebase);
            s.floor = s.y === 0 && s.vy <= 0;
        } else if (out.release) {
            const s = walker.state;
            const local = toCamera(input.yaw, out.release.vx, out.release.vz);
            s.x = out.release.x;
            s.z = out.release.z;
            s.y = out.release.lift;
            s.vx = local.x / scale;
            s.vz = local.z / scale;
            s.vy = out.release.vy / scale;
            s.floor = s.y === 0 && s.vy <= 0;
            if (!s.floor) s.jumpCount = Math.max(1, s.jumpCount);
            if (out.mode !== "air" || driving)
                s.rotation = out.heading - Math.PI;
        }
        return out;
    };
}
