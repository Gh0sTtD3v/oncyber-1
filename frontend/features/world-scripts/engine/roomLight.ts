/**
 * Light for a script's things from the room itself. Most spaces have
 * their light baked into their textures: there are next to no lights in
 * the scene for a lit material to catch, so a crate came out as one flat
 * colour. The room's light is what the room looks like all around, so
 * that is what their materials take: warm from a lit ceiling, dark from
 * the floor, the hall itself in a glossy ball.
 *
 * Most rooms already have that picture: the environment the engine made
 * for the room's reflections (the room's 360 image, or the room drawn all
 * around when it loaded). It is used as it is. Next is the 360 a space
 * took at its arrival point for portals and previews. A space with
 * neither is drawn into a small cube where the things are (six views,
 * the script's own things hidden), and again only when the things are
 * far from where it was taken.
 */
import { CubeCamera, HalfFloatType, type Object3D } from "three";
import * as WebGPU from "three/webgpu";
import { pmremTexture } from "three/tsl";
import {
    describeRoomEnvironment,
    panoramaLight,
    roomEnvironment,
    roomPanorama,
    worldRenderer,
    worldScene,
} from "./facade";

type Vec3 = [number, number, number];

/** What the engine holds for the room's light, for the preview's report. */
function describeRoom(): string {
    try {
        return describeRoomEnvironment();
    } catch {
        return "";
    }
}

/** A mark for a preview's load report (features/worlds/loadReport). */
function mark(name: string) {
    if (process.env.NEXT_PUBLIC_LOAD_STAGES !== "1") return;
    try {
        performance.mark(name);
    } catch {}
}

/** Six views of this many pixels a side: light, not a picture. */
export const ROOM_LIGHT_SIZE = 128;
/** Taken again when the things are this far from the last place. */
export const ROOM_LIGHT_MOVE = 12;

/** Whether the room should be taken again for things now at `at`. */
export function shouldRetake(last: Vec3 | null, at: Vec3): boolean {
    if (!last) return true;
    const dx = at[0] - last[0],
        dy = at[1] - last[1],
        dz = at[2] - last[2];
    return dx * dx + dy * dy + dz * dz > ROOM_LIGHT_MOVE * ROOM_LIGHT_MOVE;
}

export interface RoomLightSources {
    /** The room's environment as the engine made it, if it has one. */
    room: () => unknown;
    panorama: () => string | null;
    fromPanorama: (url: string) => Promise<unknown>;
    renderer: () => Promise<any>;
    scene: () => Object3D | null;
}

const ENGINE: RoomLightSources = {
    room: roomEnvironment,
    panorama: roomPanorama,
    fromPanorama: panoramaLight,
    renderer: worldRenderer,
    scene: worldScene,
};

export function createRoomLight({
    hide,
    sources = ENGINE,
}: {
    /** The script's own things: not part of the room they are lit by. */
    hide: Object3D;
    sources?: Partial<RoomLightSources>;
}) {
    const from = { ...ENGINE, ...sources };
    let target: any = null;
    let camera: CubeCamera | null = null;
    let node: unknown = null;
    /** Where the room was drawn; a picture needs no retaking. */
    let last: Vec3 | null = null;
    let panorama: string | null = null;
    let room: unknown = null;
    let taking: Promise<void> | null = null;
    let disposed = false;
    const listeners = new Set<() => void>();

    const ready = (next: unknown) => {
        const first = !node;
        node = next;
        if (first) listeners.forEach((listener) => listener());
    };

    /** The room's environment or the space's 360. False: neither. */
    async function fromPicture(): Promise<boolean> {
        const map = from.room();
        mark(
            `world:room light sources room=${map ? "yes" : "no"} 360=${
                from.panorama() ? "yes" : "no"
            } ${describeRoom()}`
        );
        if (map) {
            if (map !== room) {
                room = map;
                panorama = null;
                ready(pmremTexture(map as any));
            }
            return true;
        }
        const url = from.panorama();
        if (!url) return false;
        if (url === panorama) return true;
        const texture = await from.fromPanorama(url);
        if (disposed || !texture) return false;
        panorama = url;
        ready(pmremTexture(texture as any));
        return true;
    }

    async function drawn(at: Vec3) {
        if (!shouldRetake(last, at)) return;
        const draw = await from.renderer();
        const scene = from.scene();
        if (disposed || !draw || !scene) return;
        if (!target) {
            target = new (WebGPU as any).CubeRenderTarget(ROOM_LIGHT_SIZE, {
                type: HalfFloatType,
                generateMipmaps: true,
            });
            camera = new CubeCamera(0.05, 400, target);
        }
        camera!.position.set(at[0], at[1], at[2]);
        camera!.updateMatrixWorld(true);
        const shown = hide.visible;
        hide.visible = false;
        try {
            camera!.update(draw, scene as any);
        } finally {
            hide.visible = shown;
        }
        last = at;
        if (!node) ready(pmremTexture(target.texture));
    }

    return {
        /** The room's light as a material's environment, once there. */
        get environment() {
            return node;
        },
        /** Which picture the light came from, for the preview's report. */
        get source(): "room" | "360" | "drawn" | null {
            return room ? "room" : panorama ? "360" : last ? "drawn" : null;
        },
        /** Called once the light is first there. */
        onReady(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        /** Things are around `at`: light them from the room. */
        around(at: Vec3) {
            if (disposed || taking) return;
            const map = from.room();
            if (room && map === room) return;
            if (!map && panorama && panorama === from.panorama()) return;
            if (!map && !panorama && !shouldRetake(last, at)) return;
            taking = fromPicture()
                .catch((error) => {
                    console.warn("World scripts: the room's 360", error);
                    mark("world:room light 360 failed");
                    return false;
                })
                .then((done) => (done ? undefined : drawn(at)))
                .catch((error) => {
                    console.warn("World scripts: room light", error);
                    mark("world:room light failed");
                })
                .finally(() => (taking = null));
        },
        dispose() {
            disposed = true;
            target?.dispose();
            target = null;
            camera = null;
            listeners.clear();
        },
    };
}
