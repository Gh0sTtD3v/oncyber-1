// tokens-ok-file: paint for a 3D scene (track structure and lights).
// The track as the city's own elevated road, from the generator's samples:
// a deck of the kit's navy panels with neon lanes, barriers with a light
// strip and running lights, a dark underside, and steel pylons and beams
// holding it over the streets, each with a ring of light like the kit's
// signage. Every ribbon carries a `pattern` attribute (across, along,
// boost, across-the-face) that the materials draw from, so every crease is
// sharp and inked and the markings stay crisp at any distance.
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { abs, color, floor, mix, mod, uv, vec2 } from "three/tsl";
import { FLAG_BOOST, FLAG_LOOP } from "./track.js";
import { FACADES, walls } from "./city.js";
import {
    PAINT,
    barrierMaterial,
    kitFacadeMaterial,
    neon,
    roadMaterial,
    structureMaterial,
} from "./materials.js";

/** The kit facades the road wears: its fascia, and its pylons. */
const FASCIA = FACADES[0]; // a band of lit windows
const FASCIA_TILE = 12; // metres along the road per repeat
const PYLON = { ...FACADES[2], tile: [2.8, 3] }; // panels, at pylon scale

export const WALL = 0.95; // barrier height above the road
const LIP = 0.5; // barrier thickness
const DEPTH = 0.7; // deck thickness

/**
 * One ribbon along the track: at each sample, two points given in the
 * sample's (right, up) plane, with one normal for the whole face.
 * pattern = (across, along, boost, w) where w is `half` for the deck and
 * 0 to 1 across the face otherwise.
 */
function ribbon(track, a, b, normalOf, { half = null, flat = false } = {}) {
    const n = track.count;
    const rings = n + 1;
    const pos = new Float32Array(rings * 2 * 3);
    const nor = new Float32Array(rings * 2 * 3);
    const pat = new Float32Array(rings * 2 * 4);
    const uvs = new Float32Array(rings * 2 * 2);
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
            const o = (k * 2 + e) * 4;
            pat[o] = x;
            pat[o + 1] = k * track.step;
            pat[o + 2] = d.flag[i] & FLAG_BOOST ? 1 : 0;
            pat[o + 3] = half ?? (y > Math.min(a[1], b[1]) + 1e-3 ? 1 : 0);
            // In metres: along the track, and down the face (for the kit's
            // facade textures, whose v runs down).
            uvs[(k * 2 + e) * 2] = k * track.step;
            uvs[(k * 2 + e) * 2 + 1] = flat ? x : -y;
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
    g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    g.setIndex(index);
    return g;
}

/**
 * The road: the deck, the barriers, the fascia outside them and the
 * underside. With the city's kit, the fascia wears the kit's own facade
 * (a band of its lit windows and panels), so the road reads as one more of
 * the city's buildings run long. Four meshes, four draw calls.
 */
export function buildRoad(track, { kit = null } = {}) {
    const h = track.width / 2;
    const up = (U, R, N) => N.copy(U);
    const down = (U, R, N) => N.copy(U).negate();
    const left = (U, R, N) => N.copy(R).negate();
    const right = (U, R, N) => N.copy(R);
    // Wound so the front faces look outward (right = tangent x up).
    const surface = ribbon(track, [h, 0], [-h, 0], up, { half: h });
    const barriers = mergeGeometries([
        // Inner faces.
        ribbon(track, [-h, 0], [-h, WALL], right),
        ribbon(track, [h, WALL], [h, 0], left),
        // Tops.
        ribbon(track, [-h, WALL], [-h - LIP, WALL], up),
        ribbon(track, [h + LIP, WALL], [h, WALL], up),
    ]);
    // Outer faces: the fascia.
    const outside = mergeGeometries([
        ribbon(track, [-h - LIP, WALL], [-h - LIP, -DEPTH], left),
        ribbon(track, [h + LIP, -DEPTH], [h + LIP, WALL], right),
    ]);
    const fasciaMap = kit?.maps.get(FASCIA.image);
    const fascia = new THREE.Mesh(
        outside,
        fasciaMap
            ? kitFacadeMaterial(fasciaMap, FASCIA.rect, {
                  tile: [FASCIA_TILE, WALL + DEPTH],
                  glow: 1.8,
              })
            : barrierMaterial()
    );
    fascia.name = "road-fascia";
    const under = ribbon(track, [-h - LIP, -DEPTH], [h + LIP, -DEPTH], down, {
        flat: true,
    });
    const road = new THREE.Mesh(surface, roadMaterial());
    const shell = new THREE.Mesh(barriers, barrierMaterial());
    // The underside in the kit's panels too, what a loop shows outside.
    const bellyMap = kit?.maps.get(PYLON.image);
    const belly = new THREE.Mesh(
        under,
        bellyMap
            ? kitFacadeMaterial(bellyMap, PYLON.rect, {
                  tile: [6, 4.5],
                  glow: 1.4,
              })
            : structureMaterial()
    );
    road.name = "road";
    shell.name = "road-barriers";
    belly.name = "road-underside";
    for (const m of [road, shell, belly, fascia]) {
        m.castShadow = true;
        m.receiveShadow = true;
    }
    road.material.userData.uniforms.trackLength.value = track.length;
    shell.add(belly, fascia);
    return { road, shell, material: road.material };
}

/**
 * Supports: a steel pylon from the street to the deck every so often, a
 * beam under the deck tilted with its bank, a ring of light round each
 * pylon, and a frame each loop stands in. Merged: one draw call for the
 * steel, one for the lights.
 */
export function buildSupports(
    track,
    { groundY = 0, spacing = 22, kit = null } = {}
) {
    const steel = [];
    const lights = [];
    const skins = []; // pylon walls, in the kit's facade where it has one
    const d = track.data;
    const P = new THREE.Vector3(),
        U = new THREE.Vector3(),
        T = new THREE.Vector3(),
        Rv = new THREE.Vector3();
    const column = (x, z, top, size) => {
        const height = top - groundY;
        if (height < 1.2) return;
        skins.push(walls(size, height, size, x, groundY, z, x + z));
        const foot = new THREE.BoxGeometry(size * 2, 0.6, size * 2);
        foot.translate(x, groundY + 0.3, z);
        steel.push(foot);
        // Rings of light up the pylon, like the kit's light bars.
        for (let y = 3; y < height - 1; y += 9) {
            const ring = new THREE.BoxGeometry(size + 0.12, 0.22, size + 0.12);
            ring.translate(x, groundY + y, z);
            lights.push(ring);
        }
    };
    const step = Math.round(spacing / track.step);
    for (let i = 0; i < track.count; i += step) {
        if (d.flag[i] & FLAG_LOOP) continue;
        P.fromArray(d.p, i * 3);
        U.fromArray(d.u, i * 3);
        if (U.y < 0.6) continue;
        const top = P.y - DEPTH * U.y - 0.1;
        column(P.x, P.z, top, 1.4);
        T.fromArray(d.t, i * 3);
        Rv.fromArray(d.r, i * 3);
        const beam = new THREE.BoxGeometry(track.width + 2, 0.7, 1.4);
        // Across = up x tangent (the track's right negated): a proper turn.
        beam.applyMatrix4(new THREE.Matrix4().makeBasis(Rv.negate(), U, T));
        const at = P.clone().addScaledVector(U, -DEPTH - 0.35);
        beam.translate(at.x, at.y, at.z);
        steel.push(beam);
    }
    // Each loop stands in a frame: two legs and a beam over the top.
    for (const loop of track.loops) {
        const mid = track.frame((loop.enter + loop.exit) / 2);
        const enter = track.frame(loop.enter);
        const base = enter.pos.clone().lerp(track.frame(loop.exit).pos, 0.5);
        const top = mid.pos.y + 1;
        for (const side of [-1, 1]) {
            const at = base
                .clone()
                .addScaledVector(enter.right, side * (track.width + 5));
            column(at.x, at.z, top, 1.6);
        }
        const arch = new THREE.BoxGeometry(1.2, 1.2, track.width * 2 + 11.6);
        const m = new THREE.Matrix4().lookAt(
            new THREE.Vector3(),
            new THREE.Vector3(enter.right.x, 0, enter.right.z).normalize(),
            new THREE.Vector3(0, 1, 0)
        );
        arch.applyMatrix4(m);
        arch.translate(base.x, top + 0.6, base.z);
        steel.push(arch);
        const strip = new THREE.BoxGeometry(0.3, 0.3, track.width * 2 + 11.8);
        strip.applyMatrix4(m);
        strip.translate(base.x, top + 1.25, base.z);
        lights.push(strip);
    }
    const group = new THREE.Group();
    group.name = "supports";
    if (skins.length) {
        const map = kit?.maps.get(PYLON.image);
        const m = new THREE.Mesh(
            mergeGeometries(skins),
            map
                ? kitFacadeMaterial(map, PYLON.rect, {
                      tile: PYLON.tile,
                      glow: 1.6,
                  })
                : structureMaterial()
        );
        m.castShadow = m.receiveShadow = true;
        m.name = "pylons";
        group.add(m);
    }
    if (steel.length) {
        const m = new THREE.Mesh(mergeGeometries(steel), structureMaterial());
        m.castShadow = m.receiveShadow = true;
        group.add(m);
    }
    if (lights.length) {
        const m = new THREE.Mesh(
            mergeGeometries(lights),
            neon(PAINT.violet, 2.4)
        );
        group.add(m);
    }
    return group;
}

/**
 * The start gate: two pylons beside the road at the line, a beam spanning
 * the road between them with a lit checkered band, and three lamps for the
 * countdown facing the grid. Built in the track's frame at the line:
 * x across the road, y up, z down it. Returns the group and
 * `setLamps(lit, go)`.
 */
export function buildStartGate(track) {
    const f = track.frame(0);
    const group = new THREE.Group();
    group.name = "start-gate";
    const steel = structureMaterial({ light: PAINT.cyan });
    const span = track.width + 2 * LIP + 2.8;
    const height = 8.5;
    for (const side of [-1, 1]) {
        const t = new THREE.Mesh(
            new THREE.BoxGeometry(1.6, height + 6, 1.6),
            steel
        );
        t.position.set((side * span) / 2, height / 2 - DEPTH - 3, 0);
        const strip = new THREE.Mesh(
            new THREE.BoxGeometry(0.2, height + 4, 0.2),
            neon(PAINT.cyan, 2.6)
        );
        strip.position.set(
            (side * span) / 2 - side * 0.82,
            height / 2 - DEPTH - 2,
            -0.82
        );
        group.add(t, strip);
    }
    // The beam: a box spanning the road (its long side across, x).
    const beam = new THREE.Mesh(
        new THREE.BoxGeometry(span + 1.6, 1.8, 1.4),
        steel
    );
    beam.position.set(0, height - DEPTH, 0);
    group.add(beam);
    // A lit checkered band under the beam, facing the grid (-z).
    const checkerMat = new THREE.MeshBasicNodeMaterial({
        side: THREE.DoubleSide,
    });
    checkerMat.colorNode = checkerNode();
    checkerMat.userData.noInk = true;
    const band = new THREE.Mesh(
        new THREE.PlaneGeometry(track.width, 1.1),
        checkerMat
    );
    band.position.set(0, height - DEPTH - 1.5, -0.2);
    group.add(band);
    // Countdown lamps on the beam's face toward the grid.
    const lamps = [];
    for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshBasicNodeMaterial();
        mat.color = new THREE.Color(0x2a0c14);
        mat.userData.noInk = true;
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.2), mat);
        lamp.position.set((i - 1) * 1.5, height - DEPTH, -0.75);
        group.add(lamp);
        lamps.push(lamp);
    }
    group.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    // Place it: x across the road, y up, z along it. The track's `right`
    // is tangent x up, so x here is its opposite, for a proper rotation
    // (a mirrored basis turns the gate side-on).
    const across = f.right.clone().negate();
    const m = new THREE.Matrix4().makeBasis(across, f.up, f.tangent);
    group.quaternion.setFromRotationMatrix(m);
    group.position.copy(f.pos);
    const off = new THREE.Color(0x2a0c14);
    const red = new THREE.Color(PAINT.red).multiplyScalar(3);
    const green = new THREE.Color(PAINT.green).multiplyScalar(3);
    return {
        group,
        setLamps(lit, go = false) {
            lamps.forEach((lamp, i) =>
                lamp.material.color.copy(go ? green : i < lit ? red : off)
            );
        },
    };
}

function checkerNode() {
    const p = uv().mul(vec2(24, 2));
    const k = abs(mod(floor(p.x).add(floor(p.y)), 2));
    return mix(color(0x0b0b18), color(0xffffff).mul(2.2), k);
}
