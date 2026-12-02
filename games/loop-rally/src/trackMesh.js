// tokens-ok-file: paint for a 3D scene (track supports).
// The track as meshes, from the generator's samples: the road with its low
// walls (one ribbon per face, so every crease is sharp and inked), and the
// toy supports that hold it up over the city.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FLAG_BOOST, FLAG_LOOP } from "./track.js";
import { PAINT, roadMaterial, toon } from "./materials.js";

const WALL = 0.75; // wall height above the road
const LIP = 0.45; // wall thickness
const DEPTH = 0.6; // road thickness

/**
 * One ribbon along the track: at each sample, two points given in the
 * sample's (right, up) plane, with one normal for the whole face.
 */
function ribbon(track, a, b, normalOf, { pattern = null } = {}) {
    const n = track.count;
    const rings = n + 1;
    const pos = new Float32Array(rings * 2 * 3);
    const nor = new Float32Array(rings * 2 * 3);
    const pat = new Float32Array(rings * 2 * 4);
    const d = track.data;
    const P = new THREE.Vector3(),
        U = new THREE.Vector3(),
        R = new THREE.Vector3(),
        N = new THREE.Vector3(),
        Q = new THREE.Vector3();
    for (let k = 0; k < rings; k++) {
        const i = k % n;
        P.fromArray(d.p, i * 3);
        U.fromArray(d.u, i * 3);
        R.fromArray(d.r, i * 3);
        normalOf(U, R, N);
        for (let e = 0; e < 2; e++) {
            const [x, y] = e ? b : a;
            Q.copy(P).addScaledVector(R, x).addScaledVector(U, y);
            Q.toArray(pos, (k * 2 + e) * 3);
            N.toArray(nor, (k * 2 + e) * 3);
            if (pattern) {
                const o = (k * 2 + e) * 4;
                pat[o] = x;
                pat[o + 1] = k * track.step;
                pat[o + 2] = d.flag[i] & FLAG_BOOST ? 1 : 0;
                pat[o + 3] = track.width / 2;
            }
        }
    }
    const index = [];
    for (let k = 0; k < n; k++) {
        const i0 = k * 2,
            i1 = k * 2 + 1,
            j0 = (k + 1) * 2,
            j1 = (k + 1) * 2 + 1;
        index.push(i0, j0, i1, i1, j0, j1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("pattern", new THREE.BufferAttribute(pat, 4));
    g.setIndex(index);
    return g;
}

/** The road, its walls and its underside: two meshes, two draw calls. */
export function buildRoad(track) {
    const h = track.width / 2;
    const up = (U, R, N) => N.copy(U);
    const down = (U, R, N) => N.copy(U).negate();
    const left = (U, R, N) => N.copy(R).negate();
    const right = (U, R, N) => N.copy(R);
    // Wound so the front faces look outward (right = tangent x up).
    const surface = ribbon(track, [h, 0], [-h, 0], up, { pattern: true });
    const sides = mergeGeometries([
        // Inner walls.
        ribbon(track, [-h, 0], [-h, WALL], right),
        ribbon(track, [h, WALL], [h, 0], left),
        // Wall tops.
        ribbon(track, [-h, WALL], [-h - LIP, WALL], up),
        ribbon(track, [h + LIP, WALL], [h, WALL], up),
        // Outer walls.
        ribbon(track, [-h - LIP, WALL], [-h - LIP, -DEPTH], left),
        ribbon(track, [h + LIP, -DEPTH], [h + LIP, WALL], right),
        // Underside.
        ribbon(track, [-h - LIP, -DEPTH], [h + LIP, -DEPTH], down),
    ]);
    const road = new THREE.Mesh(surface, roadMaterial());
    const shell = new THREE.Mesh(sides, toon(PAINT.trackSide));
    road.name = "road";
    shell.name = "road-walls";
    for (const m of [road, shell]) {
        m.castShadow = true;
        m.receiveShadow = true;
    }
    road.material.side = THREE.FrontSide;
    road.material.userData.uniforms.trackLength.value = track.length;
    return { road, shell, material: road.material };
}

/**
 * Supports: a column from the ground to the road's underside every so
 * often, with a coloured collar and foot like a toy track's stand, and a
 * cradle under each loop.
 */
export function buildSupports(track, { groundY = 0, spacing = 18 } = {}) {
    const white = [];
    const caps = [];
    const d = track.data;
    const P = new THREE.Vector3(),
        U = new THREE.Vector3(),
        T = new THREE.Vector3();
    const column = (x, z, top, size) => {
        const height = top - groundY;
        if (height < 1.2) return;
        const g = new THREE.BoxGeometry(size, height, size);
        g.translate(x, groundY + height / 2, z);
        white.push(g);
        const foot = new THREE.BoxGeometry(size * 2.2, 0.5, size * 2.2);
        foot.translate(x, groundY + 0.25, z);
        caps.push(foot);
        const collar = new THREE.BoxGeometry(size * 1.5, 0.7, size * 1.5);
        collar.translate(x, top - 0.35, z);
        caps.push(collar);
    };
    const step = Math.round(spacing / track.step);
    for (let i = 0; i < track.count; i += step) {
        if (d.flag[i] & FLAG_LOOP) continue;
        P.fromArray(d.p, i * 3);
        U.fromArray(d.u, i * 3);
        if (U.y < 0.6) continue;
        // The underside below the centre line.
        const top = P.y - DEPTH * U.y - 0.1;
        column(P.x, P.z, top, 1.1);
        // A cross beam under the road, like a toy stand's saddle, tilted
        // with the road's bank.
        T.fromArray(d.t, i * 3);
        const Rv = new THREE.Vector3().fromArray(d.r, i * 3);
        const beam = new THREE.BoxGeometry(track.width + 1.2, 0.5, 1.1);
        beam.applyMatrix4(new THREE.Matrix4().makeBasis(Rv, U, T));
        const at = P.clone().addScaledVector(U, -DEPTH - 0.25);
        beam.translate(at.x, at.y, at.z);
        caps.push(beam);
    }
    // Under each loop: two legs and a base the loop stands on.
    for (const loop of track.loops) {
        const mid = track.frame((loop.enter + loop.exit) / 2);
        const enter = track.frame(loop.enter);
        const base = enter.pos.clone().lerp(track.frame(loop.exit).pos, 0.5);
        const top = mid.pos.y + 0.8;
        for (const side of [-1, 1]) {
            const g = new THREE.BoxGeometry(1.2, top - groundY, 1.2);
            const at = base
                .clone()
                .addScaledVector(enter.right, side * (track.width + 4));
            g.translate(at.x, groundY + (top - groundY) / 2, at.z);
            white.push(g);
            const foot = new THREE.BoxGeometry(2.8, 0.5, 2.8);
            foot.translate(at.x, groundY + 0.25, at.z);
            caps.push(foot);
        }
        // The arch over the top that the legs hold.
        const arch = new THREE.BoxGeometry(1.0, 1.0, track.width * 2 + 9.2);
        const m = new THREE.Matrix4().lookAt(
            new THREE.Vector3(),
            new THREE.Vector3(enter.right.x, 0, enter.right.z).normalize(),
            new THREE.Vector3(0, 1, 0),
        );
        arch.applyMatrix4(m);
        arch.translate(base.x, top + 0.5, base.z);
        caps.push(arch);
    }
    const group = new THREE.Group();
    group.name = "supports";
    if (white.length) {
        const m = new THREE.Mesh(mergeGeometries(white), toon(PAINT.support));
        m.castShadow = m.receiveShadow = true;
        group.add(m);
    }
    if (caps.length) {
        const m = new THREE.Mesh(mergeGeometries(caps), toon(PAINT.supportCap));
        m.castShadow = m.receiveShadow = true;
        group.add(m);
    }
    return group;
}

/**
 * The start gate: two towers beside the road at the line, a beam over it
 * with a checkered banner, and three lamps for the countdown. Returns the
 * group and `setLamps(lit, go)`.
 */
export function buildStartGate(track) {
    const f = track.frame(0);
    const group = new THREE.Group();
    group.name = "start-gate";
    const tower = toon(PAINT.supportCap);
    const white = toon(PAINT.support);
    const span = track.width + 2 * LIP + 2.4;
    const height = 8;
    for (const side of [-1, 1]) {
        const t = new THREE.Mesh(
            new THREE.BoxGeometry(1.4, height, 1.4),
            tower,
        );
        t.position.set((side * span) / 2, height / 2 - DEPTH, 0);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2, 0.6, 2), white);
        cap.position.set((side * span) / 2, -DEPTH + 0.3, 0);
        group.add(t, cap);
    }
    const beam = new THREE.Mesh(
        new THREE.BoxGeometry(span + 1.4, 1.6, 1.2),
        white,
    );
    beam.position.set(0, height - DEPTH, 0);
    group.add(beam);
    // A checkered banner hung from the beam.
    const banner = new THREE.Mesh(
        new THREE.PlaneGeometry(track.width * 0.8, 1.4),
        new THREE.MeshToonMaterial({
            map: checkerTexture(),
            side: THREE.DoubleSide,
        }),
    );
    banner.position.set(0, height - DEPTH - 1.6, 0);
    group.add(banner);
    // Countdown lamps on the beam's face, toward the cars coming up.
    const lamps = [];
    for (let i = 0; i < 3; i++) {
        const lamp = new THREE.Mesh(
            new THREE.CylinderGeometry(0.42, 0.42, 0.25, 16).rotateX(
                Math.PI / 2,
            ),
            new THREE.MeshBasicMaterial({ color: 0x3a1418 }),
        );
        lamp.position.set((i - 1) * 1.3, height - DEPTH, -0.65);
        group.add(lamp);
        lamps.push(lamp);
    }
    group.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    // Place it: x across the road, y up, z along it.
    const m = new THREE.Matrix4().makeBasis(f.right, f.up, f.tangent);
    group.quaternion.setFromRotationMatrix(m);
    group.position.copy(f.pos);
    return {
        group,
        setLamps(lit, go = false) {
            lamps.forEach((lamp, i) =>
                lamp.material.color.setHex(
                    go ? 0x3dff7a : i < lit ? 0xff3344 : 0x3a1418,
                ),
            );
        },
    };
}

let checker = null;
function checkerTexture() {
    if (checker) return checker;
    const data = new Uint8Array(16 * 2 * 4);
    for (let y = 0; y < 2; y++)
        for (let x = 0; x < 16; x++) {
            const v = (x + y) % 2 ? 255 : 30;
            data.set([v, v, v, 255], (y * 16 + x) * 4);
        }
    checker = new THREE.DataTexture(data, 16, 2);
    checker.magFilter = THREE.NearestFilter;
    checker.colorSpace = THREE.SRGBColorSpace;
    checker.needsUpdate = true;
    return checker;
}
