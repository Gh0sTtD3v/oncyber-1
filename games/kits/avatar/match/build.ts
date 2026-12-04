// Builds a motion matching database from BVH captures, retargeted onto the
// VRM normalized humanoid (every bone's rest rotation is identity in a
// T-pose facing +z, so the rotations suit any VRM).
//
//   node --experimental-strip-types match/build.ts out.bin a.bvh[:from:to] ...
//
// Each file is cut to [from, to) frames of its own rate when given.
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { bvhWorld, parseBvh, type Bvh } from "./bvh.ts";

export const BONES = [
    "hips",
    "spine",
    "chest",
    "upperChest",
    "neck",
    "head",
    "leftShoulder",
    "leftUpperArm",
    "leftLowerArm",
    "leftHand",
    "rightShoulder",
    "rightUpperArm",
    "rightLowerArm",
    "rightHand",
    "leftUpperLeg",
    "leftLowerLeg",
    "leftFoot",
    "leftToes",
    "rightUpperLeg",
    "rightLowerLeg",
    "rightFoot",
    "rightToes",
] as const;
/** Each humanoid bone's parent, by index into BONES. */
export const PARENT = [
    -1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20,
];
const MIRROR = BONES.map((b) => {
    const other = b.startsWith("left")
        ? "right" + b.slice(4)
        : b.startsWith("right")
        ? "left" + b.slice(5)
        : b;
    return BONES.indexOf(other as (typeof BONES)[number]);
});

/** Source joint names for each humanoid bone, first match wins. */
const NAMES: Record<string, RegExp[]> = {
    hips: [/^hips$/i, /^pelvis$/i, /^root$/i],
    spine: [/^spine$/i, /^chest$/i, /^spine1$/i, /^l5$/i],
    chest: [/^chest2$/i, /^spine1$/i, /^spine2$/i, /^l3$/i],
    upperChest: [/^chest4$/i, /^chest3$/i, /^spine2$/i, /^spine3$/i, /^t8$/i],
    neck: [/^neck$/i, /^neck1$/i],
    head: [/^head$/i],
    leftShoulder: [/^leftcollar$/i, /^leftshoulder$/i, /^l_?clavicle$/i],
    leftUpperArm: [/^leftshoulder$/i, /^leftarm$/i, /^leftupperarm$/i],
    leftLowerArm: [/^leftelbow$/i, /^leftforearm$/i, /^leftlowerarm$/i],
    leftHand: [/^leftwrist$/i, /^lefthand$/i],
    leftUpperLeg: [/^lefthip$/i, /^leftupleg$/i, /^leftupperleg$/i],
    leftLowerLeg: [/^leftknee$/i, /^leftleg$/i, /^leftlowerleg$/i],
    leftFoot: [/^leftankle$/i, /^leftfoot$/i],
    leftToes: [/^lefttoe$/i, /^lefttoebase$/i, /^lefttoes$/i],
};
for (const [bone, patterns] of Object.entries({ ...NAMES })) {
    if (!bone.startsWith("left")) continue;
    NAMES["right" + bone.slice(4)] = patterns.map(
        (p) => new RegExp(p.source.replace(/left/g, "right"), p.flags)
    );
}

/** Humanoid bone → source joint, never one joint twice. */
export function mapJoints(bvh: Bvh) {
    const used = new Set<number>();
    const map: number[] = [];
    // Arms first: "Shoulder" is the upper arm in some files and the
    // collar in others; a collar named Collar settles it.
    const order = [...BONES].sort(
        (a, b) => +/Shoulder$/.test(a) - +/Shoulder$/.test(b)
    );
    for (const bone of order) {
        let found = -1;
        for (const pattern of NAMES[bone] || []) {
            found = bvh.joints.findIndex(
                (j, i) => !used.has(i) && pattern.test(j.name)
            );
            if (found >= 0) break;
        }
        if (found >= 0) used.add(found);
        map[BONES.indexOf(bone)] = found;
    }
    // A shoulder joint that is really the upper arm: no collar exists.
    return map;
}

interface Take {
    /** Per frame, per humanoid bone: local rotation (normalized rig). */
    rotations: THREE.Quaternion[][];
    /** Per frame: hips position, feet positions (world, hip heights). */
    hips: THREE.Vector3[];
    feet: [THREE.Vector3, THREE.Vector3][];
    fps: number;
}

/** A BVH take on the normalized rig, facing +z, in hip heights. */
export function retarget(bvh: Bvh, from = 0, to = bvh.rotations.length): Take {
    const map = mapJoints(bvh);
    const missing = BONES.filter(
        (b, i) =>
            map[i] < 0 &&
            !["upperChest", "leftToes", "rightToes", "neck"].includes(b)
    );
    if (missing.length) throw new Error("no joint for " + missing.join(", "));
    // The rest pose: the file's first frame is its T-pose.
    const rest = bvhWorld(bvh, 0);
    const hipsJoint = map[0];
    // The floor is the lowest joint of the T-pose (the toes).
    const floor = Math.min(...rest.positions.map((p) => p.y));
    const hipHeight = rest.positions[hipsJoint].y - floor;
    // Which way the T-pose faces: left hip to right hip, crossed with up.
    const across = rest.positions[map[BONES.indexOf("leftUpperLeg")]]
        .clone()
        .sub(rest.positions[map[BONES.indexOf("rightUpperLeg")]]);
    across.y = 0;
    // Facing +z with left on +x (a VRM faces +z with its left on +x).
    const yaw = Math.atan2(across.z, across.x);
    const turn = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        yaw
    );
    const turnInverse = turn.clone().invert();
    const restInverse = rest.rotations.map((q) => q.clone().invert());
    const step = Math.max(1, Math.round(1 / 30 / bvh.frameTime));
    const take: Take = {
        rotations: [],
        hips: [],
        feet: [],
        fps: 1 / (bvh.frameTime * step),
    };
    const footJoints = [
        map[BONES.indexOf("leftFoot")],
        map[BONES.indexOf("rightFoot")],
    ];
    for (let f = from; f < to; f += step) {
        const world = bvhWorld(bvh, f);
        // Each bone's turn from rest, in the world, seen facing +z.
        const delta = BONES.map(() => new THREE.Quaternion());
        BONES.forEach((_, b) => {
            const j = map[b];
            if (j < 0) {
                delta[b].copy(delta[PARENT[b]] ?? new THREE.Quaternion());
                return;
            }
            delta[b]
                .copy(turn)
                .multiply(world.rotations[j])
                .multiply(restInverse[j])
                .multiply(turnInverse);
        });
        take.rotations.push(
            BONES.map((_, b) =>
                PARENT[b] < 0
                    ? delta[b].clone()
                    : delta[PARENT[b]].clone().invert().multiply(delta[b])
            )
        );
        const place = (p: THREE.Vector3) =>
            p
                .clone()
                .setY(p.y - floor)
                .applyQuaternion(turn)
                .multiplyScalar(1 / hipHeight);
        take.hips.push(place(world.positions[hipsJoint]));
        take.feet.push([
            place(world.positions[footJoints[0]]),
            place(world.positions[footJoints[1]]),
        ]);
    }
    // Feet on the floor: the lowest a foot gets is ankle height.
    return take;
}

/** The same take, left and right swapped (a mirror across x). */
export function mirror(take: Take): Take {
    const flipQ = (q: THREE.Quaternion) =>
        new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
    const flipV = (v: THREE.Vector3) => new THREE.Vector3(-v.x, v.y, v.z);
    return {
        fps: take.fps,
        rotations: take.rotations.map((frame) =>
            frame.map((_, b) => flipQ(frame[MIRROR[b]]))
        ),
        hips: take.hips.map(flipV),
        feet: take.feet.map(([l, r]) => [flipV(r), flipV(l)]),
    };
}

/** Frames ahead the trajectory looks, at 30 frames a second. */
export const AHEAD = [10, 20, 30];
export const FEATURES = 15 + AHEAD.length * 4;

/**
 * The simulation bone of each frame (Holden): the hips on the floor, facing
 * the hips' forward, both smoothed so the sway of a step is left out.
 */
function rootsOf(take: Take) {
    const n = take.hips.length;
    const facing = take.rotations.map((frame) => {
        const f = new THREE.Vector3(0, 0, 1).applyQuaternion(frame[0]);
        return Math.atan2(f.x, f.z);
    });
    const window = Math.round(take.fps * 0.2);
    const roots: { x: number; z: number; yaw: number }[] = [];
    for (let i = 0; i < n; i++) {
        let x = 0,
            z = 0,
            s = 0,
            c = 0,
            w = 0;
        for (let k = -window; k <= window; k++) {
            const j = Math.min(n - 1, Math.max(0, i + k));
            const g = Math.exp(-((k / window) ** 2) * 2);
            x += take.hips[j].x * g;
            z += take.hips[j].z * g;
            s += Math.sin(facing[j]) * g;
            c += Math.cos(facing[j]) * g;
            w += g;
        }
        roots.push({ x: x / w, z: z / w, yaw: Math.atan2(s, c) });
    }
    return roots;
}

export interface Database {
    fps: number;
    frames: number;
    /** frames × bones × 4 */
    rotations: Float32Array;
    /** frames × 3: hips in the root's frame (hip heights). */
    hips: Float32Array;
    /** frames × 3: root x, z (hip heights) and yaw. */
    roots: Float32Array;
    /** frames × FEATURES, raw. */
    features: Float32Array;
    /** frames × 2: whether each foot is planted. */
    contacts: Uint8Array;
    /** [start, end) frame ranges, one per take. */
    ranges: [number, number][];
    names: string[];
}

export function build(takes: { name: string; take: Take }[]): Database {
    const frames = takes.reduce((n, t) => n + t.take.hips.length, 0);
    const fps = takes[0].take.fps;
    const bones = BONES.length;
    const db: Database = {
        fps,
        frames,
        rotations: new Float32Array(frames * bones * 4),
        hips: new Float32Array(frames * 3),
        roots: new Float32Array(frames * 3),
        features: new Float32Array(frames * FEATURES),
        contacts: new Uint8Array(frames * 2),
        ranges: [],
        names: [],
    };
    let at = 0;
    const local = (
        v: THREE.Vector3,
        root: { x: number; z: number; yaw: number },
        point: boolean
    ) => {
        const x = point ? v.x - root.x : v.x,
            z = point ? v.z - root.z : v.z;
        const c = Math.cos(-root.yaw),
            s = Math.sin(-root.yaw);
        // Rotate by -yaw about y: x' = x c + z s, z' = -x s + z c
        return new THREE.Vector3(x * c + z * s, v.y, -x * s + z * c);
    };
    for (const { name, take } of takes) {
        const n = take.hips.length;
        const roots = rootsOf(take);
        const dt = 1 / take.fps;
        const vel = (list: THREE.Vector3[], i: number) => {
            const a = list[Math.max(0, i - 1)],
                b = list[Math.min(n - 1, i + 1)];
            const span = (Math.min(n - 1, i + 1) - Math.max(0, i - 1)) * dt;
            return b
                .clone()
                .sub(a)
                .multiplyScalar(1 / (span || dt));
        };
        const lefts = take.feet.map((f) => f[0]),
            rights = take.feet.map((f) => f[1]);
        const floor = Math.min(
            ...lefts.map((p) => p.y),
            ...rights.map((p) => p.y)
        );
        for (let i = 0; i < n; i++) {
            const g = at + i;
            const root = roots[i];
            take.rotations[i].forEach((q, b) => {
                const o = (g * bones + b) * 4;
                db.rotations[o] = q.x;
                db.rotations[o + 1] = q.y;
                db.rotations[o + 2] = q.z;
                db.rotations[o + 3] = q.w;
            });
            const hips = local(take.hips[i], root, true);
            db.hips.set([hips.x, hips.y, hips.z], g * 3);
            db.roots.set([root.x, root.z, root.yaw], g * 3);
            const feature: number[] = [];
            const lv = vel(lefts, i),
                rv = vel(rights, i);
            for (const p of [lefts[i], rights[i]]) {
                const l = local(p, root, true);
                feature.push(l.x, l.y, l.z);
            }
            for (const v of [lv, rv, vel(take.hips, i)]) {
                const l = local(v, root, false);
                feature.push(l.x, l.y, l.z);
            }
            for (const k of AHEAD) {
                const j = Math.min(n - 1, i + k);
                const p = local(
                    new THREE.Vector3(roots[j].x, 0, roots[j].z),
                    root,
                    true
                );
                const d = local(
                    new THREE.Vector3(
                        Math.sin(roots[j].yaw),
                        0,
                        Math.cos(roots[j].yaw)
                    ),
                    root,
                    false
                );
                feature.push(p.x, p.z, d.x, d.z);
            }
            db.features.set(feature, g * FEATURES);
            // Planted: low and slow.
            db.contacts[g * 2] = +(
                lefts[i].y - floor < 0.06 && lv.length() < 0.35
            );
            db.contacts[g * 2 + 1] = +(
                rights[i].y - floor < 0.06 && rv.length() < 0.35
            );
        }
        db.ranges.push([at, at + n]);
        db.names.push(name);
        at += n;
    }
    return db;
}

/** One file: a JSON header, then the arrays, each 4-byte aligned. */
export function pack(db: Database): Uint8Array {
    const arrays = {
        rotations: db.rotations,
        hips: db.hips,
        roots: db.roots,
        features: db.features,
        contacts: db.contacts,
    };
    const layout: Record<string, [number, number]> = {};
    let offset = 0;
    for (const [key, array] of Object.entries(arrays)) {
        layout[key] = [offset, array.length];
        offset += Math.ceil(array.byteLength / 4) * 4;
    }
    const header = new TextEncoder().encode(
        JSON.stringify({
            version: 1,
            fps: db.fps,
            frames: db.frames,
            bones: BONES,
            parents: PARENT,
            ahead: AHEAD,
            features: FEATURES,
            ranges: db.ranges,
            names: db.names,
            layout,
        })
    );
    const head = Math.ceil((8 + header.length) / 4) * 4;
    const out = new Uint8Array(head + offset);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x4d4d4442, false); // MMDB
    view.setUint32(4, header.length, true);
    out.set(header, 8);
    for (const [key, array] of Object.entries(arrays)) {
        out.set(
            new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
            head + layout[key][0]
        );
    }
    return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [out, ...inputs] = process.argv.slice(2);
    const takes: { name: string; take: Take }[] = [];
    for (const input of inputs) {
        const [file, from, to] = input.split(":");
        const bvh = parseBvh(readFileSync(file, "utf8"));
        const take = retarget(
            bvh,
            from ? +from : 0,
            to ? +to : bvh.rotations.length
        );
        const name = file
            .split("/")
            .pop()!
            .replace(/\.bvh$/i, "");
        takes.push({ name, take }, { name: name + "~", take: mirror(take) });
    }
    const db = build(takes);
    writeFileSync(out, pack(db));
    console.log(
        `${db.frames} frames (${(db.frames / db.fps).toFixed(0)} s) from ${
            takes.length
        } takes → ${out}`
    );
}
