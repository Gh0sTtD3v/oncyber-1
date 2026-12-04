// Small build helpers for the Spin Sweep, Tile Tumble and Gem Shower arenas.
// They take the kit (THREE, tsl, look) as an argument and import nothing,
// so the game files stay importable by `node --test`.

/**
 * One geometry from many parts, each painted one colour (vertex colours):
 * parts = [{ geo, color, at?: [x, y, z], rot?: [x, y, z], scale?: [x, y, z] }].
 * Non-indexed, position + normal + color only. Disposes the part geometries.
 */
export function mergeParts(kit, parts) {
    const { THREE } = kit;
    const chunks = [];
    let total = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    for (const part of parts) {
        let g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
        part.geo.dispose();
        const at = part.at ?? [0, 0, 0];
        const rot = part.rot ?? [0, 0, 0];
        const sc = part.scale ?? [1, 1, 1];
        e.set(rot[0], rot[1], rot[2]);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(...at), q, new THREE.Vector3(...sc));
        g.applyMatrix4(m);
        if (part.flat) g.computeVertexNormals();
        if (part.invert) {
            // Seen from inside: swap each triangle's winding, flip normals.
            const P = g.attributes.position.array;
            const N = g.attributes.normal.array;
            for (let i = 0; i < P.length; i += 9) {
                for (let k = 0; k < 3; k++) {
                    const a = P[i + 3 + k];
                    P[i + 3 + k] = P[i + 6 + k];
                    P[i + 6 + k] = a;
                    const b = N[i + 3 + k];
                    N[i + 3 + k] = N[i + 6 + k];
                    N[i + 6 + k] = b;
                }
            }
            for (let i = 0; i < N.length; i++) N[i] = -N[i];
        }
        const n = g.attributes.position.count;
        c.set(part.color ?? 0xffffff);
        if (part.shade) c.multiplyScalar(part.shade);
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            col[i * 3] = c.r;
            col[i * 3 + 1] = c.g;
            col[i * 3 + 2] = c.b;
        }
        chunks.push({
            pos: g.attributes.position.array,
            nor: g.attributes.normal.array,
            col,
        });
        total += n;
        g.dispose();
    }
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    let o = 0;
    for (const ch of chunks) {
        pos.set(ch.pos, o);
        nor.set(ch.nor, o);
        col.set(ch.col, o);
        o += ch.pos.length;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
}

/**
 * The look's surface material with an extra pattern drawn in TSL:
 * `paint(tsl, look, base)` returns the colour node (base is the surface's
 * own grained colour). Vertex colours (and instance colours) multiply it.
 */
export function paintMaterial(kit, params, paint) {
    const m = kit.look.surface(params);
    if (params.vertexColors) m.vertexColors = true;
    if (paint) m.colorNode = paint(kit.tsl, kit.look, m.colorNode);
    // A glow in the instance's own colour (surface()'s glow is the base's).
    if (params.tintGlow)
        m.emissiveNode = m.colorNode
            .mul(kit.tsl.instanceColor)
            .mul(params.tintGlow);
    return m;
}

/** A triangle wave of `u`, 0..0.5..0, so aaStep has no seam at fract's wrap. */
export function tri(tsl, u) {
    return tsl.abs(tsl.fract(u).sub(0.5));
}

/** Stripes on `u`: 0 or 1, antialiased, `width` the share that is 1. */
export function stripes(tsl, look, u, width = 0.5) {
    return look.aaStep(0.5 - width / 2, tri(tsl, u));
}

/** Count draws and triangles of what is visible in a group (for __facts). */
export function countGroup(group) {
    let draws = 0;
    let triangles = 0;
    group.traverseVisible((o) => {
        if (!o.isMesh) return;
        const g = o.geometry;
        const n = g.index ? g.index.count : g.attributes.position.count;
        const inst = o.isInstancedMesh ? o.count : 1;
        if (inst <= 0) return;
        draws += 1;
        triangles += (n / 3) * inst;
    });
    return { draws, triangles: Math.round(triangles) };
}

/** Linear-space RGB of a hex, scaled. */
export function rgbOf(kit, hex, k = 1) {
    const c = new kit.THREE.Color(hex);
    return [c.r * k, c.g * k, c.b * k];
}
