import type { Vector3 } from "three/webgpu";
import Camera from "@components/_3DExhibit-v2/three/camera";
import Emitter from "@components/_3DExhibit-v2/three/events/emitter";
import Events from "@components/_3DExhibit-v2/three/events/events";
import Players from "@components/_3DExhibit-v2/three/factory/player";
import { IS_FIRST_PERSON } from "@components/_3DExhibit-v2/three/constants";
import { RenderDemand } from "@components/_3DExhibit-v2/three/utils/renderDemand";
import type { BoatHost } from "./drivableBoat";

const CONTINUOUS = "world-boat";

/**
 * The boat's link to the engine. While the visitor is at the wheel their
 * avatar is `deactivated`: the walking physics, the movement keys and the
 * arrow-key turn all stand down (as they do for a seated speaker), so the
 * same keys can drive the boat and the avatar goes where the boat puts it.
 */
export function engineBoatHost(): BoatHost {
    const walking = () => (Camera as any).currentControls?.world;
    const listen = (name: string, callback: (...args: any[]) => void) => {
        Emitter.on(name, callback);
        return () => Emitter.off(name, callback);
    };
    const still = () => walking()?.playerState?.veclocity?.set?.(0, 0, 0);
    return {
        playerPosition: () => (Players as any).main?.position ?? null,
        keys: () => walking()?.playerState?.keyStates ?? {},
        camera: () => (Camera as any).current ?? null,
        // The engine places its camera on PRE_UPDATE and draws on UPDATE.
        // Listeners run in the order they were added, and the engine's were
        // added when it started: these run after its camera, before the draw.
        onFrame: (callback) => listen(Events.PRE_UPDATE, callback),
        onLateFrame: (callback) => listen(Events.PRE_UPDATE, callback),
        onKeyDown: (callback) => listen(Events.KEY_DOWN, callback),
        hold(held) {
            const player = (Players as any).main;
            if (!player) return;
            player.deactivated = held;
            still();
        },
        isHeld: () => !!(Players as any).main?.deactivated,
        place(position: Vector3, facingX: number, facingZ: number) {
            const player = (Players as any).main;
            if (!player) return;
            player.position.copy(position);
            player.rotation.set(0, Math.atan2(facingX, facingZ), 0);
            const world = walking();
            if (!world) return;
            const head = player.avatar3D?.headPosition?.y ?? 1.6;
            world.firstPersonPos?.set(
                position.x,
                position.y + head,
                position.z
            );
            if (IS_FIRST_PERSON)
                world.target?.set(position.x, position.y + head, position.z);
        },
        standAt(position: Vector3) {
            (Camera as any).teleportTo?.(position.clone());
            still();
        },
        turnCamera(radians: number) {
            const camera = (Camera as any).current;
            // PlayerCamera.move takes pixels; its angles are in degrees
            const perPixel = (camera?.sensitivity?.x ?? 0) / 2;
            if (typeof camera?.move !== "function" || !(perPixel > 0))
                return false;
            if (radians)
                camera.move((-radians * (180 / Math.PI)) / perPixel, 0);
            return true;
        },
        setContinuous: (active) =>
            RenderDemand.setContinuous(CONTINUOUS, active),
    };
}
