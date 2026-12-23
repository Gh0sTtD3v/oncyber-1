/**
 * For tests: a world with a real scene graph for a script's things (the
 * engine's own engine/things.ts, drawing nothing), and the rest of the
 * sink written down. Used by the in-world tests and the throughput test.
 * Its importer mocks ./engine/facade and ./engine/specials, as
 * engine/things.test.ts does.
 */
import { Group, Object3D } from "three";
import type { WorldScriptSink } from "./host";
import { createGlides } from "./engine/glides";
import { createThings } from "./engine/things";

export function sceneWorld() {
    const group = new Group();
    const calls: string[] = [];
    const hud = new Map<string, string>();
    const glides = createGlides();
    const solids: any = {
        set(_id: string, _holder: Object3D, _positions: unknown) {},
        moved: (id: string) => void calls.push(`solid moved ${id}`),
    };
    const things = createThings({
        group,
        solids,
        glides,
        draw: () => {},
        releaseLook: () => {},
        special: (id) => ({
            update: () => {},
            moved: () => void calls.push(`special moved ${id}`),
            frame: () => {},
            dispose: () => {},
        }),
    });
    const sink: WorldScriptSink = {
        view: () => ({
            player: { position: [0, 0, 0], forward: [0, 0, 1], yaw: 0 },
            camera: { position: [0, 1.6, 0], forward: [0, 0, 1] },
        }),
        artworks: () => [],
        addThing: things.add,
        setThing: things.set,
        removeThing: things.remove,
        place: things.place,
        setArtwork: () => {},
        resetArtworks: () => {},
        doors: () => [],
        setDoor: () => {},
        resetDoors: () => {},
        movePlayer: () => void calls.push("move player"),
        hud(key, text) {
            if (text == null) hud.delete(key);
            else hud.set(key, text);
        },
        clearHud: () => hud.clear(),
        toast: () => {},
        banner: () => {},
        sound: () => {},
    };
    const named = (id: string) => group.getObjectByName(`world-script:${id}`);
    return {
        group,
        calls,
        hud,
        things,
        sink,
        named,
        /** One of the world's frames: the engine's update, then the script's. */
        frame(host: { frame(dt: number): void }, dt = 1 / 60) {
            glides.update(dt);
            things.frame();
            host.frame(dt);
        },
    };
}
