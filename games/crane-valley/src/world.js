// Everything in the valley besides the plane, built around the route from
// one seed: the land and water (terrain.js), the village and the shrine
// (village.js), the forests (trees.js), the cranes (cranes.js), clouds and
// the air's little movements (fx.js).
import { buildCranes } from "./cranes.js";
import { createFx } from "./fx.js";
import { createRandom } from "./rng.js";
import { buildTerrain, buildWater } from "./terrain.js";
import { buildTrees } from "./trees.js";
import { buildVillage, layoutVillage } from "./village.js";

export async function buildWorld({
    scene,
    route,
    field,
    land,
    seed,
    progress,
}) {
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const random = createRandom(`${seed}:world`);
    progress?.(0, "Raising the hills…");
    const layout = layoutVillage({
        route,
        land,
        random: random.fork("village").next,
    });
    const terrain = buildTerrain(land, field);
    scene.add(terrain);
    await tick();
    progress?.(0.35, "Filling the river…");
    const water = buildWater(land, route);
    scene.add(water);
    await tick();
    progress?.(0.45, "Building the village…");
    const village = buildVillage(layout, random.fork("houses").next);
    scene.add(village);
    await tick();
    progress?.(0.6, "Planting the forests…");
    const trees = buildTrees({
        land,
        route,
        field,
        random: random.fork("trees").next,
        blocked: layout.isTaken,
    });
    scene.add(trees.scatter.group);
    await tick();
    progress?.(0.85, "Folding paper cranes…");
    const cranes = buildCranes({ route, land });
    scene.add(cranes.mesh);
    const fx = createFx({ scene, route, land, random: random.fork("fx").next });
    progress?.(1, "Folding paper cranes…");

    return {
        cranes,
        trees,
        fx,
        update(dt, camera, flight) {
            trees.scatter.update(camera);
            fx.update(dt, camera, flight);
        },
        stats: () => ({
            trees: trees.scatter.total,
            treesDrawn: trees.scatter.stats().drawn,
            treeTriangles: trees.scatter.stats().triangles,
            buildings: village.userData.count,
            terrainTriangles: terrain.userData.triangles,
        }),
        dispose() {
            trees.scatter.dispose();
            fx.dispose();
        },
    };
}
