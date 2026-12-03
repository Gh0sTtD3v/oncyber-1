import * as THREE from "three/webgpu";
import {
    attribute,
    cameraPosition,
    float,
    Fn,
    If,
    mat4,
    mix,
    normalLocal,
    positionLocal,
    positionWorld,
    smoothstep,
    textureLoad,
    uint,
    uniform,
    uvec2,
    vec3,
    vec4,
} from "three/tsl";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import {
    cameraAt,
    crowdLayout,
    ENV,
    FAR,
    FOV,
    LIGHTS,
    NEAR,
    shadowCanvas,
    type CreateScene,
} from "./scene";

const BAKE_FPS = 30;
const ATLAS_WIDTH = 1024;

/** The lobby's graphite grid floor (features/lobby/webgpu/backend.ts). */
function floorMaterial() {
    const distance = positionWorld.xz.sub(cameraPosition.xz).length();
    const cell = positionWorld.xz.div(ENV.gridSpacing).toVar("cell");
    const footprint = cell.fwidth().max(0.00001).toVar("footprint");
    const edge = cell.add(0.5).fract().sub(0.5).abs();
    const lines = float(1)
        .sub(smoothstep(footprint.mul(0.25), footprint, edge))
        .mul(float(1).sub(smoothstep(0.08, 0.5, footprint)));
    const grid = lines.x
        .max(lines.y)
        .mul(
            float(1).sub(
                smoothstep(ENV.gridFadeStart, ENV.gridFadeEnd, distance),
            ),
        );
    const floor = vec3(...ENV.floor).add(vec3(...ENV.grid).mul(grid));
    const material = new THREE.MeshBasicNodeMaterial({
        toneMapped: false,
        fog: false,
    });
    material.colorNode = mix(
        floor,
        vec3(...ENV.clear),
        smoothstep(ENV.floorFadeStart, ENV.floorFadeEnd, distance),
    );
    return material;
}

interface BakedPart {
    mesh: THREE.SkinnedMesh;
    atlas: THREE.DataTexture;
}

/** Bone matrices of every clip frame, per skinned part, as the lobby crowd does. */
function bake(gltf: any) {
    const scene = gltf.scene as THREE.Object3D;
    const meshes: THREE.SkinnedMesh[] = [];
    scene.traverse((o: any) => o.isSkinnedMesh && meshes.push(o));
    const mixer = new THREE.AnimationMixer(scene);
    const clips: Record<
        string,
        { start: number; frames: number; duration: number }
    > = {};
    const frames: { clip: THREE.AnimationClip; time: number }[] = [];
    for (const clip of gltf.animations as THREE.AnimationClip[]) {
        const count = Math.round(clip.duration * BAKE_FPS) + 1;
        clips[clip.name] = {
            start: frames.length,
            frames: count,
            duration: clip.duration,
        };
        for (let i = 0; i < count; i++)
            frames.push({ clip, time: i / BAKE_FPS });
    }
    const parts: BakedPart[] = [];
    const data = meshes.map((mesh) => {
        const bones = mesh.skeleton.bones.length;
        const texels = frames.length * bones * 4;
        const height = Math.ceil(texels / ATLAS_WIDTH);
        return {
            mesh,
            bones,
            array: new Float32Array(ATLAS_WIDTH * height * 4),
            height,
        };
    });
    const m = new THREE.Matrix4();
    let current: THREE.AnimationAction | null = null;
    frames.forEach((frame, f) => {
        const action = mixer.clipAction(frame.clip);
        if (current !== action) {
            current?.stop();
            action.play();
            current = action;
        }
        action.time = Math.min(frame.time, frame.clip.duration);
        mixer.update(0);
        scene.updateMatrixWorld(true);
        for (const part of data) {
            const { mesh, bones, array } = part;
            mesh.skeleton.update();
            for (let b = 0; b < bones; b++) {
                m.fromArray(mesh.skeleton.boneMatrices, b * 16)
                    .premultiply(mesh.bindMatrixInverse)
                    .premultiply(mesh.matrixWorld)
                    .multiply(mesh.bindMatrix);
                array.set(m.elements, (f * bones + b) * 16);
            }
        }
    });
    for (const part of data) {
        const atlas = new THREE.DataTexture(
            part.array,
            ATLAS_WIDTH,
            part.height,
            THREE.RGBAFormat,
            THREE.FloatType,
        );
        atlas.needsUpdate = true;
        parts.push({ mesh: part.mesh, atlas });
    }
    return { parts, clips, boneCounts: data.map((d) => d.bones) };
}

/** Skinning from the baked atlas in TSL; same maths as configureCrowdSkinning. */
function configureBakedSkinning(
    material: THREE.NodeMaterial,
    geometry: THREE.BufferGeometry,
    atlas: THREE.DataTexture,
    bones: number,
    time: ReturnType<typeof uniform>,
) {
    const indices = attribute("skinIndex", "uvec4");
    const weights = attribute("skinWeight", "vec4");
    const clip = attribute("crowdClip", "vec4"); // start, frames, duration, phase
    const texel = (index: any) =>
        textureLoad(
            atlas,
            uvec2(index.mod(uint(ATLAS_WIDTH)), index.div(uint(ATLAS_WIDTH))),
        );
    const bone = (index: any, frame: any) => {
        const start = uint(frame).mul(uint(bones)).add(index).mul(uint(4));
        return (mat4 as any)(
            texel(start),
            texel(start.add(uint(1))),
            texel(start.add(uint(2))),
            texel(start.add(uint(3))),
        );
    };
    const pose = (frame: any) =>
        bone(indices.x, frame)
            .mul(weights.x)
            .add(bone(indices.y, frame).mul(weights.y))
            .add(bone(indices.z, frame).mul(weights.z))
            .add(bone(indices.w, frame).mul(weights.w));
    const skin = (Fn as any)(() => {
        const progress = time
            .div(clip.z)
            .add(clip.w)
            .fract()
            .mul(clip.y.sub(1));
        const first = progress.floor();
        const a = clip.x.add(first);
        const b = clip.x.add(first.add(1).min(clip.y.sub(1)));
        const blend = progress.sub(first);
        const matrix = pose(a)
            .mul(float(1).sub(blend))
            .add(pose(b).mul(blend))
            .toVar();
        positionLocal.assign(matrix.mul(vec4(positionLocal, 1)).xyz);
        if (geometry.hasAttribute("normal"))
            normalLocal.assign(matrix.mul(vec4(normalLocal, 0)).xyz);
    }, "void");
    const baseSetup = material.setupPosition;
    material.setupPosition = function (builder: any) {
        skin();
        return baseSetup.call(this, builder);
    };
}

export const createScene: CreateScene = async (canvas, options, mark) => {
    const renderer = new THREE.WebGPURenderer({
        canvas,
        antialias: true,
        samples: 4,
        forceWebGL: options.webgl,
        powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(options.pixelRatio);
    renderer.setSize(options.width, options.height, false);
    renderer.setClearColor(ENV.background, 1);
    await renderer.init();
    renderer.info.autoReset = false;
    if (options.shadows) {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    mark("renderer-ready");

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(ENV.background);
    const camera = new THREE.PerspectiveCamera(
        FOV,
        options.width / options.height,
        NEAR,
        FAR,
    );
    scene.add(new THREE.AmbientLight(0xffffff, LIGHTS.ambient));
    const sun = new THREE.DirectionalLight(0xffffff, LIGHTS.sun.intensity);
    sun.position.set(...LIGHTS.sun.position);
    scene.add(sun);
    const edge = new THREE.DirectionalLight(
        LIGHTS.edge.color,
        LIGHTS.edge.intensity,
    );
    edge.position.set(...LIGHTS.edge.position);
    scene.add(edge);
    if (options.shadows) {
        sun.castShadow = true;
        sun.position.set(20, 20, 20);
        sun.target.position.set(0, 0, -8);
        scene.add(sun.target);
        sun.shadow.mapSize.set(2048, 2048);
        Object.assign(sun.shadow.camera, {
            left: -16,
            right: 16,
            top: 16,
            bottom: -16,
            near: 1,
            far: 80,
        });
    }

    const plane = new THREE.PlaneGeometry(1, 1);
    const floor = new THREE.Mesh(
        plane,
        options.shadows
            ? new THREE.MeshStandardNodeMaterial({
                  color: 0x0b0d10,
                  roughness: 1,
              })
            : floorMaterial(),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.scale.set(600, 600, 1);
    floor.receiveShadow = options.shadows;
    scene.add(floor);

    const gltf: any = await new GLTFLoader().loadAsync(options.avatarUrl);
    mark("avatar-parsed");

    const spots = crowdLayout(options.count);
    const blobTexture = new THREE.CanvasTexture(shadowCanvas());
    blobTexture.colorSpace = THREE.SRGBColorSpace;
    const blobs = new THREE.InstancedMesh(
        plane,
        new THREE.MeshBasicNodeMaterial({
            map: blobTexture,
            transparent: true,
            depthWrite: false,
        }),
        spots.length,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-Math.PI / 2, 0, 0),
    );
    spots.forEach((s, i) =>
        blobs.setMatrixAt(
            i,
            m.compose(
                new THREE.Vector3(s.x, 0.016, s.z),
                q,
                new THREE.Vector3(1.4, 1.4, 1),
            ),
        ),
    );
    blobs.frustumCulled = false;
    scene.add(blobs);

    let triangles = 0;
    const avatarTriangles = (() => {
        let t = 0;
        gltf.scene.traverse((o: any) => {
            if (o.isMesh)
                t +=
                    (o.geometry.index
                        ? o.geometry.index.count
                        : o.geometry.attributes.position.count) / 3;
        });
        return t;
    })();
    triangles = avatarTriangles * spots.length + 2 + 2 * spots.length;

    const mixers: THREE.AnimationMixer[] = [];
    const time = uniform(0);
    if (options.mode === "skinned") {
        const clips = Object.fromEntries(
            (gltf.animations as THREE.AnimationClip[]).map((c) => [c.name, c]),
        );
        for (const s of spots) {
            const avatar = SkeletonUtils.clone(gltf.scene);
            avatar.position.set(s.x, 0, s.z);
            if (options.shadows)
                avatar.traverse((o: any) => (o.castShadow = !!o.isMesh));
            const mixer = new THREE.AnimationMixer(avatar);
            const action = mixer.clipAction(clips[s.clip]).play();
            action.time = s.phase * clips[s.clip].duration;
            mixers.push(mixer);
            scene.add(avatar);
        }
    } else {
        const baked = bake(gltf);
        const clipData = new Float32Array(spots.length * 4);
        spots.forEach((s, i) => {
            const c = baked.clips[s.clip];
            clipData.set([c.start, c.frames, c.duration, s.phase], i * 4);
        });
        const placement = new THREE.Matrix4();
        baked.parts.forEach((part, index) => {
            const geometry = part.mesh.geometry.clone();
            geometry.setAttribute(
                "crowdClip",
                new THREE.InstancedBufferAttribute(clipData, 4),
            );
            const source = part.mesh.material as THREE.MeshStandardMaterial;
            const material = new THREE.MeshStandardNodeMaterial({
                map: source.map,
                color: source.color,
                roughness: source.roughness ?? 1,
                metalness: source.metalness ?? 0,
                side: source.side,
                transparent: source.transparent,
                alphaTest: source.alphaTest,
            });
            configureBakedSkinning(
                material,
                geometry,
                part.atlas,
                baked.boneCounts[index],
                time,
            );
            const instanced = new THREE.InstancedMesh(
                geometry,
                material,
                spots.length,
            );
            spots.forEach((s, i) =>
                instanced.setMatrixAt(
                    i,
                    placement.makeTranslation(s.x, 0, s.z),
                ),
            );
            instanced.frustumCulled = false;
            instanced.castShadow = options.shadows;
            scene.add(instanced);
        });
    }
    mark("crowd-built");
    await renderer.compileAsync(scene, camera);
    mark("compiled");

    return {
        backend: (renderer.backend as any).isWebGPUBackend
            ? "webgpu"
            : "webgl2",
        triangles,
        frame(t, dt) {
            const view = cameraAt(t);
            camera.position.set(...view.position);
            camera.lookAt(...view.target);
            time.value = t;
            for (const mixer of mixers) mixer.update(dt);
            renderer.info.reset();
            renderer.render(scene, camera);
        },
        engineStats() {
            return {
                drawCalls: renderer.info.render.drawCalls,
                triangles: renderer.info.render.triangles,
            };
        },
        dispose() {
            renderer.dispose();
        },
    };
};
