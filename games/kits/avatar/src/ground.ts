/**
 * Ground for the feet. No renderer and no engine here: a ground probe is
 * `(x, z, top) => y | null`, and these make one from what a game has.
 */
import type { GroundProbe } from "../../../../frontend/features/lobby/proceduralRig.ts";

export type { GroundProbe };

/** What `groundFromPhysics` needs: the physics kit's world fits. */
export interface RayWorld {
    ray(
        origin: [number, number, number],
        direction: [number, number, number],
        length: number
    ): { point: [number, number, number]; handle?: number } | null;
}

/**
 * Feet on whatever a physics world has under them: one ray straight down
 * per probe. `skip` names bodies that are not ground (the player's own
 * capsule, a ball); a ray that meets one first keeps looking below it.
 */
export function groundFromPhysics(
    physics: RayWorld,
    options: { depth?: number; skip?: (handle: number) => boolean } = {}
): GroundProbe {
    const depth = options.depth ?? 3;
    const origin: [number, number, number] = [0, 0, 0];
    const down: [number, number, number] = [0, -1, 0];
    return (x, z, top) => {
        let from = top;
        for (let tries = 0; tries < 3; tries++) {
            origin[0] = x;
            origin[1] = from;
            origin[2] = z;
            const hit = physics.ray(origin, down, depth - (top - from));
            if (!hit) return null;
            if (
                options.skip &&
                typeof hit.handle === "number" &&
                options.skip(hit.handle)
            ) {
                from = hit.point[1] - 0.01;
                continue;
            }
            return hit.point[1];
        }
        return null;
    };
}

/** A ground made of a height function, e.g. a heightfield or a slope. */
export function groundFromHeight(
    height: (x: number, z: number) => number | null
): GroundProbe {
    return (x, z) => height(x, z);
}
