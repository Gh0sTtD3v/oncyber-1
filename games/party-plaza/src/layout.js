// Where everything in the plaza stands. World units are metres, y up.
// The visitor arrives at SPAWN on the path, facing -z, and walks under the
// balloon ARCH into the PLAZA. Six BOOTHS stand on an arc round the plaza's
// far side: each is a big SCREEN on legs with its ARENA (a round stage)
// in front of it, toward the plaza's middle.
//
// Pure data and maths, no three.js, so tests and the server-free sims can
// read it.

export const SPAWN = { x: 0, z: 34, heading: Math.PI }; // facing -z
export const PATH = { fromZ: 46, toZ: 4, width: 7 };
export const ARCH = { z: 14, span: 13, height: 9.5 };
export const PLAZA = { x: 0, z: -12, radius: 34 };
/** Where nobody walks past: a fence and trees beyond it. */
export const BOUNDS = { radius: 52, centerX: 0, centerZ: -6 };

export const ARENA_RADIUS = 5; // a stage is 10 m across
export const STAGE_HEIGHT = 0.45; // stage top above the grass
export const BOOTH_RING = 22; // plaza centre to arena centre
export const SCREEN_RING = 30; // plaza centre to screen
export const SCREEN = { width: 8, height: 4.5, lift: 2.2 }; // lift: bottom edge above grass

const BOOTH_COUNT = 6;
const SPREAD = (160 * Math.PI) / 180; // the arc the booths cover

/**
 * The six booths, left to right as seen from the arch. `angle` is measured
 * from -z (straight ahead) toward +x. `facing` is the heading a player on
 * the stage has when looking at the screen.
 */
export const BOOTHS = Array.from({ length: BOOTH_COUNT }, (_, i) => {
    const angle = -SPREAD / 2 + (SPREAD * i) / (BOOTH_COUNT - 1);
    const dx = Math.sin(angle);
    const dz = -Math.cos(angle);
    return {
        index: i,
        angle,
        arena: {
            x: PLAZA.x + dx * BOOTH_RING,
            y: STAGE_HEIGHT,
            z: PLAZA.z + dz * BOOTH_RING,
        },
        screen: {
            x: PLAZA.x + dx * SCREEN_RING,
            y: SCREEN.lift + SCREEN.height / 2,
            z: PLAZA.z + dz * SCREEN_RING,
        },
        // The arena group's rotation.y: it turns the arena's local -z
        // toward the screen. A player looking at the screen has the heading
        // facing + PI (headings follow three.js: forward = (sin h, cos h)).
        facing: Math.atan2(-dx, -dz),
    };
});

/** Arena-local (x, z) to world, for booth i. Local -z points at the screen. */
export function arenaToWorld(i, x, z) {
    const b = BOOTHS[i];
    const c = Math.cos(b.facing);
    const s = Math.sin(b.facing);
    return {
        x: b.arena.x + x * c + z * s,
        z: b.arena.z - x * s + z * c,
    };
}

/** World (x, z) to arena-local, for booth i. */
export function worldToArena(i, x, z) {
    const b = BOOTHS[i];
    const c = Math.cos(b.facing);
    const s = Math.sin(b.facing);
    const dx = x - b.arena.x;
    const dz = z - b.arena.z;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
}
