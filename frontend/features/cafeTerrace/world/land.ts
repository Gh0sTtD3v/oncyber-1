// Everything that is not a building: the cobbled ground and the hills, the
// Rhône, the night sky with its flower stars, and the woods around the town.
import * as THREE from "three/webgpu";
import {
    atan,
    attribute,
    cameraPosition,
    cos,
    float as f32,
    floor,
    Fn,
    fract,
    instanceIndex,
    length,
    max,
    dot,
    mix,
    mod,
    normalize,
    normalWorld,
    positionLocal,
    positionWorld,
    sin,
    smoothstep,
    step,
    uv,
    vec2,
    vec3,
    vec4,
    abs,
    pow,
    texture,
    uniform,
} from "three/tsl";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
    MOON,
    applyPaint,
    hash11,
    hash21,
    paintMaterial,
    strokeField,
    type Paint,
} from "./paint";
import { WORLD_RADIUS, type Geo, type Terrain } from "./terrain";
import {
    paintLeafTexture,
    treeGeometry as branchedTree,
    treeMaterial,
} from "./trees";

type Node = any;

// ---- ground ----------------------------------------------------------------

function gridGeometry(
    terrain: Terrain,
    half: number,
    step_: number,
    skipInside = 0
): THREE.BufferGeometry {
    const n = Math.round((2 * half) / step_) + 1;
    const position = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const x = -half + i * step_;
            const z = -half + j * step_;
            const o = (j * n + i) * 3;
            position[o] = x;
            position[o + 1] = terrain.height(x, z);
            position[o + 2] = z;
        }
    const index: number[] = [];
    for (let j = 0; j + 1 < n; j++)
        for (let i = 0; i + 1 < n; i++) {
            const x = -half + i * step_;
            const z = -half + j * step_;
            if (
                skipInside &&
                Math.max(Math.abs(x), Math.abs(x + step_)) <= skipInside &&
                Math.max(Math.abs(z), Math.abs(z + step_)) <= skipInside
            )
                continue;
            if (Math.hypot(x, z) > WORLD_RADIUS + step_ * 2) continue;
            const a = j * n + i;
            index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
        }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
}

export function createGround(terrain: Terrain, paint: Paint) {
    const INNER = 600;
    const color = Fn(() => {
        const p = positionWorld;
        const fromSquare = length(p.xz);
        const town = smoothstep(
            terrain.townRadius + 34,
            terrain.townRadius - 6,
            fromSquare
        );
        // The painting's cobbles. Two layers at different scales and angles
        // trade places in slow patches, so the tile never shows its repeat.
        // The canvas shows its cobbles foreshortened; stretching them along the
        // street lets a walker's eye foreshorten them back.
        // Laid at the size the canvas shows them: measured at the easel, the
        // patch this tile grew from covers about 1.75 m by 3.9 m of ground.
        // Laid half as large again: beyond that patch Van Gogh's strokes do
        // not shrink with distance as the stones do, so the canvas projected
        // on the square near the easel has bigger stones, and the tile meets it.
        const TILE = [1.75 * 1.5, 3.9 * 1.5];
        const at = vec2(p.x.div(TILE[0]), p.z.div(TILE[1]));
        const turn = (q: Node) =>
            vec2(
                q.x.mul(0.82).sub(q.y.mul(0.57)),
                q.x.mul(0.57).add(q.y.mul(0.82))
            )
                .mul(0.71)
                .add(3.7);
        const turned = turn(at);
        const patch = smoothstep(
            -0.06,
            0.06,
            sin(p.x.mul(0.19))
                .mul(sin(p.z.mul(0.23)))
                .add(sin(p.x.mul(0.07).add(p.z.mul(0.05))).mul(0.5))
        );
        const cool = mix(
            paint.brush("cobbleCool", at),
            paint.brush("cobbleCool", turned),
            patch
        );
        // Impasto: the paint's own thickness. Dark strokes sit low (the gaps
        // between stones), light ones stand up, so stroke ridges catch the
        // gaslight from the side it comes from, and the moon's.
        const thick = (q: Node) =>
            dot(
                mix(
                    paint.brush("cobbleCool", q),
                    paint.brush("cobbleCool", turn(q)),
                    patch
                ),
                vec3(0.3, 0.5, 0.2)
            );
        const STEP = 0.018;
        const h0 = dot(cool, vec3(0.3, 0.5, 0.2));
        const slopeX = thick(at.add(vec2(STEP / TILE[0], 0.0))).sub(h0);
        const slopeZ = thick(at.add(vec2(0.0, STEP / TILE[1]))).sub(h0);
        const bumped = normalize(vec3(slopeX.mul(-4.5), 1.0, slopeZ.mul(-4.5)));
        const warm = mix(
            paint.brush("cobbleWarm", at),
            paint.brush("cobbleWarm", turned),
            patch
        );
        const warmth = paint.warmth(p, vec3(0.0, 1.0, 0.0));
        // Away from any lamp the cobbles sink towards the blue of the night.
        const dusk = cool.mul(vec3(0.62, 0.7, 0.9));
        // Gaslight changes the cobbles stroke by stroke, the way the canvas
        // does: a lighter stroke turns warm before a darker one, so the two
        // textures never blur into each other.
        const tone = dot(cool, vec3(0.3, 0.5, 0.2));
        const turnsWarm = smoothstep(
            0.46,
            0.54,
            // Only right under a lamp do the stones turn orange, as at the café.
            warmth.mul(0.62).add(tone.sub(0.42).mul(0.5))
        );
        const lamp = paint.lampDirection(p);
        const raised = (light: Node) =>
            dot(bumped, light).sub(dot(vec3(0.0, 1.0, 0.0), light));
        const relief = f32(1.0)
            .add(raised(lamp).mul(smoothstep(0.05, 0.6, warmth)).mul(1.6))
            .add(raised(MOON).mul(0.9))
            .clamp(0.6, 1.45);
        const cobbles = mix(
            mix(dusk, cool, smoothstep(0.0, 0.3, warmth)),
            warm,
            turnsWarm
        ).mul(relief);
        // Beyond the last houses: the painting's greens, laid flat as meadow.
        const meadow = paint
            .brush("foliage", p.xz.div(5.0))
            .mul(vec3(0.5, 0.62, 0.6));
        return paint.canvas(
            paint.haze(mix(meadow, cobbles, town).mul(paint.openness(p))),
            p,
            vec3(0.0, 1.0, 0.0)
        );
    });
    const material = paintMaterial(color());
    const group = new THREE.Group();
    group.name = "Ground";
    const inner = new THREE.Mesh(gridGeometry(terrain, INNER, 8), material);
    const outer = new THREE.Mesh(
        gridGeometry(terrain, WORLD_RADIUS + 50, 50, INNER),
        material
    );
    inner.matrixAutoUpdate = outer.matrixAutoUpdate = false;
    group.add(inner, outer);
    return {
        group,
        dispose() {
            inner.geometry.dispose();
            outer.geometry.dispose();
            material.dispose();
        },
    };
}

// ---- the Rhône -------------------------------------------------------------

export function createRiver(geo: Geo, terrain: Terrain, paint: Paint) {
    const half = terrain.riverHalfWidth + 45;
    const points = geo.river.filter(
        ([x, z]) => Math.hypot(x, z) < WORLD_RADIUS + 900
    );
    const position: number[] = [];
    const index: number[] = [];
    points.forEach(([x, z], i) => {
        const a = points[Math.max(0, i - 1)];
        const b = points[Math.min(points.length - 1, i + 1)];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const l = Math.hypot(dx, dz) || 1;
        position.push(
            x - (dz / l) * half,
            terrain.riverLevel,
            z + (dx / l) * half
        );
        position.push(
            x + (dz / l) * half,
            terrain.riverLevel,
            z - (dx / l) * half
        );
        if (i) {
            const o = (i - 1) * 2;
            index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(position, 3)
    );
    geometry.setIndex(index);
    const color = Fn(() => {
        const p = positionWorld.xz;
        // The painted sky, stretched long: water that mirrors the night, its
        // strokes sliding slowly downstream.
        const at = vec2(p.x.add(p.y).div(46.0), p.x.sub(p.y).div(13.0)).add(
            vec2(paint.time.mul(0.004), 0.0)
        );
        const water = paint.brush("sky", at).mul(vec3(0.62, 0.72, 0.85));
        // Gaslight from the quays lies on it in broken columns of orange.
        const quay = smoothstep(680.0, 300.0, length(p));
        const column = step(
            0.86,
            hash11(floor(p.x.mul(0.09).add(p.y.mul(0.05))))
        );
        const gold = paint.brush("flame", at.mul(6.0));
        return paint.haze(mix(water, gold, quay.mul(column).mul(0.8)));
    });
    const material = paintMaterial(color(), { side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "Rhone";
    mesh.matrixAutoUpdate = false;
    return {
        mesh,
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}

// ---- sky -------------------------------------------------------------------

/**
 * The sky is the painting's sky. Where the canvas shows it, the dome carries
 * those very strokes and stars, projected from the easel; everywhere else it
 * carries sky grown from the same patch, laid on from three sides so there is
 * no pole to pinch it.
 */
export function createSky(paint: Paint) {
    const RADIUS = 3200;
    const group = new THREE.Group();
    group.name = "Sky";
    const dome = new THREE.Mesh(
        new THREE.SphereGeometry(RADIUS, 48, 24),
        paintMaterial(
            Fn(() => {
                const d = normalize(positionLocal);
                // One tile spans about 0.38 radians, as the patch does on the canvas.
                const SCALE = 2.6;
                const wx = pow(abs(d.x), 6.0);
                const wy = pow(abs(d.y), 6.0);
                const wz = pow(abs(d.z), 6.0);
                const grown = paint
                    .brush("sky", vec2(d.z, d.y).mul(SCALE))
                    .mul(wx)
                    .add(
                        paint
                            .brush("sky", vec2(d.x, d.z).mul(SCALE).add(0.37))
                            .mul(wy)
                    )
                    .add(
                        paint
                            .brush("sky", vec2(d.x, d.y).mul(SCALE).add(0.71))
                            .mul(wz)
                    )
                    .div(wx.add(wy).add(wz));
                return paint.canvasSky(grown, d);
            })(),
            { side: THREE.BackSide, depthWrite: false, depthTest: false }
        )
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    group.add(dome);
    return {
        group,
        dispose() {
            dome.geometry.dispose();
            (dome.material as THREE.Material).dispose();
        },
    };
}

type TreeKind = "plane" | "round" | "cypress" | "far";

/**
 * A tree one unit tall (instances scale it). Crowns keep the smooth normals of
 * the spheres they are made of, so the moon models them as soft volumes.
 */
function treeGeometry(kind: TreeKind) {
    const finish = (geometry: THREE.BufferGeometry, part: number) => {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry;
        const count = flat.getAttribute("position").count;
        const colors = new Float32Array(count * 3).fill(part);
        flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        flat.deleteAttribute("uv");
        return flat;
    };
    /** A lumpy sphere: radius r at (x, y, z), squashed a little. */
    const lump = (r: number, x: number, y: number, z: number, detail = 1) => {
        const geometry = new THREE.IcosahedronGeometry(r, detail);
        const position = geometry.getAttribute("position");
        const normal = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++) {
            const px = position.getX(i);
            const py = position.getY(i);
            const pz = position.getZ(i);
            const length = Math.hypot(px, py, pz) || 1;
            normal.set([px / length, py / length, pz / length], i * 3);
            const n =
                Math.sin(px * 52.9898 + py * 78.233 + pz * 37.719 + x * 9.1) *
                43758.5453;
            const k = 1 + (n - Math.floor(n) - 0.5) * 0.3;
            position.setXYZ(i, px * k + x, py * k * 0.9 + y, pz * k + z);
        }
        geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
        return finish(geometry, 1);
    };
    if (kind === "far") return lump(0.5, 0, 0.55, 0, 0);
    const trunk = (radius: number) => {
        const geometry = new THREE.CylinderGeometry(
            radius * 0.7,
            radius,
            0.52,
            6,
            1,
            true
        );
        geometry.translate(0, 0.26, 0);
        return finish(geometry, 0);
    };
    if (kind === "plane")
        // The square's plane trees: a thick trunk under a cloud of five lumps.
        return mergeGeometries([
            trunk(0.05),
            lump(0.27, 0, 0.7, 0),
            lump(0.2, 0.21, 0.62, 0.05),
            lump(0.21, -0.19, 0.65, 0.12),
            lump(0.2, 0.03, 0.63, -0.21),
            lump(0.17, -0.02, 0.87, 0.02),
        ]);
    if (kind === "round")
        return mergeGeometries([trunk(0.045), lump(0.36, 0, 0.68, 0)]);
    // A cypress: a dark flame.
    const profile = [
        [0.0, 0.1],
        [0.11, 0.24],
        [0.13, 0.5],
        [0.085, 0.8],
        [0.0, 1.0],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return mergeGeometries([
        trunk(0.04),
        finish(new THREE.LatheGeometry(profile, 8), 1),
    ]);
}

export function createWoods(
    geo: Geo,
    terrain: Terrain,
    paint: Paint,
    density = 1
) {
    let state = 20241888;
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    type Tree = { x: number; z: number; height: number; width: number };
    const plane: Tree[] = [];
    const round: Tree[] = [];
    const cypress: Tree[] = [];
    const far: Tree[] = [];

    // The plane trees mapped in town, tall over the squares.
    for (const [x, z, h, w] of geo.trees) {
        const height = h || 9 + random() * 5;
        plane.push({
            x,
            z,
            height,
            width: w || height * (0.9 + random() * 0.3),
        });
    }
    // The woods: a belt that starts at the last houses and climbs the hills.
    const attempts = Math.round(15000 * density);
    for (let i = 0; i < attempts; i++) {
        const radius = Math.sqrt(
            (terrain.townRadius + 18) ** 2 +
                random() * (WORLD_RADIUS ** 2 - (terrain.townRadius + 18) ** 2)
        );
        const angle = random() * Math.PI * 2;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        if (terrain.riverDistance(x, z) < terrain.riverHalfWidth + 12) continue;
        if (radius > 760) {
            if (random() < 0.45) continue;
            const height = 14 + random() * 12;
            far.push({ x, z, height, width: height * (1.0 + random() * 0.5) });
        } else if (random() < 0.3) {
            const height = 11 + random() * 9;
            cypress.push({
                x,
                z,
                height,
                width: height * (0.75 + random() * 0.3),
            });
        } else {
            const height = 8 + random() * 8;
            round.push({
                x,
                z,
                height,
                width: height * (0.95 + random() * 0.45),
            });
        }
    }

    const foliage = (trunkBrown: boolean) =>
        Fn(() => {
            const part = attribute("color", "vec3").x;
            const id = hash11(f32(instanceIndex).mul(0.731).add(0.37));
            const p = positionWorld;
            // The painting's branches, wrapped round each crown from three
            // sides so no face of it is smeared.
            const shift = vec2(id.mul(7.0), id.mul(3.0));
            const n = abs(normalWorld);
            const wx = pow(n.x, 4.0);
            const wy = pow(n.y, 4.0);
            const wz = pow(n.z, 4.0);
            const wrapped = paint
                .brush("foliage", p.zy.div(3.0).add(shift))
                .mul(wx)
                .add(paint.brush("foliage", p.xz.div(3.0).add(shift)).mul(wy))
                .add(paint.brush("foliage", p.xy.div(3.0).add(shift)).mul(wz))
                .div(wx.add(wy).add(wz));
            const moon = paint.moonlit(normalWorld);
            const light = smoothstep(0.05, 0.8, paint.warmth(p, normalWorld));
            const leaves = wrapped
                .mul(moon.mul(0.55).add(0.9))
                .mul(mix(vec3(1.0), vec3(1.7, 1.5, 0.75), light));
            const bark = vec3(0.22, 0.13, 0.07)
                .mul(paint.relief(vec2(p.x.add(p.z), p.y).mul(0.5)))
                .mul(moon.mul(0.5).add(0.6));
            return paint.canvas(
                paint.haze(trunkBrown ? mix(bark, leaves, part) : leaves)
            );
        })();

    const sway = () => {
        const id = hash11(f32(instanceIndex).mul(0.731).add(0.37));
        // Crowns sway a little; trunks (color = 0) stand still.
        const crown = attribute("color", "vec3").x;
        const lean = sin(paint.time.mul(0.9).add(id.mul(6.283)))
            .mul(0.008)
            .mul(positionLocal.y)
            .mul(positionLocal.y)
            .mul(crown);
        return positionLocal.add(vec3(lean, 0.0, lean.mul(0.6)));
    };

    const group = new THREE.Group();
    group.name = "Woods";
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const place = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const disposables: Array<{ dispose(): void }> = [];
    // Every tree is one instance of a single lump in one far mesh: one draw
    // call for the whole wood. Near the camera, 220 m chunks carry the full
    // crowns instead (instanced per chunk, so chunks behind the camera are
    // culled whole), and those trees are dropped from the far mesh.
    const CHUNK = 220;
    const NEAR_LOD = 260;
    const leafTexture = paintLeafTexture();
    disposables.push(leafTexture);
    const lumpGeometry = treeGeometry("far");
    const lumpMaterial = paintMaterial(foliage(false));
    lumpMaterial.positionNode = sway();
    disposables.push(lumpGeometry, lumpMaterial);
    const trianglesOf = (geometry: THREE.BufferGeometry) =>
        (geometry.index
            ? geometry.index.count
            : geometry.getAttribute("position").count) / 3;
    const everyone = [...plane, ...round, ...cypress, ...far];
    const farMesh = new THREE.InstancedMesh(
        lumpGeometry,
        lumpMaterial,
        everyone.length
    );
    farMesh.name = "Trees:far";
    const matrices = new Float32Array(everyone.length * 16);
    const turns = new Map<Tree, number>();
    everyone.forEach((tree, i) => {
        const turn = random() * Math.PI * 2;
        turns.set(tree, turn);
        quaternion.setFromAxisAngle(yAxis, turn);
        scale.set(tree.width, tree.height, tree.width);
        place.set(tree.x, terrain.height(tree.x, tree.z) - 0.15, tree.z);
        matrix.compose(place, quaternion, scale);
        matrix.toArray(matrices, i * 16);
        farMesh.setMatrixAt(i, matrix);
    });
    farMesh.instanceMatrix.needsUpdate = true;
    farMesh.computeBoundingSphere();
    group.add(farMesh);
    const farTriangles = trianglesOf(lumpGeometry) * everyone.length;

    type Chunk = {
        x: number;
        z: number;
        meshes: THREE.Mesh[];
        members: number[];
        close: boolean;
    };
    const chunks = new Map<string, Chunk>();
    const chunkOf = (tree: Tree) => {
        const gx = Math.floor(tree.x / CHUNK);
        const gz = Math.floor(tree.z / CHUNK);
        const key = `${gx},${gz}`;
        let chunk = chunks.get(key);
        if (!chunk)
            chunks.set(
                key,
                (chunk = {
                    x: (gx + 0.5) * CHUNK,
                    z: (gz + 0.5) * CHUNK,
                    meshes: [],
                    members: [],
                    close: false,
                })
            );
        return chunk;
    };
    everyone.forEach((tree, i) => {
        if (far.includes(tree)) return;
        chunkOf(tree).members.push(i);
    });
    let nearTriangles = 0;
    const build = (kind: TreeKind, trees: Tree[]) => {
        if (!trees.length) return;
        // Plane trees and the woods' round trees have real branches and
        // sprays of leaves; cypresses keep their dark flame.
        const branched = kind === "plane" || kind === "round";
        const geometry = branched
            ? branchedTree(kind, kind === "plane" ? 11 : 23)
            : treeGeometry(kind);
        const material = branched
            ? treeMaterial(paint, leafTexture)
            : paintMaterial(foliage(true));
        if (!branched) material.positionNode = sway();
        disposables.push(geometry, material);
        const byChunk = new Map<Chunk, Tree[]>();
        for (const tree of trees) {
            const chunk = chunkOf(tree);
            if (!byChunk.has(chunk)) byChunk.set(chunk, []);
            byChunk.get(chunk).push(tree);
        }
        for (const [chunk, list] of byChunk) {
            const mesh = new THREE.InstancedMesh(
                geometry,
                material,
                list.length
            );
            list.forEach((tree, i) => {
                quaternion.setFromAxisAngle(yAxis, turns.get(tree));
                scale.set(tree.width, tree.height, tree.width);
                place.set(
                    tree.x,
                    terrain.height(tree.x, tree.z) - 0.15,
                    tree.z
                );
                matrix.compose(place, quaternion, scale);
                mesh.setMatrixAt(i, matrix);
            });
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
            mesh.name = `Trees:${kind}`;
            mesh.visible = false;
            group.add(mesh);
            chunk.meshes.push(mesh);
            nearTriangles += trianglesOf(geometry) * list.length;
        }
    };
    build("plane", plane);
    build("round", round);
    build("cypress", cypress);
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    /** Swap chunks between full crowns and lumps by distance. */
    const updateLod = (camera: THREE.Camera) => {
        let changed = false;
        for (const chunk of chunks.values()) {
            const distance =
                Math.hypot(
                    camera.position.x - chunk.x,
                    camera.position.z - chunk.z
                ) -
                CHUNK * 0.7;
            const close = distance < NEAR_LOD;
            if (close === chunk.close) continue;
            chunk.close = close;
            changed = true;
            for (const mesh of chunk.meshes) mesh.visible = close;
            for (const i of chunk.members) {
                if (close) farMesh.setMatrixAt(i, hidden);
                else farMesh.setMatrixAt(i, matrix.fromArray(matrices, i * 16));
            }
        }
        if (changed) farMesh.instanceMatrix.needsUpdate = true;
    };
    const triangles = nearTriangles + farTriangles;

    return {
        group,
        triangles,
        count: plane.length + round.length + cypress.length + far.length,
        /** The square's plane trees, as solid trunks. */
        trunks: plane.map((tree) => ({
            x: tree.x,
            z: tree.z,
            // The trunk mesh is 0.05 of the crown's width at its foot.
            radius: Math.max(0.3, tree.width * 0.05),
        })),
        update: updateLod,
        dispose() {
            disposables.forEach((item) => item.dispose());
        },
    };
}

// ---- petals ------------------------------------------------------------------

/**
 * Blossom drifting on the night air around whoever is looking: one mesh of
 * small quads placed entirely in the vertex shader. Each petal has a fixed
 * place in a box that tiles the world, so walking moves you through them.
 */
export function createPetals(paint: Paint, count = 700) {
    const BOX = 46;
    const HEIGHT = 15;
    const position = new Float32Array(count * 12);
    const corner = new Float32Array(count * 8);
    const seed = new Float32Array(count * 12);
    const index: number[] = [];
    let state = 4242;
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let i = 0; i < count; i++) {
        const s = [random(), random(), random()];
        for (let v = 0; v < 4; v++) {
            corner.set([corners[v * 2], corners[v * 2 + 1]], (i * 4 + v) * 2);
            seed.set(s, (i * 4 + v) * 3);
        }
        index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("corner", new THREE.BufferAttribute(corner, 2));
    geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 3));
    geometry.setIndex(index);

    const s = attribute("seed", "vec3");
    const c = attribute("corner", "vec2");
    const t = paint.time;
    const pace = s.x.mul(0.8).add(0.6);
    // A slow breeze from the north-west, sinking, with a sideways wobble.
    const base = vec3(
        s.x
            .mul(BOX)
            .add(t.mul(0.55).mul(pace))
            .add(sin(t.mul(0.7).add(s.z.mul(40.0))).mul(0.6)),
        s.y.mul(HEIGHT).sub(t.mul(0.26).mul(pace)),
        s.z.mul(BOX).add(t.mul(0.32).mul(pace))
    );
    const centre = vec3(
        mod(base.x.sub(cameraPosition.x), BOX)
            .sub(BOX / 2)
            .add(cameraPosition.x),
        mod(base.y, HEIGHT).sub(4.0).add(cameraPosition.y),
        mod(base.z.sub(cameraPosition.z), BOX)
            .sub(BOX / 2)
            .add(cameraPosition.z)
    );
    const turn = t.mul(s.z.mul(2.0).add(1.0)).add(s.x.mul(6.283));
    const right = vec3(cos(turn), sin(turn).mul(0.6), sin(turn));
    const up = vec3(sin(turn).mul(-0.5), cos(turn.mul(0.7)), 0.3);
    const size = s.y.mul(0.045).add(0.045);
    const material = new THREE.MeshBasicNodeMaterial();
    material.positionNode = centre
        .add(right.mul(c.x).mul(size))
        .add(up.mul(c.y).mul(size).mul(0.62));
    const tint = mix(
        vec3(1.0, 0.95, 0.86),
        vec3(1.0, 0.62, 0.62),
        step(0.6, s.z)
    );
    // Petals keep some of their own colour so they read against the dark.
    material.colorNode = paint.haze(
        mix(
            paint.shade(
                tint,
                paint.warmth(centre, vec3(0.0, 1.0, 0.0)),
                undefined,
                vec3(0.0, 1.0, 0.0)
            ),
            tint.mul(vec3(0.5, 0.5, 0.62)),
            0.45
        ),
        centre
    );
    material.side = THREE.DoubleSide;
    material.fog = false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "Petals";
    mesh.frustumCulled = false;
    return {
        mesh,
        dispose() {
            geometry.dispose();
            material.dispose();
        },
    };
}
