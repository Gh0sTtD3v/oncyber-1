/** The group a cube build adds to the scene (worldCubeReveal.ts). */
const CUBE_CONTAINER = "native-world-cube-reveal";

/**
 * Remembers what an unfinished cube build can change, so a build abandoned
 * at its deadline leaves the scene as it was. Until it finishes, a build
 * only adds its own container to the scene and hides the meshes it has
 * consumed (worldCubeReveal.ts), so `restore` puts back every visibility
 * under `roots` and takes out containers added since the hold began.
 *
 * Geometry the build cut (marked with `worldRevealRanges`) is disposed;
 * anything else in a container may be shared with the room and is left
 * alone.
 */
export function holdWorldCubeBuild(roots: readonly any[], scene: any) {
    const visibility = new Map<any, boolean>();
    const visit = (object: any) => {
        if (!object || visibility.has(object)) return;
        visibility.set(object, object.visible);
        for (const child of object.children ?? []) visit(child);
    };
    for (const root of roots) visit(root);
    const before = new Set<any>(scene?.children ?? []);

    return {
        restore() {
            for (const [object, visible] of visibility)
                object.visible = visible;
            for (const child of [...(scene?.children ?? [])]) {
                if (before.has(child) || child?.name !== CUBE_CONTAINER)
                    continue;
                scene.remove(child);
                child.traverse?.((object: any) => {
                    const geometry = object.geometry;
                    if (geometry?.userData?.worldRevealRanges)
                        geometry.dispose?.();
                });
            }
        },
    };
}
