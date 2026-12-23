import * as THREE from "three";
import type { NameTagOptions } from "../tag.ts";
import { createNameTagBatch, type LabelEntry } from "./nameBatch.ts";

export function tagMode(options: NameTagOptions) {
    if (options.nameTagMode === "custom" || options.nameTagMode === "sprite")
        return options.nameTagMode;
    if (typeof document === "undefined")
        return options.canvas ? "sprite" : "custom";
    if (options.canvas && !options.nameTagMode) return "sprite";
    return "batch";
}

const groups = new WeakMap<THREE.Scene, ReturnType<typeof groupForScene>>();

function groupForScene(world: THREE.Scene) {
    const entries: LabelEntry[] = [];
    const viewport = new THREE.Vector4();
    const previous = world.onBeforeRender;
    const batch = createNameTagBatch(undefined, { inScene: true });
    // Three updates the camera and all attached rigs before this hook.
    // Waiting for mesh.onBeforeRender would upload last frame's positions.
    const before: THREE.Scene["onBeforeRender"] = function (...args) {
        previous.apply(world, args);
        if (!entries.length) return;
        const [renderer, , camera] = args;
        renderer.getViewport(viewport);
        if (!viewport.z || !viewport.w || world.overrideMaterial) {
            batch.mesh.visible = false;
            return;
        }
        batch.project(world, camera, entries, viewport.z, viewport.w);
    };
    world.onBeforeRender = before;
    world.add(batch.mesh);
    return {
        attach(entry: LabelEntry) {
            entries.push(entry);
            return () => {
                entries.splice(entries.indexOf(entry), 1);
                if (entries.length) return;
                groups.delete(world);
                if (world.onBeforeRender === before)
                    world.onBeforeRender = previous;
                batch.dispose();
            };
        },
    };
}

// Listen to attachment changes instead of polling all parents every tick.
// This also covers rigs constructed off-scene or moved between worlds.
export function bindTag(
    tag: LabelEntry["tag"] & { readonly name: string },
    worker: boolean,
    portrait?: CanvasImageSource
) {
    const path: THREE.Object3D[] = [];
    let detach: (() => void) | undefined;
    function disconnect() {
        for (const node of path) {
            node.removeEventListener("added", connect);
            node.removeEventListener("removed", connect);
        }
        path.length = 0;
        detach?.();
        detach = undefined;
    }
    function connect() {
        disconnect();
        let node: THREE.Object3D | null = tag.object;
        while (node) {
            const world = node as THREE.Scene;
            if (world.isScene) {
                let group = groups.get(world);
                if (!group) {
                    group = groupForScene(world);
                    groups.set(world, group);
                }
                detach = group.attach({
                    tag,
                    worker,
                    photo: portrait ?? null,
                    get name() {
                        return tag.name;
                    },
                });
                break;
            }
            path.push(node);
            node.addEventListener("added", connect);
            node.addEventListener("removed", connect);
            node = node.parent;
        }
    }
    connect();
    return disconnect;
}
