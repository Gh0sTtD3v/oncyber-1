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

/** Kimodo's joint names for a skeleton of this many joints. */
export function somaNames(count: number): readonly string[] {
    if (count === 77) return SOMA77;
    if (count === 30) return SOMA30;
    throw new Error(`Unknown SOMA skeleton with ${count} joints`);
}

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

/** The angle between two row-major 3x3 rotations at offsets (radians). */
function angleBetween(m: ArrayLike<number>, a: number, b: number) {
    let trace = 0;
    for (let i = 0; i < 9; i++) trace += m[a + i] * m[b + i];
    return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
}
/**
 * How much a joint's rotation at one frame stands apart from both its
 * neighbours while they agree with each other (radians, 0 or less for a
 * motion that simply turns): a twist that flips for a single frame.
 */
function spike(
    m: ArrayLike<number>,
    before: number,
    at: number,
    after: number
) {
    return (
        Math.min(angleBetween(m, before, at), angleBetween(m, at, after)) -
        angleBetween(m, before, after)
    );
}

/** A made move cut and sized for an action the traversal drives. */
export interface FittedMove {
    clip: ClipData;
    /** The stretch of the source that was kept (seconds). */
    window: [number, number];
    /** How high the feet leave the ground in the source (metres). */
    lift: number;
}

/**
 * Fit a made move to an action in the world. A generated vault, leap or
 * climb is made over nothing: its own fence, its own gap. Here the world
 * says where the body goes (the traversal moves the avatar's root, which
 * is where the feet are, over the real obstacle) and the move gives the
 * body its shape on the way:
 *
 * - only the action is kept: from just before the feet leave the ground
 *   to just after they land (or the `window` given, in seconds),
 * - the hips are measured from the lower foot, not from the floor the
 *   move was made on, so the move's own rise is not added to the world's,
 * - it lasts as long as the action does (`duration`).
 *
 * The hands and feet are then put on the real ledge by the kit's IK
 * (`applyTraversal` does both).
 */
export function fitMove(
    npz: Record<string, NpyArray>,
    options: {
        name: string;
        fps?: number;
        /** Seconds the action takes in the world. Default: the window's own length. */
        duration?: number;
        /** The stretch to keep, in seconds. Default: the time off the ground. */
        window?: [number, number];
        /** Seconds kept either side of the time off the ground. Default 0.12. */
        margin?: number;
    }
): FittedMove {
    const made = kimodoClip(npz, { name: options.name, fps: options.fps });
    const pos = npz.posed_joints;
    const [frames, joints] = pos.shape;
    const names = joints === 77 ? SOMA77 : SOMA30;
    const P = pos.data as Float32Array;
    const y = (f: number, name: string) =>
        P[(f * joints + names.indexOf(name)) * 3 + 1];
    const fps = made.fps;
    const total = made.clip.duration;
    // The lower foot over where it stands at rest.
    const low = Array.from({ length: frames }, (_, f) =>
        Math.min(y(f, "LeftFoot"), y(f, "RightFoot"))
    );
    const floor = Math.min(...low);
    let window = options.window;
    if (!window) {
        // The longest stretch with neither foot planted.
        const planted = new Uint8Array(frames);
        for (const side of [made.contacts.left, made.contacts.right])
            for (const [a, b] of side)
                for (
                    let f = Math.round(a * (frames - 1));
                    f <= Math.round(b * (frames - 1));
                    f++
                )
                    planted[f] = 1;
        let best: [number, number] | null = null;
        for (let f = 0, start = -1; f <= frames; f++) {
            const air = f < frames && !planted[f];
            if (air && start < 0) start = f;
            if (!air && start >= 0) {
                if (!best || f - start > best[1] - best[0]) best = [start, f];
                start = -1;
            }
        }
        const margin = options.margin ?? 0.12;
        window = best
            ? [
                  Math.max(0, best[0] / fps - margin),
                  Math.min(total, best[1] / fps + margin),
              ]
            : [0, total];
    }
    const first = Math.max(0, Math.floor(window[0] * fps)),
        last = Math.min(frames - 1, Math.ceil(window[1] * fps));
    const length = Math.max(1, last - first) / fps;
    const rate = (options.duration ?? length) / length;
    const hipsTrack = made.clip.tracks.find(
        (t) => t.name === "mixamorigHips.position"
    )!;
    // The clip's units over the source's metres.
    const hipsIndex = names.indexOf("Hips");
    const scale = hipsTrack.values[1] / P[hipsIndex * 3 + 1];
    let lift = 0;
    const tracks = made.clip.tracks.map((track) => {
        const size = track.values.length / track.times.length;
        const values = track.values.slice(first * size, (last + 1) * size);
        if (track === hipsTrack)
            for (let f = first; f <= last; f++) {
                const up = low[f] - floor;
                lift = Math.max(lift, up);
                values[(f - first) * 3 + 1] -= up * scale;
            }
        return {
            name: track.name,
            times: track.times
                .slice(first, last + 1)
                .map((t) => (t - first / fps) * rate),
            values,
        };
    });
    return {
        clip: { name: options.name, duration: length * rate, tracks },
        window: [first / fps, last / fps],
        lift,
    };
}

/**
 * Take the shake out of a made motion. A joint twisted for a single frame
 * is put back between its neighbours; then each frame is pulled toward the
 * line between its neighbours (a quarter, a half, a quarter), which
 * removes what flips from frame to frame and leaves the motion itself:
 * a swing keeps its speed to within a few percent. Joints and rotations
 * are smoothed together, so the clip made from the result still matches
 * its joints. Returns a new motion; the one given is untouched.
 */
export function smoothKimodo(
    npz: Record<string, NpyArray>,
    passes = 1
): Record<string, NpyArray> {
    const out: Record<string, NpyArray> = { ...npz };
    const blur = (array: NpyArray, width: number) => {
        const frames = array.shape[0];
        let data = Float32Array.from(array.data as ArrayLike<number>);
        for (let pass = 0; pass < passes; pass++) {
            const next = Float32Array.from(data);
            for (let f = 1; f < frames - 1; f++)
                for (let i = 0; i < width; i++)
                    next[f * width + i] =
                        data[(f - 1) * width + i] * 0.25 +
                        data[f * width + i] * 0.5 +
                        data[(f + 1) * width + i] * 0.25;
            data = next;
        }
        return data;
    };
    const pos = npz.posed_joints;
    if (pos && pos.shape[0] >= 3)
        out.posed_joints = {
            ...pos,
            data: blur(pos, pos.shape[1] * 3),
        } as NpyArray;
    let rot = npz.global_rot_mats;
    if (rot && rot.shape[0] >= 3) {
        // First the flips: a joint twisted for one frame takes the
        // middle of its neighbours (squared up below with the rest).
        const [frames, joints] = rot.shape;
        const fixed = Float32Array.from(rot.data as ArrayLike<number>);
        for (let f = 1; f < frames - 1; f++)
            for (let j = 0; j < joints; j++) {
                const a = ((f - 1) * joints + j) * 9,
                    o = (f * joints + j) * 9,
                    b = ((f + 1) * joints + j) * 9;
                if (spike(fixed, a, o, b) < Math.PI / 12) continue;
                for (let i = 0; i < 9; i++)
                    fixed[o + i] = (fixed[a + i] + fixed[b + i]) / 2;
            }
        rot = { ...rot, data: fixed } as NpyArray;
        const data = blur(rot, rot.shape[1] * 9);
        // An average of rotations is not quite one: square it up again.
        for (let o = 0; o < data.length; o += 9) {
            // Columns: x = (0,3,6), y = (1,4,7), z = x cross y.
            let l = Math.hypot(data[o], data[o + 3], data[o + 6]) || 1;
            const x = [data[o] / l, data[o + 3] / l, data[o + 6] / l];
            const d =
                x[0] * data[o + 1] + x[1] * data[o + 4] + x[2] * data[o + 7];
            const y = [
                data[o + 1] - d * x[0],
                data[o + 4] - d * x[1],
                data[o + 7] - d * x[2],
            ];
            l = Math.hypot(...y) || 1;
            y[0] /= l;
            y[1] /= l;
            y[2] /= l;
            const z = [
                x[1] * y[2] - x[2] * y[1],
                x[2] * y[0] - x[0] * y[2],
                x[0] * y[1] - x[1] * y[0],
            ];
            for (let r = 0; r < 3; r++) {
                data[o + r * 3] = x[r];
                data[o + r * 3 + 1] = y[r];
                data[o + r * 3 + 2] = z[r];
            }
        }
        out.global_rot_mats = { ...rot, data } as NpyArray;
    }
    return out;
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

/** A point a hand or foot must be at, in the motion's own space (metres). */
export interface KimodoPin {
    joint: "leftHand" | "rightHand" | "leftFoot" | "rightFoot";
    /** Seconds into the motion. */
    time: number;
    at: [number, number, number];
}

/**
 * Something the move must do to be the move that was asked for: a hand or
 * foot in some place relative to the body, at some point in a stretch of
 * the motion. A bowl is "right hand behind the hips, then low and ahead".
 * Beats are met in order.
 */
export interface KimodoBeat {
    joint: KimodoPin["joint"];
    /** The stretch to look in, as a share of the motion (0 start .. 1 end). Default all of it. */
    from?: number;
    to?: number;
    /** Metres ahead of the hips, at least (negative: behind, at most). */
    ahead?: number;
    behind?: number;
    /** Metres over the floor: at most / at least. */
    below?: number;
    above?: number;
    /** What it is, for the report: "backswing". */
    label?: string;
}

/**
 * A stretch that must be one motion: from one beat to a later one, the
 * joint keeps its speed up. A swing that slows to a near stop on the way
 * (the generator settling into a pinned pose) reads as two moves.
 */
export interface KimodoSwing {
    joint: KimodoPin["joint"];
    /** Beat indices (into `beats`) the swing runs between. */
    from: number;
    to: number;
    label?: string;
}

/** A point in the motion a game acts on: a release, a contact, a plant. */
export interface KimodoMomentSpec {
    name: string;
    joint: KimodoPin["joint"];
    /** Which frame of the stretch it is. */
    pick: "fastest" | "lowest" | "highest" | "rearmost" | "foremost";
    /** The stretch to look in, as a share of the motion. Default all of it. */
    from?: number;
    to?: number;
}

export interface KimodoMoment {
    name: string;
    /** Seconds into the motion. */
    time: number;
    /** Where the joint is, relative to the hips on the ground (metres; x right, y up, z ahead). */
    at: [number, number, number];
    /** How it is moving, in the same frame (m/s). What it holds leaves with this. */
    velocity: [number, number, number];
}

/**
 * The moments a game syncs things to. A bowl's "release" is the hand at
 * its fastest on the way through: the ball lets go then, with the hand's
 * own velocity, so it leaves when and how the hand throws it.
 */
export function kimodoMoments(
    npz: Record<string, NpyArray>,
    specs: KimodoMomentSpec[],
    fps = 30
): KimodoMoment[] {
    const pos = npz.posed_joints;
    if (!pos) throw new Error("Needs posed_joints");
    const [frames, joints] = pos.shape;
    const names = joints === 77 ? SOMA77 : joints === 30 ? SOMA30 : null;
    if (!names) throw new Error(`Unknown SOMA skeleton with ${joints} joints`);
    const P = pos.data as Float32Array;
    const p = (f: number, j: number, c: number) => P[(f * joints + j) * 3 + c];
    const rot = npz.global_rot_mats?.data as Float32Array | undefined;
    return specs.map((spec) => {
        const j = names.indexOf(PIN_JOINTS[spec.joint]);
        const first = Math.max(1, Math.floor((spec.from ?? 0) * (frames - 1)));
        const last = Math.min(
            frames - 2,
            Math.ceil((spec.to ?? 1) * (frames - 1))
        );
        const v = (f: number, c: number) =>
            ((p(f + 1, j, c) - p(f - 1, j, c)) * fps) / 2;
        let best = first,
            score = -Infinity;
        // How far ahead of the hips the joint is, along the hips' facing.
        const ahead = (f: number) => {
            let ax = 0,
                az = 1;
            if (rot) {
                const o = f * joints * 9;
                const l = Math.hypot(rot[o + 2], rot[o + 8]) || 1;
                ax = rot[o + 2] / l;
                az = rot[o + 8] / l;
            }
            return (
                (p(f, j, 0) - p(f, 0, 0)) * ax + (p(f, j, 2) - p(f, 0, 2)) * az
            );
        };
        for (let f = first; f <= last; f++) {
            const value =
                spec.pick === "fastest"
                    ? Math.hypot(v(f, 0), v(f, 1), v(f, 2))
                    : spec.pick === "rearmost"
                    ? -ahead(f)
                    : spec.pick === "foremost"
                    ? ahead(f)
                    : spec.pick === "lowest"
                    ? -p(f, j, 1)
                    : p(f, j, 1);
            if (value > score) {
                score = value;
                best = f;
            }
        }
        // The hips' flat facing at that frame: ahead (z) and right (x).
        let fx = 0,
            fz = 1;
        if (rot) {
            const o = best * joints * 9;
            const l = Math.hypot(rot[o + 2], rot[o + 8]) || 1;
            fx = rot[o + 2] / l;
            fz = rot[o + 8] / l;
        }
        const local = (
            x: number,
            y: number,
            z: number
        ): [number, number, number] => [x * fz - z * fx, y, x * fx + z * fz];
        return {
            name: spec.name,
            time: best / fps,
            at: local(
                p(best, j, 0) - p(best, 0, 0),
                p(best, j, 1),
                p(best, j, 2) - p(best, 0, 2)
            ),
            velocity: local(v(best, 0), v(best, 1), v(best, 2)),
        };
    });
}

export interface KimodoReport {
    ok: boolean;
    /** What failed, in words a person or a model can act on. */
    problems: string[];
    /** Fastest a planted foot slides along the ground (m/s). */
    footSlide: number;
    /** Deepest any joint goes under the floor (metres, 0 when none). */
    underFloor: number;
    /** Largest jump of any joint between frames, as a speed (m/s). */
    snap: number;
    /**
     * How far the shakiest of hips, head, hands and feet jumps back and
     * forth between frames (metres, 0 for a smooth motion).
     */
    shake: number;
    /** The largest twist any joint makes for one frame and back (degrees). */
    flip: number;
    /** Worst miss of a pinned hand or foot (metres). */
    pinMiss: number;
    /** Metres the hips end from where they began, over the ground. */
    travel: number;
    /** Seconds at which each beat was met, in order; null where it was not. */
    beats: Array<number | null>;
    /**
     * For each swing, how far its speed falls on the way: the lowest speed
     * after its first peak, as a share of that peak (1 never slows, 0 stops).
     */
    swings: number[];
}

const PIN_JOINTS = {
    leftHand: "LeftHand",
    rightHand: "RightHand",
    leftFoot: "LeftFoot",
    rightFoot: "RightFoot",
};

/**
 * Is a generated motion fit to play? Measured on the model's own joints,
 * before any avatar: planted feet that slide, joints under the floor,
 * sudden snaps, and hands or feet that miss where the game pinned them.
 * A clip that fails is regenerated, not shipped.
 */
export function checkKimodo(
    npz: Record<string, NpyArray>,
    options: {
        fps?: number;
        pins?: KimodoPin[];
        beats?: KimodoBeat[];
        swings?: KimodoSwing[];
        limits?: Partial<{
            footSlide: number;
            underFloor: number;
            snap: number;
            /** Back-and-forth between frames, metres. Default 0.003. */
            shake: number;
            /** A one-frame twist and back, degrees. Default 30. */
            flip: number;
            pinMiss: number;
            /** A swing may not fall under this share of its speed. Default 0.55. */
            swing: number;
            /**
             * Seconds the move may run before its first beat. A move is
             * one action: the walk up to it is the walker's, not the
             * clip's. No limit unless given.
             */
            leadIn: number;
            /** Metres the hips may travel over the ground. No limit unless given. */
            travel: number;
        }>;
    } = {}
): KimodoReport {
    const pos = npz.posed_joints;
    if (!pos) throw new Error("Needs posed_joints");
    const [frames, joints] = pos.shape;
    const names = joints === 77 ? SOMA77 : joints === 30 ? SOMA30 : null;
    if (!names) throw new Error(`Unknown SOMA skeleton with ${joints} joints`);
    const fps = options.fps ?? 30;
    const P = pos.data as Float32Array;
    const p = (f: number, j: number, c: number) => P[(f * joints + j) * 3 + c];
    const limits = {
        footSlide: 0.25,
        underFloor: 0.04,
        snap: 20,
        shake: 0.003,
        flip: 30,
        pinMiss: 0.06,
        swing: 0.55,
        leadIn: undefined as number | undefined,
        travel: undefined as number | undefined,
        ...options.limits,
    };

    let underFloor = 0,
        snap = 0;
    for (let f = 0; f < frames; f++)
        for (let j = 0; j < joints; j++) {
            underFloor = Math.max(underFloor, -p(f, j, 1));
            if (f)
                snap = Math.max(
                    snap,
                    Math.hypot(
                        p(f, j, 0) - p(f - 1, j, 0),
                        p(f, j, 1) - p(f - 1, j, 1),
                        p(f, j, 2) - p(f - 1, j, 2)
                    ) * fps
                );
        }

    // Shake: a joint that goes back and forth from one frame to the next.
    // A smooth path bends the same way on neighbouring frames; a shaking
    // one bends one way, then the other. Measured as how far each frame
    // sits off the line between its neighbours, counted only where that
    // flips, on the joints the eye follows.
    let shake = 0;
    for (const name of [
        "Hips",
        "Head",
        "LeftHand",
        "RightHand",
        "LeftFoot",
        "RightFoot",
    ]) {
        const j = names.indexOf(name);
        if (j < 0 || frames < 5) continue;
        const off = (f: number, c: number) =>
            p(f, j, c) - (p(f - 1, j, c) + p(f + 1, j, c)) / 2;
        let sum = 0;
        for (let f = 1; f < frames - 2; f++) {
            let dot = 0;
            for (let c = 0; c < 3; c++) dot += off(f, c) * off(f + 1, c);
            sum += Math.max(0, -dot);
        }
        shake = Math.max(shake, Math.sqrt(sum / (frames - 3)));
    }

    // Flips: a wrist or elbow twisted one way for a single frame. The
    // joint hardly moves, so nothing above sees it, but the arm shakes.
    let flip = 0;
    const turns = npz.global_rot_mats;
    if (turns && frames >= 3) {
        const R = turns.data;
        for (let f = 1; f < frames - 1; f++)
            for (let j = 0; j < joints; j++)
                flip = Math.max(
                    flip,
                    spike(
                        R,
                        ((f - 1) * joints + j) * 9,
                        (f * joints + j) * 9,
                        ((f + 1) * joints + j) * 9
                    )
                );
    }
    flip = (flip * 180) / Math.PI;

    // A planted heel or toe should hold still on the ground plane.
    let footSlide = 0;
    const contacts = npz.foot_contacts;
    if (contacts) {
        const width = contacts.shape[1];
        const c = contacts.data;
        const feet =
            width === 4
                ? ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"]
                : [
                      "LeftFoot",
                      "LeftToeBase",
                      "LeftToeEnd",
                      "RightFoot",
                      "RightToeBase",
                      "RightToeEnd",
                  ];
        feet.forEach((name, k) => {
            const j = names.indexOf(name);
            if (j < 0) return;
            // Inside a contact, away from its first and last frame, where
            // the foot is still arriving or already leaving.
            for (let f = 2; f < frames - 1; f++)
                if (
                    c[(f - 2) * width + k] &&
                    c[(f - 1) * width + k] &&
                    c[f * width + k] &&
                    c[(f + 1) * width + k]
                )
                    footSlide = Math.max(
                        footSlide,
                        Math.hypot(
                            p(f, j, 0) - p(f - 1, j, 0),
                            p(f, j, 2) - p(f - 1, j, 2)
                        ) * fps
                    );
        });
    }

    let pinMiss = 0;
    for (const pin of options.pins ?? []) {
        const j = names.indexOf(PIN_JOINTS[pin.joint]);
        const f = Math.max(0, Math.min(frames - 1, Math.round(pin.time * fps)));
        pinMiss = Math.max(
            pinMiss,
            Math.hypot(
                p(f, j, 0) - pin.at[0],
                p(f, j, 1) - pin.at[1],
                p(f, j, 2) - pin.at[2]
            )
        );
    }

    // Is it the move that was asked for? Each beat after the last one met.
    const beats: Array<number | null> = [];
    const rot = npz.global_rot_mats;
    let after = 0;
    for (const beat of options.beats ?? []) {
        const j = names.indexOf(PIN_JOINTS[beat.joint]);
        const first = Math.max(
            after,
            Math.floor((beat.from ?? 0) * (frames - 1))
        );
        const last = Math.ceil((beat.to ?? 1) * (frames - 1));
        let met: number | null = null;
        for (let f = first; f <= last && met === null; f++) {
            // The way the hips face, flat: their z axis.
            let fx = 0,
                fz = 1;
            if (rot) {
                const o = f * joints * 9;
                fx = (rot.data as Float32Array)[o + 2];
                fz = (rot.data as Float32Array)[o + 8];
                const l = Math.hypot(fx, fz) || 1;
                fx /= l;
                fz /= l;
            }
            const ahead =
                (p(f, j, 0) - p(f, 0, 0)) * fx + (p(f, j, 2) - p(f, 0, 2)) * fz;
            const y = p(f, j, 1);
            if (
                (beat.ahead === undefined || ahead >= beat.ahead) &&
                (beat.behind === undefined || -ahead >= beat.behind) &&
                (beat.below === undefined || y <= beat.below) &&
                (beat.above === undefined || y >= beat.above)
            )
                met = f;
        }
        beats.push(met === null ? null : met / fps);
        if (met !== null) after = met + 1;
    }

    // One motion between two beats: once up to speed, it stays there.
    const swings: number[] = [];
    const hesitations: string[] = [];
    for (const swing of options.swings ?? []) {
        const a = beats[swing.from],
            b = beats[swing.to];
        if (a == null || b == null) {
            swings.push(0);
            continue;
        }
        const j = names.indexOf(PIN_JOINTS[swing.joint]);
        const first = Math.max(1, Math.round(a * fps)),
            last = Math.min(frames - 1, Math.round(b * fps));
        let peak = 0,
            worst = 1,
            at = first;
        for (let f = first; f <= last; f++) {
            const speed =
                Math.hypot(
                    p(f, j, 0) - p(f - 1, j, 0),
                    p(f, j, 1) - p(f - 1, j, 1),
                    p(f, j, 2) - p(f - 1, j, 2)
                ) * fps;
            peak = Math.max(peak, speed);
            // Slow at the start is the turn at the top; slow after it has
            // got going is a hesitation.
            if (peak > 1 && speed / peak < worst) {
                worst = speed / peak;
                at = f;
            }
        }
        swings.push(worst);
        if (worst < limits.swing)
            hesitations.push(
                `The ${swing.label ?? "swing"} hesitates: at ${(
                    at / fps
                ).toFixed(2)} s the ${swing.joint} is down to ${Math.round(
                    worst * 100
                )}% of its speed (limit ${Math.round(limits.swing * 100)}%).`
            );
    }

    const problems: string[] = [...hesitations];
    (options.beats ?? []).forEach((beat, i) => {
        if (beats[i] === null)
            problems.push(
                `It never does "${beat.label ?? beat.joint}" (beat ${
                    i + 1
                } of ${
                    options.beats!.length
                }), so it is not the move that was asked for.`
            );
    });
    const hips = names.indexOf("Hips");
    const travel = Math.hypot(
        p(frames - 1, hips, 0) - p(0, hips, 0),
        p(frames - 1, hips, 2) - p(0, hips, 2)
    );
    const first = beats.find((t) => t !== null) ?? null;
    if (limits.leadIn !== undefined && first !== null && first > limits.leadIn)
        problems.push(
            `It takes ${first.toFixed(1)} s to get to "${
                options.beats![0].label ?? options.beats![0].joint
            }" (limit ${
                limits.leadIn
            } s): the move must start at the action, with no walk up to it.`
        );
    if (limits.travel !== undefined && travel > limits.travel)
        problems.push(
            `The body travels ${travel.toFixed(1)} m (limit ${
                limits.travel
            } m): a move stays in place, and the game walks the avatar.`
        );
    const cm = (m: number) => `${(m * 100).toFixed(1)} cm`;
    if (footSlide > limits.footSlide)
        problems.push(
            `A planted foot slides at ${footSlide.toFixed(2)} m/s (limit ${
                limits.footSlide
            }).`
        );
    if (underFloor > limits.underFloor)
        problems.push(
            `A joint goes ${cm(underFloor)} under the floor (limit ${cm(
                limits.underFloor
            )}).`
        );
    if (shake > limits.shake)
        problems.push(
            `It shakes: a hand, foot, head or the hips jumps ${cm(
                shake
            )} back and forth between frames (limit ${cm(
                limits.shake
            )}). Smooth it (smoothKimodo) or make it again with weaker guidance.`
        );
    if (flip > limits.flip)
        problems.push(
            `A joint twists ${Math.round(
                flip
            )} degrees for a single frame and back (limit ${
                limits.flip
            }): the limb shakes. Clean it (smoothKimodo) or make it again with the limb turning continuously.`
        );
    if (snap > limits.snap)
        problems.push(
            `A joint snaps at ${snap.toFixed(1)} m/s between frames (limit ${
                limits.snap
            }).`
        );
    if (pinMiss > limits.pinMiss)
        problems.push(
            `A pinned hand or foot misses its place by ${cm(
                pinMiss
            )} (limit ${cm(limits.pinMiss)}).`
        );
    return {
        ok: !problems.length,
        problems,
        footSlide,
        underFloor,
        snap,
        shake,
        flip,
        pinMiss,
        travel,
        beats,
        swings,
    };
}
