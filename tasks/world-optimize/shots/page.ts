/**
 * The page the shots tool opens in a headless browser: draws a room file the
 * way the classic room kit sets it up (placeholders removed, invisible
 * colliders hidden, animations at their first frame, the sky as background
 * and as the light), from fixed views, and counts what the draw costs.
 */
import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export type View = { name: string; position: number[]; target: number[] };

export type ShotRequest = {
    model: string;
    sky?: string;
    views: View[];
    width: number;
    height: number;
    fog?: { near: number; far: number };
    far?: number;
    near?: number;
    /** Name of a hook module on window (bundled beside the page). */
    mod?: boolean;
    time?: number;
};

type Counts = { draws: number; triangles: number };

function countDraws(gl: WebGL2RenderingContext, counts: Counts) {
    const wrap = (name: string, tris: (args: any[]) => number) => {
        const original = (gl as any)[name].bind(gl);
        (gl as any)[name] = (...args: any[]) => {
            counts.draws += 1;
            counts.triangles += tris(args);
            return original(...args);
        };
    };
    wrap("drawElements", (a) => (a[0] === gl.TRIANGLES ? a[1] / 3 : 0));
    wrap("drawArrays", (a) => (a[0] === gl.TRIANGLES ? a[2] / 3 : 0));
    wrap("drawElementsInstanced", (a) =>
        a[0] === gl.TRIANGLES ? (a[1] / 3) * a[4] : 0
    );
    wrap("drawArraysInstanced", (a) =>
        a[0] === gl.TRIANGLES ? (a[2] / 3) * a[3] : 0
    );
}

/** Bytes a texture takes on the GPU, with its mip chain. */
function textureBytes(texture: THREE.Texture) {
    const image: any = texture.image;
    if (!image) return 0;
    const mips: any[] = (texture as any).mipmaps || [];
    if ((texture as any).isCompressedTexture && mips.length) {
        return mips.reduce((sum, mip) => sum + (mip.data?.byteLength || 0), 0);
    }
    const width = image.width || image.videoWidth || 0;
    const height = image.height || image.videoHeight || 0;
    const base = width * height * 4;
    return texture.generateMipmaps ? Math.round((base * 4) / 3) : base;
}

async function run(request: ShotRequest) {
    const canvas = document.createElement("canvas");
    canvas.width = request.width;
    canvas.height = request.height;
    document.body.appendChild(canvas);
    const renderer = new THREE.WebGPURenderer({
        canvas,
        forceWebGL: true,
        antialias: false,
    });
    await renderer.init();
    renderer.setPixelRatio(1);
    renderer.setSize(request.width, request.height, false);
    renderer.toneMapping = THREE.NoToneMapping;

    const counts: Counts = { draws: 0, triangles: 0 };
    countDraws((renderer.backend as any).gl, counts);

    const draco = new DRACOLoader().setDecoderPath("/draco/");
    const ktx2 = new KTX2Loader()
        .setTranscoderPath("/basis/")
        .detectSupport(renderer as any);
    const loader = new GLTFLoader()
        .setDRACOLoader(draco)
        .setKTX2Loader(ktx2)
        .setMeshoptDecoder(MeshoptDecoder);

    const started = performance.now();
    const gltf = await loader.loadAsync(request.model);
    const parseMs = performance.now() - started;

    const scene = new THREE.Scene();
    const root = gltf.scene;
    // A file may list a root node more than once. The engine's loader adds
    // such a node once; three's own clones it. Keep the engine's result.
    const seen = new Set<string>();
    for (const node of [...root.children]) {
        if (seen.has(node.name)) root.remove(node);
        seen.add(node.name);
    }
    const child = (name: string) =>
        root.children.find((node) => node.name.toLowerCase() === name);

    // What kits/classic does with the file's groups.
    const placeholders: THREE.Object3D[] = [];
    child("placeholder")?.traverse((node: any) => {
        if (node.material) placeholders.push(node);
    });
    placeholders.forEach((node) => node.parent?.remove(node));
    child("collision_invisible")?.traverse((node) => (node.visible = false));
    child("portal")?.traverse((node) => (node.visible = false));

    scene.add(root);
    if (request.sky) {
        const sky = await new THREE.TextureLoader().loadAsync(request.sky);
        sky.colorSpace = THREE.SRGBColorSpace;
        sky.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = sky;
        scene.environment = sky;
        // The engine lights rooms from a capture of the room itself, which
        // is brighter than the night sky alone.
        scene.environmentIntensity = 3;
    } else {
        scene.background = new THREE.Color(0x0b0514);
        scene.add(new THREE.AmbientLight(0xffffff, 3));
    }
    if (request.fog) {
        scene.fog = new THREE.Fog(0x12051f, request.fog.near, request.fog.far);
    }

    const mixer = new THREE.AnimationMixer(root);
    gltf.animations.forEach((clip) => mixer.clipAction(clip).play());
    mixer.update(request.time ?? 0);

    const hook = (window as any).__worldMod;
    let modState: any = null;
    if (request.mod && hook?.onModel) {
        modState = await hook.onModel({
            scene: root,
            world: scene,
            renderer,
            THREE,
        });
    }

    // What the file holds once parsed.
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    const geometries = new Set<THREE.BufferGeometry>();
    let meshes = 0;
    let visibleMeshes = 0;
    root.traverse((node: any) => {
        if (!node.isMesh) return;
        meshes += 1;
        let shown = true;
        for (let at = node; at; at = at.parent) if (!at.visible) shown = false;
        if (!shown) return;
        visibleMeshes += 1;
        geometries.add(node.geometry);
        const list = Array.isArray(node.material)
            ? node.material
            : [node.material];
        for (const material of list) {
            materials.add(material);
            for (const key of Object.keys(material)) {
                const value = (material as any)[key];
                if (value?.isTexture) textures.add(value);
            }
        }
    });
    let gpuTextureBytes = 0;
    textures.forEach((texture) => (gpuTextureBytes += textureBytes(texture)));
    let geometryBytes = 0;
    geometries.forEach((geometry) => {
        for (const name of Object.keys(geometry.attributes)) {
            geometryBytes += (geometry.attributes[name].array as any)
                .byteLength;
        }
        if (geometry.index)
            geometryBytes += (geometry.index.array as any).byteLength;
    });

    const camera = new THREE.PerspectiveCamera(
        60,
        request.width / request.height,
        request.near ?? 0.5,
        request.far ?? 450
    );
    const shots: Record<string, string> = {};
    const perView: Record<string, Counts> = {};
    for (const view of request.views) {
        if (view.position) camera.position.fromArray(view.position);
        if (view.target)
            camera.lookAt(new THREE.Vector3().fromArray(view.target));
        // A mod may stage the view (move things, re-aim the camera).
        if (request.mod) await hook?.onView?.(view, { world: scene, camera });
        camera.updateMatrixWorld(true);
        // Twice: the first draw of a view also compiles and uploads.
        await renderer.renderAsync(scene, camera);
        counts.draws = 0;
        counts.triangles = 0;
        await renderer.renderAsync(scene, camera);
        perView[view.name] = { ...counts };
        shots[view.name] = canvas.toDataURL("image/png");
    }
    return {
        parseMs: Math.round(parseMs),
        meshes,
        visibleMeshes,
        materials: materials.size,
        textures: textures.size,
        gpuTextureBytes,
        geometryBytes,
        animations: gltf.animations.length,
        perView,
        shots,
        mod: modState,
    };
}

(window as any).__run = run;
