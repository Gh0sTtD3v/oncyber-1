// The flight's one route: a spline through the valley that the plane rides
// and that the terrain, the river, the village and the cranes are all laid
// out around. Pure numbers (no three.js), so tests and tools can read it.
//
// Every control point carries the valley's shape at that point; the values
// between two points blend by distance along the route. Everything else
// (terrain, river, placement, the flight corridor) reads `route.at(s)`.

/**
 * x east, y up, z south: the flight heads north (towards -z), then turns
 * west into the low sun for the pass.
 *   clear  height of the flight path over the valley floor (m)
 *   half   half width of the flat valley floor (m)
 *   wall   how high the valley's sides climb (m)
 *   steep  how quickly they climb (0 gentle .. 1 a gorge)
 *   lane   half width of the corridor the plane may fly in (m)
 *   zone   what the valley floor is there
 */
export const CONTROL = [
    {
        p: [40, 16, 520],
        clear: 16,
        half: 380,
        wall: 100,
        steep: 0.2,
        lane: 30,
        zone: "lake",
    },
    {
        p: [10, 14, 300],
        clear: 15,
        half: 360,
        wall: 110,
        steep: 0.25,
        lane: 30,
        zone: "lake",
    },
    {
        p: [20, 15, 90],
        clear: 15,
        half: 220,
        wall: 130,
        steep: 0.3,
        lane: 30,
        zone: "lake",
    },
    {
        p: [70, 22, -120],
        clear: 20,
        half: 60,
        wall: 180,
        steep: 0.75,
        lane: 24,
        zone: "gorge",
    },
    {
        p: [30, 30, -320],
        clear: 22,
        half: 34,
        wall: 200,
        steep: 0.95,
        lane: 20,
        zone: "gorge",
    },
    {
        p: [-60, 38, -500],
        clear: 24,
        half: 40,
        wall: 200,
        steep: 0.9,
        lane: 20,
        zone: "gorge",
    },
    {
        p: [-110, 52, -700],
        clear: 22,
        half: 120,
        wall: 160,
        steep: 0.45,
        lane: 28,
        zone: "terraces",
    },
    {
        p: [-40, 62, -900],
        clear: 20,
        half: 150,
        wall: 150,
        steep: 0.4,
        lane: 28,
        zone: "terraces",
    },
    {
        p: [50, 64, -1080],
        clear: 26,
        half: 180,
        wall: 140,
        steep: 0.35,
        lane: 26,
        zone: "village",
    },
    {
        p: [70, 64, -1280],
        clear: 26,
        half: 200,
        wall: 140,
        steep: 0.35,
        lane: 26,
        zone: "village",
    },
    {
        p: [10, 68, -1460],
        clear: 26,
        half: 160,
        wall: 150,
        steep: 0.4,
        lane: 26,
        zone: "village",
    },
    {
        p: [-90, 96, -1600],
        clear: 20,
        half: 60,
        wall: 160,
        steep: 0.6,
        lane: 20,
        zone: "shrine",
    },
    {
        p: [-210, 124, -1700],
        clear: 22,
        half: 50,
        wall: 170,
        steep: 0.7,
        lane: 22,
        zone: "bamboo",
    },
    {
        p: [-360, 160, -1780],
        clear: 26,
        half: 70,
        wall: 170,
        steep: 0.6,
        lane: 26,
        zone: "bamboo",
    },
    {
        p: [-560, 228, -1840],
        clear: 34,
        half: 110,
        wall: 120,
        steep: 0.4,
        lane: 30,
        zone: "pass",
    },
    {
        p: [-800, 286, -1880],
        clear: 40,
        half: 180,
        wall: 90,
        steep: 0.3,
        lane: 34,
        zone: "pass",
    },
    {
        p: [-1100, 270, -1920],
        clear: 140,
        half: 400,
        wall: 60,
        steep: 0.2,
        lane: 40,
        zone: "clouds",
    },
    {
        p: [-1400, 262, -1950],
        clear: 160,
        half: 500,
        wall: 40,
        steep: 0.2,
        lane: 40,
        zone: "clouds",
    },
];

/** The level of the lake's water. */
export const WATER = 0;
/** Where the flight starts and ends, in metres along the route. */
export const START_AT = 40;
export const FINISH_BEFORE = 160;

const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

/** A centripetal Catmull-Rom point between p1 and p2. */
function catmull(p0, p1, p2, p3, t, out) {
    const d = (a, b) =>
        Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0.5) ||
        1e-4;
    const t0 = 0,
        t1 = t0 + d(p0, p1),
        t2 = t1 + d(p1, p2),
        t3 = t2 + d(p2, p3);
    const u = lerp(t1, t2, t);
    for (let k = 0; k < 3; k++) {
        const a1 = ((t1 - u) * p0[k] + (u - t0) * p1[k]) / (t1 - t0);
        const a2 = ((t2 - u) * p1[k] + (u - t1) * p2[k]) / (t2 - t1);
        const a3 = ((t3 - u) * p2[k] + (u - t2) * p3[k]) / (t3 - t2);
        const b1 = ((t2 - u) * a1 + (u - t0) * a2) / (t2 - t0);
        const b2 = ((t3 - u) * a2 + (u - t1) * a3) / (t3 - t1);
        out[k] = ((t2 - u) * b1 + (u - t1) * b2) / (t2 - t1);
    }
    return out;
}

const KEYS = ["clear", "half", "wall", "steep", "lane", "lake", "river"];
/** Zone defaults for the shape values a control point leaves out. */
const ZONE = {
    lake: { lake: 1, river: 0 },
    gorge: { lake: 0, river: 1 },
    terraces: { lake: 0, river: 1 },
    village: { lake: 0, river: 1 },
    shrine: { lake: 0, river: 0.6 },
    bamboo: { lake: 0, river: 0.4 },
    pass: { lake: 0, river: 0 },
    clouds: { lake: 0, river: 0 },
};
const value = (c, key) => c[key] ?? ZONE[c.zone]?.[key] ?? 0;

/**
 * Build the route: samples every `step` metres with position, frame
 * (forward, right, up), curvature and the blended valley shape.
 */
export function buildRoute(control = CONTROL, step = 1) {
    const pts = control.map((c) => c.p);
    const ext = [
        pts[0].map((v, k) => 2 * v - pts[1][k]),
        ...pts,
        pts[pts.length - 1].map((v, k) => 2 * v - pts[pts.length - 2][k]),
    ];
    // Dense samples first, with the control index and fraction they came from.
    const dense = [];
    const tmp = [0, 0, 0];
    for (let i = 0; i < pts.length - 1; i++) {
        const n = 400;
        for (let j = 0; j < n; j++) {
            const t = j / n;
            catmull(ext[i], ext[i + 1], ext[i + 2], ext[i + 3], t, tmp);
            dense.push({ x: tmp[0], y: tmp[1], z: tmp[2], seg: i + t });
        }
    }
    const last = pts[pts.length - 1];
    dense.push({ x: last[0], y: last[1], z: last[2], seg: pts.length - 1 });
    let acc = 0;
    dense[0].s = 0;
    for (let i = 1; i < dense.length; i++) {
        const a = dense[i - 1],
            b = dense[i];
        acc += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        b.s = acc;
    }
    const length = acc;
    const count = Math.floor(length / step) + 1;
    const px = new Float32Array(count),
        py = new Float32Array(count),
        pz = new Float32Array(count),
        seg = new Float32Array(count);
    let k = 0;
    for (let i = 0; i < count; i++) {
        const s = i * step;
        while (k < dense.length - 2 && dense[k + 1].s < s) k++;
        const a = dense[k],
            b = dense[k + 1];
        const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s));
        px[i] = lerp(a.x, b.x, t);
        py[i] = lerp(a.y, b.y, t);
        pz[i] = lerp(a.z, b.z, t);
        seg[i] = lerp(a.seg, b.seg, t);
    }
    // Smooth the height a little so the flight never kinks.
    for (let pass = 0; pass < 3; pass++)
        for (let i = 1; i < count - 1; i++)
            py[i] = (py[i - 1] + 2 * py[i] + py[i + 1]) / 4;

    // Frames: forward from neighbours, right is horizontal, up completes.
    const fx = new Float32Array(count),
        fy = new Float32Array(count),
        fz = new Float32Array(count),
        rx = new Float32Array(count),
        rz = new Float32Array(count),
        curve = new Float32Array(count),
        heading = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - 4),
            b = Math.min(count - 1, i + 4);
        let dx = px[b] - px[a],
            dy = py[b] - py[a],
            dz = pz[b] - pz[a];
        const l = Math.hypot(dx, dy, dz) || 1;
        fx[i] = dx / l;
        fy[i] = dy / l;
        fz[i] = dz / l;
        const h = Math.hypot(fx[i], fz[i]) || 1;
        // right = forward x up (y), flattened
        rx[i] = -fz[i] / h;
        rz[i] = fx[i] / h;
        heading[i] = Math.atan2(-fx[i], -fz[i]);
    }
    for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - 12),
            b = Math.min(count - 1, i + 12);
        let d = heading[b] - heading[a];
        d = Math.atan2(Math.sin(d), Math.cos(d));
        curve[i] = d / Math.max(1, (b - a) * step);
    }
    // Shape values blended by arc length between control points.
    const shape = {};
    for (const key of KEYS) shape[key] = new Float32Array(count);
    const zone = new Array(count);
    for (let i = 0; i < count; i++) {
        const g = Math.min(seg[i], control.length - 1.0001);
        const i0 = Math.floor(g),
            t = smooth(0, 1, g - i0);
        for (const key of KEYS)
            shape[key][i] = lerp(
                value(control[i0], key),
                value(control[i0 + 1], key),
                t,
            );
        zone[i] = (g - i0 < 0.5 ? control[i0] : control[i0 + 1]).zone;
    }

    const index = (s) => clamp(s / step, 0, count - 1);
    /** Everything at distance `s` along the route, interpolated. */
    function at(s, out = {}) {
        const f = index(s);
        const i = Math.min(count - 2, Math.floor(f)),
            t = f - i;
        const L = (arr) => lerp(arr[i], arr[i + 1], t);
        out.s = clamp(s, 0, length);
        out.x = L(px);
        out.y = L(py);
        out.z = L(pz);
        out.fx = L(fx);
        out.fy = L(fy);
        out.fz = L(fz);
        out.rx = L(rx);
        out.rz = L(rz);
        out.curve = L(curve);
        out.heading = heading[i] + angleDiff(heading[i], heading[i + 1]) * t;
        for (const key of KEYS) out[key] = L(shape[key]);
        out.zone = zone[Math.round(f)];
        return out;
    }
    /** Where along the route a zone starts and ends. */
    function zoneSpan(name) {
        let a = -1,
            b = -1;
        for (let i = 0; i < count; i++)
            if (zone[i] === name) {
                if (a < 0) a = i;
                b = i;
            }
        return a < 0 ? null : [a * step, b * step];
    }
    return {
        length,
        step,
        count,
        px,
        py,
        pz,
        fx,
        fz,
        rx,
        rz,
        curve,
        shape,
        zone,
        at,
        zoneSpan,
    };
}

function angleDiff(a, b) {
    return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * A grid over the world that answers "how far is the route, and where along
 * it is the nearest point" for any x, z, in constant time. Stamped from the
 * route's samples; cells further than `reach` keep the far value.
 */
export function buildRouteField(route, { cell = 10, reach = 900 } = {}) {
    let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
    for (let i = 0; i < route.count; i++) {
        minX = Math.min(minX, route.px[i]);
        maxX = Math.max(maxX, route.px[i]);
        minZ = Math.min(minZ, route.pz[i]);
        maxZ = Math.max(maxZ, route.pz[i]);
    }
    const pad = reach + 500;
    const x0 = Math.floor((minX - pad) / cell) * cell,
        z0 = Math.floor((minZ - pad) / cell) * cell;
    const w = Math.ceil((maxX + pad - x0) / cell) + 1,
        h = Math.ceil((maxZ + pad - z0) / cell) + 1;
    const dist = new Float32Array(w * h).fill(1e6);
    const near = new Float32Array(w * h).fill(-1);
    const stride = Math.max(1, Math.round(4 / route.step));
    const r = Math.ceil(reach / cell);
    for (let i = 0; i < route.count; i += stride) {
        const x = route.px[i],
            z = route.pz[i];
        const cx = Math.round((x - x0) / cell),
            cz = Math.round((z - z0) / cell);
        for (let j = Math.max(0, cz - r); j <= Math.min(h - 1, cz + r); j++) {
            const gz = z0 + j * cell - z;
            for (
                let k = Math.max(0, cx - r);
                k <= Math.min(w - 1, cx + r);
                k++
            ) {
                const gx = x0 + k * cell - x;
                const d = gx * gx + gz * gz;
                const c = j * w + k;
                if (d < dist[c]) {
                    dist[c] = d;
                    near[c] = i * route.step;
                }
            }
        }
    }
    for (let c = 0; c < dist.length; c++)
        dist[c] = dist[c] >= 1e6 ? reach * 1.25 : Math.sqrt(dist[c]);
    // Far cells take the nearest stamped s of their row/col: a rough fill.
    for (let j = 0; j < h; j++) {
        let last = -1;
        for (let k = 0; k < w; k++) {
            const c = j * w + k;
            if (near[c] >= 0) last = near[c];
            else if (last >= 0) near[c] = last;
        }
        last = -1;
        for (let k = w - 1; k >= 0; k--) {
            const c = j * w + k;
            if (near[c] >= 0) last = near[c];
            else if (last >= 0) near[c] = last;
        }
    }
    for (let k = 0; k < w; k++) {
        let last = -1;
        for (let j = 0; j < h; j++) {
            const c = j * w + k;
            if (near[c] >= 0) last = near[c];
            else if (last >= 0) near[c] = last;
        }
        last = -1;
        for (let j = h - 1; j >= 0; j--) {
            const c = j * w + k;
            if (near[c] >= 0) last = near[c];
            else if (last >= 0) near[c] = last;
        }
    }
    function sample(arr, x, z) {
        const fx = clamp((x - x0) / cell, 0, w - 1.001),
            fz = clamp((z - z0) / cell, 0, h - 1.001);
        const i = Math.floor(fx),
            j = Math.floor(fz);
        const tx = fx - i,
            tz = fz - j;
        const c = j * w + i;
        return lerp(
            lerp(arr[c], arr[c + 1], tx),
            lerp(arr[c + w], arr[c + w + 1], tx),
            tz,
        );
    }
    /** Signed side too: + to the route's right. */
    function query(x, z, out = {}) {
        out.d = sample(dist, x, z);
        // The nearest s: not interpolated across a jump.
        const fx = clamp(Math.round((x - x0) / cell), 0, w - 1),
            fz = clamp(Math.round((z - z0) / cell), 0, h - 1);
        out.s = Math.max(0, near[fz * w + fx]);
        return out;
    }
    return {
        query,
        bounds: { x0, z0, x1: x0 + (w - 1) * cell, z1: z0 + (h - 1) * cell },
    };
}
