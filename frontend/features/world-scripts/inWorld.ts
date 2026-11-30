/**
 * A world script run in the world's own frame, beside the scene.
 *
 * Where worlds are framed (docs/plans/framed-worlds.md) the world is a
 * document on a host of its own, with no account, no session and no
 * wallet: that frame is already the sandbox. A script there runs on the
 * world's thread, and a thing it has made is placed by writing to the
 * scene: `thing.position.x = 3` moves the mesh, with nothing copied,
 * compared or sent (sdk.ts, bindThing). What is not a place (a new thing,
 * a colour, a HUD line, a sound) still goes through the host's checks as a
 * request (./host.ts, ./protocol.ts), as from a worker, but by reference
 * and within the same frame.
 *
 * Unframed, the world runs in the signed-in page, and a script runs as it
 * always did: in an opaque frame and a worker (./version.ts, FrameVersion).
 *
 * What a script is given here is what it is given in the worker: the SDK's
 * names. The world's globals are out of its sight (`scriptScope`), the
 * ways to compile code from text are closed (`closeCodeFromText`), and a
 * source that asks for a module is refused (`refusedSource`). A script
 * stuck in a loop freezes the world's thread, which no code on that thread
 * can stop: the page sees the world go silent and loads it again, and the
 * world, loading, skips the script that was running when it froze
 * (./frozen.ts).
 */
import { WORLD_SCRIPT_SDK, wrapUserSource } from "./sdk";
import { ScriptVersion } from "./version";
import { enteringScript, leftScript } from "./frozen";

/**
 * What a script in the world's frame may name besides the SDK's own:
 * the language's own objects. Not the page (`window`, `document`), the
 * network, timers that outlive a version (`wait` and `every` are the
 * script's), or ways to run text as code.
 */
export const SCRIPT_SCOPE_NAMES = [
    "Math",
    "JSON",
    "Object",
    "Array",
    "String",
    "Number",
    "Boolean",
    "Symbol",
    "Promise",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet",
    "Date",
    "RegExp",
    "Error",
    "TypeError",
    "RangeError",
    "SyntaxError",
    "ReferenceError",
    "parseInt",
    "parseFloat",
    "isNaN",
    "isFinite",
    "NaN",
    "Infinity",
    "undefined",
    "Float32Array",
    "Float64Array",
    "Int32Array",
    "Uint8Array",
    "Uint16Array",
    "Uint32Array",
] as const;

/**
 * The scope a script's text is evaluated in: every name it does not
 * declare itself resolves here, and here has only the SDK's `self` and the
 * names above. Anything else (`window`, `fetch`, `globalThis`, `eval`,
 * `setTimeout`) is undefined to it.
 */
export function scriptScope(self: object) {
    return new Proxy(Object.create(null), {
        // Every name but the one the given names are read from.
        has: (_target, name) => name !== GIVEN,
        get: (_target, name) => (name === "self" ? self : undefined),
        // A sloppy assignment to an undeclared name lands here, not on the
        // world's window, and is gone.
        set: () => true,
        deleteProperty: () => false,
        defineProperty: () => false,
    });
}

/** The name the given names are read from as the script's code starts. */
const GIVEN = "__oncyberGiven";

/**
 * The names above, declared where the script's code is: they are found
 * there, as fast as any local, and never looked up in the scope. The
 * scope is consulted only for a name the code does not have, and answers
 * undefined.
 */
function givenNames(global: any = globalThis) {
    const given: Record<string, unknown> = {};
    for (const name of SCRIPT_SCOPE_NAMES) given[name] = global[name];
    return given;
}
const declareGiven = () =>
    SCRIPT_SCOPE_NAMES.filter((name) => name !== "undefined")
        .map((name) => `${name} = ${GIVEN}.${name}`)
        .join(", ");

const FUNCTION_KINDS = [
    "(function(){})",
    "(async function(){})",
    "(function*(){})",
    "(async function*(){})",
];

/**
 * A function's `constructor` compiles text into code in the world's global
 * scope, past the script's: `(() => {}).constructor("return fetch")()`.
 * Once a script runs in the world, each kind of function's constructor
 * (plain, async, generator, async generator) is one that refuses, under the
 * same name. The world's own `Function`, called by its name, is untouched;
 * a script cannot name it.
 */
let codeFromTextClosed = false;
export function closeCodeFromText(global: any = globalThis) {
    if (codeFromTextClosed && global === globalThis) return;
    for (const kind of FUNCTION_KINDS) {
        let prototype: any;
        try {
            // Each kind's prototype, from a function of that kind.
            prototype = Object.getPrototypeOf(global.eval(kind));
        } catch {
            continue;
        }
        const own = prototype?.constructor;
        if (!own || own.__closed) continue;
        const closed = function () {
            throw new TypeError("A world script cannot compile code.");
        };
        Object.defineProperty(closed, "name", { value: own.name });
        Object.defineProperty(closed, "__closed", { value: true });
        closed.prototype = prototype;
        try {
            Object.defineProperty(prototype, "constructor", {
                value: closed,
                writable: false,
                enumerable: false,
                configurable: false,
            });
        } catch {
            // Already locked by someone else: nothing to close here.
        }
    }
    if (global === globalThis) codeFromTextClosed = true;
}

/**
 * Why a source cannot run in the world's frame, or null. `import` is the
 * one way to fetch code that no scope hides: it is syntax, not a name.
 */
export function refusedSource(source: string): string | null {
    return /\bimport\b/.test(source)
        ? 'A world script cannot use "import": it runs without modules.'
        : null;
}

/**
 * The SDK and the wrapped script, as one function of the scope: the
 * script's code is strict (its wrapper says so), and the `with` around it
 * is where its free names are looked up.
 */
export function compileInWorld(source: string) {
    return compileScoped(WORLD_SCRIPT_SDK + "\n" + wrapUserSource(source));
}

/** Any code, compiled as a script's is: strict, in the scope, given names. */
export function compileScoped(code: string) {
    const body =
        "with (__scope) { return (function () {\n" +
        '"use strict";\n' +
        `var ${declareGiven()}, undefined = void 0;\n` +
        code +
        "\n}); }";
    // eslint-disable-next-line no-new-func
    const compiled = new Function("__scope", GIVEN, body);
    return (scope: object) => compiled(scope, givenNames()) as () => unknown;
}

/** A thing's place in the scene, as the SDK binds it (sdk.ts). */
export interface ThingPlace {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
}

interface ScriptSelf {
    postMessage(message: unknown): void;
    onmessage: ((event: { data: unknown }) => void) | null;
    __defineScript?: unknown;
    __bindThing?: (id: string, place: ThingPlace) => void;
}

/**
 * One version of a script, run in this document. Messages go both ways by
 * reference, within the call: a frame sent is answered before `send`
 * returns, so what a script did shows in the frame it did it in.
 */
export class InWorldVersion extends ScriptVersion {
    private self: ScriptSelf | null = null;
    readonly binds = true;

    protected opened() {
        return Promise.resolve();
    }

    protected post(message: any) {
        if (message?.t === "boot") return this.open(message.start);
        if (message?.t === "stop") {
            this.self = null;
            return;
        }
        this.deliver(message);
    }

    protected shut() {
        this.self = null;
    }

    /** The thing `id` is in the scene now: it is placed by writing there. */
    bind(id: string, place: ThingPlace | null) {
        if (!place || this.closed) return;
        this.call(() => this.self?.__bindThing?.(id, place));
    }

    private open(start: unknown) {
        const refused = refusedSource(this.source);
        if (refused)
            return this.later({ t: "error", fatal: true, text: refused });
        const self: ScriptSelf = {
            postMessage: (message) => {
                if (!this.closed && this.self === self) this.receive(message);
            },
            onmessage: null,
        };
        let main: (() => void) | null = null;
        try {
            closeCodeFromText();
            main = compileInWorld(this.source)(scriptScope(self)) as () => void;
        } catch (error) {
            // It does not parse: as a worker that cannot start says so.
            return this.later({
                t: "error",
                fatal: true,
                text: String((error as Error)?.message || error).slice(0, 800),
            });
        }
        this.self = self;
        // The SDK and the script's own top level, then its start, a moment
        // after the host has asked: as from a worker, never inside the ask.
        void Promise.resolve().then(() => {
            if (this.closed || this.self !== self) return;
            const ran = this.call(() => main?.());
            if (!ran) return;
            this.deliver(start);
        });
    }

    /** One message to the script, answered within the call. */
    private deliver(message: unknown) {
        const self = this.self;
        if (!self?.onmessage) return;
        this.call(() => self.onmessage?.({ data: message }));
    }

    /**
     * Runs the script's code. While it runs the world says so (./frozen),
     * so a world that never comes back knows which script froze it. What it
     * throws past the SDK's own guard stops it, as a worker's error does.
     */
    private call(work: () => void) {
        enteringScript(this.source);
        try {
            work();
            return true;
        } catch (error) {
            this.receive({
                t: "error",
                fatal: true,
                text: String((error as Error)?.message || error).slice(0, 800),
            });
            return false;
        } finally {
            leftScript();
        }
    }

    private later(message: unknown) {
        void Promise.resolve().then(() => {
            if (!this.closed) this.receive(message);
        });
    }
}
