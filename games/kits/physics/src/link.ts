/**
 * The game's end of physics the party's room steps on the multiplayer
 * server. No engine here: this only carries messages. The bodies are made,
 * stepped and drawn with the physics kit (`@oncyber/kit-physics`, its
 * `followServer` keeps the frame's copy on the server's state). See
 * docs/games/physics.md. Import it as `@oncyber/kit-physics/link`.
 *
 *     const server = connectServerPhysics();
 *     // At an explicit round start, once, by the online host.
 *     if (link.roster.online && link.roster.self === link.roster.host) server.scene(SCENE);
 *     server.on((message) => {
 *         if (message.op === "scene") copy = startCopy(message.scene);
 *         if (message.op === "state") follow.apply(message);
 *     });
 *     server.push("ball", [0, 4, 2]);
 *
 * Messages (`oncyber:game:<kind>`): game to page `physics` ({ op: "scene",
 * scene } | { op: "push", id, impulse, at? } | { op: "move", id, position,
 * rotation? } | { op: "stop" }); page to game `physics-state` ({ message }:
 * the room's { op: "scene" | "state" | "stop" | "refused", ... }).
 *
 * Only a party's room steps physics. available means embedded. Check the
 * online roster for authority and wait for a scene before sending inputs.
 */
/**
 * The games contract's prefix (games/runtime/src/contract.ts); a kit
 * imports nothing from the runtime, and the kit's tests hold the two equal.
 */
export const GAME_MESSAGE_PREFIX = "oncyber:game:";

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];

export interface ServerPhysicsMessage {
    op: "scene" | "state" | "stop" | "refused";
    version?: number;
    tick?: number;
    scene?: unknown;
    handles?: number[];
    state?: unknown;
    contacts?: [string, string, number][];
    why?: string;
}

/**
 * The page's origin: the frame address's own, or, for a dev frame served
 * from loopback, the one the page names in it (as the runtime's
 * pageOrigin.ts, kept here so the kit stands alone).
 */
function pageOrigin(location: Location): string {
    if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname))
        return location.origin;
    const named = new URLSearchParams(location.hash.replace(/^#/, "")).get(
        "oncyber-page"
    );
    try {
        if (named && new URL(named).origin === named) return named;
    } catch {
        // Not an address: the frame's own stands.
    }
    return location.origin;
}

export function connectServerPhysics(scope: Window = window) {
    const page = scope.parent;
    const embedded = page !== scope;
    const origin = pageOrigin(scope.location);
    const listeners = new Set<(message: ServerPhysicsMessage) => void>();
    const post = (data: object) => {
        if (embedded)
            page.postMessage(
                { type: `${GAME_MESSAGE_PREFIX}physics`, ...data },
                origin
            );
    };
    function receive(event: MessageEvent) {
        if (event.source !== page || event.origin !== origin) return;
        const data = event.data ?? {};
        if (data.type !== `${GAME_MESSAGE_PREFIX}physics-state`) return;
        const message = data.message;
        if (!message || typeof message.op !== "string") return;
        for (const listen of listeners) listen(message);
    }
    scope.addEventListener("message", receive);
    return {
        /** False outside a page; the room answers only in a party. */
        available: embedded,
        /** Ask the page for the current scene after loading. Never starts a round. */
        sync() {
            post({ op: "sync" });
        },
        /** The party's host sets the scene (the kit's SceneSpec); anyone else is refused. */
        scene(scene: unknown) {
            post({ op: "scene", scene });
        },
        /** An impulse on a body, by its id, at a point of the world or its centre. */
        push(id: string, impulse: Vec3, at?: Vec3) {
            post(
                at
                    ? { op: "push", id, impulse, at }
                    : { op: "push", id, impulse }
            );
        },
        /** A kinematic body (a paddle, a door) to this place by the next step. */
        move(id: string, position: Vec3, rotation?: Quat) {
            post(
                rotation
                    ? { op: "move", id, position, rotation }
                    : { op: "move", id, position }
            );
        },
        /** The host ends it for everyone. */
        stop() {
            post({ op: "stop" });
        },
        on(listen: (message: ServerPhysicsMessage) => void) {
            listeners.add(listen);
            return () => listeners.delete(listen);
        },
        dispose() {
            listeners.clear();
            scope.removeEventListener("message", receive);
        },
    };
}
export type ServerPhysicsLink = ReturnType<typeof connectServerPhysics>;
