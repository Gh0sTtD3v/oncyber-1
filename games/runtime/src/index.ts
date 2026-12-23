/**
 * The Oncyber game lifecycle: the one optional contract a game module can
 * implement so the page can prepare it in the background, travel into it,
 * pause it, check it and swap it. No DOM or three.js imports: games bring
 * their own renderer. See docs/games.md.
 */

/** One declared input action and its default bindings. */
export interface InputBinding {
    keyboard?: string[];
    /** `stick-up|down|left|right|x|y`, `button` or `button:Label`; see devices.ts. */
    touch?: string;
    /** Standard-mapping names such as `button-a` or `left-stick-x`; see devices.ts. */
    gamepad?: string | string[];
}
/** The `runtime` block of a game's game.json. */
export interface GameManifest {
    profile: "portable-v1";
    version: string;
    platforms?: string[];
    entries?: Record<string, string>;
    capabilities: string[];
    /** The only files `services.asset()` hands out. */
    assets: string[];
    input: Record<string, InputBinding>;
}

// The lifecycle's own types and the session that runs a game. Each other
// area (the page client, keys, saved data, sound, ...) is a file of its own
// that a game imports by name: `@oncyber/game-runtime/<area>`, listed in
// package.json's `exports` and in games/llms.txt. Only the contract, the
// manifest and the key rules are re-exported here.
export * from "./contract.ts";
export * from "./manifest.ts";
import {
    readArrivalView,
    readTrip,
    type Arrival,
    type Trip,
} from "./contract.ts";
import type { MotionClips, MotionSet } from "./motion.ts";

export type Json =
    | null
    | string
    | number
    | boolean
    | Json[]
    | { [key: string]: Json };
export type Vec3 = [number, number, number];
/**
 * What `enter()` receives. `avatar`, `camera` and `party` are poses in the
 * game's own space, chosen by the game's host. `arrival` and `trip` are the
 * page's facts about this visit (contract.ts); a host that has no page (a
 * test, a standalone build) leaves them out and the game treats that as a
 * direct, solo visit.
 */
export interface Continuity {
    avatar: {
        id: string;
        asset?: string;
        position: Vec3;
        rotation: [number, number, number, number];
    };
    camera: { position: Vec3; target: Vec3; fov: number; mode: string };
    /** Where companions stand at hand-over, for visual continuity only. */
    party: Array<{
        id: string;
        position: Vec3;
        rotation: [number, number, number, number];
    }>;
    /** How the visitor got here, with the lobby's last camera when it travelled. */
    arrival?: Arrival;
    /** Who travelled together, and the party's room; null when alone. */
    trip?: Trip | null;
}
export type Phase =
    | "created"
    | "preparing"
    | "ready"
    | "entered"
    | "suspended"
    | "failed"
    | "disposed";
export interface GraphicsSurface {
    /** Browser canvas or a tested native canvas adapter, never an HTML UI element. */
    canvas: unknown;
    context?: unknown;
    device?: unknown;
    width: number;
    height: number;
    pixelRatio: number;
    /** Encoded PNG/JPEG bytes -> host image source. Game modules never create Blob URLs. */
    decodeImage?(bytes: ArrayBuffer, mimeType: string): Promise<unknown>;
    /** Host-owned decoder. Frames stay in the graphics realm, never the JSON UI bridge. */
    openVideo?(asset: string): Promise<{
        width: number;
        height: number;
        frame(): unknown | null;
        setVolume?(volume: number): void;
        play(): void;
        pause(): void;
        close(): void;
    }>;
}
export interface HostServices {
    identity: { id: string; name: string; avatar?: string; pfp?: string };
    /** Only this release's declared files; host resolves paths and validates hashes. */
    asset(path: string, signal: AbortSignal): Promise<ArrayBuffer>;
    /** Permission-checked operations. Raw host credentials never enter game code or its UI. */
    call(
        capability: string,
        operation: string,
        value: Json,
        signal: AbortSignal
    ): Promise<Json>;
    /**
     * Avatar model bytes (a VRM or GLB) for a ref the host vouches for: the
     * visitor's own avatar or one of the players it announced to this game.
     * Needs the "avatar" capability. Never an arbitrary URL fetch.
     */
    avatar?(ref: string, signal: AbortSignal): Promise<ArrayBuffer>;
    /**
     * The lobby's own animation clips for a set, handed over by the page
     * (motion.ts: `connectMotion().clips`), or null where no page hands
     * them. Needs the "avatar" capability. The avatar kit asks this first.
     */
    motion?(set: MotionSet): Promise<MotionClips | null>;
}
/** Largest avatar the runtime passes to game code. */
export const AVATAR_MAX_BYTES = 32 * 1024 * 1024;
export interface GameContext {
    graphics: GraphicsSurface;
    services: HostServices;
    signal: AbortSignal;
    input: Readonly<Record<string, number>>;
    /** Relative input accumulated since the previous update, consumed exactly once. */
    deltas: Readonly<Record<string, number>>;
    /** Rising edges survive a press/release between rendered frames. Cleared after update. */
    pressed: Readonly<Record<string, boolean>>;
    ui: { publish(value: Json): void };
    /** Call during prepare(): 0..1 and a short label the page shows while it waits. See loading.ts. */
    loading: { progress(value: number, label?: string): void };
    /** The game's sound output (audio.ts), when the host has one. */
    audio?: RuntimeOptions["audio"];
}
/** How a game is restored: see `PortableGame.restore`. */
export interface RestoreHow {
    /** The snapshot was saved by another version of the game. */
    handed: boolean;
}
export interface PortableGame {
    prepare(): Promise<void>;
    enter(continuity: Continuity): Promise<void> | void;
    update(seconds: number): void;
    suspend(): Promise<Json> | Json;
    /**
     * Continue from what `suspend()` saved. `how.handed` says whose state
     * it is: false after a pause, when this same game saved it and still
     * has everything in memory; true when another version of the game
     * saved it (a live draft, live.ts) and this one has only just entered,
     * so the visitor's place has to be taken from the snapshot.
     */
    restore(snapshot: Json, how: RestoreHow): Promise<void> | void;
    dispose(): Promise<void> | void;
    /** Game-specific scenario assertions; independent host checks still always run. */
    inspect(): Record<string, Json>;
    /**
     * Optional. The trip changed after `enter()`: a member arrived in the
     * party's room or left it. Never called before `enter()`.
     */
    party?(trip: Trip | null): void;
    /** The visitor is typing in the page or a page menu is open (true), or is back (false). */
    inputPaused?(paused: boolean, reason: string): void;
}
export type GameFactory = (context: GameContext) => PortableGame;
export interface RuntimeOptions {
    manifest: GameManifest;
    graphics: GraphicsSurface;
    services: HostServices;
    sendUI(value: Json): void;
    /** Where `context.loading.progress` goes; the browser host posts it to the page. */
    onProgress?(value: number, label?: string): void;
    /** Sound output (audio.ts): silenced on suspend, back on restore, its facts in inspect(). */
    audio?: { suspend(): void; restore(): void; inspect(): object };
    now?: () => number;
    timeoutMs?: number;
}

/** Reject objects, executable properties, deep graphs and large UI messages before crossing realms. */
export function compactJSON(value: unknown, maxBytes = 16384): Json {
    const seen = new Set<object>();
    let nodes = 0,
        characters = 0;
    const visit = (v: unknown, depth: number): Json => {
        if (++nodes > 4096) throw new Error("UI_MESSAGE_SIZE");
        if (depth > 8) throw new Error("UI_MESSAGE_DEPTH");
        if (typeof v === "string") {
            characters += v.length;
            if (characters > maxBytes) throw new Error("UI_MESSAGE_SIZE");
            return v;
        }
        if (v === null || typeof v === "boolean") return v;
        if (typeof v === "number" && Number.isFinite(v)) return v;
        if (!v || typeof v !== "object" || seen.has(v))
            throw new Error("UI_MESSAGE_INVALID");
        if (
            !Array.isArray(v) &&
            Object.getPrototypeOf(v) !== Object.prototype &&
            Object.getPrototypeOf(v) !== null
        )
            throw new Error("UI_MESSAGE_INVALID");
        seen.add(v);
        const entries = Object.entries(Object.getOwnPropertyDescriptors(v));
        if (entries.length > 1024) throw new Error("UI_MESSAGE_SIZE");
        const out: any = Array.isArray(v) ? [] : {};
        for (const [key, d] of entries) {
            if (Array.isArray(v) && key === "length") continue;
            characters += key.length;
            if (characters > maxBytes) throw new Error("UI_MESSAGE_SIZE");
            if (
                ["__proto__", "constructor", "prototype"].includes(key) ||
                d.get ||
                d.set
            )
                throw new Error("UI_MESSAGE_INVALID");
            out[key] = visit(d.value, depth + 1);
        }
        seen.delete(v);
        return out;
    };
    const result = visit(value, 0);
    if (new TextEncoder().encode(JSON.stringify(result)).length > maxBytes)
        throw new Error("UI_MESSAGE_SIZE");
    return result;
}

export class RuntimeSession {
    phase: Phase = "created";
    frames = 0;
    private lifetime = new AbortController();
    private game: PortableGame;
    private input: Record<string, number> = Object.create(null);
    private deltas: Record<string, number> = Object.create(null);
    private presses = new Set<string>();
    private saved: Json = null;
    private pending = Promise.resolve();
    private uiAt = -Infinity;
    private pendingUI: Json | undefined;
    private stop?: Promise<void>;
    private options: RuntimeOptions;
    /** What the last `enter()` was told about the visit; the checks read it through `inspect()`. */
    private visit: { arrival: string; trip: Trip | null } = {
        arrival: "",
        trip: null,
    };
    /** What the last `suspend()` saved (live.ts hands it to the next version). */
    get savedState(): Json {
        return this.saved;
    }
    /**
     * What the game threw, when its own code ended the session (`phase` is
     * "failed"): the first error of a lifecycle call or an `update()`. The
     * check says it, with its place, in place of everything that fails
     * after it (check.ts).
     */
    failure: unknown = null;
    /** While true the session takes no actions or deltas (docs/games/keys-focus.md). */
    inputPaused = false;
    setInputPaused(paused: boolean, reason = "page") {
        if (
            this.inputPaused === paused ||
            this.phase === "disposed" ||
            this.phase === "failed"
        )
            return;
        this.inputPaused = paused;
        this.clearInput();
        this.game.inputPaused?.(paused, paused ? reason : "");
    }
    constructor(factory: GameFactory, options: RuntimeOptions) {
        this.options = options;
        for (const key of Object.keys(options.manifest.input))
            this.input[key] = this.deltas[key] = 0;
        const capabilities = new Set(options.manifest.capabilities);
        const assets = new Set(options.manifest.assets);
        const services: HostServices = {
            identity: Object.freeze({ ...options.services.identity }),
            asset: (path, signal) => {
                if (!capabilities.has("assets") || !assets.has(path))
                    return Promise.reject(new Error("ASSET_NOT_DECLARED"));
                this.assertLive();
                return options.services.asset(path, signal);
            },
            avatar: (ref, signal) => {
                if (
                    !capabilities.has("avatar") ||
                    typeof ref !== "string" ||
                    !ref ||
                    ref.length > 2048
                )
                    return Promise.reject(new Error("CAPABILITY_NOT_GRANTED"));
                if (!options.services.avatar)
                    return Promise.reject(
                        new Error("HOST_SERVICE_ADAPTER_REQUIRED")
                    );
                try {
                    this.assertLive();
                } catch (error) {
                    return Promise.reject(error);
                }
                return options.services.avatar(ref, signal).then((bytes) => {
                    if (!(bytes instanceof ArrayBuffer))
                        throw new Error("AVATAR_INVALID");
                    if (bytes.byteLength > AVATAR_MAX_BYTES)
                        throw new Error("AVATAR_TOO_LARGE");
                    return bytes;
                });
            },
            motion: (set) =>
                capabilities.has("avatar") && options.services.motion
                    ? options.services.motion(set).catch(() => null)
                    : Promise.resolve(null),
            call: (capability, operation, value, signal) => {
                if (
                    !capabilities.has(capability) ||
                    !/^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/.test(operation)
                )
                    return Promise.reject(new Error("CAPABILITY_NOT_GRANTED"));
                this.assertLive();
                return options.services
                    .call(capability, operation, compactJSON(value), signal)
                    .then((v) => compactJSON(v));
            },
        };
        this.game = factory({
            graphics: options.graphics,
            services,
            audio: options.audio,
            signal: this.lifetime.signal,
            ui: {
                publish: (value) => {
                    this.assertLive();
                    this.pendingUI = compactJSON(value);
                },
            },
            loading: {
                progress: (value, label) => {
                    if (this.phase === "preparing")
                        options.onProgress?.(value, label);
                },
            },
            // Getters make the action state read-only to game code.
            input: Object.freeze(
                Object.defineProperties(
                    {},
                    Object.fromEntries(
                        Object.keys(this.input).map((k) => [
                            k,
                            { enumerable: true, get: () => this.input[k] },
                        ])
                    )
                )
            ),
            deltas: Object.freeze(
                Object.defineProperties(
                    {},
                    Object.fromEntries(
                        Object.keys(this.input).map((k) => [
                            k,
                            { enumerable: true, get: () => this.deltas[k] },
                        ])
                    )
                )
            ),
            pressed: Object.freeze(
                Object.defineProperties(
                    {},
                    Object.fromEntries(
                        Object.keys(this.input).map((k) => [
                            k,
                            {
                                enumerable: true,
                                get: () => this.presses.has(k),
                            },
                        ])
                    )
                )
            ),
        });
    }
    private assertLive() {
        if (
            this.lifetime.signal.aborted ||
            this.phase === "disposed" ||
            this.phase === "failed"
        )
            throw new Error("RUNTIME_DISPOSED");
    }
    private async bounded<T>(operation: () => Promise<T> | T): Promise<T> {
        this.assertLive();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
                this.lifetime.abort();
                reject(new Error("RUNTIME_TIMEOUT"));
            }, this.options.timeoutMs ?? 30000);
        });
        try {
            const result = await Promise.race([
                Promise.resolve().then(operation),
                timeout,
            ]);
            this.assertLive();
            return result;
        } finally {
            clearTimeout(timer);
        }
    }
    private serial(operation: () => Promise<void>): Promise<void> {
        const next = this.pending.then(operation);
        this.pending = next.catch((error) => {
            if (this.phase === "disposed") return;
            this.phase = "failed";
            this.failure ??= error;
        });
        return next;
    }
    prepare() {
        return this.serial(async () => {
            if (this.phase !== "created") throw new Error("RUNTIME_PHASE");
            this.phase = "preparing";
            await this.bounded(() => this.game.prepare());
            this.phase = "ready";
        });
    }
    enter(continuity: Continuity) {
        return this.serial(async () => {
            if (this.phase !== "ready") throw new Error("RUNTIME_PHASE");
            // A copy prevents a world from modifying the trusted travel snapshot.
            const copy: Continuity = JSON.parse(JSON.stringify(continuity));
            if (copy.arrival)
                copy.arrival =
                    copy.arrival.from === "lobby"
                        ? {
                              from: "lobby",
                              view: readArrivalView(copy.arrival.view),
                          }
                        : { from: "direct", view: null };
            if (copy.trip !== undefined) copy.trip = readTrip(copy.trip);
            this.visit = {
                arrival: copy.arrival?.from ?? "",
                trip: copy.trip ?? null,
            };
            await this.bounded(() => this.game.enter(copy));
            this.phase = "entered";
        });
    }
    /** The host's news that the trip changed. Ignored until the game has entered. */
    party(trip: Trip | null) {
        this.assertLive();
        if (this.phase !== "entered" && this.phase !== "suspended") return;
        this.visit.trip = readTrip(trip);
        this.game.party?.(readTrip(trip));
    }
    suspend() {
        return this.serial(async () => {
            if (this.phase !== "entered") throw new Error("RUNTIME_PHASE");
            this.phase = "suspended";
            this.clearInput();
            this.options.audio?.suspend();
            this.saved = compactJSON(
                await this.bounded(() => this.game.suspend()),
                65536
            );
        });
    }
    /**
     * Back from `suspend()`, with what it saved; or, for a live swap
     * (live.ts), with what the previous version of the game saved.
     */
    restore(snapshot?: Json) {
        return this.serial(async () => {
            if (this.phase !== "suspended") throw new Error("RUNTIME_PHASE");
            if (snapshot !== undefined)
                this.saved = compactJSON(snapshot, 65536);
            await this.bounded(() =>
                this.game.restore(compactJSON(this.saved, 65536), {
                    handed: snapshot !== undefined,
                })
            );
            this.phase = "entered";
            this.options.audio?.restore();
        });
    }
    action(action: string, value = 1) {
        this.assertLive();
        if (
            !Object.hasOwn(this.input, action) ||
            !Number.isFinite(value) ||
            Math.abs(value) > 1
        )
            throw new Error("INPUT_ACTION_INVALID");
        if (this.phase === "entered" && !this.inputPaused) {
            if (value > 0 && this.input[action] <= 0) this.presses.add(action);
            this.input[action] = value;
        }
    }
    delta(action: string, value: number) {
        this.assertLive();
        if (
            !Object.hasOwn(this.deltas, action) ||
            !Number.isFinite(value) ||
            Math.abs(value) > 1
        )
            throw new Error("INPUT_ACTION_INVALID");
        if (this.phase === "entered" && !this.inputPaused)
            this.deltas[action] = Math.max(
                -64,
                Math.min(64, this.deltas[action] + value)
            );
    }
    clearInput() {
        for (const key of Object.keys(this.input))
            this.input[key] = this.deltas[key] = 0;
        this.presses.clear();
    }
    tick(seconds: number) {
        if (this.phase !== "entered") return;
        if (!Number.isFinite(seconds) || seconds < 0)
            throw new Error("RUNTIME_DELTA_INVALID");
        try {
            this.game.update(Math.min(seconds, 0.1));
            this.presses.clear();
            for (const key of Object.keys(this.deltas)) this.deltas[key] = 0;
            this.frames++;
            const now = (this.options.now ?? Date.now)();
            if (this.pendingUI !== undefined && now - this.uiAt >= 50) {
                this.options.sendUI(this.pendingUI);
                this.pendingUI = undefined;
                this.uiAt = now;
            }
        } catch (error) {
            this.phase = "failed";
            this.failure ??= error;
            this.lifetime.abort();
            throw error;
        }
    }
    inspect() {
        const { arrival, trip } = this.visit;
        return compactJSON({
            ...this.game.inspect(),
            ...this.options.audio?.inspect(),
            hostPhase: this.phase,
            hostFrames: this.frames,
            // What enter() was handed: "" when the game's host passed no arrival.
            hostArrival: arrival,
            hostParty: trip?.size ?? 0,
            hostPartyArrived: trip ? trip.arrived.length + 1 : 0,
            hostInputPaused: this.inputPaused,
        });
    }
    dispose(): Promise<void> {
        if (this.stop) return this.stop;
        this.lifetime.abort();
        this.clearInput();
        this.phase = "disposed";
        this.pendingUI = undefined;
        this.stop = this.pending.then(async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                await Promise.race([
                    Promise.resolve().then(() => this.game.dispose()),
                    new Promise<never>((_, reject) => {
                        timer = setTimeout(
                            () => reject(new Error("RUNTIME_DISPOSE_TIMEOUT")),
                            this.options.timeoutMs ?? 30000
                        );
                    }),
                ]);
            } finally {
                clearTimeout(timer);
            }
        });
        return this.stop;
    }
}

export interface Scenario {
    version: 1;
    /**
     * The visit the check stages before the steps run. Defaults: a lobby
     * arrival when game.json says `arrival.walkable`, else direct; no party.
     */
    enter?: { arrival?: "lobby" | "direct"; party?: number };
    steps: Array<
        | { type: "action"; action: string; value?: number }
        | { type: "wait"; frames: number }
        | {
              type: "waitUntil";
              key: string;
              equals: string | number | boolean;
              maxFrames: number;
          }
        | { type: "assert"; key: string; equals: string | number | boolean }
    >;
}
/** Runs the creator flow plus mandatory host-owned lifecycle assertions. */
export async function runScenario(
    session: RuntimeSession,
    scenario: Scenario,
    frame: () => Promise<void>,
    /** How an action step reaches the game; device checks press real controls here. */
    act: (action: string, value: number) => Promise<void> | void = (
        action,
        value
    ) => session.action(action, value)
): Promise<void> {
    if (session.phase !== "entered") throw new Error("RUNTIME_NOT_READY");
    if (
        scenario.version !== 1 ||
        !Array.isArray(scenario.steps) ||
        scenario.steps.length < 1 ||
        scenario.steps.length > 128
    )
        throw new Error("SCENARIO_INVALID");
    for (const step of scenario.steps) {
        if (step.type === "action") await act(step.action, step.value ?? 1);
        else if (step.type === "wait") {
            if (
                !Number.isInteger(step.frames) ||
                step.frames < 1 ||
                step.frames > 600
            )
                throw new Error("SCENARIO_INVALID");
            for (let i = 0; i < step.frames; i++) {
                session.tick(1 / 60);
                await frame();
            }
        } else if (step.type === "waitUntil") {
            if (
                typeof step.key !== "string" ||
                !Number.isInteger(step.maxFrames) ||
                step.maxFrames < 1 ||
                step.maxFrames > 3600
            )
                throw new Error("SCENARIO_INVALID");
            let satisfied = false;
            for (let i = 0; i <= step.maxFrames; i++) {
                const state = session.inspect();
                if (
                    state &&
                    typeof state === "object" &&
                    !Array.isArray(state) &&
                    Object.hasOwn(state, step.key) &&
                    state[step.key] === step.equals
                ) {
                    satisfied = true;
                    break;
                }
                if (i === step.maxFrames) break;
                session.tick(1 / 60);
                await frame();
            }
            if (!satisfied) throw new Error(`SCENARIO_TIMEOUT:${step.key}`);
        } else if (step.type === "assert") {
            const state = session.inspect() as Record<string, Json>;
            if (
                !Object.hasOwn(state, step.key) ||
                state[step.key] !== step.equals
            )
                throw new Error(`SCENARIO_ASSERT:${step.key}`);
        } else throw new Error("SCENARIO_INVALID");
    }
    await session.suspend();
    const frames = session.frames;
    session.tick(1);
    if (session.frames !== frames) throw new Error("LIFECYCLE_SUSPEND_FAILED");
    await session.restore();
    session.tick(1 / 60);
    await frame();
    if (session.phase !== "entered" || session.frames !== frames + 1)
        throw new Error("LIFECYCLE_RESTORE_FAILED");
}

export * from "./keys.ts";
