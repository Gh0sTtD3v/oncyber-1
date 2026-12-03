// Adds the same two looping clips (Idle, Walk) to a VRM/glTF avatar so both
// engines animate identical bone tracks. Usage: node bake-clips.mjs in.vrm out.glb
import { NodeIO } from "@gltf-transform/core";
import fs from "node:fs";

const [input, output] = process.argv.slice(2);
const raw = fs.readFileSync(input);
const json = JSON.parse(raw.slice(20, 20 + raw.readUInt32LE(12)).toString());
const human = {};
const v0 = json.extensions?.VRM?.humanoid?.humanBones;
if (v0) for (const b of v0) human[b.bone] = b.node;
const v1 = json.extensions?.VRMC_vrm?.humanoid?.humanBones;
if (v1) for (const [k, b] of Object.entries(v1)) human[k] = b.node;

const io = new NodeIO();
const doc = await io.read(input);
const root = doc.getRoot();
const nodes = root.listNodes();
const buffer = root.listBuffers()[0];
const FPS = 30;

function qmul(a, b) {
    const [ax, ay, az, aw] = a,
        [bx, by, bz, bw] = b;
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ];
}
function euler(x, y, z) {
    // XYZ
    const c1 = Math.cos(x / 2),
        c2 = Math.cos(y / 2),
        c3 = Math.cos(z / 2),
        s1 = Math.sin(x / 2),
        s2 = Math.sin(y / 2),
        s3 = Math.sin(z / 2);
    return [
        s1 * c2 * c3 + c1 * s2 * s3,
        c1 * s2 * c3 - s1 * c2 * s3,
        c1 * c2 * s3 + s1 * s2 * c3,
        c1 * c2 * c3 - s1 * s2 * s3,
    ];
}
// Per humanoid bone: delta euler as a function of phase p in [0, 2π).
const walk = {
    hips: (p) => [0, Math.sin(p) * 0.08, 0],
    spine: (p) => [0.05, -Math.sin(p) * 0.06, 0],
    chest: (p) => [0, -Math.sin(p) * 0.05, 0],
    upperChest: (p) => [0, -Math.sin(p) * 0.04, 0],
    neck: (p) => [0, Math.sin(p) * 0.03, 0],
    head: (p) => [Math.sin(2 * p) * 0.03, Math.sin(p) * 0.04, 0],
    leftUpperLeg: (p) => [Math.sin(p) * 0.5, 0, 0],
    rightUpperLeg: (p) => [-Math.sin(p) * 0.5, 0, 0],
    leftLowerLeg: (p) => [-Math.max(0, Math.sin(p + 1.2)) * 0.8, 0, 0],
    rightLowerLeg: (p) => [-Math.max(0, -Math.sin(p + 1.2)) * 0.8, 0, 0],
    leftFoot: (p) => [Math.sin(p) * 0.2, 0, 0],
    rightFoot: (p) => [-Math.sin(p) * 0.2, 0, 0],
    leftUpperArm: (p) => [-Math.sin(p) * 0.4, 0, 1.2],
    rightUpperArm: (p) => [Math.sin(p) * 0.4, 0, -1.2],
    leftLowerArm: (p) => [0, -0.3 - Math.max(0, Math.sin(p)) * 0.3, 0],
    rightLowerArm: (p) => [0, 0.3 + Math.max(0, -Math.sin(p)) * 0.3, 0],
};
const idle = {
    hips: (p) => [0, Math.sin(p) * 0.02, 0],
    spine: (p) => [Math.sin(p) * 0.02, 0, 0],
    chest: (p) => [Math.sin(p) * 0.03, 0, 0],
    neck: (p) => [0, Math.sin(p) * 0.05, 0],
    head: (p) => [Math.sin(p + 1) * 0.04, Math.sin(p) * 0.08, 0],
    leftUpperArm: (p) => [0, 0, 1.25 + Math.sin(p) * 0.03],
    rightUpperArm: (p) => [0, 0, -1.25 - Math.sin(p) * 0.03],
    leftLowerArm: (p) => [0, -0.2, 0],
    rightLowerArm: (p) => [0, 0.2, 0],
};
function addClip(name, seconds, table) {
    const frames = Math.round(seconds * FPS) + 1;
    const times = new Float32Array(frames).map((_, i) => i / FPS);
    const input = doc
        .createAccessor()
        .setType("SCALAR")
        .setArray(times)
        .setBuffer(buffer);
    const anim = doc.createAnimation(name);
    // Every humanoid bone gets a track, as a mocap clip would; unlisted ones breathe.
    for (const [bone, index] of Object.entries(human)) {
        const node = nodes[index];
        const rest = node.getRotation();
        const fn = table[bone] || ((p) => [Math.sin(p + index) * 0.01, 0, 0]);
        const out = new Float32Array(frames * 4);
        for (let i = 0; i < frames; i++) {
            const p = (i / (frames - 1)) * Math.PI * 2;
            out.set(qmul(rest, euler(...fn(p))), i * 4);
        }
        const sampler = doc
            .createAnimationSampler()
            .setInput(input)
            .setOutput(
                doc
                    .createAccessor()
                    .setType("VEC4")
                    .setArray(out)
                    .setBuffer(buffer),
            )
            .setInterpolation("LINEAR");
        anim.addSampler(sampler).addChannel(
            doc
                .createAnimationChannel()
                .setTargetNode(node)
                .setTargetPath("rotation")
                .setSampler(sampler),
        );
    }
}
addClip("Idle", 3, idle);
addClip("Walk", 1, walk);
// Drop VRM-only extensions so both loaders read the same plain glTF.
for (const ext of root.listExtensionsUsed())
    if (/VRM/.test(ext.extensionName)) ext.dispose();
await io.write(output, doc);
console.log("wrote", output, Object.keys(human).length, "bones animated");
