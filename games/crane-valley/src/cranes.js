// The paper cranes: the thing to catch. They hang in the air along the
// route in short strings that draw a line to steer along (a swerve round
// the pagoda, a dive down the shrine's gates, a climb out of the gorge).
// Caught ones join a trail behind the plane and fly with it to the end.
// One instanced mesh; wings flap in the vertex shader.
import * as THREE from "three/webgpu";
import {
    Fn,
    abs,
    float,
    instanceIndex,
    positionGeometry,
    positionLocal,
    sin,
    smoothstep,
    vertexColor,
} from "three/tsl";
import { Builder, at } from "./geo.js";
import { U } from "./materials.js";
import { PAINT } from "./paint.js";
import { FINISH_BEFORE, START_AT, clamp } from "./route.js";

function craneGeometry() {
    const b = new Builder();
    const tri = (a, c, d) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(
                [...a, ...c, ...d, ...a, ...d, ...c],
                3,
            ),
        );
        g.computeVertexNormals();
        return g;
    };
    const W = 0xffffff;
    // Body: a folded diamond, nose forward (-z).
    b.add(tri([0, 0.35, 0], [-0.28, 0, -0.1], [0.28, 0, -0.1]), null, W, {
        shade: 1,
    });
    b.add(tri([0, 0.35, 0], [0.28, 0, -0.1], [0, -0.05, 0.6]), null, W, {
        shade: 0.92,
    });
    b.add(tri([0, 0.35, 0], [0, -0.05, 0.6], [-0.28, 0, -0.1]), null, W, {
        shade: 0.86,
    });
    // Neck and head, tail.
    b.add(
        tri([0, 0.05, -0.15], [0, 0.95, -0.75], [0.06, 0.1, -0.05]),
        null,
        W,
        { shade: 0.95 },
    );
    b.add(tri([0, 0.95, -0.75], [0, 0.82, -0.98], [0.04, 0.9, -0.7]), null, W, {
        shade: 0.9,
    });
    b.add(tri([0, 0.05, 0.4], [0, 0.85, 1.0], [0.06, 0.1, 0.3]), null, W, {
        shade: 0.95,
    });
    // Wings: big triangles out to the sides (|x| > 0.3 flaps).
    for (const s of [-1, 1]) {
        b.add(
            tri([0, 0.3, -0.15], [s * 1.5, 0.45, 0.25], [0, 0.3, 0.35]),
            null,
            W,
            { shade: 1.0 },
        );
    }
    return b.geometry();
}

const COUNT = 30;

/** Strings of cranes: [start s, n, from offset [x,y], to offset [x,y]]. */
function layout(route, land) {
    const strings = [];
    const end = route.length - FINISH_BEFORE - 40;
    const zones = [
        "lake",
        "gorge",
        "terraces",
        "village",
        "shrine",
        "bamboo",
        "pass",
    ];
    // Hand-picked shapes per zone, then filled evenly to COUNT.
    const plan = {
        lake: [[0.45, 3, [-14, -6], [12, -8]]],
        gorge: [
            [0.2, 3, [10, 0], [-10, -6]],
            [0.75, 3, [-8, -10], [8, 4]],
        ],
        terraces: [
            [0.3, 3, [-16, -4], [-2, -12]],
            [0.8, 3, [14, -10], [16, 4]],
        ],
        village: [
            [0.25, 3, [0, -14], [-12, -14]],
            [0.7, 3, [-18, -4], [-10, -16]],
        ],
        shrine: [[0.35, 3, [10, -12], [16, -8]]],
        bamboo: [[0.4, 3, [-8, 0], [8, 0]]],
        pass: [[0.4, 3, [0, 0], [0, 12]]],
    };
    for (const zone of zones) {
        const span = route.zoneSpan(zone);
        if (!span) continue;
        const [a, b] = span;
        for (const [t, n, from, to] of plan[zone]) {
            const s0 = Math.max(START_AT + 160, a + (b - a) * t);
            for (let i = 0; i < n; i++) {
                const k = n === 1 ? 0 : i / (n - 1);
                const s = Math.min(end, s0 + i * 16);
                strings.push({
                    s,
                    x: from[0] + (to[0] - from[0]) * k,
                    y: from[1] + (to[1] - from[1]) * k,
                });
            }
        }
    }
    // Clamp each crane into the corridor and above the ground.
    const r = {};
    return strings.slice(0, COUNT).map((c, i) => {
        route.at(c.s, r);
        const x = clamp(c.x, -r.lane * 0.85, r.lane * 0.85);
        const wx = r.x + r.rx * x,
            wz = r.z + r.rz * x;
        const ground = Math.max(land.height(wx, wz), land.waterLevel(c.s));
        const y = Math.max(c.y, ground + 6 - r.y);
        return {
            ...c,
            x,
            y,
            i,
            color: PAINT.craneColors[i % PAINT.craneColors.length],
        };
    });
}

export function buildCranes({ route, land }) {
    const list = layout(route, land);
    const geometry = craneGeometry();
    const mat = new THREE.MeshLambertNodeMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
    });
    mat.colorNode = vertexColor();
    mat.emissiveNode = vertexColor().mul(0.18);
    mat.positionNode = Fn(() => {
        // Instancing is applied before this: weights come from the raw
        // geometry, the flap moves the (level) crane's wing tips up and down.
        const p = positionLocal.toVar();
        const gx = abs(positionGeometry.x);
        const wing = smoothstep(0.25, 1.5, gx);
        const phase = float(instanceIndex).mul(1.9);
        const flap = sin(U.time.mul(7).add(phase)).mul(0.9);
        p.y.addAssign(flap.mul(wing).mul(gx).mul(1.0));
        return p;
    })();
    const mesh = new THREE.InstancedMesh(geometry, mat, list.length);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    list.forEach((it, i) => mesh.setColorAt(i, c.set(it.color)));
    const r = {};
    const items = list.map((it) => {
        route.at(it.s, r);
        return {
            ...it,
            base: new THREE.Vector3(
                r.x + r.rx * it.x,
                r.y + it.y,
                r.z + r.rz * it.x,
            ),
            heading: r.heading,
            pos: new THREE.Vector3(),
            caught: false,
            order: -1,
            t: 0,
        };
    });
    // Where the plane has been, for the trail of caught cranes to follow.
    const trail = [];
    let caughtCount = 0;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const look = new THREE.Vector3();
    let clock = 0;

    function reset() {
        for (const it of items) {
            it.caught = false;
            it.order = -1;
            it.t = 0;
            it.pos.copy(it.base);
        }
        caughtCount = 0;
        trail.length = 0;
    }

    /** Catch any crane the plane is near; move all cranes. Returns how many were caught now. */
    function catchNear(st, dt) {
        clock += dt;
        let now = 0;
        const p = st.pos;
        // Record the path, one point every metre or so.
        const lastT = trail[trail.length - 1];
        if (
            !lastT ||
            Math.hypot(lastT.x - p.x, lastT.y - p.y, lastT.z - p.z) > 1
        ) {
            trail.push({ x: p.x, y: p.y, z: p.z });
            if (trail.length > 400) trail.shift();
        }
        for (const it of items) {
            if (!it.caught) {
                const dx = it.pos.x - p.x,
                    dy = it.pos.y - p.y,
                    dz = it.pos.z - p.z;
                if (dx * dx + dy * dy + dz * dz < 5.5 * 5.5 && !st.doneCaught) {
                    it.caught = true;
                    it.order = caughtCount++;
                    it.t = 0;
                    now++;
                }
            }
        }
        draw(dt);
        return now;
    }

    function draw(dt) {
        items.forEach((it, i) => {
            let yaw = it.heading,
                pitch = 0,
                roll = 0,
                scale = 1.5;
            if (!it.caught) {
                // Hover: a slow bob and turn on the spot.
                it.pos.copy(it.base);
                it.pos.y += Math.sin(clock * 1.3 + i) * 0.6;
                yaw += Math.sin(clock * 0.4 + i * 2) * 0.6;
                roll = Math.sin(clock * 1.1 + i) * 0.2;
                scale = 2.6;
            } else {
                // Follow the plane's wake, each a few metres further back.
                it.t = Math.min(1, it.t + dt * 1.2);
                const back = 9 + it.order * 3.2;
                const idx = Math.max(0, trail.length - 1 - Math.round(back));
                const tp = trail[idx];
                if (tp) {
                    const wob = it.order * 1.7 + clock * 2;
                    look.set(
                        tp.x + Math.sin(wob) * 1.6,
                        tp.y + 1.2 + Math.cos(wob * 0.8) * 0.9,
                        tp.z,
                    );
                    const k = 1 - Math.exp(-dt * (3 + 6 * it.t));
                    const prevX = it.pos.x,
                        prevZ = it.pos.z,
                        prevY = it.pos.y;
                    it.pos.lerp(look, k);
                    const vx = it.pos.x - prevX,
                        vz = it.pos.z - prevZ,
                        vy = it.pos.y - prevY;
                    if (vx * vx + vz * vz > 1e-6) yaw = Math.atan2(-vx, -vz);
                    pitch = Math.atan2(vy, Math.hypot(vx, vz)) * 0.6;
                }
                scale = 1.5;
            }
            e.set(pitch, yaw, roll, "YXZ");
            q.setFromEuler(e);
            s.setScalar(scale);
            m.compose(it.pos, q, s);
            mesh.setMatrixAt(i, m);
        });
        mesh.instanceMatrix.needsUpdate = true;
    }

    reset();
    draw(0);
    return {
        mesh,
        total: items.length,
        reset() {
            reset();
            draw(0);
        },
        catchNear,
        /** The next crane not yet caught ahead of `s` (for the bot). */
        nextAhead(sNow) {
            let best = null;
            for (const it of items)
                if (!it.caught && it.s > sNow + 2 && (!best || it.s < best.s))
                    best = it;
            return best;
        },
        get caught() {
            return caughtCount;
        },
        items,
    };
}
