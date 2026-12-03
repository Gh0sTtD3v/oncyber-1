// Windward's toy harbour is built in metres. The three emblems face the spawn
// across the promenade so visitors can recognise a game before reaching it.
export function createPlaza(T, stage) {
    const tau = Math.PI * 2;
    const p = {
        ink: "#244556",
        navy: "#285470",
        blue: "#498cc0",
        aqua: "#24aeaf",
        sea: "#63cdd0",
        lake: "#93e1d5",
        mint: "#b9d991",
        green: "#79ba82",
        hedge: "#458d70",
        cream: "#ffebba",
        white: "#fff5d7",
        sand: "#f0ca94",
        amber: "#ffbf50",
        ochre: "#cb8b44",
        coral: "#f46c58",
        red: "#ce5249",
        pink: "#f7a69b",
        violet: "#8175ba",
        lavender: "#b3a0d5",
        wood: "#b9815e",
        biscuit: "#e7ba86",
    };
    const geo = new Map();
    const groups = new Map();
    const transform = new T.Object3D();
    const up = new T.Vector3(0, 1, 0);
    const start = new T.Vector3(),
        end = new T.Vector3(),
        rotation = new T.Quaternion();
    const materials = new Set();
    const batches = [];
    const hull = new T.Group();
    hull.name = "Windward Fair · harbour";
    stage.add(hull);

    function geometry(key, make) {
        if (!geo.has(key)) geo.set(key, make());
        return geo.get(key);
    }

    const cube = geometry("cube", () => new T.BoxGeometry(1, 1, 1));
    const orb = geometry("orb", () => new T.SphereGeometry(1, 12, 9));
    const gem = geometry("gem", () => new T.IcosahedronGeometry(1, 0));
    function cyl(top = 1, bottom = 1, n = 16) {
        return geometry(
            "c" + [top, bottom, n].join("/"),
            () => new T.CylinderGeometry(top, bottom, 1, n)
        );
    }
    function hoop(tube = 0.06) {
        return geometry("t" + tube, () => new T.TorusGeometry(1, tube, 6, 48));
    }

    // Geometry and transforms are batched below per primitive and parent. Every
    // painted piece shares one material; neither geometry nor textures are streamed.
    function put(
        g,
        color,
        x,
        y,
        z,
        w = 1,
        h = 1,
        d = 1,
        rx = 0,
        ry = 0,
        rz = 0,
        parent = hull,
        quat
    ) {
        let byGeometry = groups.get(parent);
        if (!byGeometry) groups.set(parent, (byGeometry = new Map()));
        let list = byGeometry.get(g);
        if (!list) byGeometry.set(g, (list = []));
        transform.position.set(x, y, z);
        if (quat) transform.quaternion.copy(quat);
        else transform.rotation.set(rx, ry, rz);
        transform.scale.set(w, h, d);
        transform.updateMatrix();
        list.push({ matrix: transform.matrix.clone(), color });
    }
    const ball = (color, x, y, z, w, h = w, d = w, parent = hull) =>
        put(orb, color, x, y, z, w, h, d, 0, 0, 0, parent);
    const box = (color, x, y, z, w, h, d, rz = 0, parent = hull, ry = 0) =>
        put(cube, color, x, y, z, w, h, d, 0, ry, rz, parent);
    const disk = (color, x, y, z, r, h, rz = r, n = 48, parent = hull) =>
        put(cyl(1, 1, n), color, x, y, z, r, h, rz, 0, 0, 0, parent);
    function rod(color, a, b, radius, parent = hull) {
        start.fromArray(a);
        end.fromArray(b);
        const length = end.sub(start).length();
        rotation.setFromUnitVectors(up, end.normalize());
        put(
            cyl(1, 1, 8),
            color,
            (a[0] + b[0]) / 2,
            (a[1] + b[1]) / 2,
            (a[2] + b[2]) / 2,
            radius,
            length,
            radius,
            0,
            0,
            0,
            parent,
            rotation
        );
    }
    function custom(key, positions, indices) {
        return geometry(key, () => {
            const g = new T.BufferGeometry();
            g.setAttribute(
                "position",
                new T.Float32BufferAttribute(positions, 3)
            );
            g.setIndex(indices);
            if (key.startsWith("gore") || key === "flag" || key === "sail") {
                const fabric = g.toNonIndexed();
                g.dispose();
                fabric.computeVertexNormals();
                return fabric;
            }
            g.computeVertexNormals();
            return g;
        });
    }
    function tile(x, z, r, color) {
        disk(p.hedge, x, 0.018, z, r + 0.17, 0.02);
        disk(p.cream, x, 0.032, z, r + 0.09, 0.021);
        disk(color, x, 0.045, z, r, 0.022);
    }
    function star(x, y, z, r, col, parent = hull) {
        const pts = [0, 0, 0],
            idx = [];
        for (let i = 0; i < 10; i++) {
            const a = Math.PI / 2 + (i * tau) / 10,
                k = i % 2 ? 0.47 : 1;
            pts.push(Math.cos(a) * k, Math.sin(a) * k, 0);
            idx.push(0, i + 1, ((i + 1) % 10) + 1);
        }
        put(custom("star", pts, idx), col, x, y, z, r, r, r, 0, 0, 0, parent);
    }

    // An irregular superellipse keeps the entire walkable rectangle on grass.
    // Side strata follow the same coastline, including the little tide shelves.
    function shore(key, rx, rz) {
        const pts = [0, 0.5, 0],
            idx = [];
        for (let ring = 0; ring < 2; ring++) {
            for (let i = 0; i < 96; i++) {
                const a = (i * tau) / 96,
                    c = Math.cos(a),
                    s = Math.sin(a);
                const ripple =
                    1 +
                    0.018 * Math.sin(5 * a + 0.4) +
                    0.014 * Math.sin(9 * a - 1);
                pts.push(
                    rx * Math.sign(c) * Math.pow(Math.abs(c), 0.67) * ripple,
                    ring ? -0.5 : 0.5,
                    rz * Math.sign(s) * Math.pow(Math.abs(s), 0.67) * ripple
                );
                const next = (i + 1) % 96;
                if (!ring)
                    idx.push(
                        0,
                        1 + next,
                        1 + i,
                        1 + i,
                        1 + next,
                        97 + i,
                        1 + next,
                        97 + next,
                        97 + i
                    );
            }
        }
        return custom(key, pts, idx);
    }
    const levels = [
        [15.9, 14.4, -1.67, 0.34, p.cream],
        [15.25, 13.9, -1.37, 0.5, p.biscuit],
        [14.95, 13.6, -0.93, 0.48, p.ochre],
        [14.8, 13.45, -0.57, 0.27, p.sand],
        [14.88, 13.52, -0.32, 0.28, p.hedge],
        [14.75, 13.4, -0.12, 0.24, p.mint],
    ];
    for (const [rx, rz, y, h, c] of levels)
        put(shore("shore" + rx, rx, rz), c, 0, y, 0, 1, h, 1);
    disk(p.sea, 0, -1.98, 0, 185, 0.25, 185, 80);
    let seed = 0x764bc124;
    const rand = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    // Sea glints are small irregular dashes parallel to the wind.
    for (let i = 0; i < 420; i++) {
        const x = (rand() - 0.5) * 139,
            z = (rand() - 0.6) * 106;
        if ((x / 16.5) ** 2 + (z / 15.2) ** 2 < 1.04) continue;
        put(
            gem,
            i % 4 === 0 ? p.white : p.lake,
            x,
            -1.836,
            z,
            0.15 + rand() * 0.87,
            0.013,
            0.035 + rand() * 0.065
        );
    }

    const pathGeometry = (x1, z1, x2, z2, w) => {
        const dx = x2 - x1,
            dz = z2 - z1,
            len = Math.hypot(dx, dz),
            nx = ((-dz / len) * w) / 2,
            nz = ((dx / len) * w) / 2;
        return custom(
            "path" + [x1, z1, x2, z2, w],
            [
                x1 + nx,
                0,
                z1 + nz,
                x2 + nx,
                0,
                z2 + nz,
                x2 - nx,
                0,
                z2 - nz,
                x1 - nx,
                0,
                z1 - nz,
            ],
            [0, 1, 2, 0, 2, 3]
        );
    };
    function path(x1, z1, x2, z2, w, col, y) {
        put(pathGeometry(x1, z1, x2, z2, w), col, 0, y, 0);
    }
    for (const [x, z] of [
        [-7, -5],
        [0, -8],
        [7, -5],
        [0, 12.7],
    ]) {
        path(0, 1.35, x, z, 2.08, p.green, 0.004);
        path(0, 1.35, x, z, 1.92, p.sand, 0.008);
        path(0, 1.35, x, z, 1.56, p.cream, 0.012);
    }
    disk(p.green, 0, 0.009, 1.35, 3.7, 0.012);
    disk(p.sand, 0, 0.017, 1.35, 3.52, 0.012);
    disk(p.cream, 0, 0.025, 1.35, 3.34, 0.012);
    disk(p.biscuit, 0, 0.033, 1.35, 2.68, 0.012);
    disk(p.white, 0, 0.041, 1.35, 2.58, 0.012);
    // Inlaid mariner's rose. Long coral and teal points show the way to each game.
    const point = custom(
        "compass point",
        [0, 0, -1, -0.32, 0, 0, 0, 0, 0.05, 0.32, 0, 0],
        [0, 1, 2, 0, 2, 3]
    );
    for (let i = 0; i < 8; i++)
        put(
            point,
            i % 2 ? p.sand : i % 4 ? p.aqua : p.coral,
            0,
            0.052,
            1.35,
            i % 2 ? 0.7 : 1,
            1,
            i % 2 ? 1.4 : 2.1,
            0,
            (i * Math.PI) / 4,
            0
        );
    disk(p.ochre, 0, 0.049, 1.35, 0.26, 0.02);
    disk(p.amber, 0, 0.064, 1.35, 0.19, 0.014);

    // Soft toy trees and tiny flower islands leave the core camera cone unobstructed.
    function tree(x, z, s = 1, shade = p.green) {
        ball(p.green, x, 0.017, z, 0.98 * s, 0.028, 0.83 * s);
        rod(p.wood, [x, 0.05, z], [x + 0.04 * s, 1.5 * s, z], 0.16 * s);
        rod(
            p.wood,
            [x, 1.06 * s, z],
            [x - 0.38 * s, 1.54 * s, z + 0.1 * s],
            0.1 * s
        );
        ball(shade, x, 2.03 * s, z, 0.88 * s, 1.06 * s, 0.81 * s);
        ball(
            shade,
            x - 0.49 * s,
            1.76 * s,
            z + 0.09 * s,
            0.56 * s,
            0.66 * s,
            0.58 * s
        );
        ball(
            p.mint,
            x + 0.24 * s,
            2.48 * s,
            z + 0.56 * s,
            0.24 * s,
            0.16 * s,
            0.19 * s
        );
    }
    for (const spec of [
        [-12.9, -7, 1.02],
        [-12.4, -10.3, 1.26],
        [12.5, -8.7, 1.2],
        [13, -4.5, 0.82],
        [-10, -11.6, 0.95],
        [10.9, -11.4, 1.12],
        [-12.8, 2.8, 0.86],
        [13, 3.4, 0.8],
    ])
        tree(...spec);
    // Mown clover, inset paving joints and occasional buttercups give a walking
    // avatar a readable speed reference without cluttering the playable routes.
    for (let i = 0; i < 114; i++) {
        const x = (rand() - 0.5) * 25.7,
            z = rand() * 20.5 - 10.5;
        if (
            Math.hypot(x, z - 1.35) < 4 ||
            Math.abs(x) < 1.13 ||
            Math.abs(Math.abs(x) + (z - 1.35) * 1.1) < 1.45
        )
            continue;
        const w = 0.12 + rand() * 0.23;
        put(
            gem,
            i % 4 === 0 ? p.cream : "#9aca91",
            x,
            0.018,
            z,
            w,
            0.018,
            w * 0.4
        );
        put(
            gem,
            "#a5d099",
            x + w * 0.89,
            0.015,
            z - 0.13,
            w * 0.48,
            0.014,
            w * 0.26
        );
    }
    for (let i = 1; i < 11; i++) {
        const z = 4.8 + i * 0.72;
        path(-0.78, z, 0.79, z, 0.019, p.sand, 0.018);
    }
    function flowers(cx, cz, s = 1) {
        for (let i = 0; i < 7; i++) {
            const a = rand() * tau,
                r = 0.23 + rand() * 0.78,
                x = cx + Math.cos(a) * r * s,
                z = cz + Math.sin(a) * r * s;
            const h = 0.19 + rand() * 0.22;
            put(
                gem,
                p.hedge,
                x,
                0.13,
                z,
                0.12,
                h,
                0.1,
                0,
                0,
                (rand() - 0.5) * 1.3
            );
            ball(
                i % 3 === 0 ? p.white : i % 3 === 1 ? p.amber : p.pink,
                x + 0.03,
                h + 0.02,
                z,
                0.09,
                0.09,
                0.09
            );
        }
    }
    for (const [x, z] of [
        [-4.7, -6.3],
        [5.1, -7.1],
        [-9.5, -3.3],
        [9.6, -3.5],
        [-5, 4],
        [5, 3.5],
        [-11, 1.7],
        [11, 1.5],
        [-5, -9.3],
        [3, -10.1],
    ])
        flowers(x, z);

    function paintedPost(x, z, h, c, parent = hull, r = 0.16) {
        put(cyl(1, 1.12, 12), p.cream, x, h / 2, z, r, h, r, 0, 0, 0, parent);
        for (let i = 0; i < 4; i++)
            disk(
                c,
                x,
                (h * (i + 0.48)) / 4,
                z,
                r * 1.055,
                h * 0.115,
                r * 1.055,
                12,
                parent
            );
        ball(p.amber, x, h + 0.035, z, r * 1.24, r * 1.32, r * 1.24, parent);
    }
    // Curved polylines and triangular fabric are modeled in 3D, so the
    // silhouettes and pennant shadows still read when seen from another angle.
    const flag = custom(
        "flag",
        [-0.5, 0, 0, 0.5, 0, 0, 0, -1, 0.045],
        [0, 2, 1, 1, 2, 0]
    );
    function pennants(a, b, colors, count = 9, sag = 0.54) {
        const at = (t) => [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t - sag * Math.sin(t * Math.PI),
            a[2] + (b[2] - a[2]) * t,
        ];
        const angle = -Math.atan2(b[2] - a[2], b[0] - a[0]);
        for (let i = 0; i < count; i++) {
            rod(p.ink, at(i / count), at((i + 1) / count), 0.025);
            const q = at((i + 0.5) / count);
            put(
                flag,
                colors[i % colors.length],
                q[0],
                q[1] - 0.012,
                q[2],
                0.37,
                0.47,
                0.27,
                0,
                angle,
                0.05 * Math.sin(i)
            );
        }
    }
    // A scalloped fabric roof from alternating sewn gores.
    function canopy(x, y, z, r, h, colors, n = 12) {
        for (let i = 0; i < n; i++) {
            const a = (tau * i) / n,
                b = (tau * (i + 1)) / n,
                m = (a + b) / 2;
            const pts = [
                0,
                h,
                0,
                Math.cos(a) * r,
                0,
                Math.sin(a) * r,
                Math.cos(m) * r * 1.035,
                -0.09 * r,
                Math.sin(m) * r * 1.035,
                Math.cos(b) * r,
                0,
                Math.sin(b) * r,
            ];
            const g = custom(
                "gore" + [i, n, r, h],
                pts,
                [0, 2, 1, 0, 3, 2, 1, 2, 0, 2, 3, 0]
            );
            put(g, colors[i % colors.length], x, y, z);
            ball(
                colors[i % colors.length],
                x + Math.cos(m) * r * 0.96,
                y - 0.11 * r,
                z + Math.sin(m) * r * 0.96,
                r * 0.265,
                0.18 * r,
                r * 0.265
            );
        }
        disk(p.cream, x, y - 0.1 * r, z, r * 0.89, r * 0.1, r * 0.89, 24);
        ball(p.amber, x, y + h + 0.04, z, 0.16, 0.21, 0.16);
    }
    function stationPad(x, z, tone) {
        tile(x, z, 1.46, tone);
        disk(p.cream, x, 0.058, z, 1.13, 0.012);
        disk(tone, x, 0.069, z, 1.02, 0.012);
        for (let i = 0; i < 12; i++) {
            const a = (i * tau) / 12;
            disk(
                p.white,
                x + 1.31 * Math.cos(a),
                0.059,
                z + 1.31 * Math.sin(a),
                0.044,
                0.014,
                0.044,
                8
            );
        }
    }
    function pavilionShadow(x, z, w, d) {
        disk("#a1cb8b", x + 0.22, 0.012, z - 0.1, w + 0.2, 0.015, d + 0.2);
        disk("#90be87", x + 0.1, 0.024, z - 0.08, w, 0.016, d);
    }
    pavilionShadow(-7, -6.99, 2.5, 0.72);
    pavilionShadow(0, -10.45, 2.22, 1.03);
    pavilionShadow(7, -7.44, 2.16, 1.08);
    // Ribbon Run's winged starting gate, checkered lintel and cloth banners.
    stationPad(-7, -5, p.coral);
    const gateZ = -6.95;
    for (const x of [-9.05, -4.95]) {
        disk(p.wood, x, 0.16, gateZ, 0.44, 0.32);
        disk(p.red, x, 0.37, gateZ, 0.32, 0.15);
        paintedPost(x, gateZ, 3.42, p.coral, hull, 0.22);
        put(flag, p.coral, x + 0.38, 3.42, gateZ, 0.7, 0.84, 0.6, 0, 0, 0.03);
    }
    box(p.red, -7, 2.9, gateZ, 4.11, 0.32, 0.36);
    for (let i = 0; i < 12; i++)
        for (let j = 0; j < 2; j++)
            box(
                (i + j) % 2 ? p.cream : p.navy,
                -8.83 + i / 3,
                2.81 + j * 0.154,
                gateZ + 0.202,
                0.335,
                0.158,
                0.065
            );
    ball(p.red, -7, 3.43, gateZ, 1.13, 0.85, 0.29);
    ball(p.cream, -7, 3.45, gateZ + 0.16, 0.91, 0.68, 0.23);
    const bolt = custom(
        "bolt",
        [
            -0.15, 0.8, 0, -0.64, -0.08, 0, -0.11, -0.08, 0, -0.29, -0.8, 0,
            0.64, 0.14, 0, 0.12, 0.14, 0,
        ],
        [0, 1, 2, 0, 2, 5, 2, 3, 4, 2, 4, 5]
    );
    put(bolt, p.coral, -7, 3.43, gateZ + 0.42, 0.7, 0.68, 0.7);
    for (const side of [-1, 1]) {
        box(
            p.cream,
            -7 + side * 1.25,
            3.44,
            gateZ,
            1.06,
            0.22,
            0.25,
            side * 0.24
        );
        box(
            p.amber,
            -7 + side * 1.17,
            3.21,
            gateZ,
            0.78,
            0.13,
            0.24,
            side * 0.25
        );
    }
    put(bolt, p.cream, -7, 0.078, -5, 0.65, 0.64, 0.018, -Math.PI / 2);
    // A pair of windsocks and banks of white sponsor-free race bunting.
    for (const side of [-1, 1]) {
        const x = -7 + side * 2.48,
            z = gateZ + 0.12;
        rod(p.wood, [x, 0.03, z], [x, 2.36, z], 0.046);
        for (let j = 0; j < 4; j++) {
            put(
                cyl(1, 1, 12),
                j % 2 ? p.white : p.coral,
                x + side * (0.12 + j * 0.2),
                2.27 + j * 0.041,
                z,
                0.159 - j * 0.022,
                0.22,
                0.159 - j * 0.022,
                0,
                0,
                side * (-Math.PI / 2 + 0.18)
            );
        }
        box(p.red, x, 0.49, z, 0.43, 0.72, 0.37);
        box(p.cream, x, 0.7, z + 0.19, 0.35, 0.09, 0.03);
    }
    // The big suspended bell has a visible rolled lip, flared casting and clapper.
    stationPad(0, -8, p.aqua);
    const cz = -10.47;
    for (const x of [-1.55, 1.55]) {
        paintedPost(x, cz, 3.23, p.aqua, hull, 0.18);
        disk(p.ochre, x, 0.12, cz, 0.36, 0.23);
    }
    disk(p.ochre, 0, 3.35, cz, 2.15, 0.18, 1.52, 16);
    canopy(0, 3.6, cz, 2.26, 1.3, [p.aqua, p.white]);
    const bellSwing = new T.Group();
    bellSwing.position.set(0, 3.06, cz + 0.59);
    hull.add(bellSwing);
    rod(p.ink, [0, 0.12, 0], [0, -0.2, 0], 0.09, bellSwing);
    ball(p.ochre, 0, -0.31, 0, 0.24, 0.23, 0.24, bellSwing);
    put(
        cyl(0.49, 0.77, 24),
        p.amber,
        0,
        -0.79,
        0,
        1,
        0.84,
        1,
        0,
        0,
        0,
        bellSwing
    );
    put(
        cyl(0.77, 1.01, 24),
        p.amber,
        0,
        -1.29,
        0,
        1,
        0.22,
        1,
        0,
        0,
        0,
        bellSwing
    );
    disk(p.ochre, 0, -1.43, 0, 1.02, 0.11, 1.02, 24, bellSwing);
    disk(p.amber, 0, -1.46, 0, 1.055, 0.08, 1.055, 24, bellSwing);
    ball(p.wood, 0, -1.58, 0, 0.22, 0.24, 0.22, bellSwing);
    star(0, -0.91, 0.72, 0.2, p.white, bellSwing);
    // A small white music note is inlaid in the turquoise activation mat.
    disk(p.white, -0.16, 0.08, -7.78, 0.27, 0.01, 0.17);
    box(p.white, 0.04, 0.081, -8.06, 0.09, 0.012, 0.64);
    box(p.white, 0.19, 0.081, -8.32, 0.38, 0.012, 0.11);
    // Kite Catch's rigging mast, billowing awning, and three hand-sewn kites.
    stationPad(7, -5, p.violet);
    const kiteZ = -7.45;
    disk(p.wood, 7, 0.16, kiteZ + 0.1, 1.83, 0.25, 1.12, 24);
    for (const x of [5.66, 8.34])
        paintedPost(x, kiteZ, 2.38, p.violet, hull, 0.13);
    canopy(7, 2.34, kiteZ, 1.75, 0.95, [
        p.violet,
        p.cream,
        p.lavender,
        p.cream,
    ]);
    const kiteA = custom(
        "kiteA",
        [0, 1, 0, -0.79, 0, 0, 0, -1.16, 0, 0, 0, 0.17],
        [0, 1, 3, 1, 2, 3]
    );
    const kiteB = custom(
        "kiteB",
        [0, 1, 0, 0.79, 0, 0, 0, -1.16, 0, 0, 0, 0.17],
        [0, 3, 1, 1, 3, 2]
    );
    // The kite-maker's stand has a painted counter, pinstriped front and reels.
    box(p.wood, 7, 0.54, kiteZ - 0.07, 2.22, 0.73, 0.77);
    for (let i = 0; i < 9; i++)
        box(
            i % 2 ? p.lavender : p.cream,
            6.04 + i * 0.24,
            0.52,
            kiteZ + 0.326,
            0.24,
            0.62,
            0.035
        );
    box(p.ochre, 7, 0.91, kiteZ - 0.035, 2.41, 0.16, 0.94);
    for (let i = 0; i < 3; i++) {
        const x = 6.3 + i * 0.51;
        disk(p.ochre, x, 1.02, kiteZ, 0.21, 0.08, 0.21, 14);
        disk(
            [p.coral, p.aqua, p.violet][i],
            x,
            1.18,
            kiteZ,
            0.152,
            0.26,
            0.152,
            14
        );
        disk(p.sand, x, 1.34, kiteZ, 0.2, 0.055, 0.2, 14);
    }
    const kiteGroups = [];
    function kite(x, y, z, s, tilt, c1, c2) {
        const group = new T.Group();
        group.position.set(x, y, z);
        group.rotation.z = tilt;
        kiteGroups.push([group, tilt, x]);
        hull.add(group);
        put(kiteA, c1, 0, 0, 0, s, s, s, 0, 0, 0, group);
        put(kiteB, c2, 0, 0, 0, s, s, s, 0, 0, 0, group);
        rod(p.cream, [0, s, 0.015], [0, -1.16 * s, 0.015], 0.022 * s, group);
        for (let i = 0; i < 3; i++) {
            const a = [0.12 * Math.sin(i), (-1.15 - i * 0.31) * s, 0],
                b = [0.12 * Math.sin(i + 1), (-1.46 - i * 0.31) * s, 0.04];
            rod(p.wood, a, b, 0.021, group);
            put(
                flag,
                i % 2 === 0 ? c2 : c1,
                b[0],
                b[1],
                b[2],
                0.34 * s,
                0.19 * s,
                1,
                0,
                0,
                i * 0.4,
                group
            );
        }
    }
    rod(p.wood, [7, 0.2, kiteZ], [7.13, 3.95, kiteZ], 0.06);
    rod(p.cream, [7.11, 3.38, kiteZ], [8.34, 4.74, kiteZ + 0.04], 0.02);
    rod(p.cream, [7.11, 3.38, kiteZ], [5.73, 3.97, kiteZ + 0.12], 0.018);
    kite(7.11, 4.43, kiteZ, 0.67, 0.12, p.violet, p.amber);
    kite(8.36, 4.73, kiteZ + 0.05, 0.49, -0.28, p.coral, p.white);
    kite(5.72, 3.98, kiteZ + 0.13, 0.38, 0.34, p.aqua, p.cream);
    put(kiteA, p.cream, 7, 0.079, -5, 0.53, 0.68, 0.01, -Math.PI / 2);
    put(kiteB, p.white, 7, 0.079, -5, 0.53, 0.68, 0.01, -Math.PI / 2);

    // Break up the skyline while preserving breathing room above the booths.
    function farIsle(x, z, s) {
        put(cyl(0.85, 1.02, 18), p.biscuit, x, -1.26, z, 3.5 * s, 1.2, 2.5 * s);
        ball(p.green, x, -0.65, z, 3.15 * s, 0.78, 2.27 * s);
        ball(p.mint, x, -0.48, z, 2.65 * s, 0.62, 2.05 * s);
    }
    farIsle(-12.7, -20.9, 1.73);
    farIsle(18.5, -24, 1.64);
    farIsle(-30, -37, 1.83);
    farIsle(35.6, -37, 2.49);
    const millX = -12.8,
        millZ = -21.2;
    const towerColors = [p.cream, p.coral, p.cream, p.coral, p.white];
    for (let i = 0; i < 5; i++) {
        const b = 1.49 - i * 0.115,
            t = b - 0.115;
        put(
            cyl(t, b, 24),
            towerColors[i],
            millX,
            0.72 + i * 1.22,
            millZ,
            1,
            1.23,
            1
        );
    }
    disk(p.navy, millX, 6.35, millZ, 1.27, 0.23, 1.27);
    put(cyl(0.7, 1.34, 24), p.amber, millX, 6.73, millZ, 1, 0.66, 1);
    put(cyl(0, 1.31, 24), p.navy, millX, 7.63, millZ, 1, 1.17, 1);
    ball(p.amber, millX, 8.27, millZ, 0.17, 0.24, 0.17);
    for (let i = 0; i < 7; i++) {
        const a = (i * tau) / 7;
        box(
            p.navy,
            millX + Math.cos(a) * 0.99,
            6.74,
            millZ + Math.sin(a) * 0.99,
            0.09,
            0.67,
            0.09
        );
    }
    for (const [a, y] of [
        [0, 2.8],
        [0.54, 4.6],
        [-0.55, 1.03],
    ]) {
        const x = millX + Math.sin(a) * 1.19,
            z = millZ + Math.cos(a) * 1.19;
        ball(p.navy, x, y, z, 0.25, 0.36, 0.1);
        ball(p.lake, x, y + 0.035, z + 0.04, 0.14, 0.23, 0.105);
    }
    const rotor = new T.Group();
    rotor.position.set(millX, 5.38, millZ + 1.26);
    hull.add(rotor);
    for (let i = 0; i < 4; i++) {
        const axis = new T.Group();
        axis.rotation.z = (i * tau) / 4;
        rotor.add(axis);
        box(p.wood, 0, 1.69, 0, 0.115, 3.6, 0.095, 0, axis);
        box(p.ochre, 0.3, 2.53, 0, 0.63, 1.93, 0.07, 0, axis);
        for (let j = 0; j < 5; j++)
            box(
                j % 2 ? p.sand : p.white,
                0.3,
                1.77 + j * 0.378,
                0.045,
                0.59,
                0.337,
                0.052,
                0,
                axis
            );
    }
    ball(p.amber, 0, 0, 0.1, 0.38, 0.38, 0.19, rotor);
    // Two modest garden benches and turned lanterns frame the promenade. Both
    // sit outside station approaches and keep the middle clear for a full party.
    function gardenBench(x, z, angle) {
        const bench = new T.Group();
        bench.position.set(x, 0, z);
        bench.rotation.y = angle;
        hull.add(bench);
        for (const sx of [-0.67, 0.67]) {
            box(p.hedge, sx, 0.22, 0, 0.12, 0.43, 0.51, 0, bench);
            box(p.hedge, sx, 0.58, -0.2, 0.08, 0.82, 0.095, 0, bench);
        }
        for (let i = 0; i < 3; i++)
            box(
                p.biscuit,
                0,
                0.44,
                -0.16 + i * 0.163,
                1.72,
                0.12,
                0.126,
                0,
                bench
            );
        box(p.cream, 0, 0.84, -0.22, 1.75, 0.17, 0.075, 0, bench);
    }
    gardenBench(-10.5, -1.8, 0.65);
    gardenBench(10.5, -1.8, -0.65);
    for (const [x, z] of [
        [-11.5, -2.6],
        [11.5, -2.6],
    ]) {
        disk(p.wood, x, 0.1, z, 0.29, 0.2, 0.29, 12);
        rod(p.navy, [x, 0.13, z], [x, 2.2, z], 0.088);
        disk(p.ochre, x, 1.88, z, 0.23, 0.08, 0.23, 12);
        put(cyl(1, 0.78, 6), p.cream, x, 2.13, z, 0.24, 0.45, 0.24);
        put(cyl(0.2, 1, 6), p.navy, x, 2.43, z, 0.31, 0.2, 0.31);
        ball(p.amber, x, 2.59, z, 0.075);
    }
    // Harbour string lights occupy the gaps between booths, above the player.
    pennants(
        [-4.95, 3.39, gateZ],
        [-1.56, 3.2, cz],
        [p.amber, p.aqua, p.coral, p.white],
        6,
        0.45
    );
    pennants(
        [1.56, 3.21, cz],
        [5.66, 2.79, kiteZ],
        [p.coral, p.amber, p.violet, p.white],
        7,
        0.53
    );
    function fence(x, z, x2, z2, n) {
        let prev;
        for (let i = 0; i <= n; i++) {
            const t = i / n,
                px = x + (x2 - x) * t,
                pz = z + (z2 - z) * t;
            put(cyl(0.15, 0.18, 10), p.cream, px, 0.46, pz, 1, 0.92, 1);
            ball(p.amber, px, 0.965, pz, 0.19, 0.17, 0.19);
            if (prev) {
                rod(p.biscuit, [prev[0], 0.68, prev[1]], [px, 0.68, pz], 0.079);
                rod(p.wood, [prev[0], 0.35, prev[1]], [px, 0.35, pz], 0.064);
            }
            prev = [px, pz];
        }
    }
    fence(-13, 1, -13, -4.8, 3);
    fence(13, 1, 13, -4.8, 3);
    fence(-10.8, -11.2, -4.5, -12, 3);
    fence(4.2, -12, 10.7, -11.4, 3);

    function sailboat(x, z, s, c) {
        const g = new T.Group();
        g.position.set(x, -1.75, z);
        g.rotation.y = -0.24;
        hull.add(g);
        ball(p.navy, 0, 0.09, 0, 1.28 * s, 0.26 * s, 0.46 * s, g);
        ball(p.cream, 0, 0.19, 0, 1.17 * s, 0.16 * s, 0.42 * s, g);
        rod(p.wood, [0, 0.17 * s, 0], [0, 2.7 * s, 0], 0.039 * s, g);
        const sail = custom(
            "sail",
            [-0.05, 0.14, 0, -0.05, 1.0, 0, -0.79, 0.19, 0.06],
            [0, 1, 2, 2, 1, 0]
        );
        put(sail, c, -0.02, 0.2 * s, 0, 1.27 * s, 2.23 * s, s, 0, 0, 0, g);
        put(
            sail,
            p.white,
            0.03,
            0.23 * s,
            0.025,
            -1.19 * s,
            1.66 * s,
            s,
            0,
            0,
            0,
            g
        );
        return g;
    }
    const boatA = sailboat(17, -12, 1.18, p.coral),
        boatB = sailboat(-20.5, -6.2, 0.9, p.aqua);
    function cloud(x, y, z, s) {
        ball(p.white, x, y, z, 2.7 * s, 0.66 * s, 0.87 * s);
        ball(
            p.white,
            x - 0.69 * s,
            y + 0.53 * s,
            z,
            1.17 * s,
            0.97 * s,
            0.85 * s
        );
        ball(
            p.white,
            x + 0.64 * s,
            y + 0.33 * s,
            z,
            1.09 * s,
            0.82 * s,
            0.82 * s
        );
    }
    cloud(-25, 9, -45, 1.62);
    cloud(6.6, 9.4, -47, 1.45);
    cloud(29, 7, -34, 1.26);
    // Tall folding-paper trees on the far isles.
    for (const [x, z, s] of [
        [16.5, -25, 1.4],
        [19.3, -24.3, 1.8],
        [21, -24.8, 1.22],
        [-30, -37, 1.65],
        [36, -37, 2.05],
    ]) {
        rod(p.wood, [x, -0.1, z], [x, 1.5 * s, z], 0.14 * s);
        for (let i = 0; i < 3; i++)
            put(
                cyl(0, 1, 7),
                i % 2 ? p.hedge : p.green,
                x,
                (1.42 + i * 0.56) * s,
                z,
                (1.05 - 0.2 * i) * s,
                1.4 * s,
                (1.05 - 0.2 * i) * s
            );
    }
    // Assemble each group into one coloured static mesh. Baking the small
    // carnival shapes cuts submission overhead on mobiles and retains per-part normals.
    const paint = new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0,
    });
    materials.add(paint);
    const shade = new T.Color();
    const normalMatrix = new T.Matrix3(),
        pt = new T.Vector3(),
        normal = new T.Vector3();
    for (const [parent, byGeometry] of groups) {
        const pos = [],
            norm = [],
            col = [],
            indices = [];
        for (const [shape, instances] of byGeometry) {
            const attr = shape.attributes.position,
                nrm = shape.attributes.normal,
                idx = shape.index;
            for (const item of instances) {
                const base = pos.length / 3;
                normalMatrix.getNormalMatrix(item.matrix);
                shade.set(item.color);
                for (let i = 0; i < attr.count; i++) {
                    pt.fromBufferAttribute(attr, i).applyMatrix4(item.matrix);
                    normal
                        .fromBufferAttribute(nrm, i)
                        .applyNormalMatrix(normalMatrix);
                    pos.push(pt.x, pt.y, pt.z);
                    norm.push(normal.x, normal.y, normal.z);
                    col.push(shade.r, shade.g, shade.b);
                }
                const flip = item.matrix.determinant() < 0;
                const count = idx ? idx.count : attr.count;
                for (let i = 0; i < count; i += 3) {
                    const a = idx ? idx.getX(i) : i,
                        b = idx ? idx.getX(i + 1) : i + 1,
                        c = idx ? idx.getX(i + 2) : i + 2;
                    indices.push(
                        base + a,
                        base + (flip ? c : b),
                        base + (flip ? b : c)
                    );
                }
            }
        }
        const combined = new T.BufferGeometry();
        combined.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
        combined.setAttribute("normal", new T.Float32BufferAttribute(norm, 3));
        combined.setAttribute("color", new T.Float32BufferAttribute(col, 3));
        combined.setIndex(indices);
        combined.computeBoundingSphere();
        const mesh = new T.Mesh(combined, paint);
        mesh.name = "Harbour enamel";
        mesh.receiveShadow = true;
        parent.add(mesh);
        batches.push(combined);
    }
    for (const shape of geo.values()) shape.dispose();
    return {
        update(time) {
            rotor.rotation.z = time * 0.31 + 0.24;
            bellSwing.rotation.z = 0.095 * Math.sin(time * 1.74);
            for (const [group, tilt, x] of kiteGroups) {
                group.rotation.z = tilt + 0.065 * Math.sin(time * 1.64 + x);
                group.rotation.y = 0.12 * Math.sin(time * 1.3 + x);
            }
            boatA.rotation.z = 0.037 * Math.sin(time * 1.43);
            boatA.position.y = -1.75 + 0.071 * Math.sin(time * 1.15);
            boatB.rotation.z = 0.034 * Math.sin(time * 1.36 + 0.7);
            boatB.position.y = -1.75 + 0.052 * Math.sin(time * 1.22 + 0.7);
        },
        dispose() {
            hull.removeFromParent();
            for (const g of batches) g.dispose();
            for (const mat of materials) mat.dispose();
        },
    };
}
