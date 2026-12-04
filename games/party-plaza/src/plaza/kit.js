// The plaza's kitbash: parts (boxes with chamfered edges, cylinders,
// lathes, any small geometry) placed with a transform and painted per
// vertex, then written straight into one merged geometry for the plaza's
// one static material (./materials.js uberMaterial). No UVs: patterns are
// drawn by the shader from each part's own local position (`lp`).
//
// Per-vertex attributes:
//   paint  vec3  the colour (linear), as seen where the sun hits it
//   paint2 vec3  the pattern's second colour
//   surf   vec4  (kind, baseY, glow or -gloss, ao amount)
//   lp     vec3  the part's local position, times `lpScale`
// baseY is the height the part stands on: the shader darkens the first
// half metre above it (cheap ambient occlusion in crevices and at the
// ground). A box can give each side its own baseY (`baseFaces`), so a cube
// beside a taller one darkens where the shorter one's top meets it.
import * as THREE from "three/webgpu";

export const KIND = {
    plain: 0,
    panel: 1, // darker border and rivets near a box's edges (lp in -0.5..0.5)
    stripes: 2, // diagonal stripes in local space
    swirl: 3, // a spiral in the local xy plane (lollipop)
    stage: 4, // a cream top with an inset ring line (lp in metres)
    ribbon: 5, // a band across local x and z (gift box ribbon)
    rings: 6, // horizontal rings in local y (popper cone)
};

const white = new THREE.Color(1, 1, 1);
/** A palette colour, lightened (k > 0, toward white) or darkened (k < 0). */
export function tint(hex, k = 0) {
    const c = new THREE.Color(hex);
    if (k > 0) c.lerp(white, k);
    else if (k < 0) c.multiplyScalar(1 + k);
    return c;
}
/** Mix two palette colours. */
export function blend(a, b, t) {
    return new THREE.Color(a).lerp(new THREE.Color(b), t);
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const s = new THREE.Vector3();

/** A transform from a plain description. */
export function place({
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    order = "YXZ",
} = {}) {
    e.set(rx, ry, rz, order);
    q.setFromEuler(e);
    return new THREE.Matrix4().compose(v.set(x, y, z), q, s.set(sx, sy, sz));
}

/**
 * A box with 45-degree chamfers on every edge: 6 faces, 12 edge strips,
 * 8 corner triangles (44 triangles). Flat normals, so the ink draws a
 * crease along each chamfer and the toon ramp gives it a light line.
 */
export function chamferBox(w, h, d, bevel = 0.08) {
    const hx = w / 2,
        hy = h / 2,
        hz = d / 2;
    const b = Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45);
    const pos = [];
    const nor = [];
    const idx = [];
    const tri = new THREE.Triangle();
    const n = new THREE.Vector3();
    const c = new THREE.Vector3();
    function poly(pts) {
        // pts: [[x,y,z],...] convex, any winding: orient outward.
        const a = new THREE.Vector3(...pts[0]);
        const bb = new THREE.Vector3(...pts[1]);
        const cc = new THREE.Vector3(...pts[2]);
        tri.set(a, bb, cc);
        tri.getNormal(n);
        c.set(0, 0, 0);
        for (const p of pts) c.add(v.set(...p));
        c.divideScalar(pts.length);
        if (n.dot(c) < 0) {
            pts = pts.slice().reverse();
            n.negate();
        }
        const base = pos.length / 3;
        for (const p of pts) {
            pos.push(...p);
            nor.push(n.x, n.y, n.z);
        }
        for (let k = 1; k < pts.length - 1; k++)
            idx.push(base, base + k, base + k + 1);
    }
    const H = [hx, hy, hz];
    const axes = [0, 1, 2];
    // Main faces.
    for (const ax of axes) {
        for (const sg of [-1, 1]) {
            const [u, w2] = axes.filter((k) => k !== ax);
            const pts = [];
            for (const [su, sw] of [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
            ]) {
                const p = [0, 0, 0];
                p[ax] = sg * H[ax];
                p[u] = su * (H[u] - b);
                p[w2] = sw * (H[w2] - b);
                pts.push(p);
            }
            poly(pts);
        }
    }
    // Edge strips between faces on axes a and c.
    for (let a = 0; a < 3; a++) {
        for (let cA = a + 1; cA < 3; cA++) {
            const other = 3 - a - cA;
            for (const sa of [-1, 1]) {
                for (const sc of [-1, 1]) {
                    const pts = [];
                    for (const so of [-1, 1]) {
                        const p1 = [0, 0, 0];
                        p1[a] = sa * H[a];
                        p1[cA] = sc * (H[cA] - b);
                        p1[other] = so * (H[other] - b);
                        const p2 = [0, 0, 0];
                        p2[a] = sa * (H[a] - b);
                        p2[cA] = sc * H[cA];
                        p2[other] = so * (H[other] - b);
                        pts.push(p1, p2);
                    }
                    poly([pts[0], pts[1], pts[3], pts[2]]);
                }
            }
        }
    }
    // Corners.
    for (const sx of [-1, 1])
        for (const sy of [-1, 1])
            for (const sz of [-1, 1]) {
                const S = [sx, sy, sz];
                const pts = axes.map((ax) => {
                    const p = [0, 0, 0];
                    for (const k of axes)
                        p[k] = S[k] * (k === ax ? H[k] : H[k] - b);
                    return p;
                });
                poly(pts);
            }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
}

/** Keep only position, normal and an index (what the builder reads). */
export function bare(g) {
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", g.getAttribute("position"));
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    out.setAttribute("normal", g.getAttribute("normal"));
    if (g.index) out.setIndex(g.index);
    else {
        const n = g.getAttribute("position").count;
        const idx = new Uint32Array(n);
        for (let i = 0; i < n; i++) idx[i] = i;
        out.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    return out;
}

/**
 * Collects parts and writes them into one geometry. Geometries passed in
 * may be shared between parts (they are read, never changed).
 */
export class Builder {
    constructor() {
        this.parts = [];
        this.vertices = 0;
        this.indices = 0;
    }

    /**
     * Add a geometry under a transform.
     * opts: color, color2, kind, base (baseY; default: the part's lowest
     * point), baseFaces {px,nx,pz,nz}, glow, gloss, ao (0..1), lpScale.
     */
    add(geometry, matrix, opts = {}) {
        const g = geometry.index ? geometry : bare(geometry);
        this.parts.push({ g, matrix: matrix.clone(), opts });
        this.vertices += g.getAttribute("position").count;
        this.indices += g.index.count;
        return this;
    }

    /**
     * A box centred at (x, y, z), size (w, h, d), chamfered by `bevel`
     * (0: a plain 12-triangle box). `parent` places it in another frame.
     */
    box(o, parent = null) {
        const bevel = o.bevel ?? 0.06;
        let g;
        let m = place(o);
        if (bevel > 0) g = chamferBox(o.w, o.h, o.d, bevel);
        else {
            g = this.unitBox ??= bare(new THREE.BoxGeometry(1, 1, 1));
            m = m.multiply(new THREE.Matrix4().makeScale(o.w, o.h, o.d));
        }
        if (parent) m = parent.clone().multiply(m);
        const unit = bevel <= 0;
        const lpScale =
            o.kind === KIND.panel || o.kind === KIND.ribbon
                ? unit
                    ? [1, 1, 1]
                    : [1 / o.w, 1 / o.h, 1 / o.d]
                : unit
                ? [o.w, o.h, o.d]
                : o.lpScale;
        return this.add(g, m, { ...o, lpScale });
    }

    /** A rod (any unit geometry along y) from point a to point b. */
    rod(g, a, b, r, opts = {}, parent = null) {
        const dir = new THREE.Vector3().subVectors(b, a);
        const len = dir.length();
        const qq = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            dir.divideScalar(len || 1)
        );
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        let m = new THREE.Matrix4().compose(
            mid,
            qq,
            new THREE.Vector3(r, len, r)
        );
        if (parent) m = parent.clone().multiply(m);
        return this.add(g, m, opts);
    }

    /** Write everything into one BufferGeometry. */
    build() {
        const V = this.vertices;
        const position = new Float32Array(V * 3);
        const normal = new Float32Array(V * 3);
        const paint = new Float32Array(V * 3);
        const paint2 = new Float32Array(V * 3);
        const surf = new Float32Array(V * 4);
        const lp = new Float32Array(V * 3);
        const index = new Uint32Array(this.indices);
        const nm = new THREE.Matrix3();
        const p = new THREE.Vector3();
        const n = new THREE.Vector3();
        let vo = 0;
        let io = 0;
        for (const { g, matrix, opts } of this.parts) {
            const pa = g.getAttribute("position");
            const na = g.getAttribute("normal");
            nm.getNormalMatrix(matrix);
            const c1 = new THREE.Color(opts.color ?? 0xffffff);
            const c2 = new THREE.Color(opts.color2 ?? opts.color ?? 0xffffff);
            const kind = opts.kind ?? KIND.plain;
            const glow = opts.glow ? opts.glow : opts.gloss ? -opts.gloss : 0;
            const ao = opts.ao ?? 0.32;
            const ls = opts.lpScale ?? [1, 1, 1];
            // The part's lowest world point, for its default baseY.
            let low = opts.base;
            if (low == null) {
                low = Infinity;
                for (let i = 0; i < pa.count; i++) {
                    p.fromBufferAttribute(pa, i).applyMatrix4(matrix);
                    if (p.y < low) low = p.y;
                }
            }
            const bf = opts.baseFaces;
            for (let i = 0; i < pa.count; i++) {
                const k = vo + i;
                p.fromBufferAttribute(pa, i);
                lp[k * 3] = p.x * ls[0];
                lp[k * 3 + 1] = p.y * ls[1];
                lp[k * 3 + 2] = p.z * ls[2];
                p.applyMatrix4(matrix);
                position[k * 3] = p.x;
                position[k * 3 + 1] = p.y;
                position[k * 3 + 2] = p.z;
                n.fromBufferAttribute(na, i);
                let base = low;
                if (bf) {
                    // Sides by the part's own axes (before its turn).
                    const ax = Math.abs(n.x),
                        az = Math.abs(n.z);
                    if (ax > 0.7) base = n.x > 0 ? bf.px : bf.nx;
                    else if (az > 0.7) base = n.z > 0 ? bf.pz : bf.nz;
                    base ??= low;
                }
                n.applyMatrix3(nm).normalize();
                normal[k * 3] = n.x;
                normal[k * 3 + 1] = n.y;
                normal[k * 3 + 2] = n.z;
                paint[k * 3] = c1.r;
                paint[k * 3 + 1] = c1.g;
                paint[k * 3 + 2] = c1.b;
                paint2[k * 3] = c2.r;
                paint2[k * 3 + 1] = c2.g;
                paint2[k * 3 + 2] = c2.b;
                surf[k * 4] = kind;
                surf[k * 4 + 1] = base;
                surf[k * 4 + 2] = glow;
                surf[k * 4 + 3] = ao;
            }
            const ia = g.index;
            for (let i = 0; i < ia.count; i++) index[io + i] = ia.getX(i) + vo;
            vo += pa.count;
            io += ia.count;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
        geo.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
        geo.setAttribute("paint", new THREE.BufferAttribute(paint, 3));
        geo.setAttribute("paint2", new THREE.BufferAttribute(paint2, 3));
        geo.setAttribute("surf", new THREE.BufferAttribute(surf, 4));
        geo.setAttribute("lp", new THREE.BufferAttribute(lp, 3));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        geo.computeBoundingSphere();
        geo.computeBoundingBox();
        return geo;
    }
}

/** Shared unit shapes, made once per build. */
export function shapes() {
    return {
        cyl8: new THREE.CylinderGeometry(1, 1, 1, 8, 1),
        cyl12: new THREE.CylinderGeometry(1, 1, 1, 12, 1),
        cyl20: new THREE.CylinderGeometry(1, 1, 1, 20, 1),
        cyl32: new THREE.CylinderGeometry(1, 1, 1, 32, 1),
        cone16: new THREE.ConeGeometry(1, 1, 16, 1),
        sphere: new THREE.SphereGeometry(1, 16, 10),
        ball: new THREE.SphereGeometry(1, 8, 6),
        sphereHi: new THREE.SphereGeometry(1, 24, 14),
    };
}
