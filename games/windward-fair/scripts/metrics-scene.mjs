import * as THREE from "three";
import { performance } from "node:perf_hooks";
import { createAvatar } from "../src/avatar.js";
import { createEngine, GAMES } from "../src/engine.js";
import { createPlaza } from "../src/plaza.js";

// These are single-pass stage + six fallback avatar ceilings. Native VRM models,
// dynamic shadows, post effects, screen resolution and page UI belong to the browser run.
const BUDGETS = {
    lobby: { drawCalls: 28, triangles: 140000 },
    ribbon: { drawCalls: 22, triangles: 130000 },
    bells: { drawCalls: 28, triangles: 145000 },
    kites: { drawCalls: 36, triangles: 145000 },
};
const round = (n) => Math.round(n * 1000) / 1000;

function drawCost(root, capacity) {
    let calls = 0,
        triangles = 0,
        instances = 0;
    root.traverseVisible((object) => {
        if (!object.isMesh) return;
        const geo = object.geometry;
        const items = Math.min(
            geo.drawRange.count,
            (geo.index ?? geo.attributes.position).count
        );
        const count = !object.isInstancedMesh
            ? 1
            : capacity
            ? object.instanceMatrix.count
            : object.count;
        if (!count) return;
        if (object.isInstancedMesh) instances += count;
        if (Array.isArray(object.material)) {
            for (const group of geo.groups) {
                if (!object.material[group.materialIndex]?.visible) continue;
                calls += 1;
                triangles += (Math.min(group.count, items) * count) / 3;
            }
        } else if (object.material.visible) {
            calls += 1;
            triangles += (items * count) / 3;
        }
    });
    return { drawCalls: calls, triangles: Math.ceil(triangles), instances };
}

function watchDisposal(scene) {
    const expected = new Map();
    const freed = new Set();
    const memory = new Set();
    function watch(object, kind) {
        if (!object || expected.has(object)) return;
        expected.set(object, kind);
        object.addEventListener("dispose", () => freed.add(object));
    }
    function buffer(attribute) {
        const array = (attribute?.data ?? attribute)?.array;
        if (array) memory.add(array.buffer);
    }
    scene.traverse((mesh) => {
        if (!mesh.isMesh) return;
        watch(mesh.geometry, "geometry");
        for (const attribute of Object.values(mesh.geometry.attributes))
            buffer(attribute);
        buffer(mesh.geometry.index);
        const materials = [].concat(mesh.material);
        for (const mat of materials) {
            watch(mat, "material");
            for (const value of Object.values(mat))
                if (value?.isTexture) watch(value, "texture");
        }
        if (mesh.isInstancedMesh) {
            watch(mesh, "instanceBuffers");
            buffer(mesh.instanceColor);
            buffer(mesh.instanceMatrix);
        }
        if (mesh.isSkinnedMesh) {
            mesh.skeleton.computeBoneTexture();
            watch(mesh.skeleton.boneTexture, "boneTexture");
        }
    });
    return () => {
        const missing = {};
        for (const [obj, kind] of expected)
            if (!freed.has(obj)) missing[kind] = (missing[kind] ?? 0) + 1;
        return {
            tracked: expected.size,
            disposed: freed.size,
            missing,
            geometryAndInstanceBytes: [...memory].reduce(
                (sum, b) => sum + b.byteLength,
                0
            ),
        };
    };
}

export function evaluateScene(id, samples, check) {
    const engine = createEngine(17);
    for (let n = 0; n < 6; n++) engine.join("guest-" + n, "Guest " + (n + 1));
    const lobby = engine.snapshot();
    const spawn =
        id === "lobby" ? lobby : samples.find((s) => s.phase === "playing");
    const stage = new THREE.Group(),
        scene = new THREE.Scene();
    scene.add(stage);
    const before = performance.now();
    const view =
        id === "lobby"
            ? createPlaza(THREE, stage)
            : GAMES[id].view(THREE, stage);
    const characters = spawn.players.map((player) => {
        const model = createAvatar(THREE, player.color, player.index);
        scene.add(model.root);
        return model;
    });
    const buildMs = performance.now() - before;
    const disposal = watchDisposal(scene);
    const capacity = drawCost(scene, true);
    let peakDrawCalls = 0,
        peakTriangles = 0,
        allFinite = true;
    const times = [];
    let frame = 0;
    // Cycle the actual round's sampled poses. The timings are for animation and
    // world-matrix propagation on the CPU, without culling/draw submission on a GPU.
    for (let pass = 0; pass < 4; pass++) {
        const states =
            id === "lobby"
                ? Array(60).fill(spawn)
                : samples.filter((s) => s.phase === "playing");
        for (const snap of states) {
            frame++;
            const clock = id === "lobby" ? frame / 60 : snap.round.elapsed;
            const begin = performance.now();
            if (id === "lobby") view.update(clock, 1 / 60);
            else view.update(snap.round, snap.players, 1 / 60);
            characters.forEach((model, i) => {
                const p = snap.players[i];
                model.root.position.set(p.x, p.y, p.z);
                model.root.rotation.y = p.facing;
                model.update(p, 1 / 60, clock);
            });
            scene.updateMatrixWorld();
            if (pass > 0) times.push(performance.now() - begin);
            if (pass === 0) {
                scene.traverse((o) => {
                    if (!o.matrixWorld.elements.every(Number.isFinite))
                        allFinite = false;
                });
                const observed = drawCost(scene, false);
                peakDrawCalls = Math.max(peakDrawCalls, observed.drawCalls);
                peakTriangles = Math.max(peakTriangles, observed.triangles);
            }
        }
    }
    const limits = BUDGETS[id];
    check(
        capacity.drawCalls <= limits.drawCalls,
        id + " single-pass submitted draw ceiling"
    );
    check(
        capacity.triangles <= limits.triangles,
        id + " single-pass triangle ceiling including pooled effects"
    );
    check(
        allFinite,
        id + " finite character and scenery transforms across sampled play"
    );
    for (const c of characters) c.dispose();
    view.dispose();
    const resources = disposal();
    check(
        resources.disposed === resources.tracked,
        id +
            " releases scene geometry, materials, instance buffers and bone textures"
    );
    times.sort((a, b) => a - b);
    return {
        capacity,
        peakSample: { drawCalls: peakDrawCalls, triangles: peakTriangles },
        limits,
        resources,
        cpuBuildMs: round(buildMs),
        cpuUpdateMedianMs: round(times[Math.floor(times.length * 0.5)]),
        cpuUpdateP95Ms: round(times[Math.floor(times.length * 0.95)]),
    };
}
