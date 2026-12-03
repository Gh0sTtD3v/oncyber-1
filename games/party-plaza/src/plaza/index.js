// The plaza: painted sky, grass and sand ground, the balloon arch over the
// path, six booths (framed screens and terraced stages), trees, props and
// the horizon. Built procedurally from a seed (no models, no textures, no
// downloads) into a handful of draws: static parts merged per group into
// one per-vertex "uber" material, repeats instanced, motion in the vertex
// shaders from one time uniform.
//
//   const plaza = await buildPlaza({ THREE, scene, seed, quality });
//   plaza.update(seconds, now) each frame; plaza.groundAt(x, z);
//   plaza.colliders, plaza.bounds, plaza.stages, plaza.screens.
import { PAINT } from "../palette.js";
import { BOUNDS } from "../layout.js";
import { createRandom } from "../rng.js";
import { inkGroup } from "@oncyber/kit-look/webgpu";
import { Builder, shapes } from "./kit.js";
import {
    balloonMaterial,
    bellMaterial,
    flowerMaterial,
    foliageMaterial,
    groundMaterial,
    instancedPlain,
    pennantMaterial,
    skyNode,
    timeUniform,
    uberMaterial,
} from "./materials.js";
import {
    colliderPlan,
    groundAt,
    propPlan,
    screenPlan,
    stagePlan,
} from "./plan.js";
import { buildArch, buildBell } from "./arch.js";
import { buildBooths } from "./booths.js";
import {
    fenceRing,
    horizon,
    littleFence,
    planter,
    sculpture,
    spotlight,
} from "./props.js";
import {
    buildBalloons,
    buildFlowers,
    buildPennants,
    buildTrees,
} from "./nature.js";

export { groundAt } from "./plan.js";

/**
 * @param {{ THREE: any, scene: any, seed?: string, quality?: "high" | "low" }} o
 */
export async function buildPlaza({
    THREE,
    scene,
    seed = "plaza",
    quality = "high",
    // Booths whose game draws its own stage top (a pit of tiles): the plaza
    // leaves the cream top off there and builds only the terraced rim.
    openStages = [],
}) {
    const started = performance.now();
    const lean = quality === "low";
    const rand = createRandom(`${seed}:plaza`);
    const time = timeUniform();
    const group = new THREE.Group();
    group.name = "plaza";

    // ---- Materials, all made here (none during play).
    const mats = {
        uber: uberMaterial(),
        ground: groundMaterial(),
        balloon: balloonMaterial(time),
        bell: bellMaterial(),
        foliage: foliageMaterial(time),
        plain: instancedPlain(),
        pennant: pennantMaterial(time),
        flower: flowerMaterial(time),
    };
    mats.pennant.userData.noInk = false;

    // ---- Sky and haze.
    const previousBackground = scene.background;
    const previousBackgroundNode = scene.backgroundNode;
    const previousFog = scene.fog;
    scene.background = null;
    scene.backgroundNode = skyNode(time);
    scene.fog = new THREE.Fog(PAINT.horizon, 60, 260);

    const S = shapes();
    const props = propPlan(seed, quality);
    const meshes = [];
    const add = (mesh, { cast = true, receive = true, ink = true } = {}) => {
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        if (ink) inkGroup(mesh);
        group.add(mesh);
        meshes.push(mesh);
        return mesh;
    };
    const merged = (builder, name, opts) => {
        const mesh = new THREE.Mesh(builder.build(), mats.uber);
        mesh.name = name;
        mesh.matrixAutoUpdate = false;
        return add(mesh, opts);
    };

    // ---- Ground: one big disc, painted by its shader.
    const groundGeo = new THREE.CircleGeometry(420, lean ? 48 : 72);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.deleteAttribute("uv");
    const ground = new THREE.Mesh(groundGeo, mats.ground);
    ground.name = "ground";
    ground.matrixAutoUpdate = false;
    add(ground, { cast: false });

    // ---- The arch, crates, gates, emblems, bunting strings.
    const archB = new Builder();
    const arch = buildArch(archB, S, rand.fork("arch"));
    merged(archB, "arch");

    // The bell swings about its hanger.
    const bellB = new Builder();
    buildBell(bellB, S);
    const bell = new THREE.Mesh(bellB.build(), mats.bell);
    bell.name = "bell";
    bell.position.set(arch.bell.x, arch.bell.y, arch.bell.z);
    add(bell);

    const balloons = buildBalloons(arch.balloons, mats.balloon, quality);
    balloons.name = "balloons";
    add(balloons);
    const pennants = buildPennants(arch.pennants, mats.pennant);
    pennants.name = "pennants";
    add(pennants);

    // ---- Booths: frames, legs, bases, stages.
    const boothB = new Builder();
    buildBooths(boothB, S, { openStages });
    merged(boothB, "booths");

    // ---- Props on the grass.
    const propB = new Builder();
    const sr = rand.fork("sculptures");
    for (const s of props.sculptures) sculpture(propB, s, sr);
    for (const p of props.planters) planter(propB, p);
    for (const s of props.spotlights) spotlight(propB, S, s);
    for (const f of props.fences) littleFence(propB, S, f);
    fenceRing(propB, lean);
    merged(propB, "props");

    // ---- Horizon: hills and terraced towers (no shadows to cast that far).
    const farB = new Builder();
    horizon(farB, S, rand.fork("horizon"), lean);
    merged(farB, "horizon", { cast: false, receive: false });

    // ---- Trees, bushes, flowers.
    const trees = buildTrees(
        props.trees,
        props.outside,
        props.bushes,
        mats,
        quality
    );
    trees.canopy.name = "canopies";
    trees.far.name = "canopies-far";
    trees.bush.name = "bushes";
    trees.trunks.name = "trunks";
    add(trees.trunks);
    add(trees.canopy);
    add(trees.far, { cast: false });
    add(trees.bush);
    const flowers = buildFlowers(props.flowers, mats.flower);
    flowers.name = "flowers";
    add(flowers, { cast: false });

    scene.add(group);
    group.updateMatrixWorld(true);

    const colliders = colliderPlan(props);
    const stages = stagePlan();
    const screens = screenPlan().map((s) => {
        const position = new THREE.Vector3(s.x, s.y, s.z);
        const quaternion = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            s.rotationY
        );
        const faceMatrixWorld = new THREE.Matrix4().compose(
            position,
            quaternion,
            new THREE.Vector3(1, 1, 1)
        );
        return { ...s, position, quaternion, faceMatrixWorld };
    });

    let clock = 0;
    const buildMs = performance.now() - started;

    function inspect() {
        let triangles = 0;
        let draws = 0;
        let shadowDraws = 0;
        const byMesh = {};
        for (const m of meshes) {
            if (!m.visible) continue;
            const g = m.geometry;
            const tris =
                (g.index ? g.index.count : g.getAttribute("position").count) /
                3;
            const all = tris * (m.isInstancedMesh ? m.count : 1);
            byMesh[m.name] = Math.round(all);
            triangles += all;
            draws += 1;
            if (m.castShadow) shadowDraws += 1;
        }
        return {
            triangles: Math.round(triangles),
            draws,
            shadowDraws,
            meshes: meshes.length,
            materials: Object.keys(mats).length,
            textures: 0,
            colliders: colliders.length,
            buildMs: Math.round(buildMs),
            byMesh,
        };
    }

    return {
        group,
        colliders,
        bounds: { x: BOUNDS.centerX, z: BOUNDS.centerZ, r: BOUNDS.radius },
        groundAt,
        stages,
        screens,
        /**
         * Advance the plaza's motion (balloons, bunting, leaves, clouds,
         * bell) by `seconds`. `now` is accepted for the game loop's
         * signature; motion runs on the summed seconds, so a pause holds it.
         */
        // eslint-disable-next-line no-unused-vars
        update(seconds = 0, now) {
            clock += seconds;
            time.value = clock;
            bell.rotation.z = Math.sin(clock * 1.15) * 0.07;
            bell.rotation.x = Math.sin(clock * 0.8 + 1) * 0.025;
        },
        inspect,
        dispose() {
            scene.remove(group);
            for (const m of meshes) m.geometry.dispose();
            for (const m of Object.values(mats)) m.dispose();
            for (const g of Object.values(S)) g.dispose?.();
            if (scene.backgroundNode)
                scene.backgroundNode = previousBackgroundNode ?? null;
            scene.background = previousBackground ?? null;
            scene.fog = previousFog ?? null;
        },
    };
}
