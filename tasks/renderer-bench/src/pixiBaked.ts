// The lobby's GPU crowd rebuilt for PixiJS 3D: every clip frame's skin
// matrices baked into a float texture, one BatchedMesh3D per avatar part, and
// a shader bit that skins from the texture. WebGPU only (no GLSL half).
import { BufferImageSource, Texture } from "pixi.js";
import {
    BatchedMesh3D,
    Matrix4,
    Mesh3D,
    Model3D,
    RenderPassBit,
    type Scene3DSource,
    type ShaderBit,
    type View3D,
} from "@pixi/3d";
import type { BenchOptions } from "./scene";

const BAKE_FPS = 30;
const ATLAS_WIDTH = 1024;

/** Pixi's skeleton keeps each joint's skin matrix (world x inverse bind) as 3x4 rows. */
function expand(rows: Float32Array, ro: number, out: Float32Array, oo: number) {
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 3; r++) out[oo + c * 4 + r] = rows[ro + r * 4 + c];
        out[oo + c * 4 + 3] = c === 3 ? 1 : 0;
    }
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(value: number) {
    f32[0] = value;
    const x = u32[0];
    const sign = (x >>> 16) & 0x8000;
    let exp = ((x >>> 23) & 0xff) - 127 + 15;
    let mant = x & 0x7fffff;
    if (exp <= 0) return sign;
    if (exp >= 31) return sign | 0x7c00;
    // round to nearest
    mant += 0x1000;
    if (mant & 0x800000) {
        mant = 0;
        exp++;
        if (exp >= 31) return sign | 0x7c00;
    }
    return sign | (exp << 10) | (mant >>> 13);
}

function bitFor(
    name: string,
    joints: string,
    weights: string,
    height: number,
): ShaderBit {
    const header = /* wgsl */ `
fn bakedBone(index: u32) -> mat4x4<f32> {
    let w = ${ATLAS_WIDTH}u;
    let x0 = f32(index % w);
    let y = (f32(index / w) + 0.5) / ${height.toFixed(1)};
    return mat4x4<f32>(
        sampleBonesDirect(vec2<f32>((x0 + 0.5) / f32(w), y)),
        sampleBonesDirect(vec2<f32>((x0 + 1.5) / f32(w), y)),
        sampleBonesDirect(vec2<f32>((x0 + 2.5) / f32(w), y)),
        sampleBonesDirect(vec2<f32>((x0 + 3.5) / f32(w), y)));
}
fn bakedPose(frame: f32, bones: f32, j: vec4<u32>, wt: vec4<f32>) -> mat4x4<f32> {
    let base = u32(frame) * u32(bones);
    return bakedBone((base + j.x) * 4u) * wt.x + bakedBone((base + j.y) * 4u) * wt.y +
        bakedBone((base + j.z) * 4u) * wt.z + bakedBone((base + j.w) * 4u) * wt.w;
}`;
    return {
        name,
        attributes: { aJoints: joints, aWeights: weights },
        bindings: {
            material: { bakedTime: "f32", bakedBones: "f32" },
            instance: { clip: "vec4<f32>" },
        },
        textures: ["bones"],
        gpu: {
            header,
            vertex: {
                beforeTransform: /* wgsl */ `{
        let clip = instance.clip;
        let progress = fract(material.bakedTime / clip.z + clip.w) * (clip.y - 1.0);
        let first = floor(progress);
        let blend = progress - first;
        let joints = vec4<u32>(input.aJoints);
        let weights = vec4<f32>(input.aWeights);
        let a = bakedPose(clip.x + first, material.bakedBones, joints, weights);
        let b = bakedPose(clip.x + min(first + 1.0, clip.y - 1.0), material.bakedBones, joints, weights);
        let m = a * (1.0 - blend) + b * blend;
        position = m * position;
        normal = (m * vec4<f32>(normal, 0.0)).xyz;
      }`,
            },
        },
    } as any;
}

export async function createBakedCrowd(
    source: Scene3DSource,
    spots: { x: number; z: number; clip: string; phase: number }[],
    view: View3D,
    _options: BenchOptions,
) {
    const rig = new Model3D({ source, autoUpdate: false });
    const skeleton = rig.skeletons[0];
    const player = rig.player!;
    const clips: Record<
        string,
        { start: number; frames: number; duration: number }
    > = {};
    const frames: { label: string; time: number }[] = [];
    for (const label of player.animationLabels) {
        const duration = source.animations[label].duration;
        const count = Math.round(duration * BAKE_FPS) + 1;
        clips[label] = { start: frames.length, frames: count, duration };
        for (let i = 0; i < count; i++)
            frames.push({ label, time: Math.min(i / BAKE_FPS, duration) });
    }
    const bones = skeleton.jointCount;
    const height = Math.ceil((frames.length * bones * 4) / ATLAS_WIDTH);
    const atlas = new Float32Array(ATLAS_WIDTH * height * 4);
    const tick = { deltaMS: 0, deltaTime: 0, elapsedMS: 0 } as any;
    frames.forEach((frame, f) => {
        player.stop();
        player.getState(frame.label).gotoAndStop(frame.time);
        player.update(tick);
        skeleton.updateWorld();
        for (let j = 0; j < bones; j++)
            expand(skeleton.worldMatrix, j * 12, atlas, (f * bones + j) * 16);
    });
    // Pixi binds material textures as filterable, which rgba32float isn't
    // without an optional feature, so the atlas is stored as half floats.
    const half = new Uint16Array(atlas.length);
    for (let i = 0; i < atlas.length; i++) half[i] = toHalf(atlas[i]);
    const texture = new Texture({
        source: new BufferImageSource({
            resource: half,
            width: ATLAS_WIDTH,
            height,
            format: "rgba16float",
            scaleMode: "nearest",
            alphaMode: "no-premultiply-alpha",
        } as any),
    });

    const parts: Mesh3D[] = [];
    rig.traverse((node: any) => {
        if (node instanceof Mesh3D && node.geometry && node.material)
            parts.push(node);
    });
    let triangles = 0;
    const placement = new Matrix4();
    const materials: any[] = [];
    parts.forEach((part, index) => {
        const geometry: any = part.geometry;
        triangles += (geometry.indexBuffer?.data?.length ?? 0) / 3;
        const bit = bitFor(
            `bakedCrowd${index}`,
            geometry.attributes.aJoints.format,
            geometry.attributes.aWeights.format,
            height,
        );
        const material: any = (part.material as any).clone({
            extraBits: [bit],
        });
        material.textures.bones = texture;
        material.data.bakedBones = bones;
        material.data.bakedTime = 0;
        materials.push(material);
        const batch = new BatchedMesh3D({
            size: spots.length,
            instanceData: { clip: { value: [0, 1, 1, 0], type: "vec4<f32>" } },
        });
        spots.forEach((s, i) => {
            const c = clips[s.clip];
            batch.setGeometryAt(i, geometry);
            batch.setMaterialAt(i, material);
            batch.setMatrixAt(i, placement.makeTranslation(s.x, 0, s.z));
            batch.setPassesAt(i, RenderPassBit.OPAQUE);
            batch.setInstanceDataAt(
                i,
                "clip",
                c.start,
                c.frames,
                c.duration,
                s.phase,
            );
        });
        view.root.addChild(batch);
    });
    return {
        triangles,
        frame(t: number) {
            for (const material of materials) material.data.bakedTime = t;
        },
    };
}
