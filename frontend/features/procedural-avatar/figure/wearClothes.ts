import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { StyledFigure } from "./createFigure";
import {
    CLOTH_SWINGS,
    OUTFIT_FILES,
    SHOE_FILES,
    outfitUrl,
} from "./outfitFiles";
import { createClothMaterial, swayCloth } from "./shading";
import { uniform, uniformArray } from "three/tsl";

/** An outfit's file, read. */
export interface LoadedOutfit {
    geometry: THREE.BufferGeometry;
    /** Its painted texture, if it has one. */
    map?: THREE.Texture;
    /** Bone names its joints count in. */
    bones: string[];
    /** Body triangles it covers, as [first, count] runs. */
    hides: number[];
    /**
     * Body vertices to draw in under the cloth, as pairs: the vertex, and
     * how far in along its normal, in tenths of a millimetre.
     */
    shrink: number[];
    /** Single sheets of cloth, seen from both sides. */
    sheet: boolean;
}

/** How a garment's cloth swings: a soft spring, a few bounces a second. */
const SWAY = { hertz: 2.6, damping: 0.45, most: 0.045 };

/**
 * The springs a sewn garment swings on: one for each part of the body
 * cloth hangs from (CLOTH_SWINGS). Each trails its bone as a weight on a
 * spring would, and the cloth is drawn that far from where its bones put
 * it, as far as each vertex is free to move. `update` once a frame.
 */
export interface ClothSway {
    update(delta: number): void;
}
function createClothSway(
    mesh: THREE.SkinnedMesh,
    bones: (THREE.Object3D | undefined)[]
) {
    const offsets = bones.map(() => new THREE.Vector3());
    const hips = new THREE.Vector3();
    const at = bones.map(() => new THREE.Vector3());
    const speed = bones.map(() => new THREE.Vector3());
    const target = new THREE.Vector3();
    const pull = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const stiffness = (2 * Math.PI * SWAY.hertz) ** 2;
    const drag = 2 * SWAY.damping * Math.sqrt(stiffness);
    let started = false;
    const sway: ClothSway = {
        update(delta) {
            if (!(delta > 0)) return;
            mesh.getWorldQuaternion(turn).invert();
            mesh.getWorldScale(scale);
            const size = Math.abs(scale.y) || 1;
            bones.forEach((bone, i) => {
                if (!bone) return;
                bone.getWorldPosition(target);
                // Set down somewhere else, or just dressed: at rest there.
                if (!started || at[i].distanceTo(target) > 0.5 * size) {
                    at[i].copy(target);
                    speed[i].set(0, 0, 0);
                }
                // Small steps: a spring this stiff overshoots a long one.
                const steps = Math.min(8, Math.ceil(delta / 0.008));
                const dt = Math.min(delta, 0.1) / steps;
                for (let step = 0; step < steps; step++) {
                    pull.subVectors(target, at[i])
                        .multiplyScalar(stiffness)
                        .addScaledVector(speed[i], -drag);
                    speed[i].addScaledVector(pull, dt);
                    at[i].addScaledVector(speed[i], dt);
                }
                const offset = offsets[i].subVectors(at[i], target);
                const most = SWAY.most * size;
                if (offset.length() > most) {
                    offset.setLength(most);
                    at[i].addVectors(target, offset);
                }
                // In the mesh's own space, where the shader adds it.
                offset.applyQuaternion(turn).divideScalar(size);
            });
            if (bones[0]) mesh.worldToLocal(bones[0].getWorldPosition(hips));
            started = true;
        },
    };
    return { sway, offsets, hips };
}

/** Each outfit, fetched once per page and copied for each wearer. */
const loaded = new Map<string, Promise<LoadedOutfit>>();

export function outfitFile(id: string) {
    let pending = loaded.get(id);
    if (!pending) {
        // Outfits are packed with meshopt (tasks/avatar-figure/clothes).
        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        pending = loader.loadAsync(outfitUrl(id)).then((gltf) => {
            let found: LoadedOutfit | undefined;
            gltf.scene.traverse((object) => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh || found) return;
                const extras = (mesh.userData || {}) as Partial<LoadedOutfit>;
                found = {
                    geometry: mesh.geometry,
                    map:
                        (mesh.material as THREE.MeshStandardMaterial).map ||
                        undefined,
                    bones: extras.bones || [],
                    hides: extras.hides || [],
                    shrink: extras.shrink || [],
                    sheet: !!extras.sheet,
                };
            });
            if (!found) throw new Error(`No clothes in ${id}`);
            return found;
        });
        loaded.set(id, pending);
        pending.catch(() => loaded.delete(id));
    }
    return pending;
}

/**
 * Dress a figure: one mesh on the figure's skeleton, bound as the file
 * says, and the body's triangles under it left out (they would only show
 * through where the body bends). Its colours are its own. Null for none.
 * Shoes are worn the same way, beside an outfit (`SHOE_FILES`): what is
 * worn together hides what each covers.
 */
export async function wearClothes(
    figure: StyledFigure,
    id: string | null,
    /** Another file to wear in place of the outfit's own, to try one on. */
    fileName?: string,
    /** Keep a sewn outfit's texture at one byte a pixel: see `leanFolds`. */
    lean = false
): Promise<THREE.SkinnedMesh | null> {
    const outfit = id ? OUTFIT_FILES[id] ?? SHOE_FILES[id] : undefined;
    if (!outfit) return null;
    const body = figure.meshes.body;
    const skeleton = body.skeleton;
    const file = await outfitFile(fileName ?? outfit.file);
    const geometry = file.geometry.clone();
    // The file counts joints in the body skeleton's own order; map by name
    // in case the order ever differs.
    const names = skeleton.bones.map((bone) => bone.name);
    const remap = file.bones.map((name) => Math.max(0, names.indexOf(name)));
    const joints = geometry.getAttribute("skinIndex");
    if (remap.some((to, from) => to !== from)) {
        const out = new Uint16Array(joints.count * 4);
        for (let v = 0; v < joints.count; v++)
            for (let k = 0; k < 4; k++)
                out[v * 4 + k] = remap[joints.getComponent(v, k)] ?? 0;
        geometry.setAttribute(
            "skinIndex",
            new THREE.Uint16BufferAttribute(out, 4)
        );
    }
    // A sewn garment says what its cloth is like, vertex by vertex.
    const sewn = geometry.hasAttribute("_cloth");
    const material = createClothMaterial(
        outfit.stripes,
        file.map,
        sewn,
        undefined,
        lean
    );
    if (file.sheet) material.side = THREE.DoubleSide;
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = `Clothes_${id}`;
    mesh.frustumCulled = false;
    body.parent.add(mesh);
    mesh.bind(skeleton, body.bindMatrix);
    if (sewn) {
        // Where the resting figure's arm, leg and trunk run, for the
        // weave to wrap round (the bones as they were bound).
        const rest = (ending: string) => {
            const at = skeleton.bones.findIndex((bone) =>
                bone.name.endsWith(ending)
            );
            return at < 0
                ? null
                : new THREE.Vector3().setFromMatrixPosition(
                      skeleton.boneInverses[at].clone().invert()
                  );
        };
        const arm = rest("_L_UpperArm");
        const thigh = rest("_L_UpperLeg");
        const spine = rest("_C_Spine");
        if (arm && thigh && spine)
            material.userData.axes.value.set(
                arm.y,
                arm.z,
                Math.abs(thigh.x),
                spine.z
            );
        // The figure's bones are named for their side and part
        // ("J_Bip_L_LowerArm"), as the hair finds its head.
        const ending = (name: string) =>
            name.startsWith("left")
                ? `_L_${name.slice(4)}`
                : name.startsWith("right")
                ? `_R_${name.slice(5)}`
                : `_C_${name[0].toUpperCase()}${name.slice(1)}`;
        const { sway, offsets, hips } = createClothSway(
            mesh,
            CLOTH_SWINGS.map((name) =>
                skeleton.bones.find((bone) => bone.name.endsWith(ending(name)))
            )
        );
        swayCloth(material, uniformArray(offsets), uniform(hips));
        mesh.userData.sway = sway;
    }
    hideCovered(body.geometry, file.hides);
    drawSkinIn(body.geometry, file.shrink);
    return mesh;
}

/**
 * Move the skin beside the cloth's edges in under it, so a bending wrist,
 * ankle or neck does not come through the cuff or collar over it (worked
 * out when the outfit is built: see tasks/avatar-figure/sewn).
 */
function drawSkinIn(geometry: THREE.BufferGeometry, shrink: number[]) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    if (!shrink.length || !position || !normal) return;
    for (let i = 0; i < shrink.length; i += 2) {
        const v = shrink[i];
        if (v >= position.count) continue;
        const by = shrink[i + 1] / 10000;
        position.setXYZ(
            v,
            position.getX(v) - normal.getX(v) * by,
            position.getY(v) - normal.getY(v) * by,
            position.getZ(v) - normal.getZ(v) * by
        );
    }
    position.needsUpdate = true;
}

/**
 * Leave the covered triangles out of the body's index. A file counts the
 * body's triangles as the figure has them, so what was left out for
 * something worn before is kept in mind, and the two are left out
 * together.
 */
export function hideCovered(geometry: THREE.BufferGeometry, hides: number[]) {
    if (!geometry.index || !hides.length) return;
    const kept = geometry.userData as {
        wholeIndex?: THREE.BufferAttribute;
        hidden?: Uint8Array;
    };
    kept.wholeIndex ??= geometry.index;
    const index = kept.wholeIndex;
    const triangles = index.count / 3;
    kept.hidden ??= new Uint8Array(triangles);
    const { hidden } = kept;
    for (let i = 0; i < hides.length; i += 2)
        hidden.fill(1, hides[i], Math.min(triangles, hides[i] + hides[i + 1]));
    const shown: number[] = [];
    for (let t = 0; t < triangles; t++)
        if (!hidden[t])
            shown.push(
                index.getX(t * 3),
                index.getX(t * 3 + 1),
                index.getX(t * 3 + 2)
            );
    geometry.setIndex(shown);
}
