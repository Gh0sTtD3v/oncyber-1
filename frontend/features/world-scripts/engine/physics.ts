/**
 * Physics for the things a world script gives a body: they fall, roll,
 * stack, bounce off the world's own floors and walls and off the visitor,
 * and are pushed. The engine is tumble, the same build and the same world
 * (games/kits/physics/src/world.ts) the games and the multiplayer server
 * use; it is part of the site's bundle and loaded only the first time a
 * script asks for a body, so a space without one never downloads it.
 *
 * The script's things are the scene's objects. Each frame:
 *
 *  1. A thing the script moved (by writing to the scene, by a request, or a
 *     rewind gliding it back) since physics last placed it is taken there:
 *     a kinematic body sweeps there and pushes what is in the way, any
 *     other body is put there and stopped.
 *  2. The visitor is a kinematic capsule that follows them.
 *  3. The world steps by the frame's time, in fixed 60 Hz steps.
 *  4. Every dynamic body's place and turn is written to its object, and
 *     reported (`frame()`), with the contacts that began.
 *
 * Bodies are only for a script's own top-level things (a part moves with
 * the thing it is part of). A thing's body is sized from what is drawn:
 * a sphere is a ball, a cylinder or a cone a cylinder, a capsule a capsule,
 * anything else the box around it.
 */
import { createContactShadows } from "./contactShadows";
import { Box3, Euler, Quaternion, Vector3, type Object3D } from "three";
import {
    createPhysicsWorld,
    type BodySpec,
    type PhysicsWorld,
    type Quat,
    type Tumble,
    type Vec3,
} from "../../../../games/kits/physics/src/world";
import type { ThingBody, ThingProps } from "../protocol";
import { WORLD_SCRIPT_LIMITS } from "../basics";

let engine: Promise<Tumble> | null = null;
/** The engine, loaded once a page, the first time any script needs it. */
export function loadTumble(): Promise<Tumble> {
    engine ??= import("tumble.js").then(async (tumble) => {
        // Finds its wasm beside its own module: the bundle carries it.
        await tumble.init();
        return tumble as unknown as Tumble;
    });
    return engine;
}

/** The id the world's own model has in physics. */
const WORLD_ID = "__world";
/** The id contacts give the visitor. */
export const PLAYER_BODY = "player";
const GRAVITY: Vec3 = [0, -9.81, 0];
/** Most triangles of the world's own model given to physics. */
const MAX_WORLD_TRIANGLES = 400_000;

interface Tracked {
    id: string;
    object: Object3D;
    body: ThingBody;
    /** What the body was made from: made again when it changes. */
    key: string;
    handle: number;
    /** Where physics last put the object (or found it). */
    p: Vec3;
    q: Quat;
    /** Its contact shadow has been laid at least once. */
    shaded?: boolean;
}

export interface ScriptPhysicsOptions {
    load?: () => Promise<Tumble>;
    /** The kit's world over the loaded engine (a test hands in its own). */
    createWorld?: typeof createPhysicsWorld;
    /** The world's own static triangles (x, y, z per corner), or null while there are none yet. */
    worldTriangles?: () => Float32Array | null;
    /** The visitor's feet and how tall they are drawn, or null. */
    player?: () => { position: Vec3; height: number } | null;
    /** Where contact shadows hang (the scripts' group). */
    holder?: () => Object3D | null;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** What body a thing gets from its shape, its geometry and its scale. */
export function bodyShape(
    shape: ThingProps["shape"],
    object: Object3D
): Pick<BodySpec, "shape" | "size" | "radius" | "height"> {
    const box = new Box3();
    const mesh = object as Object3D & { geometry?: any };
    if (mesh.geometry?.boundingBox !== undefined) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.copy(mesh.geometry.boundingBox);
    } else {
        // A group (a model): the box around its parts, as it is turned now.
        const turn = object.quaternion.clone();
        const at = object.position.clone();
        object.quaternion.identity();
        object.position.set(0, 0, 0);
        object.updateMatrixWorld(true);
        box.setFromObject(object);
        object.quaternion.copy(turn);
        object.position.copy(at);
        object.updateMatrixWorld(true);
        box.min.divide(object.scale);
        box.max.divide(object.scale);
    }
    const size = box.isEmpty()
        ? new Vector3(1, 1, 1)
        : box.getSize(new Vector3());
    size.multiply(object.scale);
    const x = Math.max(0.02, Math.abs(size.x));
    const y = Math.max(0.02, Math.abs(size.y));
    const z = Math.max(0.02, Math.abs(size.z));
    switch (shape) {
        case "sphere":
            return { shape: "sphere", radius: Math.max(x, y, z) / 2 };
        case "cylinder":
        case "cone":
            return { shape: "cylinder", radius: Math.max(x, z) / 2, height: y };
        case "capsule":
            return {
                shape: "capsule",
                radius: Math.max(x, z) / 2,
                height: Math.max(y, Math.max(x, z)),
            };
        default:
            return { shape: "box", size: [x, y, z] };
    }
}

export function createScriptPhysics(options: ScriptPhysicsOptions = {}) {
    const load = options.load ?? loadTumble;
    const createWorld = options.createWorld ?? createPhysicsWorld;
    let world: PhysicsWorld | null = null;
    let loading: Promise<void> | null = null;
    let disposed = false;
    let worldMesh = -1;
    let gravity: Vec3 = GRAVITY;
    let player = -1;
    let playerHeight = 0;
    const tracked = new Map<string, Tracked>();
    /** Things that asked for a body while the engine loads. */
    const waiting = new Map<
        string,
        { object: Object3D; props: ThingProps; body: ThingBody }
    >();
    let hits: [string, string, number][] = [];
    let report: Record<string, number[]> = {};
    const euler = new Euler();
    const quaternion = new Quaternion();
    // A soft shadow under each dynamic body, in the scripts' group.
    const shadows = createContactShadows(() => options.holder?.() ?? null);
    const shadowRay = (origin: Vec3, direction: Vec3, length: number) =>
        world ? world.ray(origin, direction, length) : null;
    const shade = (t: Tracked) => {
        if (options.holder) shadows.place(t.id, t.object, shadowRay);
    };

    function start() {
        if (loading || disposed) return;
        loading = load().then(
            (tumble) => {
                if (disposed) return;
                world = createWorld(tumble, { gravity });
                world.onContact((contact) => {
                    if (hits.length >= 64) return;
                    const a = contact.idA ?? "";
                    const b = contact.idB ?? "";
                    // Contacts with the world's own model say null for it.
                    hits.push([
                        a === WORLD_ID ? "" : a,
                        b === WORLD_ID ? "" : b,
                        Math.round(contact.speed * 100) / 100,
                    ]);
                });
                waiting.forEach((w, id) => make(id, w.object, w.props, w.body));
                waiting.clear();
            },
            (error) => {
                console.warn("World scripts: physics did not load", error);
            }
        );
    }

    function make(
        id: string,
        object: Object3D,
        props: ThingProps,
        body: ThingBody
    ) {
        if (!world) return;
        const shape = bodyShape(props.shape, object);
        const key = JSON.stringify([body, shape]);
        const old = tracked.get(id);
        if (old?.key === key) {
            // The same body for an object built again.
            old.object = object;
            return;
        }
        let velocity: Vec3 | undefined;
        if (old) {
            velocity = world.velocity(old.handle);
            world.remove(old.handle);
        }
        object.updateMatrix();
        const p: Vec3 = [
            object.position.x,
            object.position.y,
            object.position.z,
        ];
        const q: Quat = [
            object.quaternion.x,
            object.quaternion.y,
            object.quaternion.z,
            object.quaternion.w,
        ];
        const handle = world.add({
            id,
            ...shape,
            motion: body.type,
            position: p,
            rotation: q,
            ...(body.mass !== undefined ? { mass: body.mass } : {}),
            ...(body.bounce !== undefined ? { bounce: body.bounce } : {}),
            ...(body.friction !== undefined ? { friction: body.friction } : {}),
            ...(body.type === "dynamic" && velocity ? { velocity } : {}),
            // Small and quick things are swept, so they do not pass through walls.
            fast: body.type === "dynamic" && shape.shape === "sphere",
        });
        tracked.set(id, { id, object, body, key, handle, p, q });
    }

    function drop(id: string) {
        waiting.delete(id);
        const old = tracked.get(id);
        if (!old) return;
        world?.remove(old.handle);
        tracked.delete(id);
        shadows.remove(id);
    }

    /** The world's own floors and walls, once they exist. */
    function addWorld() {
        if (!world || worldMesh >= 0) return;
        const triangles = options.worldTriangles?.();
        if (!triangles || triangles.length < 9) return;
        const count = Math.min(triangles.length, MAX_WORLD_TRIANGLES * 9);
        worldMesh = world.add({
            id: WORLD_ID,
            shape: "mesh",
            motion: "static",
            triangles: triangles.subarray(0, count - (count % 9)),
        });
    }

    function followPlayer() {
        if (!world) return;
        const at = options.player?.();
        if (!at) return;
        const height = Math.max(0.5, at.height);
        const center: Vec3 = [
            at.position[0],
            at.position[1] + height / 2,
            at.position[2],
        ];
        if (player < 0 || !near(height, playerHeight)) {
            if (player >= 0) world.remove(player);
            playerHeight = height;
            player = world.add({
                id: PLAYER_BODY,
                shape: "capsule",
                motion: "kinematic",
                // A little wider than the walking capsule (0.55 m at a
                // visitor's 1.75 m): bodies are solid to walking
                // (./things.ts), so the visitor stops at a crate and this
                // capsule, just reaching it, shoves it on.
                radius: (height / 1.75) * 0.55 + 0.06,
                height,
                position: center,
            });
            return;
        }
        world.moveTo(player, center, [0, 0, 0, 1]);
    }

    /** A thing moved by something other than physics: physics follows. */
    function follow(t: Tracked) {
        const { position: o, quaternion: r } = t.object;
        const moved =
            !near(o.x, t.p[0]) ||
            !near(o.y, t.p[1]) ||
            !near(o.z, t.p[2]) ||
            !near(r.x, t.q[0]) ||
            !near(r.y, t.q[1]) ||
            !near(r.z, t.q[2]) ||
            !near(r.w, t.q[3]);
        if (!moved || !world) return;
        const p: Vec3 = [o.x, o.y, o.z];
        const q: Quat = [r.x, r.y, r.z, r.w];
        if (t.body.type === "kinematic") world.moveTo(t.handle, p, q);
        else {
            world.teleport(t.handle, p, q);
            if (t.body.type === "dynamic") {
                world.setVelocity(t.handle, [0, 0, 0]);
                world.setSpin(t.handle, [0, 0, 0]);
            }
        }
        t.p = p;
        t.q = q;
    }

    return {
        /** Whether any thing has asked for a body (and so the engine is wanted). */
        get active() {
            return tracked.size > 0 || waiting.size > 0;
        },
        get ready() {
            return world !== null;
        },
        /**
         * A thing as it is now: given a body, its body changed, or (null)
         * taken away. A part of another thing gets none.
         */
        set(id: string, object: Object3D, props: ThingProps) {
            const body = props.parent ? null : props.body ?? null;
            if (!body) return drop(id);
            if (!world) {
                waiting.set(id, { object, props, body });
                start();
                return;
            }
            make(id, object, props, body);
        },
        remove: drop,
        push(id: string, impulse: Vec3, at?: Vec3) {
            const t = tracked.get(id);
            if (!t || !world || t.body.type !== "dynamic") return;
            const mass = world.mass(t.handle) || 1;
            const most = mass * WORLD_SCRIPT_LIMITS.maxPhysicsSpeed;
            const size = Math.hypot(impulse[0], impulse[1], impulse[2]);
            const k = size > most ? most / size : 1;
            world.push(
                t.handle,
                [impulse[0] * k, impulse[1] * k, impulse[2] * k],
                at
            );
        },
        setVelocity(id: string, velocity: Vec3) {
            const t = tracked.get(id);
            if (t && world && t.body.type === "dynamic")
                world.setVelocity(t.handle, velocity);
        },
        /** null puts the world's own gravity back. */
        setGravity(next: Vec3 | null) {
            gravity = next ?? GRAVITY;
            world?.setGravity(gravity);
        },
        /** Once a frame, before the script's tick. */
        step(seconds: number) {
            if (!world || !tracked.size) return;
            addWorld();
            tracked.forEach(follow);
            followPlayer();
            world.advance(seconds);
            tracked.forEach((t) => {
                if (t.body.type !== "dynamic" || !world) return;
                // A body's first frame lays its shadow even at rest.
                if (!t.shaded) {
                    t.shaded = true;
                    shade(t);
                }
                const p = world.position(t.handle);
                const q = world.rotation(t.handle);
                if (
                    near(p[0], t.p[0]) &&
                    near(p[1], t.p[1]) &&
                    near(p[2], t.p[2]) &&
                    near(q[0], t.q[0]) &&
                    near(q[1], t.q[1]) &&
                    near(q[2], t.q[2]) &&
                    near(q[3], t.q[3])
                )
                    return;
                t.object.position.set(p[0], p[1], p[2]);
                t.object.quaternion.set(q[0], q[1], q[2], q[3]);
                // What was written, as the object holds it.
                t.p = [
                    t.object.position.x,
                    t.object.position.y,
                    t.object.position.z,
                ];
                const r = t.object.quaternion;
                t.q = [r.x, r.y, r.z, r.w];
                euler.setFromQuaternion(quaternion.set(r.x, r.y, r.z, r.w));
                report[t.id] = [...t.p, euler.x + 0, euler.y + 0, euler.z + 0];
                shade(t);
            });
        },
        /** What moved and what met since the last call, or null for nothing. */
        frame() {
            if (!world) return null;
            const out = { bodies: report, hits };
            if (!hits.length && !Object.keys(report).length) return null;
            report = {};
            hits = [];
            return out;
        },
        dispose() {
            disposed = true;
            shadows.dispose();
            tracked.clear();
            waiting.clear();
            world?.dispose();
            world = null;
        },
    };
}
