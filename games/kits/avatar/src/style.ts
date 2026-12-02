/**
 * Avatar style hooks: a game's look on every avatar, the visitor's own and
 * everyone else's, without touching the avatar files. A cel-shaded game
 * gets cel-shaded avatars with ink outlines; a night level tints them; a
 * toy world makes them smaller.
 *
 *     kit.style({ toon: 3, outline: { color: 0x111111, width: 0.012 } });
 *
 * Styles are undone exactly (`style(null)`), and a body that loads later
 * gets the style the game set.
 */
import * as THREE from "three";

export interface AvatarStyle {
    /**
     * Cel shading: this many bands of light (2 to 6), keeping each
     * material's colour and texture. `true` is 3.
     */
    toon?: boolean | number;
    /** An ink line around the body: colour and thickness in metres. */
    outline?: { color?: THREE.ColorRepresentation; width?: number } | null;
    /** Multiply every material's colour toward this one, by `amount` (0..1). */
    tint?: { color: THREE.ColorRepresentation; amount?: number } | null;
    /** Light the body from within, for dark worlds: 0..1. */
    glow?: number;
    /** Drawn size against the game's avatar height (1 is as given). */
    scale?: number;
}

const OUTLINE = "avatar-outline";

/** One gradient texture per number of bands. */
const gradients = new Map<number, THREE.DataTexture>();
function gradient(bands: number) {
    let texture = gradients.get(bands);
    if (texture) return texture;
    const data = new Uint8Array(bands * 4);
    for (let i = 0; i < bands; i++) {
        const level = Math.round(
            255 * (bands === 1 ? 1 : 0.35 + (0.65 * i) / (bands - 1))
        );
        data.set([level, level, level, 255], i * 4);
    }
    texture = new THREE.DataTexture(data, bands, 1, THREE.RGBAFormat);
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    gradients.set(bands, texture);
    return texture;
}

/** The same mesh drawn again, pushed out along its normals, back faces only. */
function outlineMaterial(color: THREE.ColorRepresentation, width: number) {
    const material = new THREE.MeshBasicMaterial({
        color,
        side: THREE.BackSide,
    });
    material.onBeforeCompile = (shader) => {
        shader.uniforms.outlineWidth = { value: width };
        shader.vertexShader = shader.vertexShader
            .replace(
                "#include <common>",
                "#include <common>\nuniform float outlineWidth;"
            )
            .replace(
                "#include <begin_vertex>",
                "#include <begin_vertex>\ntransformed += normalize(objectNormal) * outlineWidth;"
            );
    };
    // Each width is its own program.
    material.customProgramCacheKey = () => `outline:${width}`;
    return material;
}

/**
 * Put a style on an object's meshes (an avatar's VRM scene). Returns the
 * undo. `scaleOf` is the mesh's world scale, so an outline's width stays
 * in metres on a scaled avatar.
 */
export function applyStyle(
    object: THREE.Object3D,
    style: AvatarStyle | null
): () => void {
    const undo: Array<() => void> = [];
    if (!style) return () => {};
    const meshes: THREE.Mesh[] = [];
    object.traverse((o: any) => {
        if (o.isMesh && o.name !== OUTLINE) meshes.push(o);
    });
    const scale = new THREE.Vector3();
    const bands =
        style.toon === true
            ? 3
            : typeof style.toon === "number"
            ? Math.round(Math.min(6, Math.max(2, style.toon)))
            : 0;
    const tint = style.tint
        ? {
              color: new THREE.Color(style.tint.color),
              amount: Math.min(1, Math.max(0, style.tint.amount ?? 0.5)),
          }
        : null;
    const glow = Math.min(1, Math.max(0, style.glow ?? 0));
    for (const mesh of meshes) {
        const before = mesh.material;
        const list = Array.isArray(before) ? before : [before];
        const after = list.map((material: any) => {
            let next = material;
            if (bands) {
                const toon = new THREE.MeshToonMaterial({
                    color:
                        material.color?.clone?.() ?? new THREE.Color(1, 1, 1),
                    map: material.map ?? null,
                    gradientMap: gradient(bands),
                    transparent: material.transparent,
                    alphaTest: material.alphaTest,
                    side: material.side,
                    opacity: material.opacity ?? 1,
                });
                // MToon keeps its colour in `litFactor`.
                if (material.isMToonMaterial && material.uniforms?.litFactor)
                    toon.color.copy(material.uniforms.litFactor.value);
                next = toon;
            } else if (tint || glow) next = material.clone();
            const color: THREE.Color | undefined =
                next.isMToonMaterial && next.uniforms?.litFactor
                    ? next.uniforms.litFactor.value
                    : next.color;
            if (tint && color)
                color.lerp(color.clone().multiply(tint.color), tint.amount);
            if (glow) {
                if (next.emissive) {
                    next.emissive.copy(color ?? new THREE.Color(1, 1, 1));
                    next.emissiveIntensity = glow;
                    if (next.map && "emissiveMap" in next)
                        next.emissiveMap = next.map;
                }
            }
            return next;
        });
        if (after.some((m, i) => m !== list[i])) {
            mesh.material = Array.isArray(before) ? after : after[0];
            undo.push(() => {
                for (const [i, m] of after.entries())
                    if (m !== list[i]) m.dispose();
                mesh.material = before;
            });
        }
        if (style.outline) {
            mesh.getWorldScale(scale);
            const width =
                (style.outline.width ?? 0.012) / (Math.abs(scale.x) || 1);
            const material = outlineMaterial(
                style.outline.color ?? 0x101114,
                width
            );
            const shell: THREE.Mesh = (mesh as any).isSkinnedMesh
                ? new THREE.SkinnedMesh(mesh.geometry, material)
                : new THREE.Mesh(mesh.geometry, material);
            if (shell instanceof THREE.SkinnedMesh)
                shell.bind(
                    (mesh as THREE.SkinnedMesh).skeleton,
                    (mesh as THREE.SkinnedMesh).bindMatrix
                );
            shell.name = OUTLINE;
            shell.frustumCulled = false;
            shell.renderOrder = mesh.renderOrder;
            // Morph targets (faces) follow the mesh's own weights.
            if (mesh.morphTargetInfluences) {
                shell.morphTargetInfluences = mesh.morphTargetInfluences;
                shell.morphTargetDictionary = mesh.morphTargetDictionary;
            }
            mesh.add(shell);
            undo.push(() => {
                mesh.remove(shell);
                material.dispose();
            });
        }
    }
    return () => {
        for (const step of undo.reverse()) step();
    };
}
