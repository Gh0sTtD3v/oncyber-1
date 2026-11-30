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
import { BODY_FLOATS, type PhysicsWorld } from "./world.ts";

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
        !Number.isInteger(message.tick) ||
        !Array.isArray(message.handles)
    )
        return null;
    const raw = message.state;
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
    if (state.length !== message.handles.length * BODY_FLOATS) return null;
    const contacts = Array.isArray(message.contacts)
        ? message.contacts.filter(
              (c: any) => Array.isArray(c) && c.length === 3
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
        apply(message: unknown) {
            const state = readState(message);
            if (!state || state.tick <= last) return false;
            last = state.tick;
            const ahead = physics.tick - state.tick;
            physics.restore(state);
            const replay = Math.max(0, Math.min(MAX_REPLAY, ahead));
            for (let i = 0; i < replay; i++) physics.step();
            return true;
        },
    };
}
