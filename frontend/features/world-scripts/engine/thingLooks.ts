/**
 * How a thing is drawn: its text into a texture, or its surface from the
 * shared looks (../looks.ts), with the drawn outline a style may ask for.
 * A model, a solid, an opening or an avatar draws itself (./specials.ts)
 * and is only told.
 */
import {
    Mesh,
    SphereGeometry,
    type Material,
    type MeshBasicMaterial,
    type SpriteMaterial,
} from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import {
    createOutlineMaterial,
    resolveLook,
    type createLookCache,
} from "../looks";
import type { WorldStyle } from "../style";
import { drawText } from "./text";
import type { Thing } from "./things";

type Looks = ReturnType<typeof createLookCache>;

/**
 * A new surface's shader can take half a second to build, and the frame
 * that first draws it waits (a thrown ball's first throw). Until the
 * look's own shader is built off the frame (`looks` prepares it), the
 * thing wears a plain stand-in of its colour, whose one shader is built
 * once, here, ahead of play.
 */
function createStandIns(prepare?: (mesh: Mesh) => Promise<unknown>) {
    const made = new Map<string, Material>();
    const standIn = (color: string, opacity: number) => {
        const key = color + "|" + opacity;
        let material = made.get(key);
        if (!material) {
            material = new MeshStandardNodeMaterial({
                color,
                roughness: 0.6,
                metalness: 0,
                transparent: opacity < 1,
                opacity,
            });
            made.set(key, material);
        }
        return material;
    };
    // Until its own shader is built, a stand-in would wait just the same:
    // the world's first things are drawn as they always were.
    let ready = false;
    if (prepare) {
        const warm = new Mesh(
            new SphereGeometry(0.1, 8, 6),
            // tokens-ok: a 3D material only built, never drawn
            standIn("#fff", 1)
        );
        warm.frustumCulled = false;
        prepare(warm)
            .then(() => {
                ready = true;
            })
            .catch(() => undefined)
            .then(() => warm.geometry.dispose());
    }
    return {
        standIn,
        get ready() {
            return ready;
        },
        dispose() {
            made.forEach((material) => material.dispose());
            made.clear();
        },
    };
}

export function createThingLooks(
    looks: Looks,
    { prepare }: { prepare?: (mesh: Mesh) => Promise<unknown> } = {}
) {
    let outlineMaterial: ReturnType<typeof createOutlineMaterial> | null = null;
    const standIns = createStandIns(prepare);
    return {
        /** Draws `thing` as its properties and the world's style say now. */
        apply(thing: Thing, style: WorldStyle) {
            const { props } = thing;
            if (thing.special) {
                thing.special.update(props);
                thing.object.visible = props.visible !== false;
                return;
            }
            if (props.shape === "text") {
                const { texture, aspect } = drawText(props, thing.texture);
                thing.texture = texture;
                const material = thing.material as
                    | SpriteMaterial
                    | MeshBasicMaterial;
                material.map = texture;
                material.transparent = true;
                material.opacity = props.opacity ?? 1;
                material.needsUpdate = true;
                const height = props.size?.[1] ?? 0.5;
                const base = props.scale ?? [1, 1, 1];
                thing.object.scale.set(
                    height * aspect * base[0],
                    height * base[1],
                    base[2]
                );
            } else {
                const spec = resolveLook(
                    props,
                    style,
                    props.shape === "plane" || props.shape === "ring"
                );
                const taken = looks.take(spec);
                if (thing.lookKey) looks.release(thing.lookKey);
                thing.lookKey = taken.key;
                thing.material = taken.material;
                const mesh = thing.object as Mesh;
                if (taken.ready || !standIns.ready)
                    mesh.material = taken.material;
                else {
                    mesh.material = standIns.standIn(spec.color, spec.opacity);
                    taken.whenReady.then(() => {
                        // Still wearing this look: put it on.
                        if (thing.lookKey === taken.key)
                            mesh.material = taken.material;
                    });
                }
                const outlined =
                    style.outline && !["plane", "ring"].includes(props.shape);
                if (outlined && !thing.outline && thing.geometry) {
                    outlineMaterial =
                        outlineMaterial || createOutlineMaterial();
                    thing.outline = new Mesh(thing.geometry, outlineMaterial);
                    thing.outline.raycast = () => undefined;
                    thing.object.add(thing.outline);
                } else if (!outlined && thing.outline) {
                    thing.outline.removeFromParent();
                    thing.outline = undefined;
                }
                if (thing.outline)
                    thing.outline.visible = (props.opacity ?? 1) >= 1;
            }
            thing.object.visible = props.visible !== false;
        },
        dispose() {
            outlineMaterial?.dispose();
            standIns.dispose();
        },
    };
}
