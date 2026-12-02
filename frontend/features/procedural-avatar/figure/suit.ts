import type { FigureSuit } from "./style";

/**
 * A figure's bodysuit: what it wears where it wears no clothes.
 *
 * A suit is no mesh. It is drawn on the body's own surface by the body's
 * shader (`bodyColour` in shading.ts), from where each point of the body
 * rests: a top with a collar and sleeves, trousers, shoes, a stripe down
 * the back, a panel down each side that runs on under the arm, and their
 * seams. So a figure in a suit is as light to draw as a bare one, a suit
 * needs no file and no picture, every body of a size is one draw
 * whatever each wears, and a suit's edges are as crisp as the pixels
 * they cross at any size.
 *
 * A style says how a suit is cut in shares of its wearer's own limbs (a
 * sleeve to 0.5 ends at every wearer's elbow), so the same numbers suit
 * any figure. Here they are taken on one character's limbs and become
 * the lengths its look keeps (`lookOf` in looks.ts), in metres among
 * that character's resting vertices.
 */

/** Where a character's limbs are among its resting vertices, in metres. */
export interface FigureLimbs {
    /** How far out from the middle the shoulder's joint is, and the wrist's. */
    shoulder: number;
    wrist: number;
    /** How high the hip's joint is, the ankle's, the neck's and the head's. */
    hip: number;
    ankle: number;
    neck: number;
    head: number;
    /** How far out from the middle the hip's joint is. */
    thigh: number;
    /** How high an arm lies, held out as the figure rests. */
    arm: number;
    /** How far forward an arm is at the shoulder, and at the wrist. */
    shoulderZ: number;
    wristZ: number;
}

/** The bones a suit is fitted to, by how their names end. */
const FITTED = [
    "_L_UpperArm",
    "_L_LowerArm",
    "_L_Hand",
    "_L_UpperLeg",
    "_L_Foot",
    "_C_Neck",
    "_C_Head",
] as const;

/**
 * A character's limbs, from where its bones rest among its vertices
 * (`joints`: three numbers a bone, in the order of `names`). Nothing for
 * a skeleton without the bones a suit is fitted to, or one that does not
 * rest standing with its arms held out.
 */
export function limbsOf(
    names: readonly string[],
    joints: ArrayLike<number>
): FigureLimbs | null {
    const [arm, elbow, hand, thigh, foot, neck, head] = FITTED.map((ending) =>
        names.findIndex((name) => name.endsWith(ending))
    );
    if ([arm, elbow, hand, thigh, foot, neck, head].some((bone) => bone < 0))
        return null;
    const limbs: FigureLimbs = {
        shoulder: Math.abs(joints[arm * 3]),
        wrist: Math.abs(joints[hand * 3]),
        hip: joints[thigh * 3 + 1],
        ankle: joints[foot * 3 + 1],
        neck: joints[neck * 3 + 1],
        head: joints[head * 3 + 1],
        thigh: Math.abs(joints[thigh * 3]),
        arm: joints[elbow * 3 + 1],
        shoulderZ: joints[arm * 3 + 2],
        wristZ: joints[hand * 3 + 2],
    };
    return limbs.shoulder > 0 &&
        limbs.thigh > 0 &&
        limbs.wrist > limbs.shoulder &&
        limbs.ankle > 0 &&
        limbs.hip > limbs.ankle &&
        limbs.neck > limbs.hip &&
        limbs.head > limbs.neck
        ? limbs
        : null;
}

/**
 * A suit on a character: every length the body's shader draws it from,
 * in metres among that character's resting vertices. Heights are off the
 * floor; `sleeve`, `gusset`, `shoulder` and `wrist` are out from the
 * middle; widths are half widths.
 */
export interface FittedSuit {
    /** Where a sleeve ends, and where a leg ends. */
    sleeve: number;
    leg: number;
    /** How high a shoe comes, and its sole. */
    shoe: number;
    sole: number;
    /** Where the top ends over the trousers, and where its band begins. */
    hem: number;
    band: number;
    /** The collar's upper edge and its foot, and how deep it dips in front. */
    collar: number;
    neck: number;
    dip: number;
    /** The stripe down the back: half its width, and where it ends. */
    stripe: number;
    stripeEnd: number;
    /** Half the width of the panel down each side, and where it ends under the arm. */
    panel: number;
    gusset: number;
    /** How strongly seams are marked, 0 to 1. */
    seams: number;
    /** The wearer's own arm: see `FigureLimbs`. */
    shoulder: number;
    wrist: number;
    arm: number;
    shoulderZ: number;
    wristZ: number;
}

const share = (value: number, least = 0, most = 1) =>
    Math.min(most, Math.max(least, Number.isFinite(value) ? value : 0));

/** A suit as a style cuts it, on a character with these limbs. */
export function fitSuit(suit: FigureSuit, limbs: FigureLimbs): FittedSuit {
    const trunk = limbs.neck - limbs.hip;
    const neck = limbs.head - limbs.neck;
    const sleeve =
        limbs.shoulder +
        share(suit.sleeve, 0, 1.2) * (limbs.wrist - limbs.shoulder);
    const hem = limbs.hip + share(suit.hem, -0.5, 0.9) * trunk;
    return {
        sleeve,
        leg: limbs.hip - share(suit.leg, 0, 1.1) * (limbs.hip - limbs.ankle),
        shoe: share(suit.shoe, 0, 4) * limbs.ankle,
        sole: share(suit.sole, 0, 4) * limbs.ankle,
        hem,
        band: hem + share(suit.band) * trunk,
        collar: limbs.neck + share(suit.collar, -1, 1) * neck,
        neck: limbs.neck,
        dip: share(suit.dip, 0, 2) * neck,
        // As wide as from shoulder to shoulder at 1: half of it each side.
        stripe: share(suit.stripe[0]) * limbs.shoulder,
        stripeEnd: limbs.neck - share(suit.stripe[1]) * (limbs.neck - hem),
        panel: share(suit.panel) * limbs.shoulder,
        gusset: limbs.shoulder + share(suit.gusset) * (sleeve - limbs.shoulder),
        seams: share(suit.seams),
        shoulder: limbs.shoulder,
        wrist: limbs.wrist,
        arm: limbs.arm,
        shoulderZ: limbs.shoulderZ,
        wristZ: limbs.wristZ,
    };
}

/** A body's resting surface, as a suit is laid over it. */
export interface SuitedSurface {
    /** Where each vertex rests: three numbers a vertex. Changed in place. */
    positions: Float32Array;
    /** Which way the surface faces at each: three a vertex. Changed too. */
    normals: Float32Array;
    /** Its triangles: three vertices each. */
    index: ArrayLike<number>;
}

const smooth = (from: number, to: number, value: number) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
};

/**
 * Lay a suit over its wearer's seat as cloth lies there, not as skin
 * does. Skin goes down into the cleft between the cheeks; cloth is drawn
 * across from one cheek to the other, and across from thigh to thigh
 * just under them. A suit is drawn on the body's own surface, so that is
 * what the surface has to do: each point of the seat that lies in from
 * the straight line between the points either side of it, at its own
 * height, is moved out towards that line, and the surface there faces
 * the way it then lies. `amount` is how far: 0 leaves the body as it
 * is, 1 draws the cloth taut.
 *
 * Only the seat is touched: behind the body, from just under the cheeks
 * to the small of the back, no further out than the cheeks themselves,
 * with what lies between the legs at their top, which cloth drawn from
 * thigh to thigh takes with it. Nothing moves forwards, and nothing
 * moves at the edges of that stretch, so the eased seat joins the rest
 * of the body without a step. Returns how many vertices it moved.
 *
 * A body keeps, for each vertex, how deep in a crease it lies, and is
 * shaded by it. Cloth drawn across a crease is not in one: `eased`, if
 * given, is told for each vertex moved (one number a vertex) what share
 * of the way to taut it went, which is how much of its crease's shade
 * the suit has lifted from it.
 */
export function easeSeat(
    surface: SuitedSurface,
    limbs: Pick<FigureLimbs, "hip" | "ankle" | "thigh">,
    forward: number,
    amount: number,
    eased?: Float32Array
) {
    const ease = share(amount);
    if (!(ease > 0)) return 0;
    const { positions, normals, index } = surface;
    const leg = limbs.hip - limbs.ankle;
    const low = limbs.hip - 0.2 * leg;
    const high = limbs.hip + 0.1 * leg;
    // Where the legs part: cloth is drawn across above it, and under it
    // each leg is its own.
    const fork = limbs.hip - 0.085 * leg;
    const reach = 1.3 * limbs.thigh;
    /** How far back a vertex lies. */
    const back = (v: number) => -positions[v * 3 + 2] * forward;

    // The seat's triangles: those that face backwards, within the
    // stretch; and what each vertex of them has for a surface now.
    const seat: number[] = [];
    const lies = new Map<number, [number, number, number]>();
    const facing = (into: Map<number, [number, number, number]>) => {
        for (const t of seat) {
            const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
            const ux = positions[b * 3] - positions[a * 3];
            const uy = positions[b * 3 + 1] - positions[a * 3 + 1];
            const uz = positions[b * 3 + 2] - positions[a * 3 + 2];
            const vx = positions[c * 3] - positions[a * 3];
            const vy = positions[c * 3 + 1] - positions[a * 3 + 1];
            const vz = positions[c * 3 + 2] - positions[a * 3 + 2];
            // Twice its area, the way it faces: more of a large one.
            const across: [number, number, number] = [
                uy * vz - uz * vy,
                uz * vx - ux * vz,
                ux * vy - uy * vx,
            ];
            for (const v of [a, b, c]) {
                const sum = into.get(v);
                if (sum) for (let k = 0; k < 3; k++) sum[k] += across[k];
                else into.set(v, [across[0], across[1], across[2]]);
            }
        }
    };
    for (let t = 0; t + 2 < index.length; t += 3) {
        let inside = true;
        let faces = 0;
        for (let k = 0; k < 3 && inside; k++) {
            const v = index[t + k];
            const y = positions[v * 3 + 1];
            inside =
                y > low &&
                y < high &&
                Math.abs(positions[v * 3]) < reach * 1.25;
            faces += -normals[v * 3 + 2] * forward;
        }
        if (inside && faces > 0.3) seat.push(t);
    }
    facing(lies);

    // How far back cloth drawn across at a vertex's own height would
    // lie there: on the highest of the straight lines between two points
    // of the seat's outline at that height, one on either side of it.
    const moved = new Map<number, number>();
    const outline: number[] = [];
    for (const v of lies.keys()) {
        const [x, y] = [positions[v * 3], positions[v * 3 + 1]];
        if (Math.abs(x) >= reach) continue;
        outline.length = 0;
        for (const t of seat)
            for (let k = 0; k < 3; k++) {
                const [a, b] = [index[t + k], index[t + ((k + 1) % 3)]];
                const [ya, yb] = [positions[a * 3 + 1], positions[b * 3 + 1]];
                if ((ya - y) * (yb - y) > 0 || ya === yb) continue;
                const along = (y - ya) / (yb - ya);
                const at =
                    positions[a * 3] +
                    (positions[b * 3] - positions[a * 3]) * along;
                if (Math.abs(at) > reach) continue;
                outline.push(at, back(a) + (back(b) - back(a)) * along);
            }
        let taut = back(v);
        for (let i = 0; i < outline.length; i += 2) {
            if (outline[i] > x) continue;
            for (let j = 0; j < outline.length; j += 2) {
                if (outline[j] < x || outline[j] - outline[i] < 1e-6) continue;
                taut = Math.max(
                    taut,
                    outline[i + 1] +
                        ((outline[j + 1] - outline[i + 1]) * (x - outline[i])) /
                            (outline[j] - outline[i])
                );
            }
        }
        const gap = taut - back(v);
        const part =
            ease *
            smooth(fork - 0.035, fork + 0.035, y) *
            (1 - smooth(high - 0.05, high, y)) *
            (1 - smooth(reach * 0.8, reach, Math.abs(x)));
        if (gap * part <= 1e-5) continue;
        moved.set(v, gap * part);
        // A vertex hardly in from the line was hardly in a crease.
        if (eased) eased[v] = part * smooth(0, 0.004, gap);
    }
    if (!moved.size) return 0;
    for (const [v, by] of moved) positions[v * 3 + 2] -= by * forward;

    // The surface faces the way it now lies: each vertex's own facing,
    // turned by as much as its triangles' turned.
    const now = new Map<number, [number, number, number]>();
    facing(now);
    for (const [v, after] of now) {
        const before = lies.get(v);
        const [long0, long1] = [Math.hypot(...before), Math.hypot(...after)];
        if (!(long0 > 0) || !(long1 > 0)) continue;
        const turned = [0, 1, 2].map(
            (k) => normals[v * 3 + k] + after[k] / long1 - before[k] / long0
        );
        const long = Math.hypot(...turned);
        if (long > 1e-6)
            for (let k = 0; k < 3; k++) normals[v * 3 + k] = turned[k] / long;
    }
    return moved.size;
}
