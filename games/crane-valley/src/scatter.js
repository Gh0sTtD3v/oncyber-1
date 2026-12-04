// Many copies of a few shapes, drawn cheaply: each kind has up to three
// levels of detail, each one InstancedMesh whose instance list is rebuilt
// from the chunks near the camera every few frames. Far chunks use the
// cheap shapes, chunks out of view draw nothing. A whole forest of tens of
// thousands of trees is a handful of draw calls and a bounded triangle count.
import * as THREE from "three/webgpu";

const CHUNK = 100;

/**
 * kinds: [{ name, lods: [{ geometry, material, far, shadow }] }] where `far`
 * is the distance up to which that level draws (ascending).
 */
export function createScatter(kinds, { maxPer = 12000, refresh = 4 } = {}) {
    const group = new THREE.Group();
    group.name = "scatter";
    const chunks = new Map();
    const index = new Map(kinds.map((k, i) => [k.name, i]));
    const meshes = kinds.map((kind) =>
        kind.lods.map((lod) => {
            const mesh = new THREE.InstancedMesh(
                lod.geometry,
                lod.material,
                lod.max ?? maxPer,
            );
            mesh.count = 0;
            mesh.frustumCulled = false;
            mesh.castShadow = !!lod.shadow;
            mesh.receiveShadow = true;
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.instanceColor = new THREE.InstancedBufferAttribute(
                new Float32Array(mesh.instanceMatrix.count * 3).fill(1),
                3,
            );
            mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
            mesh.name = `${kind.name} ${lod.far}`;
            group.add(mesh);
            return { mesh, far: lod.far, far2: lod.far * lod.far };
        }),
    );
    let total = 0;

    /** Add one instance: world position, yaw, scale (uniform or [x,y,z]), colour. */
    function add(kindName, x, y, z, yaw, scale, color) {
        const k = index.get(kindName);
        const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
        let c = chunks.get(key);
        if (!c) {
            c = {
                x: (Math.floor(x / CHUNK) + 0.5) * CHUNK,
                z: (Math.floor(z / CHUNK) + 0.5) * CHUNK,
                y0: Infinity,
                y1: -Infinity,
                items: kinds.map(() => []),
                matrices: null,
            };
            chunks.set(key, c);
        }
        const s = Array.isArray(scale) ? scale : [scale, scale, scale];
        c.items[k].push({ x, y, z, yaw, s, color });
        c.y0 = Math.min(c.y0, y);
        c.y1 = Math.max(c.y1, y + 25 * s[1]);
        total++;
    }

    /** Pack each chunk's instances into matrices once, after placement. */
    function seal() {
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const up = new THREE.Vector3(0, 1, 0);
        const p = new THREE.Vector3();
        const sc = new THREE.Vector3();
        const col = new THREE.Color();
        for (const c of chunks.values()) {
            c.packed = c.items.map((list) => {
                const mat = new Float32Array(list.length * 16);
                const cols = new Float32Array(list.length * 3);
                list.forEach((it, i) => {
                    q.setFromAxisAngle(up, it.yaw);
                    p.set(it.x, it.y, it.z);
                    sc.set(it.s[0], it.s[1], it.s[2]);
                    m.compose(p, q, sc);
                    m.toArray(mat, i * 16);
                    col.set(it.color ?? 0xffffff);
                    cols[i * 3] = col.r;
                    cols[i * 3 + 1] = col.g;
                    cols[i * 3 + 2] = col.b;
                });
                return { mat, cols, count: list.length };
            });
            c.sphere = new THREE.Sphere(
                new THREE.Vector3(c.x, (c.y0 + c.y1) / 2, c.z),
                Math.hypot(CHUNK * 0.75, (c.y1 - c.y0) / 2 + 5),
            );
            c.items = null;
        }
    }

    const frustum = new THREE.Frustum();
    const pv = new THREE.Matrix4();
    let frame = 0;
    const last = new THREE.Vector3(1e9, 0, 0);
    let drawn = 0,
        triangles = 0;
    /** Rebuild the instance lists for this camera (every `refresh` frames, or when it moved far). */
    function update(camera, force = false) {
        frame++;
        const moved = camera.position.distanceToSquared(last) > 30 * 30;
        if (!force && !moved && frame % refresh) return;
        last.copy(camera.position);
        pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(pv);
        const counts = meshes.map((lods) => lods.map(() => 0));
        const cx = camera.position.x,
            cz = camera.position.z;
        const farthest = Math.max(...meshes.flat().map((l) => l.far));
        for (const c of chunks.values()) {
            const dx = c.x - cx,
                dz = c.z - cz;
            const d2 = dx * dx + dz * dz;
            if (d2 > (farthest + CHUNK) ** 2) continue;
            // A little slack so things just behind the edge still cast shadows.
            c.sphere.radius += 30;
            const seen = frustum.intersectsSphere(c.sphere) || d2 < 120 * 120;
            c.sphere.radius -= 30;
            if (!seen) continue;
            const d = Math.max(0, Math.sqrt(d2) - CHUNK * 0.5);
            c.packed.forEach((pk, k) => {
                if (!pk.count) return;
                const lods = meshes[k];
                let li = lods.findIndex((l) => d <= l.far);
                if (li < 0) return;
                const target = lods[li];
                const n = counts[k][li];
                const room = target.mesh.instanceMatrix.count - n;
                const take = Math.min(room, pk.count);
                if (take <= 0) return;
                target.mesh.instanceMatrix.array.set(
                    take === pk.count ? pk.mat : pk.mat.subarray(0, take * 16),
                    n * 16,
                );
                target.mesh.instanceColor.array.set(
                    take === pk.count ? pk.cols : pk.cols.subarray(0, take * 3),
                    n * 3,
                );
                counts[k][li] = n + take;
            });
        }
        drawn = 0;
        triangles = 0;
        meshes.forEach((lods, k) =>
            lods.forEach((l, li) => {
                const n = counts[k][li];
                l.mesh.count = n;
                l.mesh.visible = n > 0;
                if (n) {
                    l.mesh.instanceMatrix.clearUpdateRanges();
                    l.mesh.instanceMatrix.addUpdateRange(0, n * 16);
                    l.mesh.instanceMatrix.needsUpdate = true;
                    l.mesh.instanceColor.clearUpdateRanges();
                    l.mesh.instanceColor.addUpdateRange(0, n * 3);
                    l.mesh.instanceColor.needsUpdate = true;
                    drawn += n;
                    const g = l.mesh.geometry;
                    triangles +=
                        (n *
                            (g.index
                                ? g.index.count
                                : g.attributes.position.count)) /
                        3;
                }
            }),
        );
    }
    return {
        group,
        add,
        seal,
        update,
        get total() {
            return total;
        },
        stats: () => ({ drawn, triangles: Math.round(triangles) }),
        dispose() {
            for (const l of meshes.flat()) {
                l.mesh.dispose();
            }
        },
    };
}
