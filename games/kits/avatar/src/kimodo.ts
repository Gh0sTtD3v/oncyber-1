/**
 * Generated motion on our avatars. Kimodo (NVIDIA's open motion model)
 * writes each motion as an .npz of world joint positions, world joint
 * rotations and foot contact labels on its SOMA skeleton. This file turns
 * one into a clip the kit plays like any lobby clip: the same Mixamo-named
 * tracks, identity-rest rotations and hips height the lobby's packs use, so
 * `retargetClip` puts it on any VRM, and the rig and IK work on top.
 *
 * SOMA and the normalized VRM basis share a rest pose: a T-pose, Y up,
 * facing +z, the left side toward +x, every joint's rest rotation identity.
 * So a bone's local rotation is its parent's world rotation undone from its
 * own; no per-bone correction is needed. `fkError` checks that on the clip.
 *
 * No three.js here: a server, a test or a build script can run it.
 */
import type { ClipData } from "./rig.ts";

/** One array from an .npy file. */
export interface NpyArray {
    shape: number[];
    data: Float32Array | Uint8Array;
}

/** Read an .npz (an uncompressed zip of .npy files, as `np.savez` writes). */
export function readNpz(
    input: ArrayBuffer | Uint8Array
): Record<string, NpyArray> {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out: Record<string, NpyArray> = {};
    let at = 0;
    while (at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50) {
        const method = view.getUint16(at + 8, true);
        const flags = view.getUint16(at + 6, true);
        let size = view.getUint32(at + 18, true);
        const nameLength = view.getUint16(at + 26, true);
        const extraLength = view.getUint16(at + 28, true);
        const name = new TextDecoder().decode(
            bytes.subarray(at + 30, at + 30 + nameLength)
        );
        const start = at + 30 + nameLength + extraLength;
        if (method !== 0)
            throw new Error(
                `${name}: compressed .npz (use np.savez, not savez_compressed)`
            );
        if (size === 0xffffffff || flags & 8) {
            // Zip64 or a streamed entry: the real size is in the extra field
            // or after the data; numpy writes zip64 extras for big files.
            const extra = new DataView(
                bytes.buffer,
                bytes.byteOffset + at + 30 + nameLength,
                extraLength
            );
            for (let e = 0; e + 4 <= extraLength; ) {
                const id = extra.getUint16(e, true),
                    length = extra.getUint16(e + 2, true);
                if (id === 1 && length >= 8)
                    size = Number(extra.getBigUint64(e + 4, true));
                e += 4 + length;
            }
        }
        if (name.endsWith(".npy"))
            out[name.slice(0, -4)] = readNpy(
                bytes.subarray(start, start + size)
            );
        at = start + size;
    }
    return out;
}

function readNpy(bytes: Uint8Array): NpyArray {
    if (
        bytes[0] !== 0x93 ||
        String.fromCharCode(...bytes.subarray(1, 6)) !== "NUMPY"
    )
        throw new Error("Not an .npy array");
    const major = bytes[6];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLength =
        major === 1 ? view.getUint16(8, true) : view.getUint32(8, true);
    const headerStart = major === 1 ? 10 : 12;
    const header = new TextDecoder().decode(
        bytes.subarray(headerStart, headerStart + headerLength)
    );
    const descr = /'descr':\s*'([^']+)'/.exec(header)?.[1];
    const fortran = /'fortran_order':\s*True/.test(header);
    const shape = (/'shape':\s*\(([^)]*)\)/.exec(header)?.[1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map(Number);
    if (fortran) throw new Error("Fortran-ordered arrays are not supported");
    const start = headerStart + headerLength;
    const count = shape.reduce((a, b) => a * b, 1);
    if (descr === "<f4") {
        const data = new Float32Array(count);
        const v = new DataView(
            bytes.buffer,
            bytes.byteOffset + start,
            count * 4
        );
        for (let i = 0; i < count; i++) data[i] = v.getFloat32(i * 4, true);
        return { shape, data };
    }
    if (descr === "<f8") {
        const data = new Float32Array(count);
        const v = new DataView(
            bytes.buffer,
            bytes.byteOffset + start,
            count * 8
        );
        for (let i = 0; i < count; i++) data[i] = v.getFloat64(i * 8, true);
        return { shape, data };
    }
    if (descr === "|b1" || descr === "|u1")
        return { shape, data: bytes.slice(start, start + count) };
    throw new Error(`Unsupported .npy type ${descr}`);
}

// Kimodo's skeletons, in their joint order.
const SOMA30 = [
    "Hips",
    "Spine1",
    "Spine2",
    "Chest",
    "Neck1",
    "Neck2",
    "Head",
    "Jaw",
    "LeftEye",
    "RightEye",
    "LeftShoulder",
    "LeftArm",
    "LeftForeArm",
    "LeftHand",
    "LeftHandThumbEnd",
    "LeftHandMiddleEnd",
    "RightShoulder",
    "RightArm",
    "RightForeArm",
    "RightHand",
    "RightHandThumbEnd",
    "RightHandMiddleEnd",
    "LeftLeg",
    "LeftShin",
    "LeftFoot",
    "LeftToeBase",
    "RightLeg",
    "RightShin",
    "RightFoot",
    "RightToeBase",
];
const fingers = (side: string) =>
    ["Thumb1", "Thumb2", "Thumb3", "ThumbEnd"]
        .concat(
            ...["Index", "Middle", "Ring", "Pinky"].map((f) =>
                [1, 2, 3, 4].map((n) => `${f}${n}`).concat(`${f}End`)
            )
        )
        .map((f) => `${side}Hand${f}`);
const SOMA77 = [
    "Hips",
    "Spine1",
    "Spine2",
    "Chest",
    "Neck1",
    "Neck2",
    "Head",
    "HeadEnd",
    "Jaw",
    "LeftEye",
    "RightEye",
    "LeftShoulder",
    "LeftArm",
    "LeftForeArm",
    "LeftHand",
    ...fingers("Left"),
    "RightShoulder",
    "RightArm",
    "RightForeArm",
    "RightHand",
    ...fingers("Right"),
    "LeftLeg",
    "LeftShin",
    "LeftFoot",
    "LeftToeBase",
    "LeftToeEnd",
    "RightLeg",
    "RightShin",
    "RightFoot",
    "RightToeBase",
    "RightToeEnd",
];

/**
 * SOMA joint to the lobby's (Mixamo-named) bone, with the SOMA joint whose
 * world rotation is that bone's parent. Neck2 has no bone of its own: the
 * head turns from Neck1, which carries both necks' world rotation through.
 */
const BONES: Array<[soma: string, bone: string, parent: string | null]> = [
    ["Hips", "mixamorigHips", null],
    ["Spine1", "mixamorigSpine", "Hips"],
    ["Spine2", "mixamorigSpine1", "Spine1"],
    ["Chest", "mixamorigSpine2", "Spine2"],
    ["Neck1", "mixamorigNeck", "Chest"],
    ["Head", "mixamorigHead", "Neck1"],
    ...(["Left", "Right"] as const).flatMap(
        (s): Array<[string, string, string]> => [
            [`${s}Shoulder`, `mixamorig${s}Shoulder`, "Chest"],
            [`${s}Arm`, `mixamorig${s}Arm`, `${s}Shoulder`],
            [`${s}ForeArm`, `mixamorig${s}ForeArm`, `${s}Arm`],
            [`${s}Hand`, `mixamorig${s}Hand`, `${s}ForeArm`],
            [`${s}Leg`, `mixamorig${s}UpLeg`, "Hips"],
            [`${s}Shin`, `mixamorig${s}Leg`, `${s}Leg`],
            [`${s}Foot`, `mixamorig${s}Foot`, `${s}Shin`],
            [`${s}ToeBase`, `mixamorig${s}ToeBase`, `${s}Foot`],
        ]
    ),
];

/** The lobby's canonical hips height (centimetres), as its packs use. */
export const CANONICAL_HIPS_CM = 96.7448;
/** SOMA's hips height in its rest pose, metres. */
const SOMA_HIPS_M = 1.0;

/** Contact intervals in normalized phase, as the lobby's clip metadata. */
export interface KimodoContacts {
    left: Array<[number, number]>;
    right: Array<[number, number]>;
}

export interface KimodoClip {
    clip: ClipData;
    /** When each foot is planted, from the model's own labels. */
    contacts: KimodoContacts;
    /** Frames per second of the source. */
    fps: number;
    /** How far the hips travel over the clip (metres; x, y, z). */
    travel: [number, number, number];
    /** Worst gap between the source joints and a rebuild from the tracks (metres). */
    fkError: number;
}

export interface KimodoOptions {
    name: string;
    /** Frames per second the motion was made at. Kimodo's default is 30. */
    fps?: number;
    /** Keep the hips travelling on the ground plane (for traversal moves). */
    keepTravel?: boolean;
}

type M3 = ArrayLike<number>; // row-major 3x3

function quatFromMatrix(m: M3, o: number): [number, number, number, number] {
    const m00 = m[o],
        m01 = m[o + 1],
        m02 = m[o + 2];
    const m10 = m[o + 3],
        m11 = m[o + 4],
        m12 = m[o + 5];
    const m20 = m[o + 6],
        m21 = m[o + 7],
        m22 = m[o + 8];
    const trace = m00 + m11 + m22;
    let x, y, z, w;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        w = 0.25 / s;
        x = (m21 - m12) * s;
        y = (m02 - m20) * s;
        z = (m10 - m01) * s;
    } else if (m00 > m11 && m00 > m22) {
        const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
        w = (m21 - m12) / s;
        x = 0.25 * s;
        y = (m01 + m10) / s;
        z = (m02 + m20) / s;
    } else if (m11 > m22) {
        const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
        w = (m02 - m20) / s;
        x = (m01 + m10) / s;
        y = 0.25 * s;
        z = (m12 + m21) / s;
    } else {
        const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
        w = (m10 - m01) / s;
        x = (m02 + m20) / s;
        y = (m12 + m21) / s;
        z = 0.25 * s;
    }
    const l = Math.hypot(x, y, z, w);
    return [x / l, y / l, z / l, w / l];
}

/** Parent^T * child for two row-major 3x3s at offsets. */
function localMatrix(m: M3, parent: number, child: number, out: number[]) {
    for (let r = 0; r < 3; r++)
        for (let c = 0; c < 3; c++) {
            let s = 0;
            for (let k = 0; k < 3; k++)
                s += m[parent + k * 3 + r] * m[child + k * 3 + c];
            out[r * 3 + c] = s;
        }
    return out;
}

function ranges(flags: ArrayLike<number>, frames: number) {
    const out: Array<[number, number]> = [];
    let start = -1;
    for (let i = 0; i <= frames; i++) {
        const on = i < frames && flags[i] > 0;
        if (on && start < 0) start = i;
        if (!on && start >= 0) {
            const last = frames - 1 || 1;
            out.push([
                +(start / last).toFixed(4),
                +((i - 1) / last).toFixed(4),
            ]);
            start = -1;
        }
    }
    return out;
}

/** A Kimodo motion (its .npz arrays) as a clip for the kit. */
export function kimodoClip(
    npz: Record<string, NpyArray>,
    options: KimodoOptions
): KimodoClip {
    const rot = npz.global_rot_mats,
        pos = npz.posed_joints;
    if (!rot || !pos) throw new Error("Needs global_rot_mats and posed_joints");
    const [frames, joints] = rot.shape;
    const names = joints === 77 ? SOMA77 : joints === 30 ? SOMA30 : null;
    if (!names) throw new Error(`Unknown SOMA skeleton with ${joints} joints`);
    if (frames < 2) throw new Error("Needs at least two frames");
    const index = (n: string) => names.indexOf(n);
    const fps = options.fps ?? 30;
    const duration = (frames - 1) / fps;
    const times = Array.from({ length: frames }, (_, i) => i / fps);
    const R = rot.data as Float32Array,
        P = pos.data as Float32Array;
    const at = (f: number, j: number) => (f * joints + j) * 9;
    const p = (f: number, j: number, c: number) => P[(f * joints + j) * 3 + c];

    const tracks: ClipData["tracks"] = [];
    const scratch: number[] = new Array(9);
    for (const [soma, bone, parent] of BONES) {
        const j = index(soma),
            pj = parent === null ? -1 : index(parent);
        const values: number[] = [];
        let previous: number[] | null = null;
        for (let f = 0; f < frames; f++) {
            const q =
                pj < 0
                    ? quatFromMatrix(R, at(f, j))
                    : quatFromMatrix(
                          localMatrix(R, at(f, pj), at(f, j), scratch),
                          0
                      );
            // Keep each key on the same side as the last, so playback
            // interpolates the short way round.
            if (
                previous &&
                q[0] * previous[0] +
                    q[1] * previous[1] +
                    q[2] * previous[2] +
                    q[3] * previous[3] <
                    0
            )
                for (let c = 0; c < 4; c++) q[c] = -q[c];
            values.push(...q);
            previous = q;
        }
        tracks.push({ name: `${bone}.quaternion`, times, values });
    }

    // Hips: canonical centimetres. Clips play in place unless asked to keep
    // their travel: the game (or traversal) moves the body.
    const hips = index("Hips");
    const scale = CANONICAL_HIPS_CM / SOMA_HIPS_M;
    const x0 = p(0, hips, 0),
        z0 = p(0, hips, 2);
    const travel: [number, number, number] = [
        p(frames - 1, hips, 0) - x0,
        p(frames - 1, hips, 1) - p(0, hips, 1),
        p(frames - 1, hips, 2) - z0,
    ];
    const hipsValues: number[] = [];
    for (let f = 0; f < frames; f++) {
        // In place, the clip's travel is spread out evenly and removed, so
        // the sway and bob stay; kept, it is relative to the first frame.
        const k = options.keepTravel ? 0 : f / (frames - 1);
        hipsValues.push(
            (p(f, hips, 0) - x0 - travel[0] * k) * scale,
            p(f, hips, 1) * scale,
            (p(f, hips, 2) - z0 - travel[2] * k) * scale
        );
    }
    tracks.push({ name: "mixamorigHips.position", times, values: hipsValues });

    // Rebuild every mapped joint from the tracks and the rest offsets the
    // source itself implies; a wrong basis shows up here as centimetres.
    let fkError = 0;
    const offsets = new Map<string, number[]>();
    for (const [soma, , parent] of BONES) {
        if (parent === null) continue;
        const j = index(soma),
            pj = index(parent);
        // Rest offset in the parent's frame: R_parent^T (p_child - p_parent), frame 0.
        const d = [0, 1, 2].map((c) => p(0, j, c) - p(0, pj, c));
        const o = at(0, pj);
        offsets.set(
            soma,
            [0, 1, 2].map(
                (r) =>
                    R[o + r] * d[0] + R[o + 3 + r] * d[1] + R[o + 6 + r] * d[2]
            )
        );
    }
    for (let f = 0; f < frames; f += Math.max(1, Math.floor(frames / 20))) {
        const world = new Map<string, { q: number[]; p: number[] }>();
        const qAt = (name: string) =>
            tracks
                .find((t) => t.name === `${name}.quaternion`)!
                .values.slice(f * 4, f * 4 + 4);
        for (const [soma, bone, parent] of BONES) {
            const local = qAt(bone);
            if (parent === null) {
                world.set(soma, {
                    q: local,
                    p: [0, 1, 2].map((c) => p(f, hips, c)),
                });
                continue;
            }
            const up = world.get(parent)!;
            const q = mulQ(up.q, local);
            const off = rotate(up.q, offsets.get(soma)!);
            const position = [0, 1, 2].map((c) => up.p[c] + off[c]);
            world.set(soma, { q, p: position });
            const j = index(soma);
            fkError = Math.max(
                fkError,
                Math.hypot(...[0, 1, 2].map((c) => position[c] - p(f, j, c)))
            );
        }
    }
    const contactsArray = npz.foot_contacts;
    const contacts: KimodoContacts = { left: [], right: [] };
    if (contactsArray) {
        const width = contactsArray.shape[1];
        const c = contactsArray.data;
        // 4 wide: [L heel, L toe, R heel, R toe]; 6 wide adds toe ends.
        const half = width / 2;
        const side = (s: number) =>
            Array.from({ length: frames }, (_, f) => {
                let any = 0;
                for (let k = 0; k < half; k++)
                    any = any || c[f * width + s * half + k];
                return any;
            });
        contacts.left = ranges(side(0), frames);
        contacts.right = ranges(side(1), frames);
    }

    return {
        clip: { name: options.name, duration, tracks },
        contacts,
        fps,
        travel,
        fkError,
    };
}

function mulQ(a: number[], b: number[]) {
    const [ax, ay, az, aw] = a,
        [bx, by, bz, bw] = b;
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}
function rotate(q: number[], v: number[]) {
    const [x, y, z, w] = q;
    const ix = w * v[0] + y * v[2] - z * v[1],
        iy = w * v[1] + z * v[0] - x * v[2],
        iz = w * v[2] + x * v[1] - y * v[0],
        iw = -x * v[0] - y * v[1] - z * v[2];
    return [
        ix * w + iw * -x + iy * -z - iz * -y,
        iy * w + iw * -y + iz * -x - ix * -z,
        iz * w + iw * -z + ix * -y - iy * -x,
    ];
}
