// Every repeated part of the music box is drawn as a batch, including the moving bells.
export function createBellTheatre(T, stage, stations) {
    const tau = Math.PI * 2;
    const ivory = "#fff0c6",
        lemon = "#ffcc48",
        gold = "#ee9d32",
        brass = "#a85d2f";
    const deep = "#204a53",
        teal = "#418f8a",
        pale = "#b5e2c0",
        pink = "#ff527b",
        red = "#b9414b";
    const root = new T.Group();
    stage.add(root);
    const vector = (x, y) => new T.Vector2(x, y);
    const shapes = {
        drum: new T.CylinderGeometry(1, 1, 1, 64),
        peg: new T.CylinderGeometry(1, 1, 1, 16),
        box: new T.BoxGeometry(1, 1, 1),
        orb: new T.SphereGeometry(1, 12, 8),
        ring: new T.TorusGeometry(1, 0.045, 6, 48),
        dial: new T.CircleGeometry(1, 48),
        tile: new T.CylinderGeometry(1, 1, 1, 5),
        gem: new T.OctahedronGeometry(1),
        cone: new T.ConeGeometry(1, 1, 12),
        shell: new T.LatheGeometry(
            [
                vector(0.73, 0),
                vector(0.78, 0.025),
                vector(0.78, 0.085),
                vector(0.69, 0.14),
                vector(0.57, 0.24),
                vector(0.52, 0.43),
                vector(0.49, 0.65),
                vector(0.43, 0.79),
                vector(0.33, 0.88),
                vector(0.15, 0.93),
                vector(0.001, 0.935),
            ],
            26
        ),
    };
    const mat = new T.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.65,
        metalness: 0.07,
    });
    const luminousMat = new T.MeshBasicMaterial({ color: 0xffffff });
    const instance = new T.Object3D();
    const color = new T.Color();
    const buckets = new Map();
    const halfPi = Math.PI / 2;
    const flatRing = [-halfPi, 0, 0];
    function paint(kind, tint, pos, scale, rotation = [0, 0, 0]) {
        const list = buckets.get(kind) || [];
        list.push([tint, pos, scale, rotation]);
        buckets.set(kind, list);
    }
    function setAt(mesh, i, tint, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
        instance.position.set(x, y, z);
        instance.rotation.set(rx, ry, rz);
        instance.scale.set(sx, sy, sz);
        instance.updateMatrix();
        mesh.setMatrixAt(i, instance.matrix);
        mesh.setColorAt(i, color.set(tint));
    }
    // The inlaid playing surface sits on an old striped mechanical bandbox.
    paint("drum", deep, [0, -0.57, 0], [7.85, 0.48, 7.85]);
    paint("drum", red, [0, -0.41, 0], [7.82, 0.42, 7.82]);
    paint("drum", lemon, [0, -0.19, 0], [7.9, 0.13, 7.9]);
    paint("drum", ivory, [0, -0.109, 0], [7.82, 0.09, 7.82]);
    paint("drum", "#80bba8", [0, -0.065, 0], [7.64, 0.085, 7.64]);
    paint("ring", ivory, [0, -0.011, 0], [6.99, 6.99, 0.15], flatRing);
    for (let i = 0; i < 48; i++) {
        const a = (i * tau) / 48,
            sin = Math.sin(a),
            cos = Math.cos(a);
        paint(
            "orb",
            i % 4 === 0 ? gold : "#ecddac",
            [7.35 * sin, -0.005, 7.35 * cos],
            i % 4 === 0 ? [0.12, 0.035, 0.12] : [0.061, 0.023, 0.061]
        );
        if (i % 2 === 0) {
            paint(
                "orb",
                lemon,
                [7.83 * sin, -0.41, 7.83 * cos],
                [0.083, 0.093, 0.083]
            );
        }
    }
    // Ivory panel inlays mark the spokes of the instrument and connect its seven stations.
    for (let i = 1; i < stations.length; i++) {
        const { x, z } = stations[i];
        const a = Math.atan2(x, z);
        paint(
            "box",
            "#c1dfb8",
            [0.5 * x, -0.005, 0.5 * z],
            [0.23, 0.016, 3.5],
            [0, a, 0]
        );
        paint(
            "box",
            "#c1dfb8",
            [1.33 * x, -0.005, 1.33 * z],
            [0.11, 0.016, 1.55],
            [0, a, 0]
        );
    }
    for (const { x, z } of stations) {
        paint("peg", deep, [x, 0.035, z], [1.12, 0.095, 1.12]);
        paint("peg", ivory, [x, 0.095, z], [1.06, 0.085, 1.06]);
        paint("peg", teal, [x, 0.15, z], [0.9, 0.1, 0.9]);
        paint("peg", "#33595f", [x, 0.21, z], [0.69, 0.07, 0.69]);
        for (let i = 0; i < 6; i++) {
            const a = (i * tau) / 6;
            paint(
                "orb",
                brass,
                [x + 0.97 * Math.sin(a), 0.14, z + 0.97 * Math.cos(a)],
                [0.046, 0.029, 0.046]
            );
        }
    }

    // The clock sits on a moored music float. Keep the harbour's finer marks
    // outside the play surface so a lit bell remains the clearest moving cue.
    paint("box", "#75c5c3", [0, -1.52, -6], [135, 0.24, 115]);
    paint("drum", "#63b1ad", [0.1, -1.38, 0.16], [8.18, 0.03, 8.18]);
    for (let i = 0; i < 110; i++) {
        const x = ((i * 131) % 713) / 15 - 23.8,
            z = ((i * 173) % 587) / 15 - 21.6;
        if (x * x + z * z < 72) continue;
        paint(
            "box",
            i % 3 ? "#a2d9cf" : "#60b4b2",
            [x, -1.388, z],
            [
                0.24 + ((i * 13) % 11) * 0.095,
                0.012,
                0.031 + ((i * 7) % 3) * 0.008,
            ],
            [0, -0.09, 0]
        );
    }
    // Small wicket buoys mark the ferry approach; their ripples use the
    // same ring batch as the instrument's brass inlays.
    for (const [x, z] of [
        [-10.25, -6.8],
        [-11.5, -10.5],
        [10.5, -2.8],
        [12.5, -7.8],
    ]) {
        paint("ring", "#a6d8c8", [x, -1.379, z], [0.45, 0.28, 0.3], flatRing);
        paint("orb", ivory, [x, -1.34, z], [0.19, 0.2, 0.19]);
        paint("peg", red, [x, -1.16, z], [0.115, 0.24, 0.115]);
        paint("orb", lemon, [x, -1.01, z], [0.077, 0.067, 0.077]);
    }
    // Two quiet skiffs sit away from the illuminated bell silhouettes.
    for (const [x, z, k, tint] of [
        [-11.6, -2.3, 1.0, "#c56958"],
        [11.4, -11.5, 0.8, "#6ea39b"],
    ]) {
        paint(
            "orb",
            "#5aa39f",
            [x + 0.06, -1.372, z + 0.08],
            [1.2 * k, 0.028, 0.49 * k]
        );
        paint("orb", tint, [x, -1.32, z], [1.12 * k, 0.26 * k, 0.41 * k]);
        paint("orb", ivory, [x, -1.19, z], [1.07 * k, 0.12 * k, 0.39 * k]);
        paint("orb", "#7e6858", [x, -1.105, z], [0.78 * k, 0.05 * k, 0.24 * k]);
        for (const side of [-1, 1])
            paint(
                "box",
                ivory,
                [x + side * 0.34 * k, -1.05, z],
                [0.13 * k, 0.057, 0.55 * k]
            );
        paint(
            "box",
            brass,
            [x, -0.98, z],
            [0.062, 0.06, 1.56 * k],
            [0.03, 0.6, 0]
        );
    }

    // The clock and ascending pipe ranks give the arena a single recognizable silhouette.
    const back = -7.1;
    paint("box", deep, [0, -0.26, back - 0.23], [10.5, 0.65, 1.05]);
    paint("box", gold, [0, 0.02, back - 0.23], [10.5, 0.15, 1.1]);
    for (const side of [-1, 1]) {
        for (let j = 0; j < 6; j++) {
            const x = side * (2.55 + j * 0.49),
                h = 2.0 + 0.4 * (5 - j);
            paint(
                "peg",
                j % 2 ? "#e8b864" : "#f2cf86",
                [x, h / 2, back],
                [0.205, h, 0.205]
            );
            paint("peg", brass, [x, 0.31, back], [0.235, 0.18, 0.235]);
            paint("peg", "#fff1aa", [x, h - 0.1, back], [0.237, 0.13, 0.237]);
            paint(
                "box",
                deep,
                [x, h - 0.45, back + 0.198],
                [0.19, 0.24, 0.026]
            );
        }
    }
    paint("peg", deep, [0, 2.15, back], [2.38, 0.49, 2.38], [halfPi, 0, 0]);
    paint(
        "peg",
        gold,
        [0, 2.15, back + 0.22],
        [2.28, 0.37, 2.28],
        [halfPi, 0, 0]
    );
    paint(
        "peg",
        ivory,
        [0, 2.15, back + 0.405],
        [2.11, 0.11, 2.11],
        [halfPi, 0, 0]
    );
    paint("ring", "#cc9261", [0, 2.15, back + 0.48], [1.79, 1.79, 0.58]);
    for (let i = 0; i < 12; i++) {
        const a = (i * tau) / 12,
            x = Math.sin(a),
            y = Math.cos(a);
        paint(
            "box",
            i % 3 ? teal : deep,
            [1.53 * x, 2.15 + 1.53 * y, back + 0.49],
            [i % 3 ? 0.1 : 0.16, i % 3 ? 0.22 : 0.38, 0.065],
            [0, 0, -a]
        );
    }
    paint("orb", deep, [0, 2.15, back + 0.61], [0.22, 0.22, 0.095]);
    paint("orb", lemon, [0, 2.15, back + 0.69], [0.131, 0.131, 0.08]);
    paint("peg", brass, [0, 4.73, back], [0.13, 0.66, 0.13]);
    for (const side of [-1, 1]) {
        paint(
            "ring",
            gold,
            [side * 0.36, 5.04, back],
            [0.4, 0.29, 1.75],
            [0, 0, side * 0.38]
        );
    }

    for (const [kind, list] of buckets) {
        const batch = new T.InstancedMesh(shapes[kind], mat, list.length);
        list.forEach(([c, p, s, r], i) => setAt(batch, i, c, ...p, ...s, ...r));
        batch.receiveShadow = true;
        batch.computeBoundingSphere();
        root.add(batch);
    }

    function moving(kind, n, material = mat) {
        const mesh = new T.InstancedMesh(shapes[kind], material, n);
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        root.add(mesh);
        return mesh;
    }
    const bell = moving("shell", 7);
    const finial = moving("orb", 7);
    const halo = moving("ring", 7, luminousMat);
    const lip = moving("ring", 7);
    const star = moving("gem", 7);
    const sparks = moving("gem", 42, luminousMat);
    const hands = moving("box", 2);
    const dynamic = [bell, finial, halo, lip, star, sparks, hands];
    const capped = (value) => Math.max(0, Math.min(1, value));
    function update(round) {
        if (!round || !Array.isArray(round.lit)) return;
        const t = round.elapsed;
        const swingTime = Math.max(0, t - round.opens);
        for (let i = 0; i < 7; i++) {
            const { x, z } = stations[i],
                special = i === round.gold;
            const hitAge = t - round.hits[i];
            const hit = hitAge >= 0 && hitAge < 0.52;
            const lit = round.lit.includes(i) && !(round.claimed & (1 << i));
            const warm = lit && t < round.opens;
            const wake = capped((t - round.waveStart) / 0.4);
            const pulse = 0.5 + 0.5 * Math.cos(swingTime * 5.8);
            const recoil = hit
                ? Math.sin((hitAge / 0.52) * Math.PI) * Math.exp(-hitAge * 2)
                : 0;
            const h = hit
                ? 0.16 + recoil * 0.41
                : lit
                ? 0.15 + 0.3 * wake + 0.04 * pulse
                : 0.13;
            const sy = hit
                ? 0.55 + 0.5 * recoil
                : lit
                ? 0.37 + 0.53 * wake
                : 0.32;
            const tint = lit
                ? warm
                    ? "#e4bc78"
                    : special
                    ? pink
                    : "#ffbd38"
                : hit
                ? "#ffeb9e"
                : "#568785";
            const tilt = hit ? Math.sin(hitAge * 34) * recoil * 0.37 : 0;
            setAt(bell, i, tint, x, h, z, 1, sy, 1, 0, 0, tilt);
            setAt(
                finial,
                i,
                lit || hit ? ivory : "#81a19a",
                x - Math.sin(tilt) * sy,
                h + 0.97 * sy,
                z,
                0.113,
                0.113,
                0.113
            );
            setAt(
                lip,
                i,
                lit || hit ? gold : teal,
                x,
                h + 0.067 * sy,
                z,
                0.775,
                0.775,
                0.6,
                -halfPi,
                tilt,
                0
            );
            const r = hit
                ? 1.05 + hitAge * 2.5
                : warm
                ? 1.6 - 0.48 * capped((t - round.waveStart) / 0.7)
                : 1.12 + 0.035 * pulse;
            setAt(
                halo,
                i,
                hit
                    ? ivory
                    : lit
                    ? special
                        ? "#ff82a4"
                        : warm
                        ? ivory
                        : "#ffe689"
                    : "#77a79b",
                x,
                0.16,
                z,
                r,
                r,
                lit || hit ? 0.55 : 0.22,
                -halfPi
            );
            const s = lit && !warm ? 0.19 + 0.035 * pulse : 0.0001;
            setAt(
                star,
                i,
                special ? "#ff5d87" : ivory,
                x,
                h + sy + 0.43 + 0.055 * pulse,
                z,
                s,
                s * 1.5,
                s,
                0,
                t * 2,
                0
            );
            for (let j = 0; j < 6; j++) {
                const a = (j * tau) / 6 + i,
                    f = hit ? hitAge / 0.52 : 0,
                    size = hit ? 0.17 * (1 - f) : 0.0001;
                setAt(
                    sparks,
                    i * 6 + j,
                    j % 2 ? lemon : ivory,
                    x + Math.sin(a) * f * 1.32,
                    0.76 + f * 1.15 + 0.3 * Math.sin(f * Math.PI),
                    z + Math.cos(a) * f * 1.32,
                    size,
                    size * 1.65,
                    size,
                    0,
                    a,
                    f * 2
                );
            }
        }
        for (let i = 0; i < 2; i++) {
            const a = (i ? t / 36 : t / 9) * tau,
                l = i ? 0.91 : 1.31;
            setAt(
                hands,
                i,
                i ? red : deep,
                Math.sin(a) * l * 0.47,
                2.15 + Math.cos(a) * l * 0.47,
                back + 0.56 + i * 0.055,
                i ? 0.125 : 0.087,
                l,
                0.059,
                0,
                0,
                -a
            );
        }
        for (const mesh of dynamic) {
            mesh.instanceMatrix.needsUpdate = true;
            mesh.instanceColor.needsUpdate = true;
        }
    }
    update({
        elapsed: 0,
        lit: [],
        waveStart: 0,
        opens: 0,
        hits: Array(7).fill(-10),
        claimed: 0,
        gold: -1,
    });
    return {
        update,
        dispose() {
            for (const child of root.children) child.dispose?.();
            Object.values(shapes).forEach((geometry) => geometry.dispose());
            mat.dispose();
            luminousMat.dispose();
            root.removeFromParent();
        },
    };
}
