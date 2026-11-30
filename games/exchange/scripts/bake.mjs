// Bakes the hall's light into src/assets/lightmap.png, on the CPU, offline.
//
//   node scripts/bake.mjs [--quick]
//
// The hall is lit by its ceiling panels and its screens (src/room.js).
// For each texel of each quad: the light reaching it straight from every
// panel and screen (sampled, with shadows), then two bounces gathered by
// tracing rays to the rest of the hall. A white room is mostly bounce
// light, which is what makes it look soft. Ray casts use a BVH; the texels
// are shared out to one worker per core.
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { cpus } from "node:os";
import {
    Worker,
    isMainThread,
    parentPort,
    workerData,
} from "node:worker_threads";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { PNG } from "pngjs";
import { ATLAS, hallQuads } from "../src/room.js";

/** What the game multiplies the lightmap by (src/hall.js reads it too). */
export const SCALE = 2;
const here = dirname(fileURLToPath(import.meta.url));
const quick = process.argv.includes("--quick") || workerData?.quick;
const SAMPLES = {
    emitter: quick ? 2 : 6,
    bounce: quick ? 24 : 96,
    bounce2: quick ? 12 : 48,
};

const quads = hallQuads();
const emitters = quads.filter((q) => q.emit);

/** One triangle mesh of every quad, with a BVH; triangle i is quad i >> 1. */
function buildBVH() {
    const positions = new Float32Array(quads.length * 18);
    quads.forEach((q, i) => {
        const p = (s, t) => [
            q.o[0] + q.u[0] * s + q.v[0] * t,
            q.o[1] + q.u[1] * s + q.v[1] * t,
            q.o[2] + q.u[2] * s + q.v[2] * t,
        ];
        const corners = [p(0, 0), p(1, 0), p(1, 1), p(0, 0), p(1, 1), p(0, 1)];
        positions.set(corners.flat(), i * 18);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return new MeshBVH(geometry, { indirect: false });
}

/** Every texel to light: which quad, where, facing where. */
function texels() {
    const list = [];
    quads.forEach((q, qi) => {
        if (!q.lit) return;
        const [rx, ry, rw, rh] = q.rect;
        for (let j = 0; j < rh; j++)
            for (let i = 0; i < rw; i++) {
                const s = (i + 0.5) / rw,
                    t = (j + 0.5) / rh;
                list.push(qi, rx + i, ry + j, s, t);
            }
    });
    return Float64Array.from(list);
}

// ------------------------------------------------------------------ worker

function work() {
    const bvh = buildBVH();
    const { start, end, list, irradiance, previous, pass } = workerData;
    const out = new Float32Array(irradiance);
    const prev = previous ? new Float32Array(previous) : null;
    const T = new Float64Array(list);
    const ray = new THREE.Ray();
    let seed = 1 + start * 7919;
    const random = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return ((seed >>> 0) % 1_000_000) / 1_000_000;
    };
    const point = new THREE.Vector3(),
        normal = new THREE.Vector3(),
        dir = new THREE.Vector3(),
        target = new THREE.Vector3(),
        tangent = new THREE.Vector3(),
        bitangent = new THREE.Vector3();
    const visible = (from, to, distance) => {
        ray.origin.copy(from);
        ray.direction.copy(to);
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, distance - 0.02);
        return !hit;
    };
    /** The irradiance stored at a point on quad qi (nearest texel). */
    const lookup = (qi, p, field) => {
        const q = quads[qi];
        if (!q.lit) return null;
        const d = [p.x - q.o[0], p.y - q.o[1], p.z - q.o[2]];
        const s = (d[0] * q.u[0] + d[1] * q.u[1] + d[2] * q.u[2]) / (q.w * q.w);
        const t = (d[0] * q.v[0] + d[1] * q.v[1] + d[2] * q.v[2]) / (q.h * q.h);
        const [rx, ry, rw, rh] = q.rect;
        const i = Math.min(rw - 1, Math.max(0, Math.floor(s * rw)));
        const j = Math.min(rh - 1, Math.max(0, Math.floor(t * rh)));
        const k = ((ry + j) * ATLAS + rx + i) * 3;
        return [field[k], field[k + 1], field[k + 2]];
    };
    for (let n = start; n < end; n++) {
        const qi = T[n * 5],
            x = T[n * 5 + 1],
            y = T[n * 5 + 2],
            s = T[n * 5 + 3],
            t = T[n * 5 + 4];
        const q = quads[qi];
        normal.fromArray(q.n);
        point
            .set(
                q.o[0] + q.u[0] * s + q.v[0] * t,
                q.o[1] + q.u[1] * s + q.v[1] * t,
                q.o[2] + q.u[2] * s + q.v[2] * t
            )
            .addScaledVector(normal, 0.01);
        const k = (y * ATLAS + x) * 3;
        const e = [0, 0, 0];
        if (pass === 0) {
            // Straight from the emitters, stratified over each.
            for (const em of emitters) {
                const side = Math.round(Math.sqrt(SAMPLES.emitter * 2));
                const count = side * side;
                const area = em.w * em.h;
                for (let a = 0; a < side; a++)
                    for (let b = 0; b < side; b++) {
                        const u = (a + random()) / side,
                            v = (b + random()) / side;
                        target.set(
                            em.o[0] + em.u[0] * u + em.v[0] * v,
                            em.o[1] + em.u[1] * u + em.v[1] * v,
                            em.o[2] + em.u[2] * u + em.v[2] * v
                        );
                        dir.subVectors(target, point);
                        const d2 = dir.lengthSq();
                        const d = Math.sqrt(d2);
                        dir.divideScalar(d);
                        const cr = dir.dot(normal);
                        const ce = -(
                            dir.x * em.n[0] +
                            dir.y * em.n[1] +
                            dir.z * em.n[2]
                        );
                        if (cr <= 0 || ce <= 0) continue;
                        if (!visible(point, dir, d)) continue;
                        const g = (cr * ce * area) / (d2 * count);
                        e[0] += em.emit[0] * g;
                        e[1] += em.emit[1] * g;
                        e[2] += em.emit[2] * g;
                    }
            }
        } else {
            // Gather what the rest of the hall sends back (cosine rays).
            const rays = pass === 1 ? SAMPLES.bounce : SAMPLES.bounce2;
            tangent
                .set(
                    Math.abs(normal.x) > 0.9 ? 0 : 1,
                    Math.abs(normal.x) > 0.9 ? 1 : 0,
                    0
                )
                .cross(normal)
                .normalize();
            bitangent.crossVectors(normal, tangent);
            for (let r = 0; r < rays; r++) {
                const u1 = random(),
                    u2 = random();
                const radius = Math.sqrt(u1),
                    phi = 2 * Math.PI * u2;
                dir.set(0, 0, 0)
                    .addScaledVector(tangent, radius * Math.cos(phi))
                    .addScaledVector(bitangent, radius * Math.sin(phi))
                    .addScaledVector(normal, Math.sqrt(1 - u1));
                ray.origin.copy(point);
                ray.direction.copy(dir);
                const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
                if (!hit) continue;
                const hq = quads[hit.faceIndex >> 1];
                // Emitters are counted directly; only light bounced off
                // the front of a lit quad comes back.
                if (!hq.lit) continue;
                if (dir.x * hq.n[0] + dir.y * hq.n[1] + dir.z * hq.n[2] > 0)
                    continue;
                const there = lookup(hit.faceIndex >> 1, hit.point, prev);
                if (!there) continue;
                e[0] += (hq.albedo[0] * there[0]) / rays;
                e[1] += (hq.albedo[1] * there[1]) / rays;
                e[2] += (hq.albedo[2] * there[2]) / rays;
            }
        }
        out[k] = e[0];
        out[k + 1] = e[1];
        out[k + 2] = e[2];
    }
    parentPort.postMessage("done");
}

// -------------------------------------------------------------------- main

async function pass(list, count, number, previous) {
    const irradiance = new SharedArrayBuffer(ATLAS * ATLAS * 3 * 4);
    const threads = Math.max(1, cpus().length);
    const per = Math.ceil(count / threads);
    await Promise.all(
        Array.from(
            { length: threads },
            (_, i) =>
                new Promise((done, fail) => {
                    const worker = new Worker(fileURLToPath(import.meta.url), {
                        workerData: {
                            start: i * per,
                            end: Math.min(count, (i + 1) * per),
                            list: list.buffer,
                            irradiance,
                            previous,
                            pass: number,
                            quick,
                        },
                    });
                    worker.on("message", done);
                    worker.on("error", fail);
                })
        )
    );
    return irradiance;
}

/** Soften the noise inside each quad's rectangle, then fill its padding. */
function finish(field) {
    const out = new Float32Array(field);
    for (const q of quads) {
        if (!q.lit) continue;
        const [rx, ry, rw, rh] = q.rect;
        for (let j = 0; j < rh; j++)
            for (let i = 0; i < rw; i++) {
                const sum = [0, 0, 0];
                let weight = 0;
                for (let b = -2; b <= 2; b++)
                    for (let a = -2; a <= 2; a++) {
                        const ii = i + a,
                            jj = j + b;
                        if (ii < 0 || jj < 0 || ii >= rw || jj >= rh) continue;
                        const w = 1 / (1 + a * a + b * b);
                        const k = ((ry + jj) * ATLAS + rx + ii) * 3;
                        sum[0] += field[k] * w;
                        sum[1] += field[k + 1] * w;
                        sum[2] += field[k + 2] * w;
                        weight += w;
                    }
                const k = ((ry + j) * ATLAS + rx + i) * 3;
                out[k] = sum[0] / weight;
                out[k + 1] = sum[1] / weight;
                out[k + 2] = sum[2] / weight;
            }
        // Padding: copy the nearest edge texel out two texels each way.
        for (let j = -2; j < rh + 2; j++)
            for (let i = -2; i < rw + 2; i++) {
                if (i >= 0 && j >= 0 && i < rw && j < rh) continue;
                const x = rx + i,
                    y = ry + j;
                if (x < 0 || y < 0 || x >= ATLAS || y >= ATLAS) continue;
                const ci = Math.min(rw - 1, Math.max(0, i)),
                    cj = Math.min(rh - 1, Math.max(0, j));
                const from = ((ry + cj) * ATLAS + rx + ci) * 3;
                const to = (y * ATLAS + x) * 3;
                out[to] = out[from];
                out[to + 1] = out[from + 1];
                out[to + 2] = out[from + 2];
            }
    }
    return out;
}

async function main() {
    const started = Date.now();
    const list = texels();
    const count = list.length / 5;
    console.log(
        `${quads.length} quads, ${count} texels, ${emitters.length} lights${
            quick ? " (quick)" : ""
        }`
    );
    const direct = new Float32Array(await pass(list, count, 0, null));
    console.log(`direct ${((Date.now() - started) / 1000).toFixed(1)} s`);
    const one = new Float32Array(await pass(list, count, 1, toShared(direct)));
    const total1 = direct.map((v, i) => v + one[i]);
    console.log(`bounce ${((Date.now() - started) / 1000).toFixed(1)} s`);
    const two = new Float32Array(await pass(list, count, 2, toShared(total1)));
    const total = finish(total1.map((v, i) => v + two[i]));
    console.log(
        `second bounce ${((Date.now() - started) / 1000).toFixed(1)} s`
    );

    // Out: E/π (what a white Lambert surface sends), over SCALE, as sRGB.
    const png = new PNG({ width: ATLAS, height: ATLAS });
    const encode = (v) => {
        const x = Math.max(0, Math.min(1, v / Math.PI / SCALE));
        const s = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
        return Math.round(s * 255);
    };
    let floor = 0,
        floorCount = 0;
    for (let i = 0; i < ATLAS * ATLAS; i++) {
        png.data[i * 4] = encode(total[i * 3]);
        png.data[i * 4 + 1] = encode(total[i * 3 + 1]);
        png.data[i * 4 + 2] = encode(total[i * 3 + 2]);
        png.data[i * 4 + 3] = 255;
    }
    const f = quads[0];
    const [rx, ry, rw, rh] = f.rect;
    for (let j = 0; j < rh; j++)
        for (let i = 0; i < rw; i++) {
            floor += total[((ry + j) * ATLAS + rx + i) * 3 + 1];
            floorCount++;
        }
    writeFileSync(
        resolve(here, "../src/assets/lightmap.png"),
        PNG.sync.write(png)
    );
    console.log(
        `floor: E/π ${(floor / floorCount / Math.PI).toFixed(
            3
        )}; wrote src/assets/lightmap.png in ${(
            (Date.now() - started) /
            1000
        ).toFixed(1)} s`
    );
}

function toShared(array) {
    const shared = new SharedArrayBuffer(array.byteLength);
    new Float32Array(shared).set(array);
    return shared;
}

if (isMainThread) await main();
else work();
