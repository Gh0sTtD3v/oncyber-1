import {
    Box3,
    BoxGeometry,
    DoubleSide,
    Euler,
    Group,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    NodeMaterial,
    PlaneGeometry,
    PropertyBinding,
    Quaternion,
    Vector3,
    type AnimationClip,
    type AnimationMixer,
    type Camera,
    type InstancedMesh,
    type Object3D,
} from "three/webgpu";
import {
    abs,
    color,
    mix,
    modelWorldMatrix,
    mx_noise_float,
    positionLocal,
    smoothstep,
    uniform,
    uv,
    vec3,
    vec4,
} from "three/tsl";
import {
    SPEEDBOAT,
    forwardSpeed,
    restingBoat,
    stepBoat,
    type BoatSpec,
    type BoatState,
    type BoatWorld,
} from "./boatPhysics";
import {
    addMesh,
    createObstacleMap,
    isBlocked,
    obstacleNormal,
    type ObstacleMap,
} from "./obstacleMap";
import { createBoatPrompt, type BoatPromptState } from "./boatPrompt";
import { waveHeightNode } from "./waveNodes";
import { maxWaveHeight, waveHeight, type Wave } from "./waves";

/**
 * What the boat needs from whatever runs the world. The engine's version is
 * engineBoatHost.ts; a test page can pass its own.
 */
export type BoatHost = {
    /** Where the visitor's avatar stands, once there is one. */
    playerPosition(): Vector3 | null;
    /** The keys held down, by KeyboardEvent.code. */
    keys(): Record<string, boolean | undefined>;
    camera(): Camera | null;
    /** Every frame before it is drawn, with the seconds since the last. */
    onFrame(callback: (delta: number) => void): () => void;
    /** Every frame, after onFrame and the engine's camera, before the draw. */
    onLateFrame(callback: (delta: number) => void): () => void;
    onKeyDown(callback: (event: KeyboardEvent) => void): () => void;
    /** Takes walking away from the visitor (true) or gives it back. */
    hold(held: boolean): void;
    isHeld(): boolean;
    /** Puts the held avatar somewhere, facing along the ground direction. */
    place(position: Vector3, facingX: number, facingZ: number): void;
    /** Stands the visitor at a point, free to walk. */
    standAt(position: Vector3): void;
    /**
     * Swings the visitor's view around the vertical axis. Answers false
     * while there is no view to turn (the walking camera isn't up yet).
     */
    turnCamera(radians: number): boolean | void;
    /** Keeps frames coming while the boat moves. */
    setContinuous(active: boolean): void;
};

export type DrivableBoatOptions = {
    host: BoatHost;
    /** The space the helpers are added to, and the room file's scene. */
    space: Object3D;
    model: Object3D;
    /** The walking colliders; edited in place. */
    colliders: Object3D[];
    mixer: AnimationMixer;
    animations: AnimationClip[];
    /** The boat (bow along its local +x) and the wall that kept visitors off. */
    boatName: string;
    gateName: string;
    waterLevel: number;
    waves: readonly Wave[];
    /** The clock the drawn water reads; the boat advances it (seconds). */
    waterClock?: { value: number };
    /** Height of the boat's origin above the water it floats on. */
    rideHeight: number;
    /** Where the visitor stands at the wheel, in the boat's own axes. */
    helm: [number, number, number];
    /** The strip between the dock's edge and the hull, in world space. */
    gangway: {
        minX: number;
        maxX: number;
        /** Its walking surface, level with the dock. */
        y: number;
    };
    /** How far beyond the hull the berth's invisible rails stand. */
    berthMargin: number;
    /** The boat is steered back inside this circle. */
    limit: { x: number; z: number; radius: number };
    /** Chase camera: how far behind and above the hull it sits. */
    chase: { distance: number; height: number };
    mobile?: boolean;
};

const HULL_BAND: [number, number] = [0.5, 4.5];
const WALL = 0.4;

/** Clips that only move one object. */
function clipsOf(animations: AnimationClip[], object: Object3D) {
    return animations.filter(
        (clip) =>
            clip.tracks.length > 0 &&
            clip.tracks.every((track) => {
                const node = PropertyBinding.parseTrackName(
                    track.name
                ).nodeName;
                return node === object.name || node === object.uuid;
            })
    );
}

function box(
    min: [number, number, number],
    max: [number, number, number],
    material: MeshBasicMaterial
) {
    const mesh = new Mesh(
        new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]),
        material
    );
    mesh.position.set(
        (min[0] + max[0]) / 2,
        (min[1] + max[1]) / 2,
        (min[2] + max[2]) / 2
    );
    return mesh;
}

/** The V of foam a moving hull leaves behind, riding the swell. */
function createWake(
    waves: readonly Wave[],
    clock: { value: number },
    stern: number,
    beam: number
) {
    const length = 64;
    const width = beam * 3.2;
    const geometry = new PlaneGeometry(length, width, 32, 6);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(-length / 2 - stern * 0.8, 0, 0);
    const strength = uniform(0);
    const time = uniform(0).onRenderUpdate(() => clock.value);
    const material = new NodeMaterial();
    material.name = "BoatWakeMaterial";
    material.transparent = true;
    material.depthWrite = false;
    material.side = DoubleSide;
    material.fog = true;
    const world = modelWorldMatrix.mul(vec4(positionLocal, 1));
    material.positionNode = positionLocal.add(
        vec3(0, waveHeightNode(waves, world.xz, time), 0)
    );
    // uv.x runs from far astern (0) to the stern (1)
    const behind = uv().x.oneMinus();
    const across = abs(uv().y.sub(0.5)).mul(2);
    // two thin arms opening behind the stern, and the churn between them
    const arms = smoothstep(
        0.06,
        0.0,
        abs(across.sub(behind.mul(0.72).add(0.16)))
    );
    const wash = smoothstep(0.3, 0.0, across).mul(
        smoothstep(0.55, 0.0, behind)
    );
    // streaks of foam, stretched along the hull's path and sliding astern
    const foam = smoothstep(
        -0.05,
        0.5,
        mx_noise_float(
            vec3(
                positionLocal.x.mul(0.22).add(time.mul(2.4)),
                positionLocal.z.mul(1.7),
                time.mul(0.5)
            )
        )
    );
    const fade = behind.oneMinus();
    material.colorNode = mix(color(0xc98cff), color(0xffe6fb), foam);
    material.opacityNode = arms
        .mul(foam.mul(0.5).add(0.5))
        .add(wash.mul(foam).mul(0.7))
        .mul(fade.mul(fade))
        .mul(strength)
        .mul(smoothstep(0.0, 0.03, behind))
        .mul(0.5)
        .clamp(0, 1);
    const mesh = new Mesh(geometry, material);
    mesh.name = "boatWake";
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.visible = false;
    return { mesh, strength };
}

/**
 * Makes a boat in the room drivable. On foot, visitors can walk out onto a
 * gangway and onto the moored boat; at the wheel (G, or the prompt), W and S
 * are the throttle, A and D the rudder, Shift a boost, and the hull rides
 * the swell, leans into turns, leaves a wake and bounces off whatever is
 * solid at the waterline. Leaving the wheel puts the visitor back on the
 * gangway and the boat back at its berth.
 *
 * Returns a function that undoes all of it, or null when the room has no
 * such boat or wall (then nothing was changed).
 */
export function setupDrivableBoat(
    options: DrivableBoatOptions
): (() => void) | null {
    const { host, space, model, colliders, waves, waterLevel } = options;
    const boat = model.getObjectByName(options.boatName);
    const gateAt = colliders.findIndex(
        (collider) => collider.name === options.gateName
    );
    if (!boat || !boat.parent || gateAt < 0) return null;
    const gate = colliders[gateAt];

    space.updateMatrixWorld(true);
    const berth = new Vector3();
    boat.getWorldPosition(berth);
    const scale = new Vector3();
    boat.getWorldScale(scale);
    const berthHeading = new Euler().setFromQuaternion(
        boat.getWorldQuaternion(new Quaternion()),
        "YZX"
    ).y;
    const hull = new Box3().setFromObject(boat);
    const gateBox = new Box3().setFromObject(gate);
    if (hull.isEmpty() || gateBox.isEmpty()) return null;

    const spec: BoatSpec = {
        ...SPEEDBOAT,
        bow: hull.max.x - berth.x,
        stern: berth.x - hull.min.x,
        halfBeam: (hull.max.z - hull.min.z) / 2,
        rideHeight: options.rideHeight,
    };
    const state: BoatState = restingBoat(
        spec,
        berth.x,
        berth.z,
        berthHeading,
        waterLevel
    );

    // the boat's own clip would fight the physics
    const clips = clipsOf(options.animations, boat);
    for (const clip of clips) options.mixer.clipAction(clip).stop();

    // world-space helpers live in one group that undoes the space's transform
    const helpers = new Group();
    helpers.name = "boatHelpers";
    helpers.matrixAutoUpdate = false;
    helpers.matrix.copy(space.matrixWorld).invert();
    space.add(helpers);

    const toParent = new Matrix4();
    const pose = new Matrix4();
    const rotation = new Quaternion();
    const euler = new Euler(0, 0, 0, "YZX");
    const position = new Vector3();
    function applyPose() {
        euler.set(state.roll, state.heading, state.pitch);
        pose.compose(
            position.set(state.x, state.y, state.z),
            rotation.setFromEuler(euler),
            scale
        );
        toParent.copy(boat!.parent!.matrixWorld).invert().multiply(pose);
        toParent.decompose(boat!.position, boat!.quaternion, boat!.scale);
        boat!.updateMatrixWorld(true);
    }
    applyPose();

    // On foot the boat is always at its berth, so what visitors walk on can
    // be fixed: the hull where it rests, a gangway to it, and rails around
    // both so nobody steps into the water.
    const unseen = new MeshBasicMaterial();
    const solid: Mesh[] = [];
    boat.traverse((part) => {
        const mesh = part as Mesh;
        if (!mesh.isMesh) return;
        const copy = new Mesh(mesh.geometry, unseen);
        copy.matrixAutoUpdate = false;
        copy.matrix.copy(mesh.matrixWorld);
        solid.push(copy);
    });
    // the copies above borrow the boat's geometry; the rest is made here
    const borrowed = solid.length;
    const margin = options.berthMargin;
    const dockZ = gateBox.min.z;
    const hullZ = hull.min.z;
    const lowY = gateBox.min.y;
    const highY = gateBox.max.y;
    const penMinX = hull.min.x - margin;
    const penMaxX = hull.max.x + margin;
    const penMaxZ = hull.max.z + margin;
    const way = options.gangway;
    const wall = (minX: number, maxX: number, minZ: number, maxZ: number) =>
        box([minX, lowY, minZ], [maxX, highY, maxZ], unseen);
    solid.push(
        // the gangway's floor
        box(
            [way.minX, way.y - 0.6, dockZ - 0.5],
            [way.maxX, way.y, hullZ + 0.3],
            unseen
        ),
        // the dock's wall, either side of the gangway
        wall(gateBox.min.x, way.minX, dockZ - WALL, dockZ),
        wall(way.maxX, gateBox.max.x, dockZ - WALL, dockZ),
        // along the gangway
        wall(way.minX - WALL, way.minX, dockZ, hullZ),
        wall(way.maxX, way.maxX + WALL, dockZ, hullZ),
        // around the berth
        wall(penMinX, way.minX, hullZ - WALL, hullZ),
        wall(way.maxX, penMaxX, hullZ - WALL, hullZ),
        wall(penMinX - WALL, penMinX, hullZ, penMaxZ),
        wall(penMaxX, penMaxX + WALL, hullZ, penMaxZ),
        wall(penMinX, penMaxX, penMaxZ, penMaxZ + WALL)
    );
    for (const mesh of solid) {
        mesh.visible = false;
        helpers.add(mesh);
    }
    // the gangway visitors see: a dark slab with a lit edge
    const slab = box(
        [way.minX, way.y - 0.35, dockZ - 0.5],
        [way.maxX, way.y, hullZ + 0.3],
        new MeshBasicMaterial({ color: 0x0c0616 })
    );
    const edge = new MeshBasicMaterial({ color: 0x4fb4ff });
    const rails = [way.minX, way.maxX - 0.12].map((x) =>
        box(
            [x, way.y, dockZ - 0.5],
            [x + 0.12, way.y + 0.06, hullZ + 0.3],
            edge
        )
    );
    helpers.add(slab, ...rails);
    helpers.updateMatrixWorld(true);

    colliders.splice(gateAt, 1);
    colliders.push(...solid);

    // the boat keeps the time; the drawn water reads the same clock
    const clock = options.waterClock ?? { value: 0 };
    const wake = createWake(waves, clock, spec.stern, spec.halfBeam * 2);
    wake.mesh.matrixAutoUpdate = false;
    helpers.add(wake.mesh);

    // what the hull cannot pass, found the first time someone takes the wheel
    let obstacles: ObstacleMap | null = null;
    function findObstacles() {
        const { limit } = options;
        const reach = limit.radius + 60;
        const map = createObstacleMap(
            {
                minX: limit.x - reach,
                maxX: limit.x + reach,
                minZ: limit.z - reach,
                maxZ: limit.z + reach,
            },
            1.5
        );
        const yMin = waterLevel + HULL_BAND[0];
        const yMax = waterLevel + HULL_BAND[1];
        const bounds = new Box3();
        const matrix = new Matrix4();
        const skip = new Set<Object3D>([gate]);
        boat!.traverse((part) => skip.add(part));
        const solidHere = new Set(colliders);
        model.updateMatrixWorld(true);
        model.traverse((node) => {
            const mesh = node as Mesh;
            if (!mesh.isMesh || skip.has(mesh)) return;
            // hidden meshes count only when they are colliders
            if (!mesh.visible && !solidHere.has(mesh)) return;
            const geometry = mesh.geometry;
            const points = geometry?.getAttribute("position");
            if (!points) return;
            if (!geometry.boundingBox) geometry.computeBoundingBox();
            const index = geometry.getIndex()?.array ?? null;
            const add = (world: Matrix4) => {
                bounds.copy(geometry.boundingBox!).applyMatrix4(world);
                if (bounds.max.y < yMin || bounds.min.y > yMax) return;
                addMesh(map, points, index, world.elements, yMin, yMax);
            };
            const instanced = mesh as unknown as InstancedMesh;
            if (instanced.isInstancedMesh) {
                for (let i = 0; i < instanced.count; i++) {
                    instanced.getMatrixAt(i, matrix);
                    add(matrix.premultiply(mesh.matrixWorld));
                }
            } else add(mesh.matrixWorld);
        });
        return map;
    }

    let driving = false;
    /** The view still has to come round behind the boat. */
    let swing = false;
    let lastHeading = state.heading;
    let promptState: BoatPromptState = "hidden";
    const sea: BoatWorld = {
        waterHeight: (x, z) =>
            waterLevel + waveHeight(waves, x, z, clock.value),
    };
    const open: BoatWorld = {
        waterHeight: sea.waterHeight,
        blocked: (x, z) => !!obstacles && isBlocked(obstacles, x, z),
        wayOut: (x, z) => (obstacles ? obstacleNormal(obstacles, x, z) : null),
        limit: options.limit,
    };

    function board() {
        if (driving || !host.playerPosition()) return;
        try {
            obstacles ??= findObstacles();
        } catch (error) {
            console.warn("Boat: could not map the shore", error);
        }
        driving = true;
        lastHeading = state.heading;
        swing = true;
        host.hold(true);
        host.setContinuous(true);
        wake.mesh.visible = true;
    }

    const quay = new Vector3();
    function leave() {
        if (!driving) return;
        driving = false;
        host.hold(false);
        host.standAt(
            quay.set((way.minX + way.maxX) / 2, way.y, (dockZ + hullZ) / 2)
        );
        host.setContinuous(false);
        wake.mesh.visible = false;
        wake.strength.value = 0;
        Object.assign(
            state,
            restingBoat(spec, berth.x, berth.z, berthHeading, waterLevel)
        );
    }
    const toggle = () => (driving ? leave() : board());
    const prompt =
        typeof document === "undefined" ? null : createBoatPrompt(toggle);

    // Development only: lets a test page read the boat and work its wheel.
    const debug =
        process.env.NODE_ENV === "development" && typeof window !== "undefined"
            ? ((window as any).__worldBoat = {
                  state,
                  toggle,
                  player: () => host.playerPosition(),
                  camera: () => host.camera(),
              })
            : null;

    const helm = new Vector3();
    const forward = new Vector3();
    const stops = [
        host.onFrame((delta) => {
            clock.value += delta;
            if (driving && !host.isHeld()) leave(); // the engine let go
            if (driving) {
                const keys = host.keys();
                const ahead = keys.KeyW || keys.ArrowUp ? 1 : 0;
                const astern = keys.KeyS || keys.ArrowDown ? 1 : 0;
                const port = keys.KeyA || keys.ArrowLeft ? 1 : 0;
                const starboard = keys.KeyD || keys.ArrowRight ? 1 : 0;
                stepBoat(
                    state,
                    {
                        throttle: ahead - astern,
                        steer: port - starboard,
                        boost: !!(keys.ShiftLeft || keys.ShiftRight),
                    },
                    open,
                    spec,
                    delta
                );
            } else {
                // moored: only the swell moves it
                state.x = berth.x;
                state.z = berth.z;
                state.heading = berthHeading;
                state.vx = state.vz = state.yawRate = 0;
                stepBoat(state, { throttle: 0, steer: 0 }, sea, spec, delta);
            }
            applyPose();

            if (driving) {
                helm.set(...options.helm).applyMatrix4(boat.matrixWorld);
                host.place(
                    helm,
                    Math.cos(state.heading),
                    -Math.sin(state.heading)
                );
                const camera = swing ? host.camera() : null;
                if (camera) {
                    // look over the bow, then turn with the boat
                    camera.getWorldDirection(forward);
                    const turn =
                        state.heading - Math.atan2(-forward.z, forward.x);
                    swing =
                        host.turnCamera(
                            Math.atan2(Math.sin(turn), Math.cos(turn))
                        ) === false;
                } else if (!swing) host.turnCamera(state.heading - lastHeading);
                lastHeading = state.heading;
                const speed = forwardSpeed(state);
                wake.strength.value = Math.min(1, Math.abs(speed) / 16);
                wake.mesh.matrix.makeRotationY(state.heading);
                wake.mesh.matrix.setPosition(
                    state.x,
                    waterLevel + 0.08,
                    state.z
                );
                wake.mesh.matrixWorldNeedsUpdate = true;
            }

            let next: BoatPromptState = "hidden";
            if (driving) next = "driving";
            else {
                const at = host.playerPosition();
                if (
                    at &&
                    at.x > penMinX - 1 &&
                    at.x < penMaxX + 1 &&
                    at.z > dockZ - 2 &&
                    at.z < penMaxZ + 1
                )
                    next = "board";
            }
            if (next !== promptState) {
                promptState = next;
                prompt?.set(next);
            }
        }),
        host.onLateFrame(() => {
            if (!driving) return;
            const camera = host.camera();
            if (!camera) return;
            // keep the visitor's own view direction, from further back
            camera.getWorldDirection(forward);
            camera.position
                .set(state.x, state.y + options.chase.height, state.z)
                .addScaledVector(forward, -options.chase.distance);
            camera.position.y = Math.max(
                camera.position.y,
                waterLevel + maxWaveHeight(waves) + 1
            );
            camera.updateMatrixWorld(true);
        }),
        host.onKeyDown((event) => {
            if (
                event.code !== "KeyG" ||
                event.repeat ||
                event.defaultPrevented ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                (event.target as Element | null)?.closest?.(
                    "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog], [role=textbox]"
                )
            )
                return;
            if (driving || promptState === "board") toggle();
        }),
    ];
    return () => {
        for (const stop of stops) stop();
        if (driving) {
            driving = false;
            host.hold(false);
            host.setContinuous(false);
        }
        prompt?.dispose();
        if (debug && (window as any).__worldBoat === debug)
            delete (window as any).__worldBoat;
        helpers.removeFromParent();
        for (const mesh of [slab, ...rails, ...solid.slice(borrowed)])
            mesh.geometry.dispose();
        wake.mesh.geometry.dispose();
        (wake.mesh.material as NodeMaterial).dispose();
        unseen.dispose();
        edge.dispose();
        (slab.material as MeshBasicMaterial).dispose();
    };
}
