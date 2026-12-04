// tokens-ok-file: paint for a 3D scene.
// The air's little movements: maple leaves drifting past the camera, paper
// bursting when a crane is caught, leaves shaken out of a tree the plane
// clips, and clouds: tall ones round the valley that turn to face the
// camera, and the sea of clouds the flight ends over.
import * as THREE from "three/webgpu";
import {
    Fn,
    dot,
    float,
    fract,
    instanceIndex,
    max,
    min,
    mix,
    pow,
    sin,
    smoothstep,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import { U, col } from "./materials.js";
import { PAINT } from "./paint.js";

const TAU = Math.PI * 2;

export function createFx({ scene, route, land, random }) {
    const group = new THREE.Group();
    group.name = "fx";
    scene.add(group);

    // --- bits: leaves and paper, one pool, matrices from here.
    const bitGeo = new THREE.PlaneGeometry(0.32, 0.22);
    const bitMat = new THREE.MeshLambertNodeMaterial({
        side: THREE.DoubleSide,
    });
    const LEAVES = 46;
    const BITS = LEAVES + 140;
    const bits = new THREE.InstancedMesh(bitGeo, bitMat, BITS);
    bits.frustumCulled = false;
    bits.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(bits);
    const leafColours = [
        PAINT.maple,
        PAINT.mapleOrange,
        PAINT.ginkgo,
        PAINT.autumnRed,
    ];
    const pool = [];
    const c = new THREE.Color();
    for (let i = 0; i < BITS; i++) {
        pool.push({
            p: new THREE.Vector3(),
            v: new THREE.Vector3(),
            r: new THREE.Euler(),
            spin: new THREE.Vector3(),
            life: 0,
            kind: i < LEAVES ? "leaf" : "burst",
            scale: 1,
        });
        bits.setColorAt(i, c.set(leafColours[i % leafColours.length]));
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sv = new THREE.Vector3();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    let burstNext = LEAVES;

    function burst(at, colour, n = 22, speed = 7, leaves = false) {
        for (let k = 0; k < n; k++) {
            const i = burstNext;
            burstNext = burstNext + 1 >= BITS ? LEAVES : burstNext + 1;
            const b = pool[i];
            b.p.copy(at);
            const a = random() * TAU,
                e = random() * 2 - 0.6;
            b.v.set(
                Math.cos(a) * speed * random(),
                e * speed,
                Math.sin(a) * speed * random(),
            );
            b.r.set(random() * TAU, random() * TAU, 0);
            b.spin.set(random() * 8 - 4, random() * 8 - 4, random() * 6 - 3);
            b.life = 1.4 + random() * 0.8;
            b.scale = leaves ? 1.2 : 0.9 + random() * 0.6;
            const choices = leaves ? leafColours : PAINT.craneColors;
            bits.setColorAt(
                i,
                c.set(
                    colour && !leaves && random() < 0.5
                        ? colour
                        : choices[Math.floor(random() * choices.length)],
                ),
            );
        }
        bits.instanceColor.needsUpdate = true;
    }

    // --- clouds: soft painted quads.
    const cloudMat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    cloudMat.colorNode = Fn(() => {
        const t = uv();
        const toSun = max(dot(vec3(0, 0.2, 0).add(U.sunDir), vec3(0, 1, 0)), 0);
        const lit = mix(
            col(PAINT.cloudShade),
            col(PAINT.cloud),
            smoothstep(0.1, 0.85, t.y),
        );
        const glow = col(PAINT.sunGlow).mul(
            pow(smoothstep(0.3, 1, t.y), 2).mul(0.35),
        );
        return lit.add(glow).mul(float(1).add(toSun.mul(0.05)));
    })();
    // A cumulus from four soft lumps whose place and size come from the
    // instance, over a flat base: no texture, so nothing to alias.
    cloudMat.opacityNode = Fn(() => {
        const t = uv().sub(0.5).mul(2).toVar();
        const id = float(instanceIndex);
        const h = (k) =>
            fract(sin(id.mul(12.9898).add(k * 78.233)).mul(43758.5453));
        const d = float(9).toVar();
        for (let k = 0; k < 4; k++) {
            const cx = h(k).sub(0.5).mul(1.1);
            const cy = h(k + 4)
                .mul(0.45)
                .sub(0.35)
                .add(k === 0 ? 0.15 : 0);
            const r = h(k + 8)
                .mul(0.25)
                .add(0.32);
            d.assign(min(d, t.sub(vec2(cx, cy)).length().div(r)));
        }
        const flatBase = smoothstep(-0.75, -0.45, t.y);
        return smoothstep(1.1, 0.35, d).mul(flatBase).mul(0.85);
    })();
    const cloudGeo = new THREE.PlaneGeometry(1, 1);
    const tall = [];
    const deck = [];
    const r = {};
    // Cumulus round the valley, beyond the walls.
    for (let i = 0; i < 70; i++) {
        const s = random() * route.length;
        route.at(s, r);
        const side = (random() < 0.5 ? -1 : 1) * (380 + random() * 900);
        const x = r.x + r.rx * side,
            z = r.z + r.rz * side;
        const w = 140 + random() * 220,
            h = 80 + random() * 110;
        // The quad's foot stays above every hill under it, or the hills
        // cut hard lines through its soft edge.
        let top = -Infinity;
        for (let k = 0; k < 9; k++) {
            const a = (k / 8) * TAU,
                rr = k === 8 ? 0 : w * 0.55;
            top = Math.max(
                top,
                land.height(x + Math.cos(a) * rr, z + Math.sin(a) * rr),
            );
        }
        const y = Math.max(top + h * 0.5 + 25, r.y + 120 + random() * 220);
        tall.push({ p: new THREE.Vector3(x, y, z), w, h });
    }
    // The sea of clouds past the pass: flat sheets below the flight.
    const cl = route.zoneSpan("clouds") ?? route.zoneSpan("pass");
    if (cl) {
        for (let i = 0; i < 160; i++) {
            const s = cl[0] - 200 + random() * (cl[1] - cl[0] + 600);
            route.at(Math.min(s, route.length), r);
            const ahead = Math.max(0, s - route.length);
            const side = (random() - 0.5) * 1500;
            const x = r.x + r.rx * side + r.fx * ahead,
                z = r.z + r.rz * side + r.fz * ahead;
            deck.push({
                p: new THREE.Vector3(x, 200 + random() * 26, z),
                w: 160 + random() * 220,
                d: 120 + random() * 160,
                yaw: random() * TAU,
            });
        }
    }
    const clouds = new THREE.InstancedMesh(
        cloudGeo,
        cloudMat,
        tall.length + deck.length,
    );
    clouds.frustumCulled = false;
    clouds.renderOrder = 3;
    group.add(clouds);
    const deckMatrices = () => {
        deck.forEach((d, i) => {
            q.setFromEuler(new THREE.Euler(-Math.PI / 2, d.yaw, 0, "YXZ"));
            m.compose(d.p, q, sv.set(d.w, d.d, 1));
            clouds.setMatrixAt(tall.length + i, m);
        });
    };
    deckMatrices();

    function faceClouds(camera) {
        tall.forEach((t, i) => {
            const yaw = Math.atan2(
                camera.position.x - t.p.x,
                camera.position.z - t.p.z,
            );
            q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
            m.compose(t.p, q, sv.set(t.w, t.h, 1));
            clouds.setMatrixAt(i, m);
        });
        clouds.instanceMatrix.needsUpdate = true;
    }

    // --- ambient leaves near the camera.
    let lastCam = null;
    function update(dt, camera, st) {
        const cam = camera.position;
        const fwd = camera.getWorldDirection(sv).clone();
        const windX = -0.4,
            windZ = 0.2;
        for (let i = 0; i < BITS; i++) {
            const b = pool[i];
            if (b.kind === "leaf") {
                // Respawn leaves in a box ahead of the camera when they leave it.
                const dx = b.p.x - cam.x,
                    dy = b.p.y - cam.y,
                    dz = b.p.z - cam.z;
                const inFront = dx * fwd.x + dy * fwd.y + dz * fwd.z;
                if (
                    b.life <= 0 ||
                    inFront < -4 ||
                    dx * dx + dy * dy + dz * dz > 45 * 45
                ) {
                    const ahead = 10 + random() * 32;
                    b.p.set(
                        cam.x + fwd.x * ahead + (random() - 0.5) * 34,
                        cam.y + (random() - 0.35) * 14,
                        cam.z + fwd.z * ahead + (random() - 0.5) * 34,
                    );
                    b.v.set(
                        windX + (random() - 0.5),
                        -1 - random(),
                        windZ + (random() - 0.5),
                    );
                    b.spin.set(
                        random() * 4 - 2,
                        random() * 4 - 2,
                        random() * 3,
                    );
                    b.life = 8 + random() * 6;
                    b.scale = 0.55 + random() * 0.35;
                }
                b.v.x += Math.sin(U.time.value * 1.3 + i) * dt * 0.8;
            } else if (b.life <= 0) {
                bits.setMatrixAt(i, zero);
                continue;
            } else {
                b.v.y -= 6 * dt;
                b.v.multiplyScalar(Math.exp(-dt * 1.6));
            }
            b.life -= dt;
            b.p.addScaledVector(b.v, dt);
            b.r.x += b.spin.x * dt;
            b.r.y += b.spin.y * dt;
            b.r.z += b.spin.z * dt;
            q.setFromEuler(b.r);
            const fade = b.kind === "burst" ? Math.min(1, b.life * 2) : 1;
            m.compose(b.p, q, sv.setScalar(b.scale * fade));
            bits.setMatrixAt(i, m);
        }
        bits.instanceMatrix.needsUpdate = true;
        if (!lastCam || lastCam.distanceTo(cam) > 5) {
            faceClouds(camera);
            lastCam = cam.clone();
        }
        void st;
    }

    return {
        burst,
        update,
        dispose() {
            bits.dispose();
            clouds.dispose();
        },
    };
}
