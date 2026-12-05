/**
 * Strand hair worn by a figure: the groom carried by the head's bone, so
 * it goes wherever the head does, in any pose.
 *
 * A figure's skin is skinned with three's attached bind mode, so a place
 * `p` of its meshes that the head's bone alone carries is drawn at
 * `bone.matrixWorld · boneInverse · bindMatrix · p` whatever the pose:
 * the groom is put into the bone's own space by the last two once, and
 * hung on the bone.
 */
import * as THREE from "three/webgpu";
import type { StyledFigure } from "../createFigure";
import { fitGroom, inMetres, toCanonical, type GroomFrame } from "./fit";
import { occlusion, type Groom, type V3 } from "./groom";
import { growGroom, type GrowOptions } from "./grow";
import {
    createStrandHair,
    type StrandHair,
    type StrandLight,
    type StrandLook,
} from "./strandHair";

export interface WornStrands extends StrandHair {
    /** The groom as worn, in the figure's own space. */
    groom: Groom;
    /** The same in the reconstruction's canonical frame (see fit.ts). */
    canonical(): Groom;
}

export interface WearStrandsOptions {
    /**
     * A groom from a strand file (see groom.ts) in the reconstruction's
     * head frame, set on the figure's head; or left out, one grown on it.
     */
    groom?: Groom;
    frame?: GroomFrame;
    grow?: GrowOptions;
    look?: Partial<StrandLook>;
    light?: Partial<StrandLight>;
}

export function wearStrands(
    figure: StyledFigure,
    options: WearStrandsOptions = {}
): WornStrands {
    const measured = figure.scalp();
    if (!measured) throw new Error("The figure has no head to grow hair on");
    const { scalp, carried } = measured;
    const groom = options.groom
        ? fitGroom(inMetres(options.groom), scalp, { frame: options.frame })
              .groom
        : growGroom(scalp, options.grow);
    occlusion(groom, scalp.centre, scalp.size * 0.07);
    const body = figure.meshes.body;
    const bone = body.skeleton.bones[carried];
    // Into the bone's own space.
    const into = new THREE.Matrix4().multiplyMatrices(
        body.skeleton.boneInverses[carried],
        body.bindMatrix
    );
    const local: Groom = {
        ...groom,
        position: new Float32Array(groom.position.length),
    };
    const v = new THREE.Vector3();
    for (let i = 0; i < groom.position.length; i += 3) {
        v.fromArray(groom.position, i).applyMatrix4(into);
        v.toArray(local.position, i);
    }
    const centre = v
        .set(...scalp.centre)
        .applyMatrix4(into)
        .toArray() as V3;
    const hair = createStrandHair(local, centre, options.look, options.light);
    bone.add(hair.mesh);
    return { ...hair, groom, canonical: () => toCanonical(groom, scalp) };
}
