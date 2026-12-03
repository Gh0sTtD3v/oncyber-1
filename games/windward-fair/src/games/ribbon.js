const LANE = 2.65;
const HALF_WIDTH = LANE * 3;
const START = 3;
const FINISH = -145;
const DURATION = 35;
const HURDLE_HEIGHT = 0.72;
const laneX = (lane) => (lane - 2.5) * LANE;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const START_LANES = [2, 3, 1, 4, 0, 5];

// A pair of mirrored openings keeps every starting lane within equal reach of a clear path.
const HURDLES = [-11, -26, -41, -55, -70, -84, -98, -112, -127, -138].map(
    (z, i) => {
        const open = [1, -1, 2, 0, -1, 1, 0, -1, 2, -1][i];
        return { z, open };
    }
);
export const ribbonHurdles = HURDLES;
const isOpen = (lane, obstacle) =>
    obstacle.open === lane || 5 - obstacle.open === lane;

function spawn(index = 0) {
    return { x: laneX(START_LANES[index % START_LANES.length]), z: START };
}

function newRunner() {
    return {
        hurdle: 0,
        speed: 4,
        stun: 0,
        buffer: 0,
        finish: null,
        clears: 0,
        bumps: 0,
    };
}

function init(players) {
    const runners = {};
    for (const player of players) runners[player.id] = newRunner();
    return { elapsed: 0, runners };
}

function step(round, players, inputs, dt) {
    for (const player of players) {
        const runner = (round.runners[player.id] ??= newRunner());
        if (runner.finish !== null) continue;
        const input = inputs[player.id] || {};
        runner.stun = Math.max(0, runner.stun - dt);
        runner.buffer = input.action ? 0.14 : Math.max(0, runner.buffer - dt);
        const grounded = player.y <= 0.001 && player.vy <= 0;
        if (grounded && runner.buffer > 0 && runner.stun === 0) {
            player.vy = 6.65;
            runner.buffer = 0;
        }

        const stickZ = clamp(input.z || 0, -1, 1);
        const pace = runner.stun > 0 ? 2.0 : 6.75 - stickZ * 1.65;
        runner.speed += (pace - runner.speed) * (1 - Math.exp(-dt * 6));
        const side =
            clamp(input.x || 0, -1, 1) * (runner.stun > 0 ? 2.6 : 7.15);
        player.vx +=
            (side - player.vx) * (1 - Math.exp(-dt * (grounded ? 18 : 10)));
        player.vz = -runner.speed;
        player.x = clamp(
            player.x + player.vx * dt,
            -HALF_WIDTH + 0.44,
            HALF_WIDTH - 0.44
        );
        player.z += player.vz * dt;
        player.y = Math.max(
            0,
            player.y + player.vy * dt - 0.5 * 17.7 * dt * dt
        );
        player.vy = player.y > 0 ? player.vy - 17.7 * dt : 0;
        player.facing = Math.atan2(player.vx * 0.52, player.vz);

        const hurdle = HURDLES[runner.hurdle];
        if (hurdle && player.z <= hurdle.z + 0.12) {
            const lane = Math.floor((player.x + HALF_WIDTH) / LANE);
            const margin = LANE / 2 - Math.abs(player.x - laneX(lane));
            const neighbour = player.x < laneX(lane) ? lane - 1 : lane + 1;
            const touchesRibbon =
                !isOpen(lane, hurdle) ||
                (margin < 0.12 &&
                    neighbour >= 0 &&
                    neighbour < 6 &&
                    !isOpen(neighbour, hurdle));
            if (touchesRibbon && player.y < HURDLE_HEIGHT) {
                runner.stun = 0.63;
                runner.speed = 1.45;
                runner.bumps++;
            } else {
                runner.clears++;
            }
            runner.hurdle++;
        }

        if (runner.stun > 0) {
            player.action = "stumble";
            player.actionTime = runner.stun;
        } else if (player.y > 0) {
            player.action = "jump";
            player.actionTime = clamp((6.65 - player.vy) / 17.7, 0, 0.75);
        } else {
            player.action = "run";
            player.actionTime = 0;
        }
        player.score = Math.floor(Math.max(0, START - player.z));
        if (player.z <= FINISH) {
            runner.finish = Math.max(
                0,
                round.elapsed - (FINISH - player.z) / runner.speed
            );
            player.score = Math.round(
                START - FINISH + (DURATION - runner.finish) * 100
            );
            player.z = FINISH - 0.28;
            player.y = player.vx = player.vy = player.vz = 0;
            player.action = "celebrate";
            player.actionTime = 0;
        }
    }
    return (
        players.length > 0 &&
        players.every((p) => round.runners[p.id].finish !== null)
    );
}

function camera(round, local) {
    const z = local?.z ?? START;
    return {
        target: [(local?.x ?? 0) * 0.45, 1, z - 3.0],
        offset: [0, 7.8, 12.8],
    };
}

function view(T, stage) {
    const colors = {
        ink: 0x294756,
        dark: 0x286b78,
        blue: 0x54b9cc,
        mint: 0x8cd3c8,
        cream: 0xfff1cd,
        white: 0xfffbec,
        gold: 0xf9bd46,
        coral: 0xf26955,
        red: 0xcb4e49,
        wood: 0xd19066,
        lightWood: 0xffcd92,
        sea: 0x6bc8c9,
    };
    const geometries = {
        box: new T.BoxGeometry(1, 1, 1),
        cyl: new T.CylinderGeometry(0.5, 0.5, 1, 12),
        ball: new T.SphereGeometry(0.5, 12, 8),
        cone: new T.ConeGeometry(0.5, 1, 12),
        pennant: new T.BufferGeometry(),
    };
    // A folded triangular pennant with thickness, visible from the water and the track.
    geometries.pennant.setAttribute(
        "position",
        new T.Float32BufferAttribute(
            [
                -0.5, 0.5, 0, 0.5, 0.5, 0, 0, -0.5, 0.12, 0.5, 0.5, 0, -0.5,
                0.5, 0, 0, -0.5, 0.12,
            ],
            3
        )
    );
    geometries.pennant.computeVertexNormals();

    const batches = new Map();
    const dummy = new T.Object3D();
    const paint = new T.Color();
    const material = new T.MeshStandardMaterial({
        roughness: 0.87,
        metalness: 0.02,
        flatShading: true,
    });
    const add = (shape, x, y, z, sx, sy, sz, color, rz = 0, ry = 0, rx = 0) => {
        if (!batches.has(shape)) batches.set(shape, []);
        batches.get(shape).push([x, y, z, sx, sy, sz, color, rx, ry, rz]);
    };
    const box = (...args) => add("box", ...args);
    const cyl = (...args) => add("cyl", ...args);
    const ball = (...args) => add("ball", ...args);
    const cone = (...args) => add("cone", ...args);

    // Laminated wooden pier with painted lane inlays and thick sun-bleached floating supports.
    const length = 170;
    const center = -73;
    box(0, -0.45, center, 2 * HALF_WIDTH + 0.8, 0.85, length, colors.wood);
    for (let plank = 0; plank < 68; plank++) {
        const z = 10.8 - 2.5 * plank;
        box(
            0,
            -0.063,
            z,
            HALF_WIDTH * 2,
            0.12,
            2.47,
            [0xf3c38d, 0xf6cb97, 0xf9cf9c, 0xf1be8b][plank % 4]
        );
    }
    for (let lane = 0; lane <= 6; lane++) {
        const x = -HALF_WIDTH + lane * LANE;
        const edge = lane === 0 || lane === 6;
        box(
            x,
            0.015,
            center,
            edge ? 0.23 : 0.065,
            0.022,
            length,
            edge ? colors.coral : colors.cream
        );
    }
    for (let lane = 0; lane < 6; lane++) {
        const x = laneX(lane);
        for (const z of [0, -34, -64, -94, -120]) {
            box(x - 0.185, 0.035, z, 0.13, 0.02, 0.68, colors.white, 0, -0.62);
            box(x + 0.185, 0.036, z, 0.13, 0.02, 0.68, colors.white, 0, 0.62);
        }
    }
    for (const z of [START - 0.6, FINISH]) {
        for (let i = 0; i < 24; i++) {
            const x = -HALF_WIDTH + ((i + 0.5) * HALF_WIDTH) / 12;
            for (let j = 0; j < 2; j++) {
                box(
                    x,
                    0.043,
                    z + j * 0.52,
                    HALF_WIDTH / 12,
                    0.026,
                    0.52,
                    (i + j) % 2 ? colors.cream : colors.ink
                );
            }
        }
    }

    // Coral pinstripes, wound wooden spools and lane gates carry the ribbon theme into the obstacles.
    for (const obstacle of HURDLES) {
        const { z } = obstacle;
        for (let lane = 0; lane < 6; lane++) {
            if (isOpen(lane, obstacle)) {
                const x = laneX(lane);
                box(
                    x - 0.3,
                    0.036,
                    z,
                    0.11,
                    0.035,
                    0.96,
                    colors.dark,
                    0,
                    -0.65
                );
                box(x + 0.3, 0.036, z, 0.11, 0.035, 0.96, colors.dark, 0, 0.65);
                continue;
            }
            const x = laneX(lane);
            box(x, 0.61, z, LANE - 0.09, 0.22, 0.115, colors.coral);
            for (let stripe = -2; stripe <= 2; stripe++) {
                box(
                    x + stripe * 0.45,
                    0.61,
                    z + 0.06,
                    0.16,
                    0.21,
                    0.014,
                    colors.cream,
                    -0.24
                );
            }
        }
        for (let n = 0; n <= 6; n++) {
            const x = (n - 3) * LANE;
            cyl(x, 0.32, z, 0.14, 0.62, 0.14, colors.wood);
            cyl(x, 0.62, z, 0.22, 0.26, 0.22, colors.gold);
            ball(x, 0.79, z, 0.25, 0.22, 0.25, colors.cream);
        }
    }
    for (let i = 0; i <= 17; i++) {
        const z = 9 - i * 9.5;
        for (const side of [-1, 1]) {
            const x = side * (HALF_WIDTH + 0.38);
            box(x, -0.62, z, 0.65, 2.8, 0.78, colors.wood);
            box(x, 0.57, z, 0.72, 0.26, 0.85, colors.cream);
            if (i < 17) {
                box(x, 0.43, z - 4.75, 0.12, 0.09, 9.5, colors.cream);
                box(x, 0.15, z - 4.75, 0.09, 0.045, 9.5, colors.wood);
            }
            if (i % 3 === 1) {
                cyl(x, 1.7, z, 0.13, 3.5, 0.13, colors.ink);
                ball(x, 3.52, z, 0.28, 0.29, 0.28, colors.gold);
                add(
                    "pennant",
                    x + side * 0.48,
                    3.15,
                    z,
                    1.02,
                    0.68,
                    0.28,
                    i % 2 ? colors.coral : colors.blue,
                    side * 0.22,
                    side * 0.29
                );
            }
        }
    }

    function gate(z, finish) {
        for (const side of [-1, 1]) {
            const x = side * (HALF_WIDTH + 0.53);
            cyl(x, 2.8, z, 0.49, 5.65, 0.49, colors.cream);
            for (let k = 0; k < 6; k++)
                cyl(
                    x,
                    0.48 + k * 0.95,
                    z,
                    0.504,
                    0.37,
                    0.504,
                    finish ? colors.coral : colors.blue
                );
            ball(x, 5.72, z, 0.8, 0.8, 0.8, colors.gold);
        }
        const span = HALF_WIDTH * 2 + 1;
        box(0, 5.05, z, span, 0.13, 0.15, colors.ink);
        for (let i = 0; i < 17; i++) {
            const fraction = i / 16;
            const x = (fraction - 0.5) * (span - 0.7);
            const sag = 0.3 * Math.sin(fraction * Math.PI);
            add(
                "pennant",
                x,
                4.72 - sag,
                z,
                0.85,
                0.7,
                0.33,
                [colors.coral, colors.gold, colors.cream, colors.mint][i % 4]
            );
            if (sag > 0.04)
                box(
                    x,
                    4.99 - sag * 0.5,
                    z,
                    0.025,
                    sag + 0.08,
                    0.025,
                    colors.ink
                );
        }
    }
    gate(START + 3.3, false);
    gate(FINISH, true);

    // Low tide along the boardwalk. Broad piled silhouettes frame the vanishing point.
    box(0, -2.34, -68, 105, 0.24, 240, colors.sea);
    for (let i = 0; i < 54; i++) {
        const side = i % 2 ? -1 : 1;
        const z = 16 - ((i * 37) % 186);
        const x = side * (11.5 + ((i * 17) % 28));
        box(
            x,
            -2.19,
            z,
            1.6 + (i % 4),
            0.035,
            0.11,
            i % 3 ? 0x9cdbd2 : 0xc1e7d8,
            0,
            0.13
        );
    }

    function lighthouse(x, z, scale) {
        const s = scale;
        const y = -2.2;
        const component = (fn, lift, w, h, d, color) =>
            fn(x, y + lift * s, z, w * s, h * s, d * s, color);
        component(ball, -0.2, 9, 3.9, 7, colors.wood);
        component(ball, 0.38, 8.8, 3.1, 6.8, colors.mint);
        component(cyl, 4.6, 2.4, 6.5, 2.4, colors.cream);
        for (let i = 0; i < 3; i++)
            component(cyl, 2.5 + i * 2.1, 2.42, 0.76, 2.42, colors.coral);
        component(cyl, 7.81, 3.1, 0.32, 3.1, colors.ink);
        component(cyl, 8.55, 1.9, 1.44, 1.9, colors.gold);
        component(cone, 9.96, 3.2, 1.5, 3.2, colors.red);
        component(ball, 10.8, 0.39, 0.46, 0.39, colors.gold);
    }
    lighthouse(-18, -37, 0.85);
    lighthouse(20, -106, 1.2);
    lighthouse(-22, -167, 1.55);

    // Fixed windmill towers plus separately batched revolving blades.
    const mills = [];
    for (const [x, z, s] of [
        [19, -14, 0.94],
        [-17, -76, 1.18],
        [19, -145, 1.38],
    ]) {
        ball(x, -1.88, z, 7 * s, 2.8 * s, 6 * s, colors.mint);
        cyl(x, 0.55 * s, z, 1.75 * s, 4.2 * s, 1.75 * s, colors.cream);
        cone(x, 3.1 * s, z, 2.7 * s, 1.5 * s, 2.7 * s, colors.coral);
        ball(
            x,
            2.4 * s,
            z + 0.98 * s,
            0.58 * s,
            0.58 * s,
            0.55 * s,
            colors.gold
        );
        mills.push([x, 2.4 * s, z + 0.9 * s, s]);
    }

    const meshes = [];
    for (const [shape, instances] of batches) {
        const mesh = new T.InstancedMesh(
            geometries[shape],
            material,
            instances.length
        );
        let index = 0;
        for (const [x, y, z, sx, sy, sz, color, rx, ry, rz] of instances) {
            dummy.position.set(x, y, z);
            dummy.rotation.set(rx, ry, rz);
            dummy.scale.set(sx, sy, sz);
            dummy.updateMatrix();
            mesh.setMatrixAt(index, dummy.matrix);
            mesh.setColorAt(index++, paint.setHex(color));
        }
        mesh.computeBoundingSphere();
        meshes.push(mesh);
        stage.add(mesh);
    }

    const blades = new T.InstancedMesh(
        geometries.box,
        material,
        mills.length * 4
    );
    blades.frustumCulled = false;
    for (let i = 0; i < blades.count; i++)
        blades.setColorAt(i, paint.setHex(i % 2 ? colors.gold : colors.cream));
    meshes.push(blades);
    stage.add(blades);
    function update(round) {
        for (let i = 0; i < mills.length; i++) {
            const [x, y, z, s] = mills[i];
            for (let blade = 0; blade < 4; blade++) {
                const angle =
                    (round?.elapsed || 0) * 0.7 + i + (blade * Math.PI) / 2;
                dummy.position.set(
                    x - Math.sin(angle) * 1.23 * s,
                    y + Math.cos(angle) * 1.23 * s,
                    z
                );
                dummy.rotation.set(0, 0, angle - 0.13);
                dummy.scale.set(0.48 * s, 2.06 * s, 0.16 * s);
                dummy.updateMatrix();
                blades.setMatrixAt(i * 4 + blade, dummy.matrix);
            }
        }
        blades.instanceMatrix.needsUpdate = true;
    }
    update();
    return {
        update,
        dispose() {
            for (const mesh of meshes) {
                stage.remove(mesh);
                mesh.dispose();
            }
            for (const geometry of Object.values(geometries))
                geometry.dispose();
            material.dispose();
        },
    };
}

export const ribbon = {
    id: "ribbon",
    title: "Ribbon Run",
    instruction:
        "Steer through the gaps or jump the ribbons. Hold forward to sprint.",
    duration: DURATION,
    spawn,
    init,
    step,
    view,
    camera,
};
