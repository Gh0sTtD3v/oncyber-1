/**
 * Draws the space's walkable area over the world while editing (World
 * settings > Walking > Show walkable area), so its owner sees where AI
 * characters can go. Never saved and never shown to visitors.
 */
import {
    BufferGeometry,
    Float32BufferAttribute,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    WireframeGeometry,
    LineSegments,
    LineBasicMaterial,
} from "three";
import { RenderDemand } from "@components/_3DExhibit-v2/three/utils/renderDemand";
import { onNavmeshReset, worldNavmesh, currentSpace } from "./worldNavmesh";

/** Lifted off the floor so it isn't hidden inside it (units). */
const LIFT = 0.03;

// tokens-ok: paint for a 3D overlay, not interface colour.
const FILL = 0x2fd4a0;
// tokens-ok: paint for a 3D overlay, not interface colour.
const EDGE = 0xffffff;

/** The space's root: the overlay hangs there, outside its collision meshes. */
function sceneRoot(space: any): Object3D | null {
    let node: Object3D | null = space?.scene?.spaceScene ?? space?.scene;
    if (!node?.isObject3D) return null;
    while (node.parent) node = node.parent;
    return node;
}

/** The overlay's mesh, built from the navmesh's own triangles. */
export function outlineObject(outline: {
    positions: number[];
    indices: number[];
}): Object3D {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new Float32BufferAttribute(outline.positions, 3)
    );
    geometry.setIndex(outline.indices);
    const group = new Object3D();
    group.name = "walkable-area";
    group.userData.navmeshOverlay = true;
    group.position.y = LIFT;
    group.renderOrder = 10;
    group.add(
        new Mesh(
            geometry,
            new MeshBasicMaterial({
                color: FILL,
                transparent: true,
                opacity: 0.35,
                depthWrite: false,
            })
        ),
        new LineSegments(
            new WireframeGeometry(geometry),
            new LineBasicMaterial({
                color: EDGE,
                transparent: true,
                opacity: 0.25,
                depthWrite: false,
            })
        )
    );
    return group;
}

function dispose(object: Object3D) {
    object.removeFromParent();
    object.traverse((node: any) => {
        node.geometry?.dispose?.();
        node.material?.dispose?.();
    });
}

let shown: Object3D | null = null;
let wanted = false;
let stopListening: (() => void) | null = null;
let drawing = 0;

async function draw() {
    const ticket = ++drawing;
    if (shown) dispose(shown);
    shown = null;
    const space = currentSpace();
    const navmesh = await worldNavmesh();
    // Turned off, or redrawn again, while it was being built.
    if (!wanted || ticket !== drawing) return;
    const root = sceneRoot(space);
    if (!navmesh || !root) {
        console.info("[ai-walk] no walkable area to show in this space");
        RenderDemand.invalidate();
        return;
    }
    shown = outlineObject(navmesh.outline());
    root.add(shown);
    RenderDemand.invalidate();
}

/** Shows or hides the walkable area; it redraws when the settings change. */
export function showWalkableArea(show: boolean) {
    wanted = show;
    if (show) {
        stopListening ??= onNavmeshReset(() => {
            if (wanted) draw();
        });
        draw();
        return;
    }
    drawing++;
    stopListening?.();
    stopListening = null;
    if (shown) dispose(shown);
    shown = null;
    RenderDemand.invalidate();
}

export function isWalkableAreaShown() {
    return wanted;
}
