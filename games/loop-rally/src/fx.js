// tokens-ok-file: paint for a 3D scene (effects colours).
// Effects, all instanced so a busy race is a handful of draw calls:
//   - puffs: toon smoke balls that swell and shrink (drifts, landings)
//   - sparks: small bright chips that fly and fall (walls)
//   - confetti: tumbling paper at the finish
//   - flames: a glowing cone behind each boosting car
import * as THREE from "three/webgpu";
import { PAINT, neon, toon } from "./materials.js";

function pool(mesh, count) {
    const items = Array.from({ length: count }, () => ({
        life: 0,
        max: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        size: 1,
        spin: new THREE.Vector3(),
        rot: new THREE.Euler(),
    }));
    let next = 0;
    return {
        mesh,
        items,
        take() {
            const it = items[next];
            next = (next + 1) % count;
            return it;
        },
    };
}

export function createFx(scene) {
    const dummy = new THREE.Object3D();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

    const puffs = pool(
        new THREE.InstancedMesh(
            new THREE.IcosahedronGeometry(1, 1),
            toon(0x8f93b8),
            160
        ),
        160
    );
    const sparks = pool(
        new THREE.InstancedMesh(
            new THREE.BoxGeometry(0.12, 0.12, 0.4),
            neon(PAINT.amber, 3),
            80
        ),
        80
    );
    const confetti = pool(
        new THREE.InstancedMesh(
            new THREE.PlaneGeometry(0.35, 0.22),
            toon(0xffffff, { side: THREE.DoubleSide }),
            300
        ),
        300
    );
    const CONFETTI = [
        PAINT.magenta,
        PAINT.cyan,
        PAINT.amber,
        PAINT.green,
        PAINT.violet,
        PAINT.white,
    ].map((c) => new THREE.Color(c));
    for (let i = 0; i < 300; i++)
        confetti.mesh.setColorAt(i, CONFETTI[i % CONFETTI.length]);
    for (const p of [puffs, sparks, confetti]) {
        p.mesh.frustumCulled = false;
        p.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < p.items.length; i++) p.mesh.setMatrixAt(i, hidden);
        scene.add(p.mesh);
    }
    puffs.mesh.castShadow = false;
    puffs.mesh.name = "puffs";

    // Boost flames: one cone per car, scaled by the game.
    const flameGeo = new THREE.ConeGeometry(0.32, 1.6, 10, 1, true)
        .rotateX(-Math.PI / 2)
        .translate(0, 0, -0.8);
    const flameMat = neon(PAINT.cyan, 2.5, {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    const flameCore = neon(PAINT.white, 3, {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });

    function flame() {
        const g = new THREE.Group();
        const outer = new THREE.Mesh(flameGeo, flameMat);
        const inner = new THREE.Mesh(flameGeo, flameCore);
        inner.scale.set(0.5, 0.5, 0.7);
        g.add(outer, inner);
        g.visible = false;
        return g;
    }

    function puff(at, { vel = null, size = 1, life = 0.8 } = {}) {
        const it = puffs.take();
        it.pos.copy(at);
        it.vel.copy(
            vel ??
                new THREE.Vector3(
                    (Math.random() - 0.5) * 2,
                    1 + Math.random(),
                    (Math.random() - 0.5) * 2
                )
        );
        it.size = size * (0.7 + Math.random() * 0.6);
        it.life = it.max = life * (0.8 + Math.random() * 0.4);
    }
    function spark(at, dir) {
        for (let k = 0; k < 6; k++) {
            const it = sparks.take();
            it.pos.copy(at);
            it.vel
                .copy(dir)
                .multiplyScalar(6 + Math.random() * 8)
                .add(
                    new THREE.Vector3(
                        (Math.random() - 0.5) * 8,
                        3 + Math.random() * 5,
                        (Math.random() - 0.5) * 8
                    )
                );
            it.life = it.max = 0.35 + Math.random() * 0.3;
        }
    }
    function burstConfetti(at, up) {
        for (let k = 0; k < 140; k++) {
            const it = confetti.take();
            it.pos
                .copy(at)
                .add(
                    new THREE.Vector3(
                        (Math.random() - 0.5) * 14,
                        2 + Math.random() * 3,
                        (Math.random() - 0.5) * 14
                    )
                );
            it.vel
                .set(
                    (Math.random() - 0.5) * 6,
                    8 + Math.random() * 10,
                    (Math.random() - 0.5) * 6
                )
                .addScaledVector(up, 2);
            it.spin.set(
                Math.random() * 8,
                Math.random() * 8,
                Math.random() * 8
            );
            it.life = it.max = 3 + Math.random() * 2;
        }
    }

    function update(dt) {
        let i = 0;
        for (const it of puffs.items) {
            if (it.life > 0) {
                it.life -= dt;
                it.pos.addScaledVector(it.vel, dt);
                it.vel.multiplyScalar(1 - dt * 2);
                const t = 1 - it.life / it.max;
                const s =
                    it.size *
                    Math.sin(Math.min(1, t * 1.15) * Math.PI) *
                    (0.6 + t * 0.8);
                dummy.position.copy(it.pos);
                dummy.scale.setScalar(Math.max(0.001, s));
                dummy.rotation.set(0, 0, 0);
                dummy.updateMatrix();
                puffs.mesh.setMatrixAt(i, it.life > 0 ? dummy.matrix : hidden);
            } else puffs.mesh.setMatrixAt(i, hidden);
            i++;
        }
        puffs.mesh.instanceMatrix.needsUpdate = true;
        i = 0;
        for (const it of sparks.items) {
            if (it.life > 0) {
                it.life -= dt;
                it.vel.y -= 25 * dt;
                it.pos.addScaledVector(it.vel, dt);
                dummy.position.copy(it.pos);
                dummy.lookAt(it.pos.clone().add(it.vel));
                dummy.scale.setScalar(it.life / it.max);
                dummy.updateMatrix();
                sparks.mesh.setMatrixAt(i, dummy.matrix);
            } else sparks.mesh.setMatrixAt(i, hidden);
            i++;
        }
        sparks.mesh.instanceMatrix.needsUpdate = true;
        i = 0;
        for (const it of confetti.items) {
            if (it.life > 0) {
                it.life -= dt;
                it.vel.y -= 9 * dt;
                it.vel.multiplyScalar(1 - dt * 1.5);
                it.pos.addScaledVector(it.vel, dt);
                it.rot.x += it.spin.x * dt;
                it.rot.y += it.spin.y * dt;
                it.rot.z += it.spin.z * dt;
                dummy.position.copy(it.pos);
                dummy.rotation.copy(it.rot);
                dummy.scale.setScalar(Math.min(1, it.life));
                dummy.updateMatrix();
                confetti.mesh.setMatrixAt(i, dummy.matrix);
            } else confetti.mesh.setMatrixAt(i, hidden);
            i++;
        }
        confetti.mesh.instanceMatrix.needsUpdate = true;
    }

    return {
        puff,
        spark,
        confetti: burstConfetti,
        flame,
        update,
        dispose() {
            for (const p of [puffs, sparks, confetti]) {
                p.mesh.geometry.dispose();
                p.mesh.material.dispose();
                scene.remove(p.mesh);
            }
            flameGeo.dispose();
            flameMat.dispose();
            flameCore.dispose();
        },
    };
}
