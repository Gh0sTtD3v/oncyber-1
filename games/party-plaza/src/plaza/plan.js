// Where the plaza's things stand, as pure data: stages, screens, trees,
// props and the circles nobody walks through. No three.js here, so tests
// and server-side sims can read it. The meshes (./index.js) are built from
// the same plan, so what you see is what you bump into.
import {
    ARCH,
    ARENA_RADIUS,
    BOOTHS,
    BOUNDS,
    PATH,
    PLAZA,
    SCREEN,
    STAGE_HEIGHT,
} from "../layout.js";
import { createRandom } from "../rng.js";

/** The sand disc in the plaza's middle; the path runs into its edge. */
export const PLAZA_SAND = PLAZA.radius - 18; // 16 m: its edge is at PATH.toZ
/** The sand ring round each stage. */
export const STAGE_SAND = ARENA_RADIUS + 2.4;

/**
 * A stage's terraced rim, outward from the top: each tier is a step a
 * player walks up (0.15 m), so the whole rim is the stage's stairs.
 */
export const STAGE_TIERS = [
    { r: ARENA_RADIUS, y: STAGE_HEIGHT },
    { r: ARENA_RADIUS + 0.42, y: STAGE_HEIGHT - 0.15 },
    { r: ARENA_RADIUS + 0.84, y: STAGE_HEIGHT - 0.3 },
];
export const STAGE_OUTER = STAGE_TIERS[STAGE_TIERS.length - 1].r;

/** The arch's numbers: legs, the round top, the crates at its feet. */
export const ARCH_PLAN = {
    z: ARCH.z,
    half: ARCH.span / 2, // leg centre lines at x = +-6.5
    radius: ARCH.span / 2, // the round top: a half circle on the legs
    legTop: ARCH.height - ARCH.span / 2, // 3 m of straight leg
    depth: 1.3, // between the front and the back truss
    crate: { x: ARCH.span / 2 + 0.75, z: ARCH.z + 0.3, size: 2.7 },
};

/** Ground height: the stage tops and their terraced rims, 0 elsewhere. */
export function groundAt(x, z) {
    for (const b of BOOTHS) {
        const dx = x - b.arena.x;
        const dz = z - b.arena.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > STAGE_OUTER * STAGE_OUTER) continue;
        const d = Math.sqrt(d2);
        for (const t of STAGE_TIERS) if (d <= t.r) return t.y;
    }
    return 0;
}

/** The stages, for mini-games: centre, top height and radius. */
export function stagePlan() {
    return BOOTHS.map((b) => ({
        index: b.index,
        x: b.arena.x,
        z: b.arena.z,
        y: STAGE_HEIGHT,
        r: ARENA_RADIUS,
        facing: b.facing,
    }));
}

/**
 * The screens: the face's centre and the way it faces (rotation about y;
 * the face's +z, toward its stage), and its size. Another module puts the
 * picture exactly here; the frame stands round it.
 */
export function screenPlan() {
    return BOOTHS.map((b) => ({
        index: b.index,
        x: b.screen.x,
        y: b.screen.y,
        z: b.screen.z,
        rotationY: b.facing,
        normal: { x: Math.sin(b.facing), y: 0, z: Math.cos(b.facing) },
        width: SCREEN.width,
        height: SCREEN.height,
    }));
}

/** Booth i's local frame: x right (as seen from the stage), z toward the stage. */
export function boothToWorld(i, lx, lz) {
    const b = BOOTHS[i];
    const c = Math.cos(b.facing);
    const s = Math.sin(b.facing);
    return { x: b.screen.x + lx * c + lz * s, z: b.screen.z - lx * s + lz * c };
}

/** The screen legs stand this far either side of the screen's centre. */
export const SCREEN_LEG = SCREEN.width / 2 - 0.9;

/** Is (x, z) on the path or the plaza's open sand (where nothing stands)? */
export function onWalkway(x, z, margin = 0) {
    const half = pathHalfWidth(z) + margin;
    if (z > PATH.toZ - 2 && z < PATH.fromZ + 8 && Math.abs(x) < half)
        return true;
    if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA_SAND + margin) return true;
    for (const b of BOOTHS)
        if (Math.hypot(x - b.arena.x, z - b.arena.z) < STAGE_SAND + margin)
            return true;
    return false;
}

/** The path's half width: PATH.width, flaring into the plaza. */
export function pathHalfWidth(z) {
    const flare = Math.max(0, Math.min(1, (PATH.toZ + 9 - z) / 9));
    return PATH.width / 2 + flare * flare * 4;
}

const inBounds = (x, z, pad = 0) =>
    Math.hypot(x - BOUNDS.centerX, z - BOUNDS.centerZ) < BOUNDS.radius - pad;

/** Too close to a booth's screen, legs or the strip between it and its stage? */
function nearBooth(x, z, pad) {
    for (const b of BOOTHS) {
        if (Math.hypot(x - b.screen.x, z - b.screen.z) < SCREEN.width / 2 + pad)
            return true;
    }
    return false;
}

/**
 * Everything placed on the grass, from the seed: trees, bushes, flower
 * patches, sculptures, spotlights, little fences. Hero pieces are placed
 * by hand (they frame the views); the rest is scattered round them.
 */
export function propPlan(seed = "plaza", quality = "high") {
    const rand = createRandom(`${seed}:props`);
    const lean = quality === "low";
    const trees = [];
    const bushes = [];
    const flowers = [];
    const taken = []; // { x, z, r } for spacing
    const free = (x, z, r) =>
        taken.every((t) => Math.hypot(x - t.x, z - t.z) > r + t.r);
    const take = (x, z, r) => taken.push({ x, z, r });

    // Sculptures: stepped cube clusters between the booths and by the path.
    const sculptures = [];
    const between = [
        [-64, 33.5, 2.6],
        [-32, 33.5, 2.8],
        [0, 35.5, 3.6],
        [32, 33.5, 2.8],
        [64, 33.5, 2.6],
    ];
    for (const [deg, ring, size] of between) {
        const a = (deg * Math.PI) / 180;
        const x = PLAZA.x + Math.sin(a) * ring;
        const z = PLAZA.z - Math.cos(a) * ring;
        sculptures.push({ x, z, size, turn: a });
        take(x, z, size * 0.8 + 1);
    }
    // Terraced planters where the path opens into the plaza.
    const planters = [
        { x: -10.5, z: 6.5, size: 3.2 },
        { x: 10.5, z: 6.5, size: 3.2 },
    ];
    for (const p of planters) take(p.x, p.z, p.size * 0.75 + 0.6);
    // Arch feet.
    const { crate } = ARCH_PLAN;
    take(-crate.x, crate.z, 2.6);
    take(crate.x, crate.z, 2.6);

    // Spotlights: little cannons on the grass that aim at the arch.
    const spotlights = [
        { x: -6.8, z: 26.2, aim: 0 },
        { x: 6.8, z: 26.2, aim: 0 },
        { x: -9.5, z: 9.5, aim: 0 },
        { x: 9.5, z: 9.5, aim: 0 },
    ];
    for (const s of spotlights) {
        // Point at the arch's top.
        s.aim = Math.atan2(0 - s.x, ARCH.z - s.z);
        take(s.x, s.z, 0.8);
    }

    // Little yellow fences along the path, outside the arch.
    const fences = [];
    for (const side of [-1, 1]) {
        fences.push({ x: side * 5.2, z: 21, length: 4.2, turn: 0 });
        fences.push({ x: side * 5.2, z: 31.5, length: 4.2, turn: 0 });
    }
    for (const f of fences) take(f.x, f.z, 2.3);

    // Hero trees: big ones that frame the arch from the spawn view.
    const hero = [
        [-12.5, 18.5, 1.45],
        [12.5, 18.5, 1.45],
        [-15, 29, 1.3],
        [15.5, 31, 1.35],
        [-11, 40, 1.2],
        [11.5, 42, 1.15],
        [-21, 13, 1.25],
        [21, 12, 1.3],
    ];
    for (const [x, z, s] of hero) {
        trees.push({ x, z, s, hue: rand.next() * 0.85 });
        take(x, z, 2.2 * s);
    }

    // Scattered trees inside the fence, between the plaza and the bounds.
    const insideTarget = lean ? 14 : 24;
    for (
        let tries = 0;
        tries < 900 && trees.length < hero.length + insideTarget;
        tries++
    ) {
        const a = rand.range(0, Math.PI * 2);
        const r = rand.range(30, BOUNDS.radius - 3);
        const x = BOUNDS.centerX + Math.sin(a) * r;
        const z = BOUNDS.centerZ + Math.cos(a) * r;
        if (!inBounds(x, z, 3)) continue;
        const s = rand.range(0.85, 1.3);
        if (onWalkway(x, z, 3.5)) continue;
        if (nearBooth(x, z, 3)) continue;
        if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 31) continue;
        if (!free(x, z, 2.1 * s)) continue;
        trees.push({ x, z, s, hue: rand.next() });
        take(x, z, 2.1 * s);
    }
    // A dense ring outside the fence (no colliders needed: nobody gets there).
    const outside = [];
    const ring = lean ? 34 : 60;
    for (let i = 0; i < ring; i++) {
        const a = (i / ring) * Math.PI * 2 + rand.range(-0.04, 0.04);
        const r = BOUNDS.radius + rand.range(4, 12);
        const x = BOUNDS.centerX + Math.sin(a) * r;
        const z = BOUNDS.centerZ + Math.cos(a) * r;
        // Keep the view down the path behind spawn a little open.
        outside.push({ x, z, s: rand.range(1.1, 1.7), hue: rand.next() });
    }

    // Bushes: along the fence, round the planters and sculptures.
    const bushTarget = lean ? 22 : 40;
    for (let tries = 0; tries < 1200 && bushes.length < bushTarget; tries++) {
        const a = rand.range(0, Math.PI * 2);
        const r = rand.range(20, BOUNDS.radius - 1.5);
        const x = BOUNDS.centerX + Math.sin(a) * r;
        const z = BOUNDS.centerZ + Math.cos(a) * r;
        if (!inBounds(x, z, 1.5)) continue;
        if (onWalkway(x, z, 1.2)) continue;
        if (nearBooth(x, z, 1)) continue;
        const s = rand.range(0.6, 1.05);
        if (!free(x, z, 1.1 * s)) continue;
        bushes.push({ x, z, s, hue: rand.next() });
        take(x, z, 1.1 * s);
    }
    // Bushes on the planters (drawn on top of them, no collider of their own).
    for (const p of planters)
        bushes.push({ x: p.x, z: p.z, s: 0.95, y: 1.0, hue: rand.next() });

    // Flower patches: little clumps beside the path and round the trees.
    const patchCount = lean ? 10 : 18;
    for (
        let tries = 0;
        tries < 800 && flowers.length < patchCount * 7;
        tries++
    ) {
        const a = rand.range(0, Math.PI * 2);
        const r = rand.range(14, BOUNDS.radius - 2);
        const cx = BOUNDS.centerX + Math.sin(a) * r;
        const cz = BOUNDS.centerZ + Math.cos(a) * r;
        if (!inBounds(cx, cz, 2) || onWalkway(cx, cz, 1.6)) continue;
        if (nearBooth(cx, cz, 1)) continue;
        if (!free(cx, cz, 1.2)) continue;
        const hue = rand.int(0, 5);
        for (let k = 0; k < 7; k++) {
            const fx = cx + rand.range(-1.2, 1.2);
            const fz = cz + rand.range(-1.2, 1.2);
            if (onWalkway(fx, fz, 0.6)) continue;
            flowers.push({ x: fx, z: fz, s: rand.range(0.8, 1.2), hue });
        }
        take(cx, cz, 0.6);
    }

    return {
        trees,
        outside,
        bushes,
        flowers,
        sculptures,
        planters,
        spotlights,
        fences,
    };
}

/**
 * The circles nobody walks into, in world space: arch legs and crates,
 * gates, screen legs, sculptures, planters, trees, bushes, fences and
 * spotlights.
 */
export function colliderPlan(props) {
    const out = [];
    const { crate } = ARCH_PLAN;
    for (const side of [-1, 1]) {
        out.push({ x: side * crate.x, z: crate.z, r: crate.size * 0.72 });
        // Gates, swung open from the crates' inner front corners.
        const hx = side * (crate.x - crate.size / 2 + 0.05);
        const hz = crate.z + crate.size / 2;
        for (const t of [0.75, 1.6])
            out.push({ x: hx + side * 0.637 * t, z: hz + 0.77 * t, r: 0.45 });
    }
    for (let i = 0; i < BOOTHS.length; i++) {
        for (const lx of [-SCREEN_LEG, SCREEN_LEG]) {
            const p = boothToWorld(i, lx, 0);
            out.push({ x: p.x, z: p.z, r: 0.95 });
        }
    }
    for (const s of props.sculptures)
        out.push({ x: s.x, z: s.z, r: s.size * 0.8 });
    for (const p of props.planters)
        out.push({ x: p.x, z: p.z, r: p.size * 0.72 });
    for (const t of props.trees) out.push({ x: t.x, z: t.z, r: 0.55 * t.s });
    for (const b of props.bushes)
        if (b.y == null) out.push({ x: b.x, z: b.z, r: 0.75 * b.s });
    for (const s of props.spotlights) out.push({ x: s.x, z: s.z, r: 0.55 });
    for (const f of props.fences) {
        const n = Math.max(2, Math.round(f.length / 1.2));
        for (let k = 0; k <= n; k++) {
            const t = k / n - 0.5;
            out.push({
                x: f.x + Math.sin(f.turn) * t * f.length,
                z: f.z + Math.cos(f.turn) * t * f.length,
                r: 0.35,
            });
        }
    }
    return out;
}

export { ARENA_RADIUS, BOOTHS, BOUNDS, PATH, PLAZA, SCREEN, STAGE_HEIGHT };
