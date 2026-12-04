// A small BVH reader: the joint tree, and each frame's local rotations and
// root position, in the file's own units and axes.
import * as THREE from "three";

export interface BvhJoint {
    name: string;
    parent: number;
    offset: THREE.Vector3;
    channels: string[];
    /** Where this joint's channels start in a frame's numbers. */
    start: number;
}

export interface Bvh {
    joints: BvhJoint[];
    frameTime: number;
    /** Per frame: each joint's local rotation. */
    rotations: THREE.Quaternion[][];
    /** Per frame: the root joint's local position. */
    positions: THREE.Vector3[];
}

export function parseBvh(text: string): Bvh {
    const words = text.split(/\s+/).filter(Boolean);
    let at = 0;
    const next = () => words[at++];
    const joints: BvhJoint[] = [];
    let channelCount = 0;
    const stack: number[] = [];
    if (next() !== "HIERARCHY") throw new Error("not a BVH file");
    while (at < words.length) {
        const word = next();
        if (word === "ROOT" || word === "JOINT") {
            const name = next();
            joints.push({
                name,
                parent: stack.length ? stack[stack.length - 1] : -1,
                offset: new THREE.Vector3(),
                channels: [],
                start: 0,
            });
            stack.push(joints.length - 1);
        } else if (word === "End") {
            next(); // Site
            // Skip the end site's block: { OFFSET x y z }
            let depth = 0;
            do {
                const w = next();
                if (w === "{") depth++;
                if (w === "}") depth--;
            } while (depth > 0);
        } else if (word === "OFFSET") {
            const joint = joints[stack[stack.length - 1]];
            joint.offset.set(+next(), +next(), +next());
        } else if (word === "CHANNELS") {
            const joint = joints[stack[stack.length - 1]];
            const count = +next();
            joint.start = channelCount;
            for (let i = 0; i < count; i++) joint.channels.push(next());
            channelCount += count;
        } else if (word === "}") {
            stack.pop();
        } else if (word === "MOTION") break;
    }
    next(); // Frames:
    const frames = +next();
    next();
    next(); // Frame Time:
    const frameTime = +next();
    const rotations: THREE.Quaternion[][] = [];
    const positions: THREE.Vector3[] = [];
    const euler = new THREE.Quaternion(),
        axis = new THREE.Vector3();
    for (let f = 0; f < frames; f++) {
        const values = new Float64Array(channelCount);
        for (let c = 0; c < channelCount; c++) values[c] = +next();
        const frame: THREE.Quaternion[] = [];
        joints.forEach((joint, j) => {
            const q = new THREE.Quaternion();
            joint.channels.forEach((channel, c) => {
                const v = values[joint.start + c];
                if (channel.endsWith("rotation")) {
                    const a = channel[0].toLowerCase();
                    axis.set(+(a === "x"), +(a === "y"), +(a === "z"));
                    // Channels apply in the order written: R = Ra * Rb * Rc.
                    q.multiply(
                        euler.setFromAxisAngle(axis, (v * Math.PI) / 180)
                    );
                } else if (j === 0 && channel.endsWith("position")) {
                    if (!positions[f]) positions[f] = joint.offset.clone();
                    const p = positions[f];
                    if (channel[0] === "X") p.x = v;
                    if (channel[0] === "Y") p.y = v;
                    if (channel[0] === "Z") p.z = v;
                }
            });
            frame.push(q);
        });
        if (!positions[f]) positions[f] = joints[0].offset.clone();
        rotations.push(frame);
    }
    return { joints, frameTime, rotations, positions };
}

/** World rotations and positions of every joint in one frame. */
export function bvhWorld(bvh: Bvh, frame: number, scale = 1) {
    const rotations: THREE.Quaternion[] = [];
    const positions: THREE.Vector3[] = [];
    bvh.joints.forEach((joint, j) => {
        const local = bvh.rotations[frame][j];
        if (joint.parent < 0) {
            rotations.push(local.clone());
            positions.push(bvh.positions[frame].clone().multiplyScalar(scale));
        } else {
            const pr = rotations[joint.parent];
            rotations.push(pr.clone().multiply(local));
            positions.push(
                joint.offset
                    .clone()
                    .multiplyScalar(scale)
                    .applyQuaternion(pr)
                    .add(positions[joint.parent])
            );
        }
    });
    return { rotations, positions };
}
