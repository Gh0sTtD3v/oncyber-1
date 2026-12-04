// A small mesh builder: parts made from three's primitives, placed with a
// matrix, painted one colour per part (a vertex colour), merged into one
// geometry. Buildings, trees, the plane and the cranes are all made of it,
// so a whole kind of thing is one geometry and one draw.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpC = new THREE.Color();

/** A placement: position, rotation (euler, radians, YXZ) and scale. */
export function at(
    x = 0,
    y = 0,
    z = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = sx,
    sz = sx,
) {
    tmpE.set(rx, ry, rz, "YXZ");
    tmpQ.setFromEuler(tmpE);
    tmpP.set(x, y, z);
    tmpS.set(sx, sy, sz);
    return new THREE.Matrix4().compose(tmpP, tmpQ, tmpS);
}

export class Builder {
    constructor() {
        this.parts = [];
    }
    /** Add a geometry, placed by `matrix`, painted `color` (any three colour). */
    add(
        geometry,
        matrix,
        color,
        { flat = false, shade = 1, normalFrom = null, rough = 0 } = {},
    ) {
        let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        if (g.attributes.uv) g.deleteAttribute("uv");
        if (g.attributes.uv1) g.deleteAttribute("uv1");
        if (matrix) g.applyMatrix4(matrix);
        if (flat) g.computeVertexNormals();
        if (normalFrom) {
            // Foliage: normals point out from the crown's centre, so a
            // clump of blobs shades as one soft mass. `rough` keeps a
            // little of each face's own normal.
            const pos = g.attributes.position;
            const nor = g.attributes.normal;
            const v = new THREE.Vector3();
            const f = new THREE.Vector3();
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).sub(normalFrom).normalize();
                f.fromBufferAttribute(nor, i);
                v.lerp(f, rough).normalize();
                nor.setXYZ(i, v.x, v.y, v.z);
            }
        }
        tmpC.set(color);
        const n = g.attributes.position.count;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            col[i * 3] = tmpC.r * shade;
            col[i * 3 + 1] = tmpC.g * shade;
            col[i * 3 + 2] = tmpC.b * shade;
        }
        g.setAttribute("color", new THREE.BufferAttribute(col, 3));
        this.parts.push(g);
        geometry.dispose?.();
        return this;
    }
    box(w, h, d, matrix, color, opts) {
        // Boxes sit on their base: y from 0 to h.
        const g = new THREE.BoxGeometry(w, h, d);
        g.translate(0, h / 2, 0);
        return this.add(g, matrix, color, opts);
    }
    cyl(rTop, rBottom, h, sides, matrix, color, opts) {
        const g = new THREE.CylinderGeometry(rTop, rBottom, h, sides, 1);
        g.translate(0, h / 2, 0);
        return this.add(g, matrix, color, opts);
    }
    cone(r, h, sides, matrix, color, opts) {
        return this.cyl(0, r, h, sides, matrix, color, opts);
    }
    blob(r, detail, matrix, color, opts) {
        return this.add(
            new THREE.IcosahedronGeometry(r, detail),
            matrix,
            color,
            opts,
        );
    }
    lathe(points, sides, matrix, color, opts) {
        const pts = points.map(([x, y]) => new THREE.Vector2(x, y));
        return this.add(
            new THREE.LatheGeometry(pts, sides),
            matrix,
            color,
            opts,
        );
    }
    /** A gabled roof over a w x d footprint: ridge along x, `over` eaves. */
    gable(
        w,
        d,
        h,
        over,
        matrix,
        color,
        { curve = 0, thick = 0.25, ...opts } = {},
    ) {
        const g = roofGeometry(w + over * 2, d + over * 2, h, curve, thick);
        return this.add(g, matrix, color, { flat: false, ...opts });
    }
    /** A hipped roof (four slopes), like a temple's or a farmhouse's. */
    hip(w, d, h, over, ridge, matrix, color, opts) {
        const g = hipGeometry(w + over * 2, d + over * 2, h, ridge);
        return this.add(g, matrix, color, { flat: true, ...opts });
    }
    geometry() {
        if (!this.parts.length) return new THREE.BufferGeometry();
        const merged = mergeGeometries(this.parts, false);
        for (const p of this.parts) p.dispose();
        this.parts = [];
        merged.computeBoundingSphere();
        merged.computeBoundingBox();
        return merged;
    }
}

/**
 * A two-slope roof whose slopes sag (`curve` > 0) like Japanese tile roofs,
 * with a thickness so the eaves read from below.
 */
export function roofGeometry(w, d, h, curve = 0, thick = 0.25, seg = 6) {
    const pos = [];
    const half = d / 2;
    const slope = (t) => {
        // t: 0 at the ridge, 1 at the eave. A concave sag, eaves lifting.
        const y = h * (1 - t) - curve * h * Math.sin(Math.PI * t) * 0.35;
        return y + curve * h * 0.12 * t * t * t;
    };
    for (const side of [-1, 1]) {
        for (let i = 0; i < seg; i++) {
            const t0 = i / seg,
                t1 = (i + 1) / seg;
            const z0 = side * t0 * half,
                z1 = side * t1 * half;
            const y0 = slope(t0),
                y1 = slope(t1);
            const xa = -w / 2,
                xb = w / 2;
            // top
            quad(
                pos,
                [xa, y0, z0],
                [xb, y0, z0],
                [xb, y1, z1],
                [xa, y1, z1],
                side < 0,
            );
            // underside
            quad(
                pos,
                [xa, y0 - thick, z0],
                [xb, y0 - thick, z0],
                [xb, y1 - thick, z1],
                [xa, y1 - thick, z1],
                side > 0,
            );
            // gable ends (thickness strips)
            quad(
                pos,
                [xa, y0, z0],
                [xa, y1, z1],
                [xa, y1 - thick, z1],
                [xa, y0 - thick, z0],
                side > 0,
            );
            quad(
                pos,
                [xb, y0, z0],
                [xb, y1, z1],
                [xb, y1 - thick, z1],
                [xb, y0 - thick, z0],
                side < 0,
            );
        }
        // eave edge
        const y = slope(1);
        quad(
            pos,
            [-w / 2, y, side * half],
            [w / 2, y, side * half],
            [w / 2, y - thick, side * half],
            [-w / 2, y - thick, side * half],
            side > 0,
        );
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
}

function hipGeometry(w, d, h, ridge) {
    const r = Math.min(ridge, w * 0.9);
    const A = [-w / 2, 0, -d / 2],
        B = [w / 2, 0, -d / 2],
        C = [w / 2, 0, d / 2],
        D = [-w / 2, 0, d / 2];
    const R0 = [-r / 2, h, 0],
        R1 = [r / 2, h, 0];
    const pos = [];
    quad(pos, A, B, R1, R0, true);
    quad(pos, C, D, R0, R1, true);
    tri(pos, B, C, R1);
    tri(pos, D, A, R0);
    // underside
    quad(pos, A, D, C, B, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
}

function tri(pos, a, b, c) {
    pos.push(...a, ...b, ...c);
}
function quad(pos, a, b, c, d, flip = false) {
    if (flip) {
        tri(pos, a, c, b);
        tri(pos, a, d, c);
    } else {
        tri(pos, a, b, c);
        tri(pos, a, c, d);
    }
}

/** Shift a colour's lightness and hue a little, for variety. */
export function vary(hex, random, amount = 0.06) {
    const c = new THREE.Color(hex);
    const hsl = {};
    c.getHSL(hsl);
    c.setHSL(
        (hsl.h + (random() - 0.5) * amount * 0.5 + 1) % 1,
        THREE.MathUtils.clamp(hsl.s + (random() - 0.5) * amount, 0, 1),
        THREE.MathUtils.clamp(hsl.l + (random() - 0.5) * amount, 0, 1),
    );
    return c;
}
