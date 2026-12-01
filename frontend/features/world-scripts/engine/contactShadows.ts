/**
 * A soft shadow under each thing physics moves: the darkening where a
 * crate meets the floor, or the crate under it. Without it a body on a
 * baked floor looked pasted on, however it was lit. One small dark disc
 * per body, laid on whatever is below it (a ray through the physics
 * world: the room's floor or another body), larger and fainter the higher
 * the thing is, gone above a couple of metres.
 */
import { Box3, Mesh, PlaneGeometry, Vector3, type Object3D } from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
    float,
    length,
    materialOpacity,
    smoothstep,
    uv,
    vec2,
    vec3,
} from "three/tsl";

type Vec3 = [number, number, number];
export interface ShadowRay {
    (origin: Vec3, direction: Vec3, length: number): {
        id?: string;
        distance: number;
        point: Vec3;
    } | null;
}

/** How dark a shadow is right under a thing resting on the floor. */
export const SHADOW_DARKNESS = 0.5;
/** Above this many metres over what is below, no shadow. */
export const SHADOW_REACH = 2.5;

/**
 * The disc's darkness and size for a thing `height` metres above what is
 * below it, `footprint` metres across. Null: too high for one.
 */
export function shadowFor(
    height: number,
    footprint: number
): { opacity: number; size: number } | null {
    if (!(height >= 0) || height > SHADOW_REACH) return null;
    const near = 1 - height / SHADOW_REACH;
    return {
        opacity: SHADOW_DARKNESS * near * near,
        size: footprint * (1.25 + height * 0.6),
    };
}

let geometry: PlaneGeometry | null = null;
function disc() {
    if (!geometry) {
        geometry = new PlaneGeometry(1, 1);
        geometry.rotateX(-Math.PI / 2);
    }
    return geometry;
}

function shadowMaterial() {
    const material = new MeshBasicNodeMaterial();
    const r = length(uv().sub(vec2(0.5, 0.5))).mul(2);
    material.colorNode = vec3(0, 0, 0);
    // Soft all the way out: darkest in the middle, nothing at the rim.
    material.opacityNode = float(1)
        .sub(smoothstep(0.15, 1, r))
        .mul(materialOpacity);
    material.transparent = true;
    material.depthWrite = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
    material.name = "world-script:contact-shadow";
    return material;
}

export function createContactShadows(holder: () => Object3D | null) {
    const shadows = new Map<string, Mesh>();
    const box = new Box3();
    const size = new Vector3();

    function remove(id: string) {
        const mesh = shadows.get(id);
        if (!mesh) return;
        mesh.removeFromParent();
        (mesh.material as MeshBasicNodeMaterial).dispose();
        shadows.delete(id);
    }

    return {
        /** Lays `id`'s shadow under `object`, on what the ray finds below. */
        place(id: string, object: Object3D, ray: ShadowRay) {
            box.setFromObject(object);
            if (box.isEmpty()) return remove(id);
            box.getSize(size);
            const footprint = Math.max(size.x, size.z);
            // From just under the thing, so the ray does not find itself.
            const origin: Vec3 = [
                (box.min.x + box.max.x) / 2,
                box.min.y - 0.02,
                (box.min.z + box.max.z) / 2,
            ];
            const hit = ray(origin, [0, -1, 0], SHADOW_REACH);
            const look = hit ? shadowFor(hit.distance, footprint) : null;
            if (!hit || !look) return remove(id);
            let mesh = shadows.get(id);
            if (!mesh) {
                const parent = holder();
                if (!parent) return;
                mesh = new Mesh(disc(), shadowMaterial());
                mesh.name = `world-script:${id}:shadow`;
                mesh.renderOrder = 1;
                mesh.raycast = () => undefined;
                parent.add(mesh);
                shadows.set(id, mesh);
            }
            mesh.position.set(origin[0], hit.point[1] + 0.005, origin[2]);
            mesh.scale.set(look.size, 1, look.size);
            (mesh.material as MeshBasicNodeMaterial).opacity = look.opacity;
        },
        remove,
        get size() {
            return shadows.size;
        },
        dispose() {
            [...shadows.keys()].forEach(remove);
        },
    };
}
