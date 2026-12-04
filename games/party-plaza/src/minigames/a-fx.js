// A pooled burst of sparkles: one InstancedMesh, unlit, out of the ink.
// Shared by the A games (Spin Sweep, Tile Tumble, Gem Shower). Visual only:
// it is seeded so screenshots repeat, and it never feeds the simulation.

export function createSparks(
    kit,
    { max = 96, size = 0.17, seed = 0x5ba7c } = {}
) {
    const { THREE } = kit;
    const geo = new THREE.OctahedronGeometry(size, 0);
    // Unlit, so a speck keeps its colour on the shadow side too. (Out of
    // the ink's creases; the look still rings it with a line, which reads
    // as a toon sparkle.)
    const mat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    mat.userData.noInk = true;
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(max * 3),
        3
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const rng = kit.createRandom(seed);
    const pool = Array.from({ length: max }, () => ({
        born: -1e9,
        life: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        g: 9,
        s: 1,
        spin: 0,
        floor: 0.03,
        c: new THREE.Color(),
    }));
    let head = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();

    /** n sparks from (x, y, z), flying out at about `speed` m/s. */
    function burst(
        now,
        x,
        y,
        z,
        color,
        n = 12,
        {
            speed = 3,
            up = 3,
            life = 0.7,
            size: s = 1,
            gravity = 9,
            spread = 1,
            floor = 0.03,
        } = {}
    ) {
        for (let i = 0; i < n; i++) {
            const k = pool[head];
            head = (head + 1) % max;
            const a = rng.range(0, Math.PI * 2);
            const v = speed * rng.range(0.4, 1);
            k.born = now;
            k.life = life * rng.range(0.7, 1.2);
            k.x = x + Math.cos(a) * 0.1 * spread;
            k.y = y;
            k.z = z + Math.sin(a) * 0.1 * spread;
            k.vx = Math.cos(a) * v;
            k.vz = Math.sin(a) * v;
            k.vy = up * rng.range(0.5, 1.2);
            k.g = gravity;
            k.s = s * rng.range(0.6, 1.3);
            k.spin = rng.range(-9, 9);
            k.floor = floor;
            k.c.set(Array.isArray(color) ? rng.pick(color) : color);
        }
    }

    function update(now) {
        let n = 0;
        for (const k of pool) {
            const a = now - k.born;
            if (a < 0 || a > k.life) continue;
            const u = a / k.life;
            p.set(
                k.x + k.vx * a,
                k.y + k.vy * a - 0.5 * k.g * a * a,
                k.z + k.vz * a
            );
            if (p.y < k.floor) p.y = k.floor;
            const s =
                k.s * (u < 0.1 ? u / 0.1 : u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4);
            sc.set(s, s, s);
            e.set(k.spin * a, k.spin * a * 0.7, 0);
            q.setFromEuler(e);
            m.compose(p, q, sc);
            mesh.setMatrixAt(n, m);
            mesh.setColorAt(n, k.c);
            n++;
        }
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
    }

    function clear() {
        for (const k of pool) k.born = -1e9;
        mesh.count = 0;
    }

    return { mesh, burst, update, clear };
}
