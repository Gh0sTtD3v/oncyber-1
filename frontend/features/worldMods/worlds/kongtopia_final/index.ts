import type { Mesh } from "three/webgpu";
import type { WorldMod } from "../../types";
import { setupDrivableBoat } from "../../boat/drivableBoat";
import { engineBoatHost } from "../../boat/engineBoatHost";
import { swellWater } from "../../boat/waveNodes";
import { HARBOUR_SWELL } from "../../boat/waves";
import { applyRoughnessFromColor } from "../../roomMaterials/roughnessFromColor";
import { drawNeonSky } from "./neonSky";

/**
 * Kongtopia. Its room is a rebuilt file (roomFile.ts, made by
 * tasks/world-optimize) whose materials read their roughness from their
 * colour texture; its sky is drawn by a shader; its water has a swell; and
 * the boat at the dock can be driven.
 */
const kongtopia: WorldMod = {
    onBackground: ({ background }) => drawNeonSky(background),

    onRoom(context) {
        const { space, model, mobile, roomParameters } = context;
        // The rebuilt room dropped the roughness maps that only repeated the
        // colour; this puts the same roughness back from the colour itself.
        applyRoughnessFromColor(model);

        const waterLevel = roomParameters?.waterOptions?.position?.y ?? -2;
        const water = space.water as Mesh | null | undefined;
        const swell = water?.isMesh
            ? swellWater(water, HARBOUR_SWELL, mobile ? 72 : 144)
            : null;

        const undoBoat = setupDrivableBoat({
            host: engineBoatHost(),
            space,
            model,
            colliders: context.colliders,
            mixer: context.mixer,
            animations: context.animations,
            boatName: "Entry_Boat_pbr",
            // named by the room's recipe (tasks/world-optimize)
            gateName: "Boat_Gate_Col",
            waterLevel,
            waves: HARBOUR_SWELL,
            waterClock: swell?.time,
            rideHeight: 2.4,
            // at the wheel, behind the windscreen
            helm: [5.5, -1.9, 0],
            gangway: { minX: -5, maxX: 7, y: -0.3 },
            berthMargin: 1.6,
            limit: { x: 0, z: 0, radius: 430 },
            chase: { distance: 34, height: 5 },
            mobile,
        });

        return () => {
            undoBoat?.();
            swell?.undo();
        };
    },
};

export default kongtopia;
