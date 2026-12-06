import {
    MeshPhysicalNodeMaterial,
    MeshStandardNodeMaterial,
    type Material,
    type Mesh,
    type MeshStandardMaterial,
    type Object3D,
} from "three/webgpu";
import { select, texture } from "three/tsl";

/**
 * Material extra a rebuilt room file carries (tasks/world-optimize) where
 * its roughness map was only a copy of the colour texture's red channel:
 * the number is the roughness the map was multiplied by.
 */
export const ROUGHNESS_FROM_COLOR = "roughnessFromColor";

/** Linear to sRGB for one channel: the value as it is stored in the image. */
const encoded = (linear: any) =>
    select(
        linear.lessThanEqual(0.0031308),
        linear.mul(12.92),
        linear
            .pow(1 / 2.4)
            .mul(1.055)
            .sub(0.055)
    );

/**
 * The same surface, with roughness computed from the colour texture
 * instead of read from a second texture. Null when the material has no
 * colour texture to read.
 */
export function withRoughnessFromColor(
    source: MeshStandardMaterial,
    factor: number
): Material | null {
    if (!source.map) return null;
    const material: any = (source as any).isMeshPhysicalMaterial
        ? new MeshPhysicalNodeMaterial()
        : new MeshStandardNodeMaterial();
    // As the renderer does when it turns a classic material into nodes.
    for (const key in source) {
        if (key === "uuid" || key === "type") continue;
        material[key] = (source as any)[key];
    }
    material.roughnessNode = encoded(texture(source.map).r).mul(factor);
    return material;
}

/**
 * Gives every marked material under `root` its computed roughness. The old
 * materials are not disposed: they share their textures with the new ones.
 * Returns how many materials were replaced.
 */
export function applyRoughnessFromColor(root: Object3D): number {
    const replaced = new Map<Material, Material | null>();
    root.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const swap = (material: Material) => {
            const factor = material?.userData?.[ROUGHNESS_FROM_COLOR];
            if (typeof factor !== "number") return material;
            if (!replaced.has(material)) {
                replaced.set(
                    material,
                    withRoughnessFromColor(
                        material as MeshStandardMaterial,
                        factor
                    )
                );
            }
            return replaced.get(material) || material;
        };
        mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(swap)
            : swap(mesh.material);
    });
    return [...replaced.values()].filter(Boolean).length;
}
