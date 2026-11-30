/**
 * Drawing a physics world with three.js, without importing three.js: what
 * is given is any object with a `position` and a `quaternion` (an
 * Object3D), or an InstancedMesh's `instanceMatrix`.
 *
 *     const sync = createBodySync(physics);
 *     sync.link(handle, mesh);           // one mesh per body
 *     sync.instances(handles, crates);   // or one InstancedMesh for many
 *     sync.update();                     // each frame, after physics.advance()
 *
 * One InstancedMesh for every body of one shape and look is one draw call
 * however many bodies there are: three hundred crates as three hundred
 * meshes are three hundred draw calls, which a phone does not keep up with.
 */
import type { PhysicsWorld, Quat, Vec3 } from "./world.ts";

interface Placed {
    position: { set(x: number, y: number, z: number): unknown };
    quaternion: { set(x: number, y: number, z: number, w: number): unknown };
}
interface Instanced {
    instanceMatrix: {
        array: ArrayLike<number> & { [i: number]: number };
        needsUpdate: boolean;
    };
    count?: number;
    computeBoundingSphere?: () => void;
    boundingSphere?: unknown;
}

/**
 * A column-major 4x4 matrix from a place, a turn and a size, written into
 * `out` at `offset` (as three.js's Matrix4.compose).
 */
export function compose(
    out: { [i: number]: number },
    offset: number,
    p: Vec3,
    q: Quat,
    s: Vec3 = [1, 1, 1]
) {
    const [x, y, z, w] = q;
    const x2 = x + x,
        y2 = y + y,
        z2 = z + z;
    const xx = x * x2,
        xy = x * y2,
        xz = x * z2;
    const yy = y * y2,
        yz = y * z2,
        zz = z * z2;
    const wx = w * x2,
        wy = w * y2,
        wz = w * z2;
    out[offset + 0] = (1 - (yy + zz)) * s[0];
    out[offset + 1] = (xy + wz) * s[0];
    out[offset + 2] = (xz - wy) * s[0];
    out[offset + 3] = 0;
    out[offset + 4] = (xy - wz) * s[1];
    out[offset + 5] = (1 - (xx + zz)) * s[1];
    out[offset + 6] = (yz + wx) * s[1];
    out[offset + 7] = 0;
    out[offset + 8] = (xz + wy) * s[2];
    out[offset + 9] = (yz - wx) * s[2];
    out[offset + 10] = (1 - (xx + yy)) * s[2];
    out[offset + 11] = 0;
    out[offset + 12] = p[0];
    out[offset + 13] = p[1];
    out[offset + 14] = p[2];
    out[offset + 15] = 1;
}

export function createBodySync(physics: PhysicsWorld) {
    const objects = new Map<number, Placed>();
    const groups: { handles: number[]; mesh: Instanced; scale?: Vec3 }[] = [];
    const p: Vec3 = [0, 0, 0];
    const q: Quat = [0, 0, 0, 1];
    return {
        /** This object follows the body. */
        link(handle: number, object: Placed) {
            objects.set(handle, object);
        },
        unlink(handle: number) {
            objects.delete(handle);
        },
        /** Instance i of the mesh follows handles[i]; a gone body is drawn nowhere (scale 0). */
        instances(handles: number[], mesh: Instanced, scale?: Vec3) {
            groups.push({ handles, mesh, scale });
            if (mesh.count !== undefined) mesh.count = handles.length;
            return () => {
                const at = groups.findIndex((g) => g.mesh === mesh);
                if (at >= 0) groups.splice(at, 1);
            };
        },
        /** Every linked object and instance where its body is now. */
        update() {
            for (const [handle, object] of objects) {
                if (!physics.has(handle)) continue;
                physics.position(handle, p);
                physics.rotation(handle, q);
                object.position.set(p[0], p[1], p[2]);
                object.quaternion.set(q[0], q[1], q[2], q[3]);
            }
            for (const group of groups) {
                const array = group.mesh.instanceMatrix.array;
                group.handles.forEach((handle, i) => {
                    if (!physics.has(handle)) {
                        compose(
                            array,
                            i * 16,
                            [0, -1e5, 0],
                            [0, 0, 0, 1],
                            [0, 0, 0]
                        );
                        return;
                    }
                    physics.position(handle, p);
                    physics.rotation(handle, q);
                    compose(array, i * 16, p, q, group.scale);
                });
                group.mesh.instanceMatrix.needsUpdate = true;
                // Bodies move out of the bounds three.js culled against.
                if (group.mesh.boundingSphere) group.mesh.boundingSphere = null;
            }
        },
    };
}
