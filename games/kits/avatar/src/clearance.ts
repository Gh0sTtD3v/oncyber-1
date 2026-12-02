// Does a held thing (a racket, a bat) or a limb pass through the body?
//
// Seen from one side a racket can look fine while it goes through the
// head. Measured in 3D it can't hide: the body is a few capsules, the
// held thing a segment, and the gap between them is a number.

import * as THREE from "three";

export interface Capsule {
    name: string;
    a: THREE.Vector3;
    b: THREE.Vector3;
    radius: number;
}

const d1 = new THREE.Vector3(),
    d2 = new THREE.Vector3(),
    r = new THREE.Vector3(),
    c1 = new THREE.Vector3(),
    c2 = new THREE.Vector3();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Shortest distance between segments p1-q1 and p2-q2. */
export function segmentDistance(
    p1: THREE.Vector3,
    q1: THREE.Vector3,
    p2: THREE.Vector3,
    q2: THREE.Vector3
): number {
    d1.subVectors(q1, p1);
    d2.subVectors(q2, p2);
    r.subVectors(p1, p2);
    const a = d1.dot(d1),
        e = d2.dot(d2),
        f = d2.dot(r);
    let s = 0,
        t = 0;
    if (a <= 1e-12 && e <= 1e-12) return p1.distanceTo(p2);
    if (a <= 1e-12) t = clamp01(f / e);
    else {
        const c = d1.dot(r);
        if (e <= 1e-12) s = clamp01(-c / a);
        else {
            const b = d1.dot(d2),
                denom = a * e - b * b;
            s = denom > 1e-12 ? clamp01((b * f - c * e) / denom) : 0;
            t = (b * s + f) / e;
            if (t < 0) {
                t = 0;
                s = clamp01(-c / a);
            } else if (t > 1) {
                t = 1;
                s = clamp01((b - c) / a);
            }
        }
    }
    c1.copy(p1).addScaledVector(d1, s);
    c2.copy(p2).addScaledVector(d2, t);
    return c1.distanceTo(c2);
}

/** The body as capsules, from a humanoid's bones (world space). */
export function bodyCapsules(
    bone: (name: string) => THREE.Object3D | null,
    options: { skip?: Array<"left" | "right">; height?: number } = {}
): Capsule[] {
    const at = (name: string) => {
        const b = bone(name);
        return b ? b.getWorldPosition(new THREE.Vector3()) : null;
    };
    const hips = at("hips"),
        chest = at("upperChest") ?? at("chest"),
        neck = at("neck"),
        head = at("head");
    // Sizes from the body's own height, so a child and a giant both fit.
    const k = (options.height ?? 1.75) / 1.75;
    const out: Capsule[] = [];
    const add = (
        name: string,
        a: THREE.Vector3 | null,
        b: THREE.Vector3 | null,
        radius: number
    ) => {
        if (a && b) out.push({ name, a, b, radius: radius * k });
    };
    if (head && neck) {
        // The head bone sits at the skull's base: its middle is above it.
        const up = head.clone().sub(neck).normalize();
        const top = head.clone().addScaledVector(up, 0.17 * k);
        add("head", head.clone().addScaledVector(up, 0.07 * k), top, 0.095);
    }
    add("neck", chest, head, 0.06);
    add("trunk", hips, chest, 0.13);
    for (const side of ["left", "right"] as const) {
        add(
            `${side} thigh`,
            at(`${side}UpperLeg`),
            at(`${side}LowerLeg`),
            0.075
        );
        add(`${side} shin`, at(`${side}LowerLeg`), at(`${side}Foot`), 0.05);
        if (options.skip?.includes(side)) continue;
        add(
            `${side} upper arm`,
            at(`${side}UpperArm`),
            at(`${side}LowerArm`),
            0.045
        );
    }
    return out;
}

export interface Clearance {
    /** Gap to the body (metres); negative is that far inside it. */
    gap: number;
    /** The part it came nearest (`head`, `left thigh`, ...). */
    part: string;
}

/** How near a segment (a held thing's length) comes to the body. */
export function clearance(
    a: THREE.Vector3,
    b: THREE.Vector3,
    radius: number,
    body: Capsule[]
): Clearance {
    let gap = Infinity,
        part = "";
    for (const c of body) {
        const g = segmentDistance(a, b, c.a, c.b) - c.radius - radius;
        if (g < gap) {
            gap = g;
            part = c.name;
        }
    }
    return { gap, part };
}

/**
 * A held object's length as a segment: along its own +y (as the avatar
 * kit holds a handle), from its lowest point to its highest.
 */
export function heldSegment(
    object: THREE.Object3D,
    from = 0.12
): [THREE.Vector3, THREE.Vector3] {
    const box = new THREE.Box3();
    object.updateWorldMatrix(true, true);
    const inverse = object.matrixWorld.clone().invert();
    object.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.geometry) return;
        mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox!.clone();
        b.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        box.union(b);
    });
    // From a little past the hand (the hand itself is allowed near its
    // own forearm) to the tip.
    const low = Math.max(box.min.y, from);
    return [
        object.localToWorld(new THREE.Vector3(0, low, 0)),
        object.localToWorld(new THREE.Vector3(0, box.max.y, 0)),
    ];
}
