/**
 * A game's whole contact with chat and voice. The page owns both: it keeps
 * the visitor's lobby chat and microphone running in the game's room, or the
 * party's room, with the game doing nothing. A game never builds its own.
 *
 * A game may do two things, both optional:
 *  - say where voices come from (`setPoses`), when the visitor hears from
 *    somewhere other than their room pose, or players stand where the room
 *    doesn't know (a seat, a court, a vehicle);
 *  - show who is talking (`onTalking`, `isTalking`).
 *
 * Player ids are room ids: the ones in the page's `peers` and `self`.
 * See docs/games/voice-chat.md.
 */
export interface VoicePoint {
    x: number;
    y: number;
    z: number;
}
/** Where the visitor hears from, usually the camera; `h` is its heading in radians. */
export interface VoiceListener extends VoicePoint {
    h?: number;
}
export interface VoicePlayer extends VoicePoint {
    id: string;
}
export interface VoicePort {
    /** Post one message to the page. */
    post(message: object): void;
    /** Hear the page's messages; returns how to stop. */
    listen(handler: (data: unknown) => void): () => void;
}

/**
 * A part of the game's space where voice works differently (see
 * docs/games/voice-chat.md):
 *  - `group`: everyone inside hears each other at full volume, whatever the
 *    distance; people outside hear them as a murmur, and the other way round;
 *  - `stage`: speakers a moderator picks reach everyone inside;
 *  - `open`: only a name, shown to visitors.
 * A private group has no shape: use `joinGroup(id, "private")`.
 */
export interface VoiceArea {
    id: string;
    mode: "group" | "stage" | "open";
    shape:
        | { kind: "circle"; x: number; z: number; r: number }
        | { kind: "box"; x: number; z: number; w: number; d: number };
}
/** What the page says about the visitor's voice: their area and who they hear. */
export interface VoicePlanInfo {
    area: { id: string; mode: string; count: number } | null;
    /** Room ids of everyone the visitor hears now. */
    hearing: string[];
}
/** A room keeps at most this many areas. */
export const VOICE_AREAS_MAX = 32;
const AREA_ID = /^[\w:.-]{1,64}$/;

/** The page reads at most this many players from one message. */
export const VOICE_PLAYERS_MAX = 64;
/** Poses go to the page at most this often, however often they are set. */
export const VOICE_INTERVAL_MS = 100;

const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);
const round = (value: number) => Math.round(value * 100) / 100;

/** The `<id>:voice` message, or null when the listener is not a position. */
export function voiceMessage(
    gameId: string,
    listener: VoiceListener,
    players: Iterable<VoicePlayer>
) {
    if (
        !listener ||
        !finite(listener.x) ||
        !finite(listener.y) ||
        !finite(listener.z)
    )
        return null;
    const list: VoicePlayer[] = [];
    for (const player of players) {
        if (list.length >= VOICE_PLAYERS_MAX) break;
        if (
            typeof player?.id !== "string" ||
            !player.id ||
            !finite(player.x) ||
            !finite(player.y) ||
            !finite(player.z)
        )
            continue;
        list.push({
            id: player.id,
            x: round(player.x),
            y: round(player.y),
            z: round(player.z),
        });
    }
    return {
        type: `${gameId}:voice`,
        listener: {
            x: round(listener.x),
            y: round(listener.y),
            z: round(listener.z),
            h: finite(listener.h) ? round(listener.h) : 0,
        },
        players: list,
    };
}

/** Areas that are safe to send; anything malformed is left out. */
export function cleanAreas(areas: Iterable<VoiceArea>): VoiceArea[] {
    const out: VoiceArea[] = [];
    const ids = new Set<string>();
    for (const area of areas) {
        if (out.length >= VOICE_AREAS_MAX) break;
        if (
            !area ||
            typeof area.id !== "string" ||
            !AREA_ID.test(area.id) ||
            ids.has(area.id) ||
            !["group", "stage", "open"].includes(area.mode)
        )
            continue;
        const s = area.shape;
        const form = s?.kind;
        let shape: VoiceArea["shape"] | null = null;
        if (form === "circle" && finite(s.x) && finite(s.z) && s.r > 0)
            shape = {
                kind: "circle",
                x: round(s.x),
                z: round(s.z),
                r: round(s.r),
            };
        else if (
            form === "box" &&
            finite(s.x) &&
            finite(s.z) &&
            s.w > 0 &&
            s.d > 0
        )
            shape = {
                kind: "box",
                x: round(s.x),
                z: round(s.z),
                w: round(s.w),
                d: round(s.d),
            };
        if (!shape) continue;
        ids.add(area.id);
        out.push({ id: area.id, mode: area.mode, shape });
    }
    return out;
}

/** The plan in a `<id>:voice-plan` message, or null when it is another message. */
export function readVoicePlan(gameId: string, data: any): VoicePlanInfo | null {
    if (data?.type !== `${gameId}:voice-plan` || !Array.isArray(data.hearing))
        return null;
    const a = data.area;
    return {
        area:
            a && typeof a.id === "string" && typeof a.mode === "string"
                ? {
                      id: a.id.slice(0, 64),
                      mode: a.mode,
                      count: finite(a.count) ? a.count : 0,
                  }
                : null,
        hearing: data.hearing
            .filter((id: unknown) => typeof id === "string" && id)
            .slice(0, 256)
            .map((id: string) => id.slice(0, 64)),
    };
}

/** The room ids in a `<id>:talking` message, or null when it is another message. */
export function readTalking(
    gameId: string,
    data: any
): { ids: string[]; self: boolean } | null {
    if (data?.type !== `${gameId}:talking` || !Array.isArray(data.ids))
        return null;
    return {
        ids: data.ids
            .filter((id: unknown) => typeof id === "string" && id)
            .slice(0, VOICE_PLAYERS_MAX + 1)
            .map((id: string) => id.slice(0, 64)),
        self: data.self === true,
    };
}

function windowPort(): VoicePort {
    return {
        post: (message) => {
            if (window.parent !== window)
                window.parent.postMessage(message, "*");
        },
        listen: (handler) => {
            const receive = (event: MessageEvent) => {
                if (event.source === window.parent) handler(event.data);
            };
            window.addEventListener("message", receive);
            return () => window.removeEventListener("message", receive);
        },
    };
}

export function connectVoice(
    gameId: string,
    options: { port?: VoicePort; now?: () => number } = {}
) {
    const port = options.port ?? windowPort();
    const now = options.now ?? (() => performance.now());
    const listeners = new Set<(ids: string[], self: boolean) => void>();
    const planListeners = new Set<(plan: VoicePlanInfo) => void>();
    let talking = new Set<string>(),
        self = false,
        sentAt = -Infinity,
        disposed = false,
        plan: VoicePlanInfo | null = null,
        areasSent = "",
        groupSent: string | undefined;
    const stop = port.listen((data) => {
        const nextPlan = readVoicePlan(gameId, data);
        if (nextPlan && !disposed) {
            plan = nextPlan;
            for (const listener of [...planListeners]) listener(nextPlan);
            return;
        }
        const next = readTalking(gameId, data);
        if (!next || disposed) return;
        talking = new Set(next.ids);
        self = next.self;
        for (const listener of [...listeners])
            listener(next.ids.slice(), next.self);
    });
    return {
        /**
         * Where the visitor hears from and where each player's voice comes
         * from. Call it as often as you like (every frame is fine); a player
         * left out keeps the room's own rule. Returns true when it was sent.
         */
        setPoses(listener: VoiceListener, players: Iterable<VoicePlayer> = []) {
            const at = now();
            if (disposed || at - sentAt < VOICE_INTERVAL_MS) return false;
            const message = voiceMessage(gameId, listener, players);
            if (!message) return false;
            sentAt = at;
            port.post(message);
            return true;
        },
        /**
         * Marks the game's voice areas (a bench, a stage, a café). Send the
         * same list from every visitor; sending it again only goes out when
         * it changed. An empty list clears them.
         */
        setAreas(areas: Iterable<VoiceArea>) {
            if (disposed) return false;
            const list = cleanAreas(areas);
            const text = JSON.stringify(list);
            if (text === areasSent) return false;
            areasSent = text;
            port.post({ type: `${gameId}:voice-areas`, areas: list });
            return true;
        },
        /**
         * Puts the visitor in a voice group wherever they stand (a boat's
         * crew, a chess pair, a team); null leaves it. A `private` group
         * hears nobody else, and nobody else hears it.
         */
        joinGroup(id: string | null, mode: "group" | "private" = "group") {
            if (disposed) return false;
            const valid =
                id === null || (typeof id === "string" && AREA_ID.test(id));
            if (!valid) return false;
            const key = id === null ? "" : `${mode}:${id}`;
            if (key === groupSent) return false;
            groupSent = key;
            port.post({ type: `${gameId}:voice-group`, id, mode });
            return true;
        },
        /** Called with the visitor's voice area and who they hear, when either changes. */
        onPlan(listener: (plan: VoicePlanInfo) => void) {
            planListeners.add(listener);
            if (plan) listener(plan);
            return () => {
                planListeners.delete(listener);
            };
        },
        /** The visitor's voice area and who they hear, once the page has said. */
        get plan() {
            return plan;
        },
        /** Called with the room ids of everyone talking whenever that changes. */
        onTalking(listener: (ids: string[], self: boolean) => void) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        isTalking: (id: string) => talking.has(id),
        /** True while the visitor's own microphone picks up their voice. */
        get selfTalking() {
            return self;
        },
        get talking() {
            return [...talking];
        },
        dispose() {
            disposed = true;
            listeners.clear();
            planListeners.clear();
            talking.clear();
            self = false;
            stop();
        },
    };
}
