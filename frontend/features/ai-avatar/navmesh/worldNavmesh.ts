/**
 * Where AI characters can walk in the current space: a navigation mesh
 * built with Recast from the same collision geometry the visitor's own body
 * collides with, so characters go around walls instead of through them.
 *
 * Built lazily, the first time a character walks in a space, and kept until
 * the space changes. The library (with its WebAssembly inside) is loaded
 * only then. If it can't be built, characters walk in straight lines.
 */
import { Vector3, type Object3D } from "three";
import Camera from "@components/_3DExhibit-v2/three/camera";
import { CURRENT_SPACE } from "@components/_3DExhibit-v2/three/constants";
import type { PathPlanner, Point3 } from "../avatarMover";
import { straightLinePlanner } from "../avatarMover";
import {
    DEFAULT_NAVMESH,
    navmeshConfig,
    normalizeNavmeshSettings,
    sameNavmeshSettings,
    searchExtents,
    UNITS_PER_METRE,
    type NavmeshSettings,
} from "./navmeshConfig";

export interface WorldNavmesh {
    /** Waypoints from `from` (excluded) to `to`, or null when unreachable. */
    path(from: Point3, to: Point3): Point3[] | null;
    /** The walkable point nearest to `point`, or null when none is near. */
    closest(point: Point3): Point3 | null;
    /** A random walkable point within `radius` (units) of `point`. */
    randomAround(point: Point3, radius: number): Point3 | null;
    /** The walkable area's own triangles, for drawing it. */
    outline(): { positions: number[]; indices: number[] };
}

/** The space the visitor is in, as the collision system received it. */
export function currentSpace(): any {
    // Walking (Preview, visitors): the collision system's own space.
    // Editing has no collision system, so the space that's loaded.
    return (
        (Camera as any)?.currentControls?.world?.collisions?.space ??
        (CURRENT_SPACE as any)?.space ??
        null
    );
}

/**
 * The collision meshes of a space: its colliders when it has them, else its
 * whole scene, as the collision octree reads them. Avatars, which move, are
 * left out (a character would otherwise block its own way).
 */
export function collisionMeshes(space: any): Object3D[] {
    const groups: any[] =
        space?.colliders?.length > 0
            ? space.colliders
            : [space?.scene?.spaceScene].filter(Boolean);
    const meshes: Object3D[] = [];
    const visit = (node: any) => {
        if (
            !node ||
            node.isAvatarModel ||
            node.userData?.ai ||
            node.userData?.navmeshOverlay
        )
            return;
        if (node.isMesh && node.geometry) meshes.push(node);
        node.children?.forEach(visit);
    };
    groups.forEach((group) => {
        group?.updateWorldMatrix?.(true, true);
        visit(group);
    });
    return meshes;
}

/**
 * The meshes' triangles in world space, each also turned the other way:
 * Recast only walks on triangles facing up, and a space's floor may well be
 * wound the other way (the collision octree doesn't mind).
 */
export function worldTriangles(meshes: any[]) {
    const positions: number[] = [];
    const indices: number[] = [];
    const v = new Vector3();
    for (const mesh of meshes) {
        const position = mesh.geometry?.attributes?.position;
        if (!position) continue;
        mesh.updateWorldMatrix?.(true, false);
        const base = positions.length / 3;
        for (let i = 0; i < position.count; i++) {
            v.fromBufferAttribute(position, i);
            if (mesh.matrixWorld) v.applyMatrix4(mesh.matrixWorld);
            positions.push(v.x, v.y, v.z);
        }
        const index = mesh.geometry.index;
        const count = index ? index.count : position.count;
        for (let i = 0; i + 2 < count; i += 3) {
            const a = base + (index ? index.getX(i) : i);
            const b = base + (index ? index.getX(i + 1) : i + 1);
            const c = base + (index ? index.getX(i + 2) : i + 2);
            indices.push(a, b, c, a, c, b);
        }
    }
    return {
        positions: new Float32Array(positions),
        indices: new Uint32Array(indices),
    };
}

/** For the log: the extent of the triangles. */
function extent(positions: Float32Array) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i++) {
        min[i % 3] = Math.min(min[i % 3], positions[i]);
        max[i % 3] = Math.max(max[i % 3], positions[i]);
    }
    const r = (n: number) => Math.round(n * 10) / 10;
    return `${min.map(r).join(",")} to ${max.map(r).join(",")}`;
}

const asPoint = (p: { x: number; y: number; z: number }): Point3 => ({
    x: p.x,
    y: p.y,
    z: p.z,
});

let settings: NavmeshSettings = DEFAULT_NAVMESH;
const listeners = new Set<() => void>();

/**
 * Who walks where in this space (its saved `params.navmesh`). A change
 * forgets the built navmesh, so the next walk or drawing builds it again.
 */
export function setNavmeshSettings(raw: any) {
    const next = normalizeNavmeshSettings(raw);
    if (sameNavmeshSettings(next, settings)) return;
    settings = next;
    resetWorldNavmesh();
}

/** Called whenever the navmesh is forgotten (rebuilt on next use). */
export function onNavmeshReset(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

async function build(space: any): Promise<WorldNavmesh | null> {
    const meshes = collisionMeshes(space);
    if (meshes.length === 0) return null;
    const [{ init, NavMeshQuery }, { generateSoloNavMesh }] = await Promise.all(
        [import("recast-navigation"), import("recast-navigation/generators")]
    );
    await init();
    const started = performance.now();
    const { positions, indices } = worldTriangles(meshes);
    const result = generateSoloNavMesh(
        positions,
        indices,
        navmeshConfig(UNITS_PER_METRE, settings)
    );
    if (!result.success || !result.navMesh) {
        console.warn("[ai-walk] no walkable area:", (result as any).error);
        return null;
    }
    const query = new NavMeshQuery(result.navMesh);
    const halfExtents = searchExtents();
    console.info(
        `[ai-walk] walkable area ready in ${Math.round(
            performance.now() - started
        )} ms (${indices.length / 6} triangles, ${extent(positions)})`
    );
    return {
        path(from, to) {
            const res = query.computePath(from, to, { halfExtents });
            if (!res.success || !res.path?.length) return null;
            const points = res.path.map(asPoint);
            const first = points[0];
            // The first point is where it stands.
            if (Math.hypot(first.x - from.x, first.z - from.z) < 0.05)
                points.shift();
            return points.length ? points : null;
        },
        closest(point) {
            const res = query.findClosestPoint(point, { halfExtents });
            return res.success ? asPoint(res.point) : null;
        },
        outline() {
            const [positions, indices] = result.navMesh.getDebugNavMesh();
            return { positions, indices };
        },
        randomAround(point, radius) {
            const res: any = query.findRandomPointAroundCircle(point, radius, {
                halfExtents,
            });
            return res?.success && res.randomPoint
                ? asPoint(res.randomPoint)
                : null;
        },
    };
}

let current: { space: any; navmesh: Promise<WorldNavmesh | null> } | null =
    null;

/** The current space's navmesh, built on first use; null without one. */
export function worldNavmesh(): Promise<WorldNavmesh | null> {
    const space = currentSpace();
    if (!space) return Promise.resolve(null);
    if (current?.space !== space) {
        current = {
            space,
            navmesh: build(space).catch((error) => {
                console.warn("[ai-walk] walkable area failed:", error);
                return null;
            }),
        };
    }
    return current.navmesh;
}

/** Forget the navmesh (the space was left or edited). */
export function resetWorldNavmesh() {
    current = null;
    listeners.forEach((listener) => listener());
}

/**
 * Routes over the navmesh; straight lines when the space has none. Points
 * off the walkable area are taken to the nearest walkable spot.
 */
export const navmeshPlanner: PathPlanner = {
    async plan(from, to) {
        const navmesh = await worldNavmesh();
        if (!navmesh) return straightLinePlanner.plan(from, to);
        return navmesh.path(from, to);
    },
};
