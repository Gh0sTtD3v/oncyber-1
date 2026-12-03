// The harbour is a painted tin toy. Repeated slats, rivets, ropes and pennants
// share geometry and draw calls. The flying paper and the landing marks use pools.
const TAU = Math.PI * 2;
const paper = ["#ef614b", "#336ec0", "#27a593", "#ffbd35"];
const backs = ["#ffce8d", "#bde6df", "#d6edab", "#fff0ac"];
const trim = "#194d58";
const cream = "#fff0c7";

export function createKiteHarbour(T, stage) {
    const stageRoot = new T.Group();
    stageRoot.name = "Kite Catch · Lantern Quay";
    stage.add(stageRoot);
    const box = new T.BoxGeometry();
    const disc = new T.CylinderGeometry(1, 1, 1, 40);
    const post = new T.CylinderGeometry(1, 1, 1, 10);
    const taper = new T.CylinderGeometry(0.75, 1, 1, 16);
    const cone = new T.ConeGeometry(1, 1, 12);
    const orb = new T.IcosahedronGeometry(1, 1);
    const hull = new T.SphereGeometry(
        1,
        10,
        5,
        0,
        TAU,
        Math.PI / 2,
        Math.PI / 2
    );
    const batches = new Map();
    const scratch = new T.Object3D();
    const up = new T.Vector3(0, 1, 0);
    const direction = new T.Vector3();
    const staticMat = new T.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.87,
        flatShading: true,
    });
    function add(geometry, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
        scratch.position.set(x, y, z);
        scratch.rotation.set(rx, ry, rz);
        scratch.scale.set(sx, sy, sz);
        scratch.updateMatrix();
        let data = batches.get(geometry);
        if (!data) {
            data = [];
            batches.set(geometry, data);
        }
        data.push([scratch.matrix.clone(), color]);
    }
    function spar(a, b, radius, color) {
        direction.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const length = direction.length();
        scratch.quaternion.setFromUnitVectors(up, direction.normalize());
        const { x, y, z } = scratch.rotation;
        add(
            post,
            (a[0] + b[0]) / 2,
            (a[1] + b[1]) / 2,
            (a[2] + b[2]) / 2,
            radius,
            length,
            radius,
            color,
            x,
            y,
            z
        );
    }

    // Alternating pale ash boards sit just inside the painted catch-zone inlay.
    add(box, 0, -0.59, 0, 15.14, 0.96, 11.05, trim);
    add(box, 0, -0.24, 0, 15.26, 0.18, 11.18, "#feb25d");
    add(box, 0, -0.09, 0, 15.14, 0.18, 11.05, "#c18b66");
    const boards = ["#ffe6ba", "#ffe2ae", "#f7d4a0", "#ffe9bd", "#fbdba9"];
    for (let i = 0; i < 29; i++) {
        const z = (i - 14) * 0.378;
        add(box, 0, -0.017, z, 15.04, 0.04, 0.367, boards[(i * 7) % 5]);
        // Staggered scarf joints and turquoise steel nail heads.
        const joint = ((i % 3) - 1) * 3.6 + (i % 2) * 0.8;
        add(box, joint, 0.006, z, 0.022, 0.004, 0.36, "#d5ad86");
        for (const x of [-7.23, 7.23])
            add(disc, x, 0.009, z, 0.037, 0.009, 0.037, "#ae957b");
    }
    // Painted field corners leave the middle quiet enough to read a landing ring.
    for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
            add(box, sx * 6.11, 0.015, sz * 4.64, 1.38, 0.01, 0.09, "#6aaea4");
            add(box, sx * 6.75, 0.017, sz * 4.13, 0.1, 0.01, 1.08, "#6aaea4");
            add(
                disc,
                sx * 6.75,
                0.023,
                sz * 4.64,
                0.135,
                0.01,
                0.135,
                "#518c8b"
            );
        }
    // A compass rose, printed directly on the deck rather than on a texture.
    for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        add(
            box,
            Math.sin(a) * 1.48,
            0.012,
            Math.cos(a) * 1.48,
            0.045,
            0.006,
            i % 2 ? 0.2 : 0.53,
            "#cda77a",
            0,
            a,
            0
        );
    }
    for (const x of [-7.35, 7.35]) {
        for (const z of [-5.25, -2.1, 2.1, 5.25]) {
            add(post, x, -0.3, z, 0.17, 1.65, 0.17, trim);
            add(post, x, 0.43, z, 0.192, 0.2, 0.192, "#ee7f60");
            add(orb, x, 0.56, z, 0.195, 0.1, 0.195, cream);
        }
        // Side chains stay below the player's waist, and the front stays open.
        for (const [a, b] of [
            [-5.25, -2.1],
            [-2.1, 2.1],
            [2.1, 5.25],
        ]) {
            for (let j = 0; j < 5; j++) {
                const t = j / 5,
                    u = (j + 1) / 5;
                spar(
                    [x, 0.37 - Math.sin(t * Math.PI) * 0.22, a + (b - a) * t],
                    [x, 0.37 - Math.sin(u * Math.PI) * 0.22, a + (b - a) * u],
                    0.034,
                    "#f6bf74"
                );
            }
        }
    }
    for (let i = 0; i < 13; i++) {
        const x = -6.85 + i * 1.14;
        add(
            box,
            x,
            -0.52,
            5.547,
            0.56,
            0.24,
            0.045,
            i % 2 ? "#95d4be" : cream,
            0,
            0,
            -0.12
        );
        add(
            box,
            x,
            -0.52,
            -5.547,
            0.56,
            0.24,
            0.045,
            i % 2 ? "#95d4be" : cream,
            0,
            0,
            -0.12
        );
    }

    // A harbour lamp and clockwork windmill form the left and right silhouettes.
    function lighthouse(x, z) {
        add(orb, x, -1.33, z, 2.15, 0.92, 1.72, "#76979a");
        add(orb, x + 1.0, -1.42, z + 0.7, 0.93, 0.65, 0.72, "#9faea2");
        add(taper, x, 0.64, z, 0.74, 4.1, 0.74, cream);
        add(taper, x, 0.35, z, 0.735, 0.59, 0.735, "#ea6047");
        add(taper, x, 1.63, z, 0.65, 0.58, 0.65, "#ea6047");
        add(disc, x, 2.66, z, 0.84, 0.15, 0.84, trim);
        add(post, x, 3.04, z, 0.47, 0.72, 0.47, "#ffe595");
        for (let i = 0; i < 6; i++) {
            const a = (i * Math.PI) / 3;
            add(
                post,
                x + Math.cos(a) * 0.47,
                3.05,
                z + Math.sin(a) * 0.47,
                0.04,
                0.76,
                0.04,
                trim
            );
        }
        add(cone, x, 3.68, z, 0.83, 0.72, 0.83, "#f06d4b");
        add(orb, x, 4.13, z, 0.13, 0.21, 0.13, "#ffc95c");
    }
    lighthouse(-9.05, -6.25);
    // The station floats on a blue-green tin sea. Etched strips trace the waves.
    add(disc, 0, -1.91, -1.3, 22, 0.33, 16, "#53b6ba");
    add(disc, 0, -2.14, -1.3, 22.06, 0.14, 16.06, "#24788a");
    for (let i = 0; i < 100; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt((i + 0.4) / 100);
        const x = Math.cos(a) * r * 21.2,
            z = Math.sin(a) * r * 15.2 - 1.3;
        if (Math.abs(x) < 7.9 && Math.abs(z) < 5.9) continue;
        add(
            box,
            x,
            -1.738,
            z,
            0.44 + (i % 5) * 0.24,
            0.018,
            0.065,
            i % 3 ? "#9cddd2" : "#e6ecce",
            0,
            Math.sin(i) * 0.18,
            0
        );
    }
    const windmills = [];
    function windmill(x, z, s) {
        add(taper, x, -0.13, z, 0.53 * s, 3.3 * s, 0.53 * s, "#f3ce8f");
        add(box, x, 0.37 * s, z + 0.46 * s, 0.21 * s, 0.47 * s, 0.06 * s, trim);
        add(cone, x, 1.69 * s, z, 0.68 * s, 0.69 * s, 0.68 * s, "#2d8c8a");
        const hub = new T.Group();
        hub.position.set(x, 1.3 * s, z + 0.63 * s);
        hub.scale.setScalar(s);
        stageRoot.add(hub);
        windmills.push(hub);
        const bladePositions = [],
            bladeColors = [];
        for (let i = 0; i < 4; i++) {
            const a = (i * Math.PI) / 2,
                c = Math.cos(a),
                sn = Math.sin(a);
            const points = [
                [0.09, 0],
                [1.2, 0.23],
                [0.51, 0.73],
            ];
            const color = new T.Color(i % 2 ? "#ffd360" : "#ea6d51");
            for (const [px, py] of points) {
                bladePositions.push(c * px - sn * py, sn * px + c * py, 0);
                bladeColors.push(color.r, color.g, color.b);
            }
        }
        const blades = new T.BufferGeometry();
        blades.setAttribute(
            "position",
            new T.Float32BufferAttribute(bladePositions, 3)
        );
        blades.setAttribute(
            "color",
            new T.Float32BufferAttribute(bladeColors, 3)
        );
        hub.add(
            new T.Mesh(
                blades,
                new T.MeshBasicMaterial({
                    vertexColors: true,
                    side: T.DoubleSide,
                })
            )
        );
        add(
            orb,
            x,
            1.3 * s,
            z + 0.67 * s,
            0.14 * s,
            0.14 * s,
            0.14 * s,
            "#fff1b3"
        );
    }
    add(orb, 9, -1.23, -6.5, 2.2, 0.77, 1.6, "#9ab3a0");
    windmill(9, -6.5, 1.12);
    // Little sailboats live outside the playable deck and frame the back corners.
    function sailboat(x, z, s, color) {
        add(hull, x, -1.56, z, 1.25 * s, 0.47 * s, 0.57 * s, trim);
        add(disc, x, -1.54, z, 1.24 * s, 0.09, 0.56 * s, cream);
        add(
            post,
            x,
            -0.46 * s - 0.35,
            z,
            0.044 * s,
            2.1 * s,
            0.044 * s,
            "#855c46"
        );
        add(
            cone,
            x - 0.35 * s,
            -0.41 * s - 0.46,
            z,
            0.57 * s,
            1.55 * s,
            0.11 * s,
            color,
            0,
            0,
            -0.3
        );
        add(
            cone,
            x + 0.27 * s,
            -0.48 * s - 0.56,
            z,
            0.41 * s,
            1.13 * s,
            0.09 * s,
            cream,
            0,
            0,
            0.24
        );
    }
    sailboat(-5.4, -8.5, 1.02, "#ec9662");
    sailboat(6.8, -9.3, 0.81, "#f6bb41");
    sailboat(11.1, 1.2, 0.81, "#d48391");

    // Masthead bunting in the back. Every triangle is a folded two-tone pennant.
    const penPos = [],
        penCol = [];
    const pa = [-6.9, 2.65, -5.65],
        pb = [6.9, 2.65, -5.65];
    for (const x of [pa[0], pb[0]]) {
        add(post, x, 1.19, pa[2], 0.074, 2.97, 0.074, trim);
        add(orb, x, 2.72, pa[2], 0.14, 0.17, 0.14, "#ffc14a");
    }
    const cord = (t) => [
        pa[0] + (pb[0] - pa[0]) * t,
        2.63 - 0.79 * Math.sin(Math.PI * t),
        pa[2],
    ];
    for (let i = 0; i < 18; i++) {
        const a = cord(i / 18),
            b = cord((i + 1) / 18),
            m = cord((i + 0.5) / 18);
        spar(a, b, 0.023, trim);
        const c1 = new T.Color(paper[i % 4]),
            c2 = new T.Color(backs[i % 4]);
        const left = [m[0] - 0.25, m[1] - 0.01, m[2]],
            right = [m[0] + 0.25, m[1] - 0.01, m[2]],
            tip = [m[0] + 0.055, m[1] - 0.49, m[2] + 0.08];
        for (const [p, c] of [
            [left, c1],
            [m, c1],
            [tip, c1],
            [m, c2],
            [right, c2],
            [tip, c2],
        ]) {
            penPos.push(...p);
            penCol.push(c.r, c.g, c.b);
        }
    }
    const bunting = new T.BufferGeometry();
    bunting.setAttribute("position", new T.Float32BufferAttribute(penPos, 3));
    bunting.setAttribute("color", new T.Float32BufferAttribute(penCol, 3));
    stageRoot.add(
        new T.Mesh(
            bunting,
            new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
        )
    );
    for (const [geometry, objects] of batches) {
        const instance = new T.InstancedMesh(
            geometry,
            staticMat,
            objects.length
        );
        objects.forEach(([matrix, color], index) => {
            instance.setMatrixAt(index, matrix);
            instance.setColorAt(index, new T.Color(color));
        });
        instance.computeBoundingSphere();
        stageRoot.add(instance);
    }
    const flight = createFlight(T, stageRoot);
    return {
        update(round, players, dt) {
            const t = round?.elapsed || 0;
            windmills.forEach((mill, i) => {
                mill.rotation.z = t * (0.73 + i * 0.13) + 0.24;
            });
            flight(round?.kites || [], t);
        },
        dispose() {
            stageRoot.removeFromParent();
            const geometries = new Set(),
                materials = new Set();
            stageRoot.traverse((object) => {
                if (object.geometry) geometries.add(object.geometry);
                if (object.material) materials.add(object.material);
                if (object.isInstancedMesh) object.dispose();
            });
            geometries.forEach((geometry) => geometry.dispose());
            materials.forEach((material) => material.dispose());
        },
    };
}

function createFlight(T, root) {
    const scratch = new T.Object3D();
    const flat = new T.MeshBasicMaterial({
        color: 0xffffff,
        side: T.DoubleSide,
    });
    const folds = new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.DoubleSide,
    });
    const tip = new T.Vector3();
    const palette = paper.map((hex) => new T.Color(hex));
    const colours = backs.map((hex) => new T.Color(hex));
    const ink = new T.Color("#62564b"),
        ivory = new T.Color("#fff2cb"),
        rose = new T.Color("#ffad86");
    const put = (pool, x, y, z, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) => {
        if (pool.count >= pool.capacity) return;
        scratch.position.set(x, y, z);
        scratch.scale.set(sx, sy, sz);
        scratch.rotation.set(rx, ry, rz);
        scratch.updateMatrix();
        const i = pool.count++;
        pool.setMatrixAt(i, scratch.matrix);
        pool.setColorAt(i, color);
    };
    const pools = [];
    function pool(geometry, mat, max) {
        const inst = new T.InstancedMesh(geometry, mat, max);
        inst.capacity = max;
        inst.count = 0;
        inst.frustumCulled = false;
        inst.instanceMatrix.setUsage(T.DynamicDrawUsage);
        pools.push(inst);
        root.add(inst);
        return inst;
    }
    function triangles(faces) {
        const geometry = new T.BufferGeometry(),
            p = [],
            c = [];
        for (const [points, tone] of faces) {
            for (const xyz of points) {
                p.push(...xyz);
                c.push(...tone);
            }
        }
        geometry.setAttribute("position", new T.Float32BufferAttribute(p, 3));
        geometry.setAttribute("color", new T.Float32BufferAttribute(c, 3));
        return geometry;
    }
    const top = [0, 0.54, 0],
        left = [-0.49, 0.12, -0.015],
        right = [0.49, 0.12, -0.015],
        low = [0, -0.66, 0],
        fold = [0, 0.12, 0.14];
    const shade = [
        [1, 1, 1],
        [0.67, 0.76, 0.83],
        [0.83, 0.87, 0.84],
        [1, 0.95, 0.85],
    ];
    const wing = pool(
        triangles([
            [[top, left, fold], shade[0]],
            [[top, fold, right], shade[1]],
            [[left, low, fold], shade[2]],
            [[fold, low, right], shade[3]],
        ]),
        folds,
        16
    );
    const diamond = pool(
        triangles([
            [
                [
                    [0, 0.2, 0.155],
                    [-0.12, 0.09, 0.145],
                    [0, -0.06, 0.155],
                ],
                shade[0],
            ],
            [
                [
                    [0, 0.2, 0.155],
                    [0, -0.06, 0.155],
                    [0.12, 0.09, 0.145],
                ],
                shade[0],
            ],
        ]),
        folds,
        16
    );
    const bows = pool(
        triangles([
            [
                [
                    [-0.15, 0.08, 0],
                    [0, 0, 0],
                    [-0.13, -0.1, 0],
                ],
                shade[0],
            ],
            [
                [
                    [0, 0, 0],
                    [0.15, 0.08, 0],
                    [0.13, -0.1, 0],
                ],
                shade[1],
            ],
        ]),
        folds,
        64
    );
    const ribbon = pool(new T.BoxGeometry(), flat, 64);
    const border = pool(new T.RingGeometry(0.91, 1.0, 36), flat, 16);
    const countdown = pool(
        new T.RingGeometry(0.86, 1.0, 9, 1, 0, Math.PI * 0.34),
        flat,
        64
    );
    const dot = pool(new T.CircleGeometry(1, 12), flat, 16);
    const spark = pool(new T.OctahedronGeometry(1), flat, 96);
    const horizontal = -Math.PI / 2;
    return function update(kites, t) {
        for (const p of pools) p.count = 0;
        for (const kite of kites) {
            const age = Math.max(0, t - kite.birth);
            const progress = Math.min(
                1,
                age / Math.max(0.1, kite.landing - kite.birth)
            );
            const caught =
                kite.caughtBy !== null && kite.caughtBy !== undefined;
            const gold = kite.value === 3;
            const c = palette[kite.color] || palette[0],
                bright = colours[kite.color] || ivory;
            if (caught) {
                const q = Math.min(1, Math.max(0, (t - kite.caughtAt) / 0.48));
                for (let i = 0; i < 8; i++) {
                    const a = (i * TAU) / 8 + kite.wind,
                        radius = 0.2 + q * 1.1,
                        s = (1 - q) * (i % 2 ? 0.085 : 0.12);
                    put(
                        spark,
                        kite.x + Math.cos(a) * radius,
                        0.75 + Math.sin(q * Math.PI) * 0.53 + 0.16 * (i % 2),
                        kite.z + Math.sin(a) * radius,
                        s,
                        2.0 * s,
                        s,
                        i % 3 ? bright : c,
                        0,
                        a,
                        q * 2.7
                    );
                }
                continue;
            }
            const drop = 1 - progress;
            const past = Math.max(0, t - kite.landing - 0.36);
            const visibility = 1 - Math.min(1, past / 0.3);
            if (visibility <= 0) continue;
            const aim = progress > 0.78 ? 1.04 : 0.99;
            put(border, kite.x, 0.034, kite.z, aim, aim, 1, ink, horizontal);
            for (let i = 0; i < 4; i++) {
                const radius = (0.32 + 0.68 * (1 - progress)) * visibility;
                put(
                    countdown,
                    kite.x,
                    0.045,
                    kite.z,
                    radius,
                    radius,
                    1,
                    c,
                    horizontal,
                    0,
                    kite.wind + (i * Math.PI) / 2 + age * 0.45
                );
            }
            put(dot, kite.x, 0.041, kite.z, 0.094, 0.094, 1, c, horizontal);
            // The final fifth settles directly over the centre. Watching the early
            // flutter is expressive, while the final approach is spatially precise.
            const wind = age * 2.55 + kite.wind;
            const x =
                kite.x +
                drop * (1.9 * Math.cos(kite.wind) + 0.77 * Math.sin(wind));
            const z =
                kite.z +
                drop * (1.1 * Math.sin(kite.wind) + 0.42 * Math.cos(wind));
            const y = 1.07 + 3.55 * drop + Math.sin(wind * 1.3) * 0.11 * drop;
            const scale = (gold ? 1.15 : 1.01) * visibility;
            const rz = 0.1 * Math.sin(wind) + drop * 0.32 * Math.cos(wind);
            const rx = -0.38 - 0.12 * Math.cos(wind) * drop;
            const ry = 0.28 * Math.sin(wind * 0.7);
            put(wing, x, y, z, scale, scale, scale, c, rx, ry, rz);
            put(diamond, x, y, z, scale, scale, scale, bright, rx, ry, rz);
            // The tip and string share the exact same world transform to avoid a gap.
            scratch.position.set(x, y, z);
            scratch.rotation.set(rx, ry, rz);
            scratch.scale.setScalar(scale);
            scratch.updateMatrix();
            tip.set(0, -0.66, 0).applyMatrix4(scratch.matrix);
            let tx = tip.x,
                ty = tip.y,
                tz = tip.z;
            for (let i = 0; i < 3; i++) {
                const dx = Math.sin(wind * 1.25 + i * 0.65) * 0.085 * scale;
                const length = 0.16 * scale;
                put(
                    ribbon,
                    tx + dx * 0.5,
                    ty - length * 0.5,
                    tz,
                    0.022,
                    Math.hypot(dx, length),
                    0.021,
                    ivory,
                    0,
                    0,
                    Math.atan2(dx, length)
                );
                tx += dx;
                ty -= length;
                if (i !== 1)
                    put(
                        bows,
                        tx,
                        ty,
                        tz,
                        scale * 0.75,
                        scale * 0.75,
                        scale * 0.75,
                        i === 0 ? c : rose,
                        rx,
                        ry,
                        Math.sin(wind + i) * 0.23
                    );
            }
            if (gold && progress < 0.98) {
                for (let i = 0; i < 3; i++) {
                    const a = age * 2 + (i * TAU) / 3,
                        s = 0.045 + 0.027 * Math.sin(age * 8 + i);
                    put(
                        spark,
                        x + Math.cos(a) * 0.77,
                        y + Math.sin(age * 3 + i) * 0.23,
                        z + Math.sin(a) * 0.3,
                        s,
                        s * 2,
                        s,
                        ivory,
                        0,
                        a,
                        0.4
                    );
                }
            }
        }
        for (const p of pools) {
            p.instanceMatrix.needsUpdate = true;
            if (p.instanceColor) p.instanceColor.needsUpdate = true;
        }
    };
}
