/**
 * Where the visitor stands and looks, as a script is told every frame.
 */
import { Vector3 } from "three";
import type { WorldView } from "../host";
import { currentCamera, floorBelow, mainPlayer, playerOnFloor } from "./facade";

export function readView(): WorldView {
    const camera = currentCamera();
    const forward = camera
        ? camera.getWorldDirection(new Vector3())
        : new Vector3(0, 0, -1);
    const cameraPosition = camera
        ? camera.getWorldPosition(new Vector3())
        : new Vector3();
    const position = mainPlayer()?.position ?? cameraPosition;
    const flat = new Vector3(forward.x, 0, forward.z);
    if (flat.lengthSq() > 0) flat.normalize();
    return {
        player: {
            position: [position.x, position.y, position.z],
            forward: [flat.x, flat.y, flat.z],
            yaw: Math.atan2(flat.x, flat.z),
        },
        camera: {
            position: [cameraPosition.x, cameraPosition.y, cameraPosition.z],
            forward: [forward.x, forward.y, forward.z],
        },
    };
}

/**
 * The view a script is told, from its start. A visitor arrives above the
 * floor and is held there while the world comes in; a script that started
 * then read world.player.position in the air (2.8 m up in a warehouse) and
 * built there, so a tower of crates fell before anyone touched it. Until
 * the visitor has once stood on a floor, their feet are reported on the
 * floor under them. After that (jumps included) they are where they are.
 */
export function createViewReader(
    read: () => WorldView = readView,
    {
        onFloor = playerOnFloor,
        floor = floorBelow,
    }: {
        onFloor?: () => boolean | null;
        floor?: (point: [number, number, number]) => number | null;
    } = {}
): () => WorldView {
    let landed = false;
    let told = 0;
    return () => {
        const view = read();
        // TEMPORARY diagnostic for the preview's load report.
        if (process.env.NEXT_PUBLIC_LOAD_STAGES === "1" && told < 12) {
            const y = view.player.position[1];
            const key = `world:view y=${y.toFixed(
                2
            )} onFloor=${onFloor()} floor=${floor(
                view.player.position
            )} landed=${landed}`;
            told++;
            try {
                performance.mark(key);
            } catch {}
        }
        if (landed) return view;
        if (onFloor() !== false) {
            landed = true;
            return view;
        }
        const below = floor(view.player.position);
        if (below != null) view.player.position[1] = below;
        return view;
    };
}
