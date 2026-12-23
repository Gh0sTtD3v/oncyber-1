import { Client } from "colyseus";
import { performance } from "perf_hooks";

import { buildScene, checkScene, createPhysicsWorld, SCENE_LIMITS, unitQuat, type PhysicsWorld, type Quat, type SceneSpec, type Tumble, type Vec3 } from "./world";
import { PacketBudget } from "../rooms/cyber/match/roster";

// A party room's physics world, stepped here: the server is the authority.
//
// The party's host sends a scene ("game-physics" { op: "scene" }): plain
// data (./world.ts, SceneSpec), checked against the same limits as any
// other input. From then on the room steps it at 60 Hz with tumble, the
// same engine and the same world.ts the browsers run (the copy in
// games/kits/physics/src/world.ts; the tests fail when they differ), and
// sends every member the moving bodies' state twenty times a second
// ("game-physics-state" { op: "state" }). Members with a player seat push
// bodies and move kinematic ones; nobody can teleport a body or change the
// scene but the host. A member who arrives late gets the scene and the
// state it is in now.
//
// Nothing is stepped, and the engine is not even loaded, in a room whose
// game never sends a scene.
//
// One process serves every room, on a small CPU, so physics has a budget:
// at most ARENA_PHYSICS_MAX_WORLDS worlds step at once (default 3; 0 turns
// server physics off) and a host past it is refused; a host sets a scene
// or stops one about once every two seconds; and a world whose steps keep
// taking longer than PHYSICS_STEP_MS is stopped and the room told why.

/** Steps a second, and states sent a second. */
export const PHYSICS_RATE = 60;
export const PHYSICS_SEND_EVERY = 3;
/** A scene, as JSON, is at most this long. */
export const PHYSICS_SCENE_BYTES = 512 * 1024;
/** Pushes and moves a second a member may send, averaged, and the burst. */
export const PHYSICS_INPUT_RATE = 40;
export const PHYSICS_INPUT_BURST = 20;
/** A push changes a body's speed by at most this (m/s). */
export const PHYSICS_MAX_PUSH = 25;
/** A sleeping world still says where it is this often (ms). */
export const PHYSICS_IDLE_MS = 1000;
/** Scenes and stops a second a room's host may send, averaged, and the burst. */
export const PHYSICS_SCENE_RATE = 0.5;
export const PHYSICS_SCENE_BURST = 2;
/** A step slower than this (ms of CPU, averaged over a frame) is slow... */
export const PHYSICS_STEP_MS = 8;
/** ...and a world with this many slow frames in a row is stopped. */
export const PHYSICS_SLOW_FRAMES = 5;
export const PHYSICS_DEFAULT_MAX_WORLDS = 3;

/** Worlds stepping now, in every room of this process. */
let liveWorlds = 0;
export const physicsWorldsLive = () => liveWorlds;

/** How many worlds this process steps at once (ARENA_PHYSICS_MAX_WORLDS); 0 is none. */
export function physicsMaxWorlds() {
    const raw = process.env.ARENA_PHYSICS_MAX_WORLDS;
    const value = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
    return Number.isInteger(value) && value >= 0 ? value : PHYSICS_DEFAULT_MAX_WORLDS;
}

// eslint-disable-next-line no-new-func
const importModule = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<unknown>;

let engine: Promise<Tumble> | null = null;
/** The engine, loaded once a process, the first time a room needs it. */
export function loadEngine(): Promise<Tumble> {
    if (!engine) {
        const loading = (async () => {
            // An ES module that only `import` resolves; TypeScript would
            // turn a plain import() into require() in this CommonJS build.
            const tumble = (await importModule("tumble.js")) as Tumble;
            await tumble.init();
            return tumble;
        })();
        engine = loading;
        // A failed load is tried again by the next scene, not kept.
        loading.catch(() => {
            if (engine === loading) engine = null;
        });
    }
    return engine;
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const vec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(finite);

/** Who may do what in the room, as its roster says. */
export interface PhysicsSeats {
    isHost(sessionId: string): boolean;
    isPlayer(sessionId: string): boolean;
}

export interface PhysicsRoom {
    clients: Client[];
    clock: { setInterval(fn: () => void, ms: number): { clear(): void } };
}

export class ServerPhysics {
    world: PhysicsWorld | null = null;
    scene: SceneSpec | null = null;
    version = 0;
    private loop: { clear(): void } | null = null;
    private budgets = new Map<string, PacketBudget>();
    private contacts: [string, string, number][] = [];
    private lastTime = 0;
    private lastSent = 0;
    private steps = 0;
    // A pending request can be superseded or lose its host. Only a scene
    // that actually starts changes the version on live snapshots.
    private pendingScene: { sessionId: string } | null = null;
    private sceneBudget: PacketBudget;
    private slowFrames = 0;

    constructor(private room: PhysicsRoom, private seats: PhysicsSeats, private now: () => number = () => Date.now(), private cpuNow: () => number = () => performance.now()) {
        this.sceneBudget = new PacketBudget(PHYSICS_SCENE_RATE, PHYSICS_SCENE_BURST, this.now());
    }

    /** A "game-physics" message from a member. */
    async receive(client: Client, message: any) {
        const op = message?.op;
        if (op === "scene") return this.setScene(client, message.scene);
        if (op === "stop") {
            if (!this.seats.isHost(client.sessionId)) return;
            if (!this.sceneBudget.take(this.now())) return this.refuse(client, "a scene or a stop at most every two seconds");
            this.stop(true);
            return;
        }
        if (!this.world || !this.seats.isPlayer(client.sessionId)) return;
        if (!this.budget(client).take(this.now())) return;
        const handle = this.handleOf(message);
        if (handle < 0) return;
        if (op === "push" && vec3(message.impulse)) this.push(handle, message.impulse, vec3(message.at) ? message.at : undefined);
        else if (op === "move" && vec3(message.position)) {
            // A rotation that is not about a unit quaternion fills the world with NaN.
            const rotation = message.rotation === undefined ? undefined : unitQuat(message.rotation);
            if (rotation !== null) this.move(handle, message.position, rotation);
        }
    }

    /** A member arrived: the scene and where it is now. */
    join(client: Client) {
        if (this.world && this.scene) client.send("game-physics-state", this.sceneMessage());
    }

    leave(client: Client) {
        this.budgets.delete(client.sessionId);
        if (this.pendingScene?.sessionId === client.sessionId) this.pendingScene = null;
    }

    dispose() {
        this.stop(false);
    }

    private async setScene(client: Client, scene: unknown) {
        if (!this.seats.isHost(client.sessionId)) return this.refuse(client, "only the host sets the scene");
        const most = physicsMaxWorlds();
        if (most === 0) return this.refuse(client, "physics on the server is off here");
        if (!this.sceneBudget.take(this.now())) return this.refuse(client, "a scene or a stop at most every two seconds");
        // Cheap counts first: a scene far past the limits is never serialised.
        const bodies = (scene as SceneSpec)?.bodies;
        if (!Array.isArray(bodies)) return this.refuse(client, "a scene is { bodies: [...] }");
        if (bodies.length > SCENE_LIMITS.bodies) return this.refuse(client, `at most ${SCENE_LIMITS.bodies} bodies`);
        let corners = 0;
        for (const body of bodies) {
            const count = (body as any)?.triangles?.length;
            if (typeof count === "number") corners += count;
        }
        if (!(corners <= SCENE_LIMITS.meshTriangles * 9)) return this.refuse(client, `at most ${SCENE_LIMITS.meshTriangles} mesh triangles`);
        if (!this.world && liveWorlds >= most) return this.refuse(client, busy(most));
        let text = "";
        try {
            text = JSON.stringify(scene);
        } catch (err) {
            text = "";
        }
        if (!text || text.length > PHYSICS_SCENE_BYTES) return this.refuse(client, `a scene is at most ${PHYSICS_SCENE_BYTES} bytes of JSON`);
        const copy = JSON.parse(text);
        const problems = checkScene(copy);
        if (problems.length) return this.refuse(client, problems.slice(0, 5).join("; "));
        const request = { sessionId: client.sessionId };
        this.pendingScene = request;
        let tumble: Tumble;
        try {
            tumble = await loadEngine();
            if (this.pendingScene !== request || !this.seats.isHost(client.sessionId)) return;
        } catch (err) {
            console.warn("physics: the engine did not load:", (err as Error)?.message ?? err);
            if (this.pendingScene === request && this.seats.isHost(client.sessionId)) this.refuse(client, "physics on the server is unavailable");
            return;
        } finally {
            if (this.pendingScene === request) this.pendingScene = null;
        }
        // Another room may have taken the last world while the engine loaded.
        if (!this.world && liveWorlds >= physicsMaxWorlds()) return this.refuse(client, busy(physicsMaxWorlds()));
        // Build before retiring the live world so a refused replacement
        // leaves its clock, bodies and unread contacts intact.
        let world: PhysicsWorld | null = null;
        try {
            world = createPhysicsWorld(tumble);
            buildScene(world, copy);
        } catch (err) {
            console.warn("physics: a checked scene failed to build:", (err as Error)?.message ?? err);
            world?.dispose();
            return this.refuse(client, "the scene could not be built");
        }
        this.stop(false);
        liveWorlds++;
        this.world = world;
        this.scene = copy;
        this.version++;
        this.world.onContact((c) => {
            if (this.contacts.length < 64) this.contacts.push([c.idA ?? String(c.a), c.idB ?? String(c.b), Math.round(c.speed * 100) / 100]);
        });
        this.lastTime = this.now();
        this.lastSent = 0;
        this.steps = 0;
        this.slowFrames = 0;
        this.loop = this.room.clock.setInterval(() => this.frame(), 1000 / PHYSICS_RATE);
        const message = this.sceneMessage();
        for (const member of this.room.clients) member.send("game-physics-state", message);
    }

    private stop(tell: boolean, why?: string) {
        this.pendingScene = null;
        this.loop?.clear();
        this.loop = null;
        if (this.world) {
            liveWorlds = Math.max(0, liveWorlds - 1);
            try {
                this.world.dispose();
            } catch (err) {
                console.warn("physics: dispose failed:", (err as Error)?.message ?? err);
            }
        }
        this.world = null;
        this.scene = null;
        this.contacts = [];
        if (tell) {
            this.version++;
            const message = why ? { op: "stop", version: this.version, why } : { op: "stop", version: this.version };
            for (const member of this.room.clients) member.send("game-physics-state", message);
        }
    }

    /** One beat of the room's clock: the steps the time owes, then maybe a state. */
    frame() {
        try {
            this.beat();
        } catch (err) {
            // The room's clock must keep going: this world stops instead.
            console.warn("physics: a step failed, the world is stopped:", (err as Error)?.message ?? err);
            try {
                this.stop(true, "the physics world failed and was stopped");
            } catch (stopErr) {
                console.warn("physics: stopping failed:", (stopErr as Error)?.message ?? stopErr);
            }
        }
    }

    private beat() {
        const world = this.world;
        if (!world) return;
        const now = this.now();
        const started = this.cpuNow();
        const steps = world.advance((now - this.lastTime) / 1000);
        if (steps > 0) {
            const perStep = (this.cpuNow() - started) / steps;
            this.slowFrames = perStep > PHYSICS_STEP_MS ? this.slowFrames + 1 : 0;
            if (this.slowFrames >= PHYSICS_SLOW_FRAMES) {
                console.warn(`physics: steps took ${perStep.toFixed(1)} ms for ${this.slowFrames} frames, the world is stopped`);
                return this.stop(true, `the physics world was too slow for the server (over ${PHYSICS_STEP_MS} ms a step) and was stopped`);
            }
        }
        this.lastTime = now;
        this.steps += steps;
        if (this.steps < PHYSICS_SEND_EVERY) return;
        this.steps = 0;
        const quiet = world.awake() === 0 && this.contacts.length === 0;
        if (quiet && now - this.lastSent < PHYSICS_IDLE_MS) return;
        this.lastSent = now;
        // Only a regular room broadcast consumes the contact queue. A
        // member receiving a private catch-up between ticks must not drain it.
        const message = { op: "state", ...this.snapshot(), contacts: this.contacts };
        this.contacts = [];
        for (const member of this.room.clients) member.send("game-physics-state", message);
    }

    private snapshot() {
        const world = this.world!;
        const { tick, handles, state } = world.snapshot(world.moving());
        return {
            version: this.version,
            tick,
            handles,
            state: Buffer.from(state.buffer, state.byteOffset, state.byteLength),
        };
    }

    private sceneMessage() {
        return { op: "scene", ...this.snapshot(), scene: this.scene, contacts: [] as [string, string, number][] };
    }

    private handleOf(message: any) {
        const world = this.world!;
        if (typeof message.id === "string") return world.find(message.id.slice(0, 64));
        return Number.isInteger(message.handle) && world.has(message.handle) ? message.handle : -1;
    }

    private push(handle: number, impulse: Vec3, at?: Vec3) {
        const world = this.world!;
        const mass = world.mass(handle);
        if (!mass) return;
        const size = Math.hypot(impulse[0], impulse[1], impulse[2]);
        const most = mass * PHYSICS_MAX_PUSH;
        const k = size > most ? most / size : 1;
        const scaled: Vec3 = [impulse[0] * k, impulse[1] * k, impulse[2] * k];
        // A push off the body is a push at its centre.
        let point = at;
        if (point) {
            const p = world.position(handle);
            if (Math.hypot(point[0] - p[0], point[1] - p[1], point[2] - p[2]) > 20) point = undefined;
        }
        world.push(handle, scaled, point);
    }

    private move(handle: number, position: Vec3, rotation?: Quat) {
        const world = this.world!;
        const at = world.position(handle);
        // A kinematic body goes where it is told, at most 50 m/s.
        const most = 50 / PHYSICS_RATE;
        const d = Math.hypot(position[0] - at[0], position[1] - at[1], position[2] - at[2]);
        const k = d > most ? most / d : 1;
        const to: Vec3 = [at[0] + (position[0] - at[0]) * k, at[1] + (position[1] - at[1]) * k, at[2] + (position[2] - at[2]) * k];
        if (world.motion(handle) !== "kinematic") return;
        world.moveTo(handle, to, rotation);
    }

    private budget(client: Client) {
        let budget = this.budgets.get(client.sessionId);
        if (!budget) this.budgets.set(client.sessionId, (budget = new PacketBudget(PHYSICS_INPUT_RATE, PHYSICS_INPUT_BURST, this.now())));
        return budget;
    }

    private refuse(client: Client, why: string) {
        client.send("game-physics-state", { op: "refused", why: why.slice(0, 400) });
    }
}

const busy = (most: number) => `the server is stepping as many physics worlds as it can (${most}); try again later`;
