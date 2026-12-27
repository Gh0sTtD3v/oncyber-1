/**
 * A test walk for checking how AI avatars walk while developing: from the
 * console, `await $aiWalk.demo()` walks every AI avatar (or the one named:
 * `$aiWalk.demo("Lemon")`) to a spot ahead and right of the visitor, across
 * to their left, and back to where it was placed. Only this tab's copy
 * moves; nothing is saved or sent.
 */
import type { Object3D } from "three";
import { applyMove } from "./avatarMoves";

type Point = { x: number; z: number };

/** The test route, around the visitor: ahead right, ahead left. */
export function demoRoute(visitor: Point) {
    return [
        { x: visitor.x + 3, z: visitor.z - 3 },
        { x: visitor.x - 3, z: visitor.z - 3 },
    ];
}

/** The placed avatars in the scene, all of them or those with that name. */
export function findAvatars(scene: Object3D, name?: string) {
    const found: any[] = [];
    scene.traverse((o: any) => {
        if (!o.isAvatarModel) return;
        if (name && o.userData?.name !== name) return;
        found.push(o);
    });
    return found;
}

/** Walks the avatars around the test route; true if all arrived home. */
export async function walkDemo(
    scene: Object3D,
    visitor: Point,
    name?: string
): Promise<boolean> {
    const avatars = findAvatars(scene, name);
    const results = await Promise.all(
        avatars.map(async (avatar) => {
            for (const spot of demoRoute(visitor)) {
                await applyMove(avatar, {
                    type: "walk",
                    x: spot.x,
                    y: 0,
                    z: spot.z,
                    face: null,
                });
            }
            return applyMove(avatar, { type: "home" });
        })
    );
    return avatars.length > 0 && results.every(Boolean);
}
