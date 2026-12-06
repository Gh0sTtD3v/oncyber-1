/**
 * What the Kongtopia mod does to the room, for the shots tool
 * (`--mod shots/kongtopia_final.mod.ts`): the same functions the site runs,
 * with a stand-in for the engine around them.
 *
 * A view may carry `boat: { keys: ["KeyW", "KeyA"], seconds: 12 }` to take
 * the wheel and hold those keys for that long before the picture, and
 * `follow: { distance, height, side }` to aim the camera at the boat.
 * Add `?sky=image` to keep the sky image instead of the drawn sky.
 */
import {
    Mesh,
    MeshBasicMaterial,
    MeshStandardNodeMaterial,
    PlaneGeometry,
    SphereGeometry,
    Vector3,
} from "three/webgpu";
import {
    setupDrivableBoat,
    type BoatHost,
} from "../../../frontend/features/worldMods/boat/drivableBoat";
import { swellWater } from "../../../frontend/features/worldMods/boat/waveNodes";
import { HARBOUR_SWELL } from "../../../frontend/features/worldMods/boat/waves";
import { applyRoughnessFromColor } from "../../../frontend/features/worldMods/roomMaterials/roughnessFromColor";
import { drawNeonSky } from "../../../frontend/features/worldMods/worlds/kongtopia_final/neonSky";

const query = new URLSearchParams(location.search);
const WATER_LEVEL = -2;

let frame: ((delta: number) => void) | null = null;
const held: Record<string, boolean> = {};
let holding = false;
const player = new Vector3(1, -0.3, 15.8);
let boat: any = null;
let driving = false;

const host: BoatHost = {
    playerPosition: () => player,
    keys: () => held,
    camera: () => null,
    onFrame(callback) {
        frame = callback;
        return () => (frame = null);
    },
    onLateFrame: () => () => {},
    onKeyDown: () => () => {},
    hold: (value) => (holding = value),
    isHeld: () => holding,
    place: (position) => player.copy(position),
    standAt: (position) => player.copy(position),
    turnCamera() {},
    setContinuous() {},
};

export default {
    onModel({ scene, world }: { scene: any; world: any }) {
        const state: Record<string, unknown> = {
            roughnessFromColor: applyRoughnessFromColor(scene),
        };

        if (query.get("sky") !== "image") {
            // what BackgroundFactory makes of a sky image
            const sphere = new Mesh(
                new SphereGeometry(2, 8, 8),
                new MeshBasicMaterial({ name: "BackgroundSharpMaterial" })
            );
            sphere.frustumCulled = false;
            world.add(sphere);
            state.sky = drawNeonSky(sphere);
            world.background = null;
        }

        // a plain stand-in for the engine's mirror water, with the same swell
        const water = new Mesh(
            new PlaneGeometry(1, 1),
            new MeshStandardNodeMaterial({
                color: 0x3a0a55,
                roughness: 0.25,
                metalness: 0.6,
            })
        );
        water.rotation.x = -Math.PI / 2;
        water.position.y = WATER_LEVEL;
        water.scale.set(1000, 1000, 1);
        world.add(water);
        const swell = swellWater(water, HARBOUR_SWELL, 144);

        const colliders: any[] = [];
        for (const group of scene.children) {
            if (!/^collision/i.test(group.name)) continue;
            group.traverse(
                (node: any) => node.material && colliders.push(node)
            );
        }
        const mixer = { clipAction: () => ({ stop() {} }) } as any;
        const undo = setupDrivableBoat({
            host,
            space: world,
            model: scene,
            colliders,
            mixer,
            animations: [],
            boatName: "Entry_Boat_pbr",
            gateName: "Boat_Gate_Col",
            waterLevel: WATER_LEVEL,
            waves: HARBOUR_SWELL,
            waterClock: swell.time,
            rideHeight: 2.4,
            helm: [5.5, -1.9, 0],
            gangway: { minX: -5, maxX: 7, y: -0.3 },
            berthMargin: 1.6,
            limit: { x: 0, z: 0, radius: 430 },
            chase: { distance: 34, height: 5 },
        });
        state.boat = !!undo;
        boat = (window as any).__worldBoat ?? null;
        return state;
    },

    onView(view: any, { camera }: { camera: any }) {
        if (!boat || !frame) return;
        if (view.boat) {
            if (!driving) {
                boat.toggle();
                driving = true;
            }
            for (const key of Object.keys(held)) delete held[key];
            for (const key of view.boat.keys || []) held[key] = true;
            for (let t = 0; t < (view.boat.seconds || 0); t += 1 / 60)
                frame(1 / 60);
        } else if (driving) {
            boat.toggle();
            driving = false;
            frame(1 / 60);
        }
        if (view.follow) {
            const { distance = 34, height = 8, side = 0 } = view.follow;
            const { x, y, z, heading } = boat.state;
            const angle = heading + side;
            camera.position.set(
                x - Math.cos(angle) * distance,
                y + height,
                z + Math.sin(angle) * distance
            );
            camera.lookAt(x, y + 2, z);
        }
    },
};
