import { Client } from "colyseus";

import {
    buildScene,
    checkScene,
    createPhysicsWorld,
    type PhysicsWorld,
    type Quat,
    type SceneSpec,
    type Tumble,
    type Vec3,
} from "./world";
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

// eslint-disable-next-line no-new-func
const importModule = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<unknown>;

let engine: Promise<Tumble> | null = null;
/** The engine, loaded once a process, the first time a room needs it. */
export function loadEngine(): Promise<Tumble> {
    if (!engine)
        engine = (async () => {
            // An ES module that only `import` resolves; TypeScript would
            // turn a plain import() into require() in this CommonJS build.
            const tumble = (await importModule("tumble.js")) as Tumble;
            await tumble.init();
            return tumble;
        })();
    return engine;
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const vec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(finite);
const quat = (v: unknown): v is Quat => Array.isArray(v) && v.length === 4 && v.every(finite);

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
    private building: Promise<unknown> | null = null;

    constructor(private room: PhysicsRoom, private seats: PhysicsSeats, private now: () => number = () => Date.now()) {}

    /** A "game-physics" message from a member. */
    async receive(client: Client, message: any) {
        const op = message?.op;
        if (op === "scene") return this.setScene(client, message.scene);
        if (op === "stop") {
            if (this.seats.isHost(client.sessionId)) this.stop(true);
            return;
        }
        if (!this.world || !this.seats.isPlayer(client.sessionId)) return;
        if (!this.budget(client).take(this.now())) return;
        const handle = this.handleOf(message);
        if (handle < 0) return;
        if (op === "push" && vec3(message.impulse)) this.push(handle, message.impulse, vec3(message.at) ? message.at : undefined);
        else if (op === "move" && vec3(message.position)) this.move(handle, message.position, quat(message.rotation) ? message.rotation : undefined);
    }

    /** A member arrived: the scene and where it is now. */
    join(client: Client) {
        if (this.world && this.scene) client.send("game-physics-state", this.sceneMessage());
    }

    leave(client: Client) {
        this.budgets.delete(client.sessionId);
    }

    dispose() {
        // A scene still loading the engine is not built after this.
        this.version++;
        this.stop(false);
    }

    private async setScene(client: Client, scene: unknown) {
        if (!this.seats.isHost(client.sessionId)) return this.refuse(client, "only the host sets the scene");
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
        const version = ++this.version;
        const tumble = await (this.building = loadEngine());
        // A newer scene, or the room closed, while the engine loaded.
        if (version !== this.version) return;
        this.stop(false);
        this.world = createPhysicsWorld(tumble);
        buildScene(this.world, copy);
        this.scene = copy;
        this.version = version;
        this.world.onContact((c) => {
            if (this.contacts.length < 64) this.contacts.push([c.idA ?? String(c.a), c.idB ?? String(c.b), Math.round(c.speed * 100) / 100]);
        });
        this.lastTime = this.now();
        this.lastSent = 0;
        this.steps = 0;
        this.loop = this.room.clock.setInterval(() => this.frame(), 1000 / PHYSICS_RATE);
        for (const member of this.room.clients) member.send("game-physics-state", this.sceneMessage());
    }

    private stop(tell: boolean) {
        this.loop?.clear();
        this.loop = null;
        this.world?.dispose();
        this.world = null;
        this.scene = null;
        this.contacts = [];
        if (tell) {
            this.version++;
            for (const member of this.room.clients) member.send("game-physics-state", { op: "stop", version: this.version });
        }
    }

    /** One beat of the room's clock: the steps the time owes, then maybe a state. */
    frame() {
        const world = this.world;
        if (!world) return;
        const now = this.now();
        const steps = world.advance((now - this.lastTime) / 1000);
        this.lastTime = now;
        this.steps += steps;
        if (this.steps < PHYSICS_SEND_EVERY) return;
        this.steps = 0;
        const quiet = world.awake() === 0 && this.contacts.length === 0;
        if (quiet && now - this.lastSent < PHYSICS_IDLE_MS) return;
        this.lastSent = now;
        const message = this.stateMessage();
        for (const member of this.room.clients) member.send("game-physics-state", message);
    }

    private stateMessage() {
        const world = this.world!;
        const { tick, handles, state } = world.snapshot(world.moving());
        const contacts = this.contacts;
        this.contacts = [];
        return {
            op: "state",
            version: this.version,
            tick,
            handles,
            state: Buffer.from(state.buffer, state.byteOffset, state.byteLength),
            contacts,
        };
    }

    private sceneMessage() {
        return { ...this.stateMessage(), op: "scene", scene: this.scene, contacts: [] as unknown[] };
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
