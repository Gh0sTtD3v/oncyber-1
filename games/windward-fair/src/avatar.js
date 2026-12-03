// Bind all lacquer, cloth, face paint and hardware to one mesh. Each part has a
// single bone influence, as on a jointed wooden toy; no textures or clips.
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
};
const mix = (a, b, t) => a + (b - a) * t;

const CREW = [
    { kind: "fox", fur: "#e99454", patch: "#fff2ce" },
    { kind: "seal", fur: "#98b8c5", patch: "#f7ebd4" },
    { kind: "rabbit", fur: "#ead8c7", patch: "#fff2d2" },
    { kind: "cat", fur: "#9994b3", patch: "#f4e2cb" },
    { kind: "dog", fur: "#b78261", patch: "#f7deb5" },
    { kind: "mouse", fur: "#bab4be", patch: "#fff1d9" },
];
const ACTIONS = ["jump", "dash", "catch", "stumble", "celebrate", "strike"];
const INK = "#213449",
    CREAM = "#fff4d7",
    BRASS = "#f8bf62",
    BLUSH = "#ed997d";

function toyBuilder(T) {
    const geos = {
        ball: new T.SphereGeometry(1, 12, 8),
        bead: new T.SphereGeometry(1, 8, 5),
        can: new T.CylinderGeometry(1, 1, 2, 12),
        cone: new T.ConeGeometry(1, 2, 8),
        ring: new T.TorusGeometry(0.77, 0.23, 5, 14),
    };
    const joints = [],
        pieces = [];
    function bone(name, parent, x, y, z) {
        const b = new T.Bone();
        b.name = name;
        b.position.set(x, y, z);
        if (parent) parent.add(b);
        joints.push(b);
        return b;
    }
    function part(b, shape, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
        const local = new T.Object3D();
        local.position.set(x, y, z);
        local.rotation.set(rx, ry, rz);
        local.scale.set(w, h, d);
        local.updateMatrix();
        pieces.push({
            id: joints.indexOf(b),
            b,
            shape,
            color,
            local: local.matrix,
        });
    }
    function finish() {
        joints[0].updateMatrixWorld(true);
        const pos = [],
            normal = [],
            cols = [],
            idx = [],
            bones = [],
            weights = [];
        const point = new T.Vector3(),
            m = new T.Matrix4(),
            n = new T.Matrix3(),
            c = new T.Color();
        for (const p of pieces) {
            const g = geos[p.shape],
                offset = pos.length / 3;
            m.multiplyMatrices(p.b.matrixWorld, p.local);
            n.getNormalMatrix(m);
            c.set(p.color);
            for (let i = 0; i < g.attributes.position.count; i++) {
                point
                    .fromBufferAttribute(g.attributes.position, i)
                    .applyMatrix4(m);
                pos.push(point.x, point.y, point.z);
                point
                    .fromBufferAttribute(g.attributes.normal, i)
                    .applyNormalMatrix(n);
                normal.push(point.x, point.y, point.z);
                cols.push(c.r, c.g, c.b);
                bones.push(p.id, 0, 0, 0);
                weights.push(1, 0, 0, 0);
            }
            for (const i of g.index.array) idx.push(offset + i);
        }
        for (const g of Object.values(geos)) g.dispose();
        const geometry = new T.BufferGeometry();
        geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
        geometry.setAttribute(
            "normal",
            new T.Float32BufferAttribute(normal, 3)
        );
        geometry.setAttribute("color", new T.Float32BufferAttribute(cols, 3));
        geometry.setAttribute(
            "skinIndex",
            new T.Uint16BufferAttribute(bones, 4)
        );
        geometry.setAttribute(
            "skinWeight",
            new T.Float32BufferAttribute(weights, 4)
        );
        geometry.setIndex(idx);
        const material = new T.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.74,
            metalness: 0.025,
        });
        const mesh = new T.SkinnedMesh(geometry, material);
        mesh.add(joints[0]);
        mesh.bind(new T.Skeleton(joints));
        mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.83, 0), 1.45);
        mesh.castShadow = true;
        return mesh;
    }
    return { bone, part, finish };
}

function carveHead(part, head, lids, ears, kind, fur, patch, accent) {
    part(head, "ball", fur, 0, 0, 0, 0.319, 0.282, 0.257);
    for (const side of [-1, 1]) {
        const ear = ears[side === -1 ? 0 : 1];
        if (kind === "rabbit" || kind === "dog") {
            const drop = kind === "dog" ? -1 : 1;
            part(
                ear,
                "ball",
                fur,
                0,
                drop * 0.088,
                0,
                0.069,
                0.14,
                0.062,
                0.1,
                0,
                -side * 0.23
            );
            part(
                ear,
                "bead",
                drop < 0 ? "#876348" : BLUSH,
                0,
                drop * 0.095,
                0.051,
                0.041,
                0.094,
                0.015,
                0,
                0,
                -side * 0.2
            );
        } else if (kind === "fox" || kind === "cat") {
            part(
                ear,
                "cone",
                fur,
                0,
                0.038,
                0,
                0.1,
                0.113,
                0.077,
                0,
                0,
                -side * 0.23
            );
            part(
                ear,
                "cone",
                kind === "fox" ? "#784a40" : BLUSH,
                0,
                0.049,
                0.043,
                0.06,
                0.07,
                0.031,
                0,
                0,
                -side * 0.23
            );
        } else {
            const size = kind === "mouse" ? 0.126 : 0.066;
            part(ear, "ball", fur, 0, 0, 0, size, size * 0.94, size * 0.49);
            part(
                ear,
                "bead",
                kind === "mouse" ? BLUSH : patch,
                0,
                0,
                size * 0.39,
                size * 0.66,
                size * 0.67,
                size * 0.18
            );
        }
        part(
            head,
            "ball",
            patch,
            side * 0.071,
            -0.067,
            0.222,
            0.109,
            0.084,
            0.068
        );
        part(
            head,
            "bead",
            BLUSH,
            side * 0.204,
            -0.039,
            0.187,
            0.046,
            0.023,
            0.016,
            0,
            side * 0.65,
            0
        );
        part(
            lids,
            "bead",
            INK,
            side * 0.12,
            0,
            0.239,
            0.029,
            0.041,
            0.022,
            0,
            side * 0.31,
            0
        );
        part(
            lids,
            "bead",
            CREAM,
            side * 0.121 - 0.005,
            0.013,
            0.257,
            0.008,
            0.011,
            0.006
        );
        if (kind === "seal" || kind === "mouse" || kind === "cat") {
            for (let i = 0; i < 2; i++)
                part(
                    head,
                    "bead",
                    "#866f65",
                    side * (0.087 + 0.022 * i),
                    -0.064 + i * 0.009,
                    0.28 - i * 0.009,
                    0.007,
                    0.006,
                    0.005
                );
        }
    }
    part(head, "ball", INK, 0, -0.028, 0.282, 0.039, 0.029, 0.023);
    // A stitched sailor cap tilts off the ear line, with a glazed brim and cockade.
    part(
        head,
        "ball",
        CREAM,
        -0.019,
        0.229,
        -0.006,
        0.214,
        0.095,
        0.181,
        0,
        0,
        0.12
    );
    part(
        head,
        "can",
        accent,
        -0.01,
        0.206,
        0.006,
        0.199,
        0.021,
        0.166,
        0,
        0,
        0.1
    );
    part(
        head,
        "ball",
        INK,
        -0.013,
        0.194,
        0.117,
        0.205,
        0.026,
        0.099,
        -0.055,
        0,
        0.095
    );
    part(head, "bead", BRASS, -0.01, 0.229, 0.161, 0.024, 0.024, 0.008);
}

export function createAvatar(THREE, color, index = 0) {
    const variant =
        (((Math.floor(index) || 0) % CREW.length) + CREW.length) % CREW.length;
    const { kind, fur, patch } = CREW[variant];
    const accent =
        color ??
        ["#e76f55", "#48ada9", "#eabd54", "#8197d0", "#93b36d", "#ce88a7"][
            variant
        ];
    const { bone, part, finish } = toyBuilder(THREE);
    const base = bone("root", null, 0, 0, 0),
        hips = bone("body", base, 0, 0.414, 0);
    const head = bone("head", hips, 0, 0.658, 0.01),
        lids = bone("blink", head, 0, 0.043, 0);
    const ears = [-1, 1].map((s) =>
        bone(
            "ear" + s,
            head,
            s * (kind === "seal" || kind === "dog" ? 0.267 : 0.215),
            kind === "dog" ? 0.106 : 0.158,
            -0.019
        )
    );
    carveHead(part, head, lids, ears, kind, fur, patch, accent);
    part(hips, "ball", INK, 0, 0.016, -0.014, 0.24, 0.149, 0.17);
    part(hips, "ball", accent, 0, 0.211, -0.004, 0.267, 0.242, 0.186);
    part(hips, "ball", CREAM, 0, 0.235, 0.143, 0.15, 0.157, 0.05);
    for (let i = 0; i < 2; i++)
        part(
            hips,
            "ball",
            "#72869b",
            0,
            0.189 + i * 0.052,
            0.183,
            0.104,
            0.013,
            0.01
        );
    for (const s of [-1, 1])
        part(
            hips,
            "ball",
            CREAM,
            s * 0.115,
            0.346,
            0.095,
            0.095,
            0.028,
            0.135,
            0.49,
            s * 0.28,
            -s * 0.28
        );
    part(hips, "bead", "#ef785b", 0, 0.287, 0.187, 0.035, 0.045, 0.029);
    part(
        hips,
        "ball",
        "#ef785b",
        0.017,
        0.226,
        0.188,
        0.027,
        0.055,
        0.012,
        -0.1,
        0,
        0.24
    );
    part(
        hips,
        "can",
        BRASS,
        0,
        0.242,
        -0.217,
        0.036,
        0.072,
        0.036,
        Math.PI / 2
    );
    const key = bone("brass key", hips, 0, 0.242, -0.282);
    for (const s of [-1, 1])
        part(key, "ring", BRASS, s * 0.067, 0, 0, 0.074, 0.069, 0.06);
    const arms = [],
        legs = [];
    for (const s of [-1, 1]) {
        const upper = bone("shoulder" + s, hips, s * 0.211, 0.316, 0);
        const elbow = bone("elbow" + s, upper, 0, -0.135, 0);
        part(upper, "ball", accent, s * 0.012, -0.058, 0, 0.087, 0.114, 0.088);
        part(elbow, "ball", CREAM, 0, -0.044, 0.005, 0.071, 0.091, 0.075);
        part(elbow, "bead", fur, 0, -0.126, 0.019, 0.079, 0.077, 0.076);
        arms.push({ upper, elbow });
        const hip = bone("hip" + s, base, s * 0.128, 0.414, 0);
        const knee = bone("knee" + s, hip, 0, -0.181, 0);
        const shoe = bone("boot" + s, base, s * 0.128, 0.081, 0);
        part(hip, "ball", INK, 0, -0.067, 0, 0.083, 0.114, 0.09);
        part(knee, "ball", "#72869b", 0, -0.066, 0, 0.064, 0.097, 0.065);
        part(shoe, "ball", INK, 0, 0.001, 0.034, 0.095, 0.084, 0.137);
        part(shoe, "ball", "#d69d63", 0, -0.046, 0.041, 0.099, 0.033, 0.143);
        part(shoe, "bead", CREAM, 0, 0.047, 0.095, 0.063, 0.009, 0.021);
        legs.push({ hip, knee, shoe });
    }
    const mallet = bone("carillon mallet", arms[1].elbow, 0, -0.121, 0.022);
    part(mallet, "can", BRASS, 0, 0, 0.152, 0.02, 0.154, 0.02, Math.PI / 2);
    part(
        mallet,
        "can",
        accent,
        0,
        0,
        0.294,
        0.081,
        0.1,
        0.081,
        0,
        0,
        Math.PI / 2
    );
    for (const side of [-1, 1])
        part(mallet, "bead", CREAM, side * 0.1, 0, 0.294, 0.024, 0.08, 0.08);
    const mesh = finish();
    const modelScale = 1.11;
    mesh.scale.setScalar(modelScale);
    const root = new THREE.Group();
    root.name = "Windward " + kind;
    root.add(mesh);
    const tilt = variant * 1.739;
    const pose = {
        jump: 0,
        dash: 0,
        catch: 0,
        stumble: 0,
        celebrate: 0,
        strike: 0,
    };
    let phase = 0.13 * variant,
        drive = 0,
        landing = 0,
        lastY = 0,
        lastAction = "",
        clock = 0,
        keySpin = tilt;
    // The feet are independent targets. The knee bends toward the toe and the
    // ankle stays flat through stance even when the torso compresses.
    function update(p = {}, dt = 1 / 60, time = 0) {
        dt = clamp(dt, 0, 0.1);
        const vx = p.vx || 0,
            vz = p.vz || 0,
            h = Math.max(0, p.y || 0);
        const speed = Math.hypot(vx, vz);
        const a = p.action === "swing" ? "strike" : p.action || "";
        if (a !== lastAction) clock = 0;
        lastAction = a;
        clock += dt;
        const blend = 1 - Math.exp(-dt * 17);
        drive += (clamp(speed / 3.5, 0, 1) - drive) * blend;
        const airborne = a === "jump" || h > 0.08;
        if (lastY > 0.04 && h <= 0.04) landing = 1;
        lastY = h;
        landing *= Math.exp(-dt * 11);
        for (const k of ACTIONS) {
            const target = k === "jump" ? airborne : a === k;
            pose[k] +=
                ((target ? 1 : 0) - pose[k]) *
                (1 - Math.exp(-dt * (target ? 24 : 14)));
        }
        const { jump, dash, catch: grab, stumble, celebrate, strike } = pose;
        // A contact patch travels backwards by exactly the distance the root
        // travels forwards. At sprint speed stance shortens into a flight phase
        // instead of making a small wooden leg spin at an impossible cadence.
        const cadence = Math.min(speed / 0.64, 1.1 + 0.32 * speed, 3.25);
        const stride = cadence > 0 ? speed / (cadence * modelScale) : 0;
        const stance = stride > 0 ? Math.min(0.55, 0.3 / stride) : 0.55;
        const halfStep = (stride * stance) / 2;
        const yaw = Number.isFinite(p.facing) ? p.facing : root.rotation.y;
        const localX = speed
            ? (vx * Math.cos(yaw) - vz * Math.sin(yaw)) / speed
            : 0;
        const localZ = speed
            ? (vx * Math.sin(yaw) + vz * Math.cos(yaw)) / speed
            : 1;
        phase = (phase + dt * cadence) % 1;
        const run = drive * (1 - jump) * (1 - 0.8 * stumble);
        const beat = Math.cos(phase * TAU);
        const cheer = (0.5 + 0.5 * Math.sin(time * 11 + tilt)) * celebrate;
        const bob =
            0.027 * run * (1 - beat * beat) +
            0.005 * Math.sin(time * 2.8 + tilt) * (1 - drive);
        const hipY =
            0.414 +
            bob -
            0.052 * landing -
            0.036 * dash -
            0.027 * stumble +
            0.044 * cheer;
        hips.position.y = hipY;
        hips.scale.set(
            1 + 0.055 * landing,
            1 - 0.09 * landing + 0.034 * jump,
            1 + 0.055 * landing
        );
        hips.rotation.x =
            0.095 * run + 0.3 * dash + 0.32 * stumble + 0.07 * strike;
        hips.rotation.z =
            0.044 * beat * run +
            0.13 * Math.sin(clock * 18) * stumble +
            0.09 * cheer;
        hips.rotation.y = 0.083 * Math.sin(phase * TAU) * run - 0.16 * strike;
        head.rotation.x = -0.6 * hips.rotation.x + 0.05 * jump - 0.08 * grab;
        head.rotation.z =
            -0.5 * hips.rotation.z +
            0.067 * Math.sin(time * 1.65 + tilt) * (1 - drive);
        head.rotation.y =
            -0.62 * hips.rotation.y +
            0.09 * Math.sin(time * 0.84 + tilt) * (1 - drive);
        const blink = (time + tilt) % 3.47;
        lids.scale.y =
            blink < 0.13 ? 0.11 + 0.89 * Math.abs((2 * blink) / 0.13 - 1) : 1;
        for (let i = 0; i < 2; i++) {
            const side = i * 2 - 1;
            ears[i].rotation.z =
                side *
                (0.048 * Math.sin(time * 3.5 + tilt) +
                    0.07 * run * Math.sin(phase * TAU * 2 + 0.3) +
                    0.13 * jump);
            const { upper, elbow } = arms[i];
            const swing = side * beat;
            upper.rotation.x =
                0.07 +
                0.68 * swing * run -
                0.82 * jump +
                0.65 * dash -
                0.55 * grab -
                0.83 * celebrate;
            upper.rotation.z =
                side *
                (0.2 +
                    0.13 * run +
                    0.53 * jump +
                    1.56 * grab +
                    0.25 * dash +
                    1.7 * celebrate +
                    0.62 * stumble);
            elbow.rotation.x =
                -0.29 - 0.31 * (1 - swing) * run - 0.21 * jump - 0.25 * grab;
            if (i === 1 && strike > 0.001) {
                // Packets can join mid-swing or carry two consecutive strikes.
                const elapsed = Number.isFinite(p.actionTime)
                    ? clamp(0.36 - p.actionTime, 0, 0.36)
                    : clock;
                const attack =
                    ease(elapsed / 0.065) *
                    (1 - ease((elapsed - 0.105) / 0.25));
                mallet.rotation.y = 0.15 + 0.98 * (1 - attack);
                upper.rotation.x = mix(
                    upper.rotation.x,
                    -1.81 + 1.49 * attack,
                    strike
                );
                upper.rotation.z = mix(
                    upper.rotation.z,
                    0.67 - 0.4 * attack,
                    strike
                );
                elbow.rotation.x = mix(
                    elbow.rotation.x,
                    -0.75 + 0.6 * attack,
                    strike
                );
            }
            const { hip, knee, shoe } = legs[i];
            const t = (phase + i * 0.5) % 1;
            const raw =
                t < stance
                    ? 1 - (2 * t) / stance
                    : -1 + 2 * ease((t - stance) / (1 - stance));
            const lift =
                t < stance
                    ? 0
                    : Math.sin((Math.PI * (t - stance)) / (1 - stance));
            const plant =
                raw * halfStep * (1 - jump) * (1 - stumble) * (1 - dash);
            const ankleX = plant * localX;
            const ankleZ = plant * localZ + side * 0.1 * jump - 0.074 * dash;
            const ankleY =
                0.081 +
                0.105 * lift * run +
                (0.043 + (i === 0 ? 0.072 : 0)) * jump +
                0.033 * dash +
                0.052 * cheer;
            // Set the hip within the reachable sphere of a fully extended leg.
            // This keeps the shin and shoe joined at long strides and landing.
            const down = Math.min(
                Math.max(0.09, hipY - ankleY),
                Math.sqrt(0.362 ** 2 - ankleX ** 2 - ankleZ ** 2)
            );
            hip.position.y = ankleY + down;
            const planeDown = Math.hypot(down, ankleX);
            const half = Math.acos(
                clamp(Math.hypot(planeDown, ankleZ) / 0.362, 0.01, 1)
            );
            hip.rotation.set(
                -Math.atan2(ankleZ, planeDown) - half,
                0,
                Math.atan2(ankleX, down),
                "ZXY"
            );
            knee.rotation.x = 2 * half;
            shoe.position.set(side * 0.128 + ankleX, ankleY, ankleZ);
            shoe.rotation.x =
                0.23 *
                    run *
                    lift *
                    Math.sin((TAU * (t - stance)) / (1 - stance)) +
                0.19 * jump -
                0.15 * dash;
        }
        keySpin = (keySpin + dt * (1.05 + speed * 0.66 + cheer * 1.5)) % TAU;
        key.rotation.z = keySpin;
        mallet.scale.setScalar(strike < 0.015 ? 0.0001 : ease(strike));
    }
    update();
    return {
        root,
        update,
        dispose() {
            mesh.skeleton.dispose();
            mesh.geometry.dispose();
            mesh.material.dispose();
            root.remove(mesh);
        },
    };
}
