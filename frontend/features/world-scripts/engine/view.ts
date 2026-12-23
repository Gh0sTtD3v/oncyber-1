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
 * The view a script is told. At a visitor's arrival their avatar is drawn
 * up in the air (2.8 m in a warehouse) for most of a second while the
 * walking controls already stand them on the floor; a script that started
 * then built everything that high, and a tower of crates fell before
 * anyone touched it. So while the controls say the visitor stands on a
 * floor, their feet are reported on the floor under them. Off it (a jump,
 * a fall, flying) they are where the avatar is.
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
    return () => {
        const view = read();
        if (onFloor() !== true) return view;
        const below = floor(view.player.position);
        if (below != null) view.player.position[1] = below;
        return view;
    };
}
