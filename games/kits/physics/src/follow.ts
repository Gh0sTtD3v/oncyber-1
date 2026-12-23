/**
 * A browser's copy of a world the multiplayer server steps.
 *
 * The server is the authority: it steps the world (the same world.ts, the
 * same engine) and sends every body's state about twenty times a second.
 * Between two states the browser steps its own copy, so things move every
 * frame; when a state arrives it is put on the copy, and the steps the
 * copy had taken since that state's tick are taken again on top of it. A
 * copy that was right is not moved at all; one that went another way (a
 * push it had not heard of) is pulled back to the server's.
 */
import {
    BODY_FLOATS,
    buildScene,
    checkScene,
    createPhysicsWorld,
    type PhysicsWorld,
    type Tumble,
    type SceneSpec,
} from "./world.ts";
import type { ServerPhysicsLink } from "./link.ts";

/** A state as the server sends it ("game-physics-state"). */
export interface ServerState {
    tick: number;
    handles: number[];
    /** BODY_FLOATS float32s per handle. */
    state: Float32Array;
    /** Contacts heard on the server since the last state: [idA, idB, speed]. */
    contacts: [string, string, number][];
}

/** A state from the wire (bytes, or a plain list of numbers), or null. */
export function readState(message: any): ServerState | null {
    if (
        !message ||
        !Number.isSafeInteger(message.tick) ||
        message.tick < 0 ||
        !Array.isArray(message.handles) ||
        !message.handles.every(
            (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0
        )
    )
        return null;
    const raw = message.state;
    const count = message.handles.length * BODY_FLOATS;
    if (
        Array.isArray(raw)
            ? raw.length !== count || !raw.every(Number.isFinite)
            : raw?.byteLength !== count * Float32Array.BYTES_PER_ELEMENT
    )
        return null;
    let state: Float32Array;
    if (raw instanceof Float32Array) state = raw;
    else if (raw instanceof ArrayBuffer) state = new Float32Array(raw.slice(0));
    else if (ArrayBuffer.isView(raw)) {
        const bytes = new Uint8Array(
            raw.buffer,
            raw.byteOffset,
            raw.byteLength
        );
        state = new Float32Array(bytes.slice().buffer);
    } else if (Array.isArray(raw)) state = Float32Array.from(raw);
    else return null;
    if (!state.every(Number.isFinite)) return null;
    const contacts = Array.isArray(message.contacts)
        ? message.contacts.filter(
              (c: any) =>
                  Array.isArray(c) &&
                  c.length === 3 &&
                  typeof c[0] === "string" &&
                  typeof c[1] === "string" &&
                  Number.isFinite(c[2]) &&
                  c[2] >= 0
          )
        : [];
    return { tick: message.tick, handles: message.handles, state, contacts };
}

/** At most this many steps are taken again on top of a state. */
export const MAX_REPLAY = 30;

export function followServer(physics: PhysicsWorld) {
    let last = -1;
    return {
        /** The tick of the last state put on the copy, or -1. */
        get serverTick() {
            return last;
        },
        /** Puts a server state on the copy. False when it was older than one already put. */
        apply(
            message: unknown,
            contacts?: (values: ServerState["contacts"], tick: number) => void
        ) {
            const state = readState(message);
            if (
                !state ||
                state.tick <= last ||
                !state.handles.every((h) => physics.has(h))
            )
                return false;
            last = state.tick;
            const ahead = physics.tick - state.tick;
            physics.restore(state);
            const replay = Math.max(0, Math.min(MAX_REPLAY, ahead));
            for (let i = 0; i < replay; i++) physics.step();
            if (state.contacts.length) contacts?.(state.contacts, state.tick);
            return true;
        },
    };
}

/** One local copy for the current party scene. Host migration leaves the
 * server's world running. Only an explicit new scene replaces this copy. */
export function followPartyPhysics(
    tumble: Tumble,
    link: Pick<ServerPhysicsLink, "on" | "sync">,
    options: {
        contacts?(contacts: ServerState["contacts"], tick: number): void;
        onError?(reason: string): void;
    } = {}
) {
    let current: {
        world: PhysicsWorld;
        follow: ReturnType<typeof followServer>;
        version: number;
    } | null = null;
    const release = () => {
        current?.world.dispose();
        current = null;
    };
    const off = link.on((message) => {
        if (message.op === "refused") {
            options.onError?.(message.why ?? "Scene refused");
            return;
        }
        if (message.op === "stop") {
            if (
                current &&
                message.version !== undefined &&
                message.version < current.version
            )
                return;
            release();
            if (message.why) options.onError?.(message.why);
            return;
        }
        const version = message.version;
        if (typeof version !== "number" || !Number.isSafeInteger(version))
            return;
        if (message.op === "scene" && current?.version !== version) {
            if (current && version < current.version) return;
            const problems = checkScene(message.scene);
            if (problems.length) return options.onError?.(problems[0]);
            const world = createPhysicsWorld(tumble);
            try {
                buildScene(world, message.scene as SceneSpec);
                const follow = followServer(world);
                if (!follow.apply(message))
                    throw new Error("Invalid initial physics state");
                release();
                current = { world, follow, version };
            } catch (error) {
                world.dispose();
                options.onError?.(String(error));
            }
        } else if (current && current.version === version) {
            if (message.op === "state")
                current.follow.apply(message, options.contacts);
            else if (message.op === "scene") current.follow.apply(message);
        }
    });
    link.sync();
    return {
        get world() {
            return current?.world ?? null;
        },
        get serverTick() {
            return current?.follow.serverTick ?? -1;
        },
        dispose() {
            off();
            release();
        },
    };
}
