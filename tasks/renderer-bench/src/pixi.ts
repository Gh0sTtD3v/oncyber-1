import { Application, Assets, Texture } from "pixi.js";
import "@pixi/3d";
import {
    AmbientLight,
    BatchedMesh3D,
    DirectionalLight,
    FlatMaterial,
    Material3D,
    Matrix4,
    Mesh3D,
    Model3D,
    PlaneGeometry,
    RenderPassBit,
    View3D,
} from "@pixi/3d";
import type { Scene3DSource, ShaderBit } from "@pixi/3d";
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
import { createBakedCrowd } from "./pixiBaked";

/** The lobby's grid floor as a shader bit; colours are already linear. */
const floorBit: ShaderBit = {
    name: "lobbyGridFloor",
    bindings: { material: { cam: "vec4<f32>" } },
    gpu: {
        fragment: {
            material: /* wgsl */ `{
        let p = input.vPosition.xz;
        let dist = length(p - material.cam.xz);
        let cell = p / ${ENV.gridSpacing.toFixed(1)};
        let footprint = max(fwidth(cell), vec2<f32>(0.00001));
        let edge = abs(fract(cell + 0.5) - 0.5);
        let lines = (vec2<f32>(1.0) - smoothstep(footprint * 0.25, footprint, edge)) *
            (vec2<f32>(1.0) - smoothstep(vec2<f32>(0.08), vec2<f32>(0.5), footprint));
        let grid = max(lines.x, lines.y) * (1.0 - smoothstep(${ENV.gridFadeStart.toFixed(1)}, ${ENV.gridFadeEnd.toFixed(1)}, dist));
        let floorColor = vec3<f32>(${ENV.floor.join(", ")}) + vec3<f32>(${ENV.grid.join(", ")}) * grid;
        let linearColor = mix(floorColor, vec3<f32>(${ENV.clear.join(", ")}),
            smoothstep(${ENV.floorFadeStart.toFixed(1)}, ${ENV.floorFadeEnd.toFixed(1)}, dist));
        albedo = decodeColor(pow(linearColor, vec3<f32>(1.0 / 2.2)));
      }`,
        },
    },
    gl: {
        fragment: {
            material: /* glsl */ `{
        vec2 p = vPosition.xz;
        float dist = length(p - material.cam.xz);
        vec2 cell = p / ${ENV.gridSpacing.toFixed(1)};
        vec2 footprint = max(fwidth(cell), vec2(0.00001));
        vec2 edge = abs(fract(cell + 0.5) - 0.5);
        vec2 lines = (vec2(1.0) - smoothstep(footprint * 0.25, footprint, edge)) *
            (vec2(1.0) - smoothstep(vec2(0.08), vec2(0.5), footprint));
        float grid = max(lines.x, lines.y) * (1.0 - smoothstep(${ENV.gridFadeStart.toFixed(1)}, ${ENV.gridFadeEnd.toFixed(1)}, dist));
        vec3 floorColor = vec3(${ENV.floor.join(", ")}) + vec3(${ENV.grid.join(", ")}) * grid;
        vec3 linearColor = mix(floorColor, vec3(${ENV.clear.join(", ")}),
            smoothstep(${ENV.floorFadeStart.toFixed(1)}, ${ENV.floorFadeEnd.toFixed(1)}, dist));
        albedo = decodeColor(pow(linearColor, vec3(1.0 / 2.2)));
      }`,
        },
    },
};

export const createScene: CreateScene = async (canvas, options, mark) => {
    const app = new Application();
    await app.init({
        canvas,
        preference: options.webgl ? "webgl" : "webgpu",
        antialias: true,
        resolution: options.pixelRatio,
        width: options.width,
        height: options.height,
        autoStart: false,
        sharedTicker: false,
        backgroundColor: ENV.background,
        powerPreference: "high-performance",
    });
    app.ticker.stop();
    mark("renderer-ready");

    const view = new View3D({
        width: options.width,
        height: options.height,
        background: ENV.background,
        shadowQuality: options.shadows ? "high" : undefined,
    });
    app.stage.addChild(view);
    view.camera.fov = FOV;
    view.camera.near = NEAR;
    view.camera.far = FAR;

    const ambient = new AmbientLight({
        color: 0xffffff,
        intensity: LIGHTS.ambient,
    });
    const sun = new DirectionalLight({
        color: 0xffffff,
        intensity: LIGHTS.sun.intensity,
        castShadow: options.shadows,
    });
    sun.position.set(...LIGHTS.sun.position);
    sun.lookAt({ x: 0, y: 0, z: 0 });
    const edge = new DirectionalLight({
        color: LIGHTS.edge.color,
        intensity: LIGHTS.edge.intensity,
    });
    edge.position.set(...LIGHTS.edge.position);
    edge.lookAt({ x: 0, y: 0, z: 0 });
    view.root.addChild(ambient, sun, edge);

    const floorMaterial = options.shadows
        ? new Material3D({ baseColor: 0x0b0d10, roughness: 1, metallic: 0 })
        : new FlatMaterial({ extraBits: [floorBit], fog: false });
    const floor = new Mesh3D({
        geometry: new PlaneGeometry({ width: 600, height: 600 }),
        material: floorMaterial,
        rotation: { x: -Math.PI / 2, y: 0, z: 0 },
        castShadow: false,
        receiveShadow: options.shadows,
    });
    view.root.addChild(floor);

    const source = await Assets.load<Scene3DSource>({
        src: options.avatarUrl,
        parser: "glb",
    });
    mark("avatar-parsed");

    const spots = crowdLayout(options.count);
    const blobMaterial = new FlatMaterial({
        baseColorTexture: Texture.from(shadowCanvas()),
        alphaMode: "blend",
    });
    const blobs = new BatchedMesh3D({ size: spots.length });
    const blobGeometry = new PlaneGeometry({ width: 1.4, height: 1.4 });
    const m = new Matrix4();
    const tilt = new Matrix4().makeRotationX(-Math.PI / 2);
    spots.forEach((s, i) => {
        blobs.setGeometryAt(i, blobGeometry);
        blobs.setMaterialAt(i, blobMaterial);
        blobs.setMatrixAt(i, m.makeTranslation(s.x, 0.016, s.z).multiply(tilt));
        blobs.setPassesAt(i, RenderPassBit.TRANSPARENT);
    });
    view.root.addChild(blobs);

    let avatarTriangles = 0;
    const models: Model3D[] = [];
    const tick = { deltaMS: 0, deltaTime: 0, elapsedMS: 0, lastTime: 0 } as any;
    let bakedFrame: ((t: number) => void) | null = null;
    if (options.mode === "skinned") {
        for (const s of spots) {
            const model = new Model3D({
                source,
                autoUpdate: false,
                castShadow: options.shadows,
                receiveShadow: false,
                position: { x: s.x, y: 0, z: s.z },
            });
            const state = model.player!.play(s.clip);
            state.time = s.phase * state.animation.duration;
            models.push(model);
            view.root.addChild(model);
        }
        models[0]?.traverse((node: any) => {
            const g = node.geometry;
            if (g?.indexBuffer || g?.indices) {
                const count =
                    g.indexBuffer?.data?.length ?? g.indices?.length ?? 0;
                avatarTriangles += count / 3;
            }
        });
    } else {
        const baked = await createBakedCrowd(source, spots, view, options);
        bakedFrame = baked.frame;
        avatarTriangles = baked.triangles;
    }
    mark("crowd-built");
    // First render compiles every pipeline.
    app.render();
    mark("compiled");

    return {
        backend:
            (app.renderer as any).type === 2 || app.renderer.name === "webgpu"
                ? "webgpu"
                : "webgl2",
        triangles: avatarTriangles * spots.length + 2 + 2 * spots.length,
        frame(t, dt) {
            const view3 = cameraAt(t);
            view.camera.position.set(...view3.position);
            view.camera.lookAt({
                x: view3.target[0],
                y: view3.target[1],
                z: view3.target[2],
            });
            if (floorMaterial instanceof FlatMaterial)
                (floorMaterial.data as any).cam = [
                    view3.position[0],
                    view3.position[1],
                    view3.position[2],
                    0,
                ];
            tick.deltaMS = dt * 1000;
            tick.deltaTime = dt * 60;
            tick.elapsedMS = dt * 1000;
            tick.lastTime = t * 1000;
            for (const model of models) model.player!.update(tick);
            bakedFrame?.(t);
            app.render();
        },
        dispose() {
            app.destroy(true);
        },
    };
};
