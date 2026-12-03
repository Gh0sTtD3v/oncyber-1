// Build helpers shared by the "b" games (Quick Draw, Shadow Drop, Pump
// Pop). Everything takes the game kit, so nothing here imports three.js:
// the game files stay loadable by `node --test`.

/** Geometry as plain triangles with one colour baked in (vertex colours). */
export function paint(kit, geometry, color) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = new kit.THREE.Color(color);
    const n = g.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new kit.THREE.BufferAttribute(colors, 3));
    return g;
}

/** Move/turn/scale a geometry in place: { x, y, z, rx, ry, rz, s, sx, sy, sz }. */
export function place(kit, geometry, o = {}) {
    const { THREE } = kit;
    const m = new THREE.Matrix4().compose(
        new THREE.Vector3(o.x || 0, o.y || 0, o.z || 0),
        new THREE.Quaternion().setFromEuler(
            new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)
        ),
        new THREE.Vector3(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1)
    );
    geometry.applyMatrix4(m);
    return geometry;
}

/** One geometry from painted parts: [[geometry, color, placeOptions?], ...]. */
export function merge(kit, parts) {
    const { THREE } = kit;
    const list = parts.map(([g, color, o]) =>
        paint(kit, place(kit, g, o), color)
    );
    let total = 0;
    for (const g of list) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    let at = 0;
    for (const g of list) {
        pos.set(g.attributes.position.array, at * 3);
        nor.set(g.attributes.normal.array, at * 3);
        col.set(g.attributes.color.array, at * 3);
        at += g.attributes.position.count;
        g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
}

/** The look's surface, coloured per vertex (geometry from `merge`). */
export function vertexSurface(kit, params = {}) {
    const m = kit.look.surface({ color: 0xffffff, ...params });
    m.vertexColors = true;
    return m;
}

/**
 * A light that glows in its instance colour (bulbs, particles): toon-lit
 * colour plus an emissive of the same colour, left out of the ink.
 */
export function glowInstances(kit, glow = 1.2, params = {}) {
    const m = kit.look.surface({ color: 0xffffff, noInk: true, ...params });
    m.emissiveNode = kit.tsl.instanceColor.mul(kit.tsl.float(glow));
    return m;
}

/** A material that glows in one colour you change at run time. */
export function glowUniform(kit, color, glow = 1.4) {
    const { THREE, tsl } = kit;
    const tint = tsl.uniform(new THREE.Color(color));
    const strength = tsl.uniform(glow);
    const m = kit.look.surface({ color: 0xffffff, noInk: true });
    m.colorNode = tint;
    m.emissiveNode = tint.mul(strength);
    return { material: m, tint: tint.value, strength };
}

/** Draws and triangles an arena group costs (every instance counted). */
export function countArena(group) {
    let draws = 0;
    let triangles = 0;
    group.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        let parent = o.parent;
        while (parent && parent !== group) {
            if (!parent.visible) return;
            parent = parent.parent;
        }
        const g = o.geometry;
        const tris =
            (g.index ? g.index.count : g.attributes.position.count) / 3;
        const n = o.isInstancedMesh ? o.count : 1;
        if (n <= 0) return;
        draws += 1;
        triangles += tris * n;
    });
    return { draws, triangles: Math.round(triangles) };
}

/**
 * A pool of little glowing bits in one draw: bursts of confetti, dust or
 * sparks, thrown with gravity. emit() reuses the oldest bit; update(now)
 * moves them all from when they were thrown (no per-frame state to drift).
 */
export function createBurst(
    kit,
    { max = 96, size = 0.11, glow = 0.9, gravity = 9, shape } = {}
) {
    const { THREE } = kit;
    const geometry = shape ?? new THREE.IcosahedronGeometry(1, 0);
    const mesh = new THREE.InstancedMesh(
        geometry,
        glowInstances(kit, glow),
        max
    );
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const color = new THREE.Color();
    const bits = [];
    for (let i = 0; i < max; i++) {
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, color.set(0xffffff));
        bits.push({
            born: -1,
            life: 0,
            x: 0,
            y: 0,
            z: 0,
            vx: 0,
            vy: 0,
            vz: 0,
            s: 1,
            spin: 0,
            live: false,
            g: 1,
        });
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    let next = 0;
    let seq = 1;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    /**
     * Throw `count` bits from (x, y, z): `speed` outward, `up` upward,
     * `spread` metres of start jitter, colours from `colors`, `life` s.
     */
    function emit(now, o) {
        const n = o.count ?? 12;
        const colors = o.colors ?? [0xffffff];
        for (let k = 0; k < n; k++) {
            const i = next;
            next = (next + 1) % max;
            const b = bits[i];
            // A small deterministic scatter (golden-angle fan), no Math.random.
            seq = (seq * 1103515245 + 12345) >>> 0;
            const j = (seq >>> 8) / 16777216;
            const a = (o.angle ?? 0) + k * 2.39996 + j * 0.6;
            const out = (o.speed ?? 3) * (0.55 + 0.45 * ((k * 0.618 + j) % 1));
            b.born = now;
            b.life = (o.life ?? 0.9) * (0.75 + 0.5 * j);
            const at = (o.ring ?? 0) + (o.spread ?? 0) * j;
            b.x = o.x + Math.cos(a) * at;
            b.y = o.y;
            b.z = o.z + Math.sin(a) * at;
            b.vx = Math.cos(a) * out + (o.vx ?? 0);
            b.vz = Math.sin(a) * out + (o.vz ?? 0);
            b.vy = (o.up ?? 3) * (0.6 + 0.6 * ((k * 0.381 + j) % 1));
            b.s = (o.size ?? size) * (0.7 + 0.6 * j);
            b.spin = 4 + 8 * j;
            b.g = o.gravity ?? 1;
            b.live = true;
            mesh.setColorAt(i, color.set(colors[k % colors.length]));
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    function update(now) {
        let any = false;
        for (let i = 0; i < max; i++) {
            const b = bits[i];
            if (!b.live) continue;
            any = true;
            const age = now - b.born;
            if (age < 0 || age > b.life) {
                b.live = false;
                mesh.setMatrixAt(i, zero);
                continue;
            }
            const k = age / b.life;
            const drag = 1 - 0.35 * k;
            p.set(
                b.x + b.vx * age * drag,
                Math.max(
                    0.03,
                    b.y + b.vy * age - 0.5 * gravity * b.g * age * age
                ),
                b.z + b.vz * age * drag
            );
            const s =
                b.s * (k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4));
            q.setFromEuler(e.set(age * b.spin, age * b.spin * 0.7, 0));
            mesh.setMatrixAt(i, m.compose(p, q, sc.set(s, s, s)));
        }
        if (any) mesh.instanceMatrix.needsUpdate = true;
    }
    function clear() {
        for (let i = 0; i < max; i++) {
            bits[i].live = false;
            mesh.setMatrixAt(i, zero);
        }
        mesh.instanceMatrix.needsUpdate = true;
    }
    return { mesh, emit, update, clear };
}

/** Seconds since the last update, from view.now, kept small. */
export function frameClock() {
    let last = null;
    return (now) => {
        const dt =
            last == null ? 1 / 60 : Math.min(0.1, Math.max(0, now - last));
        last = now;
        return dt;
    };
}

/** Exponential approach, frame-rate independent. */
export const approach = (from, to, rate, dt) =>
    to + (from - to) * Math.exp(-rate * dt);

/** Superellipsoid-ish: squash a unit sphere toward a box (power < 1). */
export function squircle(
    kit,
    { w = 24, h = 16, pxz = 0.35, py = 0.8, height = 0.5, pinch = 0 } = {}
) {
    const g = new kit.THREE.SphereGeometry(1, w, h);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
        let x = p.getX(i);
        let y = p.getY(i);
        let z = p.getZ(i);
        x = Math.sign(x) * Math.abs(x) ** pxz;
        z = Math.sign(z) * Math.abs(z) ** pxz;
        y = Math.sign(y) * Math.abs(y) ** py * height;
        // Pull the corners in at mid height (a cushion's pinched corners).
        y *= 1 - pinch * x * x * z * z;
        p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
}
