/**
 * The bridge between WorldScriptHost and the native 3D engine: draws the
 * objects a script asks for in the real scene (so they sit behind walls and
 * work on WebGPU and WebGL alike), reads the player and camera, changes
 * artworks for as long as the script runs, and forwards keys and clicks.
 *
 * This file only puts the parts together; each has a file of its own in
 * ./engine: the script's things (things.ts, with how they are drawn in
 * thingLooks.ts, text.ts and geometry.ts, what is more than a shape in
 * specials.ts, and glides.ts), the space's artworks (artworks.ts), the
 * world's collision, openings and doors, and keys and clicks (input.ts).
 * All of them reach the engine through one file, ./engine/facade.ts.
 *
 * Loaded only when a space has scripts and the feature is on.
 */
import { BoxGeometry, Group, Mesh } from "three";
import type { WorldScriptSink } from "./host";
import type { HudCorner, SoundName } from "./protocol";
import { playSound } from "./sounds";
import { createLookCache } from "./looks";
import { NEUTRAL_STYLE, WorldStyle } from "./style";
import { createArtworks } from "./engine/artworks";
import { createCollisionHoles, createSolids } from "./engine/collision";
import { createDoors } from "./engine/doors";
import {
    addToScene,
    collisionWorld,
    compileForScene,
    drawEveryFrame,
    mainPlayer,
    onUpdate,
    sceneColors,
    teleport,
} from "./engine/facade";
import { createGlides } from "./engine/glides";
import { createInput, type ClickHit } from "./engine/input";
import { createOpenings } from "./engine/openings";
import { createScriptPhysics } from "./engine/physics";
import { createRoomLight } from "./engine/roomLight";
import { createSpecials } from "./engine/specials";
import { createThingLooks } from "./engine/thingLooks";
import { createThings } from "./engine/things";
import { createViewReader } from "./engine/view";

export { engineReady } from "./engine/facade";

export interface InterfaceSink {
    hud(key: string, text: string | null, corner: HudCorner): void;
    clearHud(): void;
    toast(text: string, seconds: number): void;
    banner(text: string | null, seconds: number): void;
}

const RENDER_SOURCE = "world-scripts";

/** Runs `work`; a failure is logged once and answered with `fallback`. */
let warned = false;
function guarded<T>(work: () => T, fallback: T): T {
    try {
        return work();
    } catch (error) {
        if (!warned) console.warn("World scripts: engine bridge", error);
        warned = true;
        return fallback;
    }
}

/** The world's own static collision, as triangles (x, y, z per corner). */
function worldTriangles(): Float32Array | null {
    const octree = collisionWorld()?.staticOctree;
    if (!octree) return null;
    const out: number[] = [];
    octree.traverseTriangles(({ a, b, c }) => {
        out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    });
    return out.length ? new Float32Array(out) : null;
}

export function createEngineSink(
    ui: InterfaceSink,
    initialStyle: WorldStyle = NEUTRAL_STYLE
) {
    let style = initialStyle;
    // A surface first used mid-play (a thrown ball's) has its shader built
    // off the frame; until then it wears a plain stand-in (thingLooks).
    const prepareMesh = new Mesh(new BoxGeometry(0.1, 0.1, 0.1));
    prepareMesh.frustumCulled = false;
    const looks = createLookCache({
        prepare: (material) => {
            const mesh = prepareMesh.clone();
            mesh.material = material;
            return compileForScene(mesh);
        },
    });
    const group = new Group();
    group.name = "world-scripts";
    addToScene(group);
    const solids = createSolids();
    const holes = createCollisionHoles();
    const openings = createOpenings(holes);
    const doors = createDoors();
    const glides = createGlides();
    const thingLooks = createThingLooks(looks, { prepare: compileForScene });
    // The room's own light on the script's things (most rooms are baked,
    // with no lights for a lit material to catch).
    const roomLight = createRoomLight({ hide: group });
    // ?roomlight=0 leaves it off, to compare.
    const lit = !/[?&]roomlight=0\b/.test(globalThis.location?.search ?? "");
    roomLight.onReady(() => {
        if (lit) looks.setEnvironment(roomLight.environment);
        const note = `world:room light (shade) from ${roomLight.source}${
            lit ? "" : " (off)"
        }`;
        console.info(note);
        // For a preview's load report (features/worlds/loadReport).
        if (process.env.NEXT_PUBLIC_LOAD_STAGES === "1")
            try {
                performance.mark(note);
            } catch {}
    });
    const physics = createScriptPhysics({
        holder: () => group,
        worldTriangles: () => guarded(() => worldTriangles(), null),
        player: () =>
            guarded(() => {
                const main = mainPlayer();
                if (!main) return null;
                const { x, y, z } = main.position;
                // A visitor is 1.75 m at scale 1; a big world draws them bigger.
                return {
                    position: [x, y, z],
                    height: 1.75 * (main.modelScale || 1),
                };
            }, null),
    });
    const things = createThings({
        physics,
        group,
        solids,
        glides,
        draw: (thing) => thingLooks.apply(thing, style),
        releaseLook: (key) => looks.release(key),
        special: createSpecials({
            looks,
            solids,
            openings,
            style: () => style,
        }),
    });
    const artworks = createArtworks();

    const sink: WorldScriptSink = {
        view: createViewReader(),
        artworks: artworks.list,
        addThing: things.add,
        setThing: things.set,
        removeThing: things.remove,
        place: things.place,
        setArtwork: artworks.set,
        resetArtworks: artworks.reset,
        // Reading a world's doors must never keep a script from starting.
        doors: () => guarded(() => doors.list(), []),
        setDoor: (id, open) => guarded(() => doors.set(id, open), undefined),
        resetDoors: () => guarded(() => doors.reset(), undefined),
        movePlayer: teleport,
        hud: ui.hud,
        clearHud: ui.clearHud,
        toast: ui.toast,
        banner: ui.banner,
        sound(name: SoundName, volume: number) {
            playSound(name, volume);
        },
        push: physics.push,
        setVelocity: physics.setVelocity,
        setGravity: physics.setGravity,
        physicsFrame: physics.frame,
    };

    // Frames, keys and clicks.
    let onFrame: ((dt: number) => void) | null = null;
    const stopUpdates = onUpdate((delta) => {
        glides.update(delta);
        // the collision world is built after the model and again on travel
        guarded(() => {
            solids.sync();
            openings.sync();
            // Bodies move before what follows them (solids, avatars) looks.
            physics.step(delta);
            things.frame();
            solids.flush();
            // Taken where the visitor is once there are things to light.
            const main = group.children.length ? mainPlayer() : null;
            if (main && lit) {
                const { x, y, z } = main.position;
                roomLight.around([x, y + 1.5, z]);
            }
        }, undefined);
        onFrame?.(delta);
    });
    const input = createInput({ group, thingOf: things.idOf });

    return {
        sink,
        /** The world's sky and fog colours, for writing its style. */
        colors: sceneColors,
        /** A new creative direction: every thing drawn in "style" follows it. */
        setStyle(next: WorldStyle) {
            style = next;
            things.redraw();
        },
        /**
         * A script is running: the picture changes every frame. Off, the
         * world goes back to drawing only when something changed.
         */
        setActive(active: boolean) {
            drawEveryFrame(RENDER_SOURCE, active);
        },
        bind(handlers: {
            frame: (dt: number) => void;
            key: (down: boolean, key: string, code: string) => void;
            click: (hit: ClickHit) => void;
        }) {
            onFrame = handlers.frame;
            input.bind({ key: handlers.key, click: handlers.click });
        },
        dispose() {
            stopUpdates();
            drawEveryFrame(RENDER_SOURCE, false);
            input.dispose();
            things.dispose();
            physics.dispose();
            roomLight.dispose();
            openings.dispose();
            holes.dispose();
            solids.dispose();
            doors.reset();
            looks.dispose();
            thingLooks.dispose();
            artworks.reset();
            group.removeFromParent();
        },
    };
}
