/**
 * One physics world, the same on the multiplayer server and in a browser.
 *
 * The engine is tumble (the `tumble.js` package: a C++ rigid body engine
 * built to WebAssembly). Its steps are deterministic: the same bodies,
 * made in the same order and stepped by the same fixed time, give the same
 * numbers bit for bit in Node and in any browser. This file is the one way
 * Oncyber code makes and steps such a world, so a game, a world script and
 * the server describe a world the same way and get the same result.
 *
 * It imports nothing. The caller hands it the engine module, already
 * loaded (`await tumble.init()`): a game bundles `tumble.js` itself, the
 * site loads it once for every world on the page, and the server has its
 * own copy. That keeps this file byte for byte the same in all three
 * places: `multiplayer/src/physics/world.ts` is a copy, and the server's
 * tests fail when the two differ.
 *
 * What a body is made with (`BodySpec`) is plain data, so a scene can be
 * written in a file, checked (`checkScene`) and sent over the network.
 */

/** The parts of the `tumble.js` module this file uses. */
export interface Tumble {
    init(options?: unknown): Promise<void>;
    createWorldSettings(): any;
    addBroadphaseLayer(settings: any): number;
    addObjectLayer(settings: any, broadphaseLayer: number): number;
    enableCollision(settings: any, a: number, b: number): void;
    createWorld(settings: any): any;
    destroyWorld(world: any): void;
    updateWorld(world: any, listener: any, deltaTime: number): void;
    setGravity(world: any, gravity: Vec3): void;
    getNumActiveBodies(world: any): number;
    releaseShape(shape: any): void;
    MotionType: { STATIC: number; KINEMATIC: number; DYNAMIC: number };
    rigidBody: any;
    box: any;
    sphere: any;
    capsule: any;
    cylinder: any;
    triangleMesh: any;
    castRay(...args: any[]): void;
    createClosestCastRayCollector(): any;
    createDefaultCastRaySettings(): any;
}

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export type ShapeKind = "box" | "sphere" | "capsule" | "cylinder" | "mesh";
export type Motion = "dynamic" | "static" | "kinematic";

/** What a body is made with: plain data. Sizes are metres, full sizes. */
export interface BodySpec {
    /** Your name for it; reported back in contacts and snapshots. */
    id?: string;
    shape: ShapeKind;
    /** box: [width, height, depth]. */
    size?: Vec3;
    /** sphere, capsule, cylinder. */
    radius?: number;
    /** capsule and cylinder: the full height, end to end. */
    height?: number;
    /** mesh (static or kinematic only): x, y, z per corner, three corners a triangle. */
    triangles?: ArrayLike<number>;
    motion?: Motion;
    position?: Vec3;
    /** A quaternion [x, y, z, w]. */
    rotation?: Quat;
    /** kg; without it, from the shape's volume at 1000 kg per cubic metre. */
    mass?: number;
    friction?: number;
    /** Restitution: 0 stops dead, 1 bounces back as high. */
    bounce?: number;
    /** Slows it down over time, 0 to 1. */
    damping?: number;
    /** How much gravity it feels: 0 floats, 1 falls. */
    gravity?: number;
    /** Reports its contacts and pushes nothing. */
    sensor?: boolean;
    /** Swept against thin walls, for something fast (a ball). */
    fast?: boolean;
    velocity?: Vec3;
}

export interface SceneSpec {
    gravity?: Vec3;
    bodies: BodySpec[];
}

/** What a world made from untrusted data may hold (the server's limits). */
export const SCENE_LIMITS = {
    bodies: 400,
    meshTriangles: 20000,
    /** A size or a coordinate. */
    extent: 2000,
    smallest: 0.005,
    mass: 100000,
    speed: 200,
    idLength: 64,
};

/** The fixed step every Oncyber physics world takes: 60 a second. */
export const STEP = 1 / 60;
/** A late frame catches up at most this many steps. */
export const MAX_CATCH_UP = 4;

const finite = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value);
const vec = (value: unknown, length: number) =>
    Array.isArray(value) &&
    value.length === length &&
    value.every((part) => finite(part));

/**
 * A rotation as a unit quaternion [x, y, z, w], or null when it is not one:
 * four finite numbers whose length is 0.5 to 2 (further off is a mistake,
 * not rounding), scaled to length 1. One that is already about 1 is kept as
 * it is, so a scene steps the same with or without this.
 */
export function unitQuat(value: unknown): Quat | null {
    if (!vec(value, 4)) return null;
    const [x, y, z, w] = value as Quat;
    const length = Math.hypot(x, y, z, w);
    if (!(length >= 0.5 && length <= 2)) return null;
    if (Math.abs(length - 1) <= 1e-6) return [x, y, z, w];
    return [x / length, y / length, z / length, w / length];
}

/**
 * Why a scene cannot be made, one line each, or an empty list. A scene that
 * passes never throws in `buildScene`, whatever sent it.
 */
export function checkScene(scene: unknown, limits = SCENE_LIMITS): string[] {
    const problems: string[] = [];
    const spec = scene as SceneSpec;
    if (!spec || typeof spec !== "object" || !Array.isArray(spec.bodies))
        return ["a scene is { bodies: [...] }"];
    if (spec.gravity !== undefined && !vec(spec.gravity, 3))
        problems.push("gravity is [x, y, z]");
    if (spec.bodies.length > limits.bodies)
        problems.push(`at most ${limits.bodies} bodies`);
    let triangles = 0;
    spec.bodies.slice(0, limits.bodies).forEach((body, index) => {
        const at = `body ${index}`;
        const bad = (what: string) => problems.push(`${at}: ${what}`);
        if (!body || typeof body !== "object") return bad("not an object");
        const size = (value: unknown) =>
            finite(value) &&
            (value as number) >= limits.smallest &&
            (value as number) <= limits.extent;
        if (body.id !== undefined && typeof body.id !== "string")
            bad("id is text");
        if (typeof body.id === "string" && body.id.length > limits.idLength)
            bad("id is too long");
        if (
            !["dynamic", "static", "kinematic", undefined].includes(body.motion)
        )
            bad("motion is dynamic, static or kinematic");
        if (body.shape === "box") {
            if (!vec(body.size, 3) || !body.size.every(size))
                bad(
                    `size is [x, y, z], each ${limits.smallest} to ${limits.extent}`
                );
        } else if (body.shape === "sphere") {
            if (!size(body.radius)) bad("radius");
        } else if (body.shape === "capsule" || body.shape === "cylinder") {
            if (!size(body.radius)) bad("radius");
            if (!size(body.height)) bad("height");
            if (
                body.shape === "capsule" &&
                finite(body.height) &&
                finite(body.radius) &&
                body.height < 2 * body.radius
            )
                bad("a capsule is at least as tall as it is wide");
        } else if (body.shape === "mesh") {
            const list = body.triangles as ArrayLike<number>;
            const count = list && finite(list.length) ? list.length : -1;
            if (count <= 0 || count % 9 !== 0)
                bad("triangles is x, y, z per corner, three corners each");
            else {
                triangles += count / 9;
                for (let i = 0; i < count; i++)
                    if (!finite(list[i]) || Math.abs(list[i]) > limits.extent) {
                        bad("a corner is out of bounds");
                        break;
                    }
            }
            if ((body.motion ?? "static") === "dynamic")
                bad("a mesh is static or kinematic");
        } else bad("shape is box, sphere, capsule, cylinder or mesh");
        if (body.position !== undefined) {
            if (!vec(body.position, 3)) bad("position is [x, y, z]");
            else if (body.position.some((p) => Math.abs(p) > limits.extent))
                bad("position is out of bounds");
        }
        if (body.rotation !== undefined && !unitQuat(body.rotation))
            bad("rotation is a quaternion [x, y, z, w] of length about 1");
        if (body.velocity !== undefined) {
            if (!vec(body.velocity, 3)) bad("velocity is [x, y, z]");
            else if (body.velocity.some((v) => Math.abs(v) > limits.speed))
                bad("velocity is too fast");
        }
        for (const key of ["friction", "bounce", "damping"] as const)
            if (
                body[key] !== undefined &&
                !(finite(body[key]) && body[key] >= 0 && body[key] <= 1)
            )
                bad(`${key} is 0 to 1`);
        if (
            body.mass !== undefined &&
            !(finite(body.mass) && body.mass > 0 && body.mass <= limits.mass)
        )
            bad(`mass is above 0, at most ${limits.mass}`);
        if (
            body.gravity !== undefined &&
            !(finite(body.gravity) && Math.abs(body.gravity) <= 10)
        )
            bad("gravity is -10 to 10");
    });
    if (triangles > limits.meshTriangles)
        problems.push(`at most ${limits.meshTriangles} mesh triangles`);
    return problems;
}

/** Numbers a snapshot keeps for each body: place, turn, speed, spin. */
export const BODY_FLOATS = 13;

export interface Contact {
    /** The handles of the two bodies, and their ids. */
    a: number;
    b: number;
    idA?: string;
    idB?: string;
    /** Where they touched and how hard they met (metres a second, along the normal). */
    point: Vec3;
    speed: number;
}

export interface RayHit {
    handle: number;
    id?: string;
    distance: number;
    point: Vec3;
}

export interface PhysicsWorld {
    readonly engine: Tumble;
    /** Steps taken since the world was made. */
    readonly tick: number;
    /** Between the last step and the next, 0 to 1: for drawing smoothly. */
    readonly alpha: number;
    /** A new body; its handle names it from now on. */
    add(spec: BodySpec): number;
    remove(handle: number): void;
    has(handle: number): boolean;
    /** The handle of the body made with this id, or -1. */
    find(id: string): number;
    idOf(handle: number): string | undefined;
    /** Every live handle, in the order they were made. */
    handles(): number[];
    position(handle: number, out?: Vec3): Vec3;
    rotation(handle: number, out?: Quat): Quat;
    velocity(handle: number, out?: Vec3): Vec3;
    spin(handle: number, out?: Vec3): Vec3;
    /** kg; 0 for a body that is not dynamic. */
    mass(handle: number): number;
    motion(handle: number): Motion | null;
    /** An impulse (kg m/s), at a point of the world or the centre. */
    push(handle: number, impulse: Vec3, at?: Vec3): void;
    setVelocity(handle: number, velocity: Vec3): void;
    setSpin(handle: number, spin: Vec3): void;
    /** Moves it there now, through anything in between. */
    teleport(handle: number, position: Vec3, rotation?: Quat): void;
    /** A kinematic body reaches this place by the end of the next step, pushing what is in the way. */
    moveTo(handle: number, position: Vec3, rotation?: Quat): void;
    setGravity(gravity: Vec3): void;
    /** Real seconds passed: steps taken at the fixed rate. Returns how many. */
    advance(seconds: number): number;
    /** One fixed step. */
    step(): void;
    /** Contacts that began since the last step was asked for. */
    onContact(listener: (contact: Contact) => void): () => void;
    /** The nearest body along a ray, or null. */
    ray(origin: Vec3, direction: Vec3, length: number): RayHit | null;
    /** Bodies awake now. */
    awake(): number;
    /** Every live handle of a body that can move (dynamic or kinematic). */
    moving(): number[];
    /** The state of these bodies (every body by default), in order: `BODY_FLOATS` numbers each. */
    snapshot(only?: number[]): {
        tick: number;
        handles: number[];
        state: Float32Array;
    };
    /** Puts the bodies back as a snapshot has them. Bodies it does not name stay. */
    restore(snapshot: {
        tick?: number;
        handles: number[];
        state: ArrayLike<number>;
    }): void;
    /** A number that changes when any body's state does: equal hashes, equal worlds. */
    hash(): number;
    dispose(): void;
}

export interface WorldOptions {
    gravity?: Vec3;
    /** Seconds per step; keep the default for parity with every other world. */
    step?: number;
}

const toHalf = (value: number) => value / 2;

/** A world over the loaded engine. */
export function createPhysicsWorld(
    T: Tumble,
    options: WorldOptions = {}
): PhysicsWorld {
    const stepSeconds = options.step ?? STEP;
    const settings = T.createWorldSettings();
    const movingTree = T.addBroadphaseLayer(settings);
    const stillTree = T.addBroadphaseLayer(settings);
    const MOVING = T.addObjectLayer(settings, movingTree);
    const STILL = T.addObjectLayer(settings, stillTree);
    T.enableCollision(settings, MOVING, MOVING);
    T.enableCollision(settings, MOVING, STILL);
    settings.gravity = options.gravity ?? [0, -9.81, 0];
    const world = T.createWorld(settings);
    const rb = T.rigidBody;

    // Handle n is body n made in this world, kept forever; userData is n + 1.
    const bodies: number[] = [];
    const shapes: any[] = [];
    const ids: (string | undefined)[] = [];
    const byId = new Map<string, number>();
    let live = 0;
    let tick = 0;
    let pending = 0;
    let disposed = false;

    const contactListeners = new Set<(contact: Contact) => void>();
    const pendingContacts: Contact[] = [];
    const listener = {
        onContactAdded(event: any) {
            if (!contactListeners.size) return;
            const a = event.userDataA - 1;
            const b = event.userDataB - 1;
            const p = event.pointsA?.[0] ?? [0, 0, 0];
            const n = event.normal;
            const va: Vec3 = [0, 0, 0];
            const vb: Vec3 = [0, 0, 0];
            if (a >= 0) rb.getVelocityAtPoint(va, world, bodies[a], p);
            if (b >= 0) rb.getVelocityAtPoint(vb, world, bodies[b], p);
            const speed = Math.abs(
                (va[0] - vb[0]) * n[0] +
                    (va[1] - vb[1]) * n[1] +
                    (va[2] - vb[2]) * n[2]
            );
            pendingContacts.push({
                a,
                b,
                idA: ids[a],
                idB: ids[b],
                point: [p[0], p[1], p[2]],
                speed,
            });
        },
    };

    function alive(handle: number) {
        return (
            Number.isInteger(handle) &&
            handle >= 0 &&
            handle < bodies.length &&
            bodies[handle] !== -1
        );
    }

    function makeShape(spec: BodySpec) {
        switch (spec.shape) {
            case "box": {
                const size = spec.size ?? [1, 1, 1];
                const half = size.map(toHalf);
                return T.box.create({
                    halfExtents: half,
                    convexRadius: Math.min(0.05, ...half) * 0.5,
                });
            }
            case "sphere":
                return T.sphere.create({ radius: spec.radius ?? 0.5 });
            case "capsule": {
                const radius = spec.radius ?? 0.3;
                const height = Math.max(spec.height ?? 1.8, 2 * radius);
                return T.capsule.create({
                    radius,
                    halfHeightOfCylinder: Math.max(0.001, height / 2 - radius),
                });
            }
            case "cylinder":
                return T.cylinder.create({
                    radius: spec.radius ?? 0.5,
                    halfHeight: (spec.height ?? 1) / 2,
                    convexRadius: 0.02,
                });
            case "mesh": {
                const list = spec.triangles ?? [];
                const positions = new Float32Array(list.length);
                for (let i = 0; i < list.length; i++) positions[i] = list[i];
                const indices = new Uint32Array(list.length / 3);
                for (let i = 0; i < indices.length; i++) indices[i] = i;
                return T.triangleMesh.create({ positions, indices });
            }
            default:
                throw new RangeError(`physics: no shape "${spec.shape}"`);
        }
    }

    const motionOf = (spec: BodySpec) => {
        const motion =
            spec.motion ?? (spec.shape === "mesh" ? "static" : "dynamic");
        return motion === "static"
            ? T.MotionType.STATIC
            : motion === "kinematic"
            ? T.MotionType.KINEMATIC
            : T.MotionType.DYNAMIC;
    };

    const physics: PhysicsWorld = {
        engine: T,
        get tick() {
            return tick;
        },
        get alpha() {
            return pending / stepSeconds;
        },
        add(spec) {
            const shape = makeShape(spec);
            const motionType = motionOf(spec);
            const handle = bodies.length;
            const settings: any = {
                shape,
                objectLayer:
                    motionType === T.MotionType.STATIC ? STILL : MOVING,
                motionType,
                userData: handle + 1,
                position: spec.position ?? [0, 0, 0],
                quaternion: spec.rotation ?? [0, 0, 0, 1],
            };
            if (spec.friction !== undefined) settings.friction = spec.friction;
            if (spec.bounce !== undefined) settings.restitution = spec.bounce;
            if (spec.damping !== undefined) {
                settings.linearDamping = spec.damping;
                settings.angularDamping = spec.damping;
            }
            if (spec.gravity !== undefined)
                settings.gravityFactor = spec.gravity;
            if (spec.sensor) settings.sensor = true;
            if (spec.fast) settings.motionQuality = 1;
            if (spec.mass !== undefined && motionType === T.MotionType.DYNAMIC)
                settings.mass = spec.mass;
            let body: number;
            try {
                body = rb.create(world, settings);
            } catch (error) {
                T.releaseShape(shape);
                throw error;
            }
            bodies.push(body);
            shapes.push(shape);
            ids.push(spec.id);
            if (spec.id !== undefined) byId.set(spec.id, handle);
            live++;
            if (spec.velocity) rb.setLinearVelocity(world, body, spec.velocity);
            return handle;
        },
        remove(handle) {
            if (!alive(handle)) return;
            rb.remove(world, bodies[handle]);
            T.releaseShape(shapes[handle]);
            bodies[handle] = -1;
            shapes[handle] = null;
            const id = ids[handle];
            if (id !== undefined && byId.get(id) === handle) byId.delete(id);
            live--;
        },
        has: alive,
        find(id) {
            return byId.get(id) ?? -1;
        },
        idOf(handle) {
            return ids[handle];
        },
        handles() {
            const out: number[] = [];
            for (let i = 0; i < bodies.length; i++)
                if (bodies[i] !== -1) out.push(i);
            return out;
        },
        position(handle, out = [0, 0, 0]) {
            if (alive(handle)) rb.getPosition(out, world, bodies[handle]);
            return out;
        },
        rotation(handle, out = [0, 0, 0, 1]) {
            if (alive(handle)) rb.getQuaternion(out, world, bodies[handle]);
            return out;
        },
        velocity(handle, out = [0, 0, 0]) {
            if (alive(handle)) rb.getLinearVelocity(out, world, bodies[handle]);
            return out;
        },
        spin(handle, out = [0, 0, 0]) {
            if (alive(handle))
                rb.getAngularVelocity(out, world, bodies[handle]);
            return out;
        },
        mass(handle) {
            return alive(handle) ? rb.getMass(world, bodies[handle]) : 0;
        },
        motion(handle) {
            if (!alive(handle)) return null;
            const type = rb.getMotionType(world, bodies[handle]);
            return type === T.MotionType.STATIC
                ? "static"
                : type === T.MotionType.KINEMATIC
                ? "kinematic"
                : "dynamic";
        },
        push(handle, impulse, at) {
            if (!alive(handle)) return;
            if (at) rb.addImpulseAtPosition(world, bodies[handle], impulse, at);
            else rb.addImpulse(world, bodies[handle], impulse);
        },
        setVelocity(handle, velocity) {
            if (alive(handle))
                rb.setLinearVelocity(world, bodies[handle], velocity);
        },
        setSpin(handle, spin) {
            if (alive(handle))
                rb.setAngularVelocity(world, bodies[handle], spin);
        },
        teleport(handle, position, rotation) {
            if (!alive(handle)) return;
            const q: Quat = rotation ?? physics.rotation(handle);
            rb.setTransform(world, bodies[handle], position, q, true);
        },
        moveTo(handle, position, rotation) {
            if (!alive(handle)) return;
            const q: Quat = rotation ?? physics.rotation(handle);
            rb.moveKinematic(world, bodies[handle], position, q, stepSeconds);
        },
        setGravity(gravity) {
            T.setGravity(world, gravity);
        },
        advance(seconds) {
            if (!(seconds > 0)) return 0;
            pending = Math.min(pending + seconds, MAX_CATCH_UP * stepSeconds);
            let steps = 0;
            // A frame of exactly one step, in floating point, is one step.
            while (pending >= stepSeconds - 1e-9) {
                physics.step();
                pending = Math.max(0, pending - stepSeconds);
                steps++;
            }
            return steps;
        },
        step() {
            if (disposed) return;
            T.updateWorld(
                world,
                contactListeners.size ? listener : undefined,
                stepSeconds
            );
            tick++;
            if (pendingContacts.length) {
                const heard = pendingContacts.splice(0);
                for (const contact of heard)
                    for (const listen of contactListeners) listen(contact);
            }
        },
        onContact(listen) {
            contactListeners.add(listen);
            return () => contactListeners.delete(listen);
        },
        ray(origin, direction, length) {
            const collector = T.createClosestCastRayCollector();
            const settings = T.createDefaultCastRaySettings();
            const d = Math.hypot(direction[0], direction[1], direction[2]) || 1;
            const unit: Vec3 = [
                direction[0] / d,
                direction[1] / d,
                direction[2] / d,
            ];
            T.castRay(world, collector, settings, origin, unit, length);
            const hit = collector.hit;
            if (!hit || hit.status !== 1) return null;
            const handle = rb.getUserData(world, hit.bodyIdB) - 1;
            const distance = hit.fraction * length;
            return {
                handle,
                id: ids[handle],
                distance,
                point: [
                    origin[0] + unit[0] * distance,
                    origin[1] + unit[1] * distance,
                    origin[2] + unit[2] * distance,
                ],
            };
        },
        awake() {
            return T.getNumActiveBodies(world);
        },
        moving() {
            return physics
                .handles()
                .filter(
                    (handle) =>
                        rb.getMotionType(world, bodies[handle]) !==
                        T.MotionType.STATIC
                );
        },
        snapshot(only) {
            const handles = only ? only.filter(alive) : physics.handles();
            const state = new Float32Array(handles.length * BODY_FLOATS);
            const v3: Vec3 = [0, 0, 0];
            const q: Quat = [0, 0, 0, 1];
            handles.forEach((handle, i) => {
                const o = i * BODY_FLOATS;
                const body = bodies[handle];
                rb.getPosition(v3, world, body);
                state.set(v3, o);
                rb.getQuaternion(q, world, body);
                state.set(q, o + 3);
                rb.getLinearVelocity(v3, world, body);
                state.set(v3, o + 7);
                rb.getAngularVelocity(v3, world, body);
                state.set(v3, o + 10);
            });
            return { tick, handles, state };
        },
        restore(snapshot) {
            const { handles, state } = snapshot;
            handles.forEach((handle, i) => {
                if (!alive(handle)) return;
                const o = i * BODY_FLOATS;
                const body = bodies[handle];
                const at = (k: number) => state[o + k];
                if (rb.getMotionType(world, body) === T.MotionType.STATIC)
                    return;
                rb.setTransform(
                    world,
                    body,
                    [at(0), at(1), at(2)],
                    [at(3), at(4), at(5), at(6)],
                    false
                );
                if (rb.getMotionType(world, body) === T.MotionType.DYNAMIC) {
                    rb.setLinearVelocity(world, body, [at(7), at(8), at(9)]);
                    rb.setAngularVelocity(world, body, [
                        at(10),
                        at(11),
                        at(12),
                    ]);
                }
            });
            if (snapshot.tick !== undefined) tick = snapshot.tick;
        },
        hash() {
            const { state } = physics.snapshot();
            const words = new Uint32Array(
                state.buffer,
                state.byteOffset,
                state.length
            );
            // FNV-1a over the float bits, then the count.
            let h = 0x811c9dc5;
            for (let i = 0; i < words.length; i++) {
                h ^= words[i];
                h = Math.imul(h, 0x01000193) >>> 0;
            }
            h ^= live;
            return Math.imul(h, 0x01000193) >>> 0;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            T.destroyWorld(world);
            for (const shape of shapes) if (shape) T.releaseShape(shape);
            shapes.length = 0;
            contactListeners.clear();
        },
    };
    return physics;
}

/**
 * Every body of a scene, in order; their handles are 0, 1, 2 ... in a new
 * world. A rotation is made a unit quaternion first (`unitQuat`).
 */
export function buildScene(physics: PhysicsWorld, scene: SceneSpec): number[] {
    if (scene.gravity) physics.setGravity(scene.gravity);
    return scene.bodies.map((body) => {
        const rotation = body.rotation && unitQuat(body.rotation);
        return physics.add(rotation ? { ...body, rotation } : body);
    });
}
