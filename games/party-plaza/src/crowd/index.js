// Party folk: every character in the plaza drawn as one crowd. One mesh
// per level of detail (near, mid, far), each one draw for all of its
// characters; no textures, no skeleton. A character is a slot holding a few
// numbers (place, heading, state, phase, look) and the vertex shader poses,
// shapes and paints it (material.js). Each frame `update` advances the
// clocks, culls to the camera, picks each character's level by its size on
// screen and writes the three instance buffers nearest first.
//
//   const crowd = createCrowd({ THREE, scene });
//   crowd.add("p1", lookFromSeed("p1"));
//   crowd.set("p1", { x, y, z, h, speed, grounded });
//   crowd.emote("p1", "cheer", 2);
//   crowd.update(dt, camera); // once a frame, before rendering
import { uniform } from "three/tsl";
import { buildPartGeometry, LODS } from "./geometry.js";
import { createCrowdMaterial } from "./material.js";
import {
    STATES,
    STATE_NAMES,
    cadence,
    lookFromSeed,
    normalizeLook,
    packLook,
    stateFor,
    headHeight,
} from "./look.js";

export { lookFromSeed, headHeight, STATES, STATE_NAMES };

/** Character height on screen (px) at which each finer level starts. */
const LOD_PIXELS = {
    high: [150, 48],
    medium: [240, 80],
    low: [Infinity, 120],
};
const BLEND_SECONDS = 0.18;
const TIME_WRAP = 7200;

const stateId = (s) =>
    typeof s === "string"
        ? STATES[s] ?? STATES.idle
        : Math.max(0, Math.min(8, s | 0));

export function createCrowd({
    THREE,
    scene,
    max = 256,
    inkBase = 1000,
    quality = "high",
    castShadow = true,
    viewHeight = 1080,
} = {}) {
    if (inkBase + max > 2048)
        throw new Error(
            "crowd: inkBase + max must stay under 2048 (half-float ink)"
        );
    const time = uniform(0);
    const group = new THREE.Group();
    group.name = "party-folk";
    const levels = LODS.map((spec, lod) => {
        const g = buildPartGeometry(lod);
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.BufferAttribute(g.position, 3)
        );
        geometry.setAttribute("normal", new THREE.BufferAttribute(g.normal, 3));
        geometry.setAttribute("aPart", new THREE.BufferAttribute(g.aPart, 4));
        geometry.setAttribute("aLocal", new THREE.BufferAttribute(g.aLocal, 4));
        geometry.setIndex(new THREE.BufferAttribute(g.index, 1));
        const attrs = {};
        for (const name of ["iPos", "iAnim", "iAnim2", "iLook0", "iLook1"]) {
            const a = new THREE.InstancedBufferAttribute(
                new Float32Array(max * 4),
                4
            );
            a.setUsage(THREE.DynamicDrawUsage);
            geometry.setAttribute(name, a);
            attrs[name] = a;
        }
        geometry.instanceCount = 0;
        geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
        const material = createCrowdMaterial({
            time,
            inkBase,
            lod,
            shellAround: spec.shell[0],
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `party-folk-${spec.name}`;
        mesh.frustumCulled = false;
        mesh.castShadow = castShadow && lod < 2;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.visible = false;
        group.add(mesh);
        return {
            spec,
            triangles: g.triangles,
            vertices: g.vertices,
            geometry,
            material,
            mesh,
            attrs,
            slots: new Int32Array(max).fill(-1), // which slot sits at each index
            count: 0,
        };
    });
    scene?.add(group);

    const chars = new Map();
    const bySlot = new Array(max).fill(null);
    const free = [];
    for (let i = max - 1; i >= 0; i--) free.push(i);
    const frustum = new THREE.Frustum();
    const viewProj = new THREE.Matrix4();
    const sphere = new THREE.Sphere();
    const buckets = [[], [], []];
    let clock = 0;
    let thresholds = LOD_PIXELS[quality] ?? LOD_PIXELS.high;

    function add(id, look) {
        if (chars.has(id)) return chars.get(id).slot;
        const slot = free.pop();
        if (slot == null) return null;
        const l = normalizeLook(look ?? lookFromSeed(id));
        const rec = {
            id,
            slot,
            look: l,
            packed: packLook(l),
            x: 0,
            y: 0,
            z: 0,
            h: 0,
            speed: 0,
            grounded: true,
            base: STATES.idle,
            cur: STATES.idle,
            prev: STATES.idle,
            blend: 1,
            phase: 0,
            st: 0,
            land: 0,
            emote: -1,
            emoteLeft: 0,
            visible: true,
            dist: 0,
        };
        chars.set(id, rec);
        bySlot[slot] = rec;
        return slot;
    }

    function remove(id) {
        const rec = chars.get(id);
        if (!rec) return;
        chars.delete(id);
        bySlot[rec.slot] = null;
        free.push(rec.slot);
    }

    function set(id, s) {
        const rec = chars.get(id);
        if (!rec) return;
        if (s.x != null) rec.x = s.x;
        if (s.y != null) rec.y = s.y;
        if (s.z != null) rec.z = s.z;
        if (s.h != null) rec.h = s.h;
        if (s.speed != null) rec.speed = s.speed;
        if (s.grounded != null) {
            if (s.grounded && !rec.grounded) rec.land = 1;
            rec.grounded = s.grounded;
        }
        rec.base = s.state != null ? stateId(s.state) : stateFor(rec);
    }

    function emote(id, state, seconds = 2) {
        const rec = chars.get(id);
        if (!rec) return;
        rec.emote = stateId(state);
        rec.emoteLeft = seconds;
    }

    function setVisible(id, visible) {
        const rec = chars.get(id);
        if (rec) rec.visible = Boolean(visible);
    }

    function step(rec, dt) {
        if (rec.emoteLeft > 0) rec.emoteLeft -= dt;
        const busy = rec.base === STATES.jump || rec.base === STATES.knocked;
        const target = rec.emoteLeft > 0 && !busy ? rec.emote : rec.base;
        if (target !== rec.cur) {
            rec.prev = rec.blend < 0.5 ? rec.prev : rec.cur;
            rec.cur = target;
            rec.blend = 0;
            rec.st = 0;
        }
        rec.blend = Math.min(1, rec.blend + dt / BLEND_SECONDS);
        rec.st = Math.min(rec.st + dt, 1000);
        const steps = Math.max(
            cadence(rec.cur, rec.speed),
            cadence(rec.prev, rec.speed) * (1 - rec.blend)
        );
        rec.phase = (rec.phase + dt * steps) % 1;
        rec.land = Math.max(0, rec.land - dt * 5);
    }

    function write(level, i, rec) {
        const a = level.attrs;
        const o = i * 4;
        const p = a.iPos.array;
        p[o] = rec.x;
        p[o + 1] = rec.y;
        p[o + 2] = rec.z;
        p[o + 3] = rec.h;
        const n = a.iAnim.array;
        n[o] = rec.cur;
        n[o + 1] = rec.prev;
        n[o + 2] = rec.blend;
        n[o + 3] = rec.phase;
        const m = a.iAnim2.array;
        m[o] = rec.st;
        m[o + 1] = rec.speed;
        m[o + 2] = rec.land;
        m[o + 3] = rec.slot;
        if (level.slots[i] !== rec.slot) {
            level.slots[i] = rec.slot;
            const k = rec.packed;
            a.iLook0.array.set(k.subarray(0, 4), o);
            a.iLook1.array.set(k.subarray(4, 8), o);
            return true;
        }
        return false;
    }

    function flush(level, count, lookLo, lookHi) {
        level.count = count;
        level.geometry.instanceCount = count;
        level.mesh.visible = count > 0;
        if (count === 0) return;
        for (const name of ["iPos", "iAnim", "iAnim2"]) {
            const a = level.attrs[name];
            a.clearUpdateRanges();
            a.addUpdateRange(0, count * 4);
            a.needsUpdate = true;
        }
        if (lookHi >= lookLo) {
            for (const name of ["iLook0", "iLook1"]) {
                const a = level.attrs[name];
                a.clearUpdateRanges();
                a.addUpdateRange(lookLo * 4, (lookHi - lookLo + 1) * 4);
                a.needsUpdate = true;
            }
        }
    }

    function update(dt, camera, height = viewHeight) {
        dt = Math.max(0, Math.min(dt, 0.1));
        clock = (clock + dt) % TIME_WRAP;
        time.value = clock;
        camera.updateMatrixWorld();
        viewProj.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        );
        frustum.setFromProjectionMatrix(viewProj);
        const cam = camera.position;
        // Pixels per metre at one metre away.
        const ppm = camera.isPerspectiveCamera
            ? (height / 2 / Math.tan((camera.fov * Math.PI) / 360)) *
              (camera.zoom ?? 1)
            : height;
        for (const b of buckets) b.length = 0;
        for (const rec of chars.values()) {
            step(rec, dt);
            if (!rec.visible) continue;
            const hgt = rec.look.height;
            sphere.center.set(rec.x, rec.y + 0.55 * hgt, rec.z);
            sphere.radius = 0.95 * hgt;
            if (!frustum.intersectsSphere(sphere)) continue;
            const dx = rec.x - cam.x,
                dy = rec.y + 0.5 - cam.y,
                dz = rec.z - cam.z;
            rec.dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const px = (1.1 * hgt * ppm) / Math.max(rec.dist, 0.01);
            const lod = px >= thresholds[0] ? 0 : px >= thresholds[1] ? 1 : 2;
            buckets[lod].push(rec);
        }
        levels.forEach((level, lod) => {
            const list = buckets[lod];
            list.sort((a, b) => a.dist - b.dist);
            let lo = Infinity,
                hi = -1;
            for (let i = 0; i < list.length; i++) {
                if (write(level, i, list[i])) {
                    lo = Math.min(lo, i);
                    hi = i;
                }
            }
            flush(level, list.length, lo, hi);
        });
    }

    function inspect() {
        const perLod = levels.map((l) => ({
            name: l.spec.name,
            trianglesEach: l.triangles,
            verticesEach: l.vertices,
            characters: l.count,
            triangles: l.count * l.triangles,
        }));
        const visible = perLod.reduce((a, l) => a + l.characters, 0);
        return {
            characters: chars.size,
            visible,
            triangles: perLod.reduce((a, l) => a + l.triangles, 0),
            draws: levels.filter((l) => l.count > 0).length,
            shadowDraws: levels.filter((l) => l.count > 0 && l.mesh.castShadow)
                .length,
            perLod,
        };
    }

    return {
        group,
        time,
        materials: levels.map((l) => l.material),
        meshes: levels.map((l) => l.mesh),
        add,
        remove,
        set,
        emote,
        setVisible,
        update,
        inspect,
        has: (id) => chars.has(id),
        lookOf: (id) => chars.get(id)?.look ?? null,
        setQuality(q) {
            thresholds = LOD_PIXELS[q] ?? LOD_PIXELS.high;
        },
        dispose() {
            group.removeFromParent();
            for (const l of levels) {
                l.geometry.dispose();
                l.material.dispose();
            }
            chars.clear();
        },
    };
}
