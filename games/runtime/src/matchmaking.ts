/**
 * Matchmaking: gather the people in a game's room into a match, for the
 * whole game or for one part of it (a boat race inside a park).
 *
 *     const boats = createMatchmaker({ activity: "boats", min: 2, max: 5 });
 *     boats.on("change", (state) => drawLobby(state)); // who is in, time left
 *     boats.on("start", ({ members, seed }) => startRace(members, seed));
 *     boats.on("end", ({ why, result }) => showResults(why, result));
 *     boats.on("data", ({ from, kind, data }) => applyPacket(from, data));
 *     boats.join(); // sit at the table gathering now, or open one
 *     // every frame:
 *     boats.channel.state(myBoat); // newest wins
 *     boats.update(); // paces the channel
 *
 * The room's server runs the countdown and starts the match, so everyone
 * sees the same count and the same start (tables.ts holds the rules). The
 * first to join opens a table; the countdown is the game's (15 seconds
 * unless it says otherwise); a full table starts early; a table that never
 * reaches `min` ends with why "alone", which is the cue to play solo.
 * Leave out `activity` to match for the game itself.
 *
 * Outside a room (a game opened alone, `oncyber dev`, a test) the same
 * rules run in memory: joining gathers a table of one, which ends "alone"
 * unless `min` is 1. A game written against this behaves the same in both.
 *
 * Messages (`oncyber:game:<kind>`): game to page `table` ({ op, ... }) and
 * `table-data` ({ data, to? }); page to game `table` ({ state }),
 * `table-data` ({ from, data }) and `table-limit` ({ dropped }).
 */
import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";
import { createMatchChannel, type MatchPacket } from "./match.ts";
import {
    MatchTables,
    readTableDisplay,
    readTableOptions,
    type TableEndReason,
    type TableMail,
    type TableRefusal,
} from "./tables.ts";

export interface MatchmakerOptions {
    /** A part of the game ("boats"); leave out for the game itself. */
    activity?: string;
    /** Fewest players a match starts with. Default 2. */
    min?: number;
    /** Most players at the table, up to 8. Default 8. */
    max?: number;
    /** Seconds from the first join to the start. Default 15. */
    countdown?: number;
    /** Let another table gather while one plays. Default false. */
    parallel?: boolean;
    /**
     * Wait for `min` players with no time limit, then start: a seat at a
     * chess board. `countdown` is not used. Default false.
     */
    open?: boolean;
    /**
     * Put the players of a match in one voice group while it plays: they
     * hear each other clearly wherever they are, others as a murmur
     * (`"group"`), or nobody else at all (`"private"`). Default: none.
     */
    voice?: "group" | "private";
    /** How long to wait for the page before playing on alone, ms. */
    patience?: number;
    /** Where requests go; the page by default, or a local room. */
    transport?: TableTransport;
    now?: () => number;
}
export interface MatchPlayer {
    /** Stable for the visit: key scores and lanes by it. */
    id: string;
    /** Their id among `peers`, "" while away. */
    session: string;
    name: string;
    pfp: string;
    avatarUrl: string;
    state: "here" | "away";
    order: number;
}
export interface MatchWaiting {
    count: number;
    max: number;
    names: string[];
    /** Local time (the matchmaker's clock, ms) the countdown ends. */
    startsAt: number;
    /** They are waiting for players, with no countdown running. */
    open: boolean;
}
export interface MatchmakerState {
    /** "idle": not at a table. "gathering": counting down. "playing". */
    phase: "idle" | "gathering" | "playing";
    /** False until the room has answered, and after it stops answering. */
    online: boolean;
    table: string;
    members: MatchPlayer[];
    self: string;
    host: string;
    isHost: boolean;
    min: number;
    max: number;
    /** The same number for every player of this match; 0 before it starts. */
    seed: number;
    /** Local time (ms) the countdown ends; 0 unless gathering. */
    startsAt: number;
    /** Gathering with no countdown: waiting until enough players sit. */
    open: boolean;
    /** Local time (ms) the match started; 0 unless playing. */
    startedAt: number;
    /** While idle: the table others are gathering at, if any. */
    waiting: MatchWaiting | null;
    /** While idle: how many are playing this activity now. */
    playing: number;
    /** While idle: a match is on and no new table can gather yet. */
    busy: boolean;
    /** While idle: the host's optional public snapshot for this activity. */
    display?: { table: string; value: string };
}
export type MatchEndReason = TableEndReason | "offline";
type Handlers = {
    change: (state: MatchmakerState) => void;
    start: (state: MatchmakerState) => void;
    end: (end: {
        why: MatchEndReason;
        result: unknown;
        members: MatchPlayer[];
    }) => void;
    refused: (refusal: { why: TableRefusal }) => void;
    data: (packet: MatchPacket) => void;
};
/** How a matchmaker reaches a room: the page, or a local one. */
export interface TableTransport {
    send(kind: "table" | "table-data", data: Record<string, unknown>): void;
    listen(
        handler: (kind: string, data: Record<string, unknown>) => void
    ): () => void;
    /** Called every frame; a local room keeps time here. */
    tick?(): void;
}

const text = (value: unknown, max: number) =>
    typeof value === "string" ? value.slice(0, max) : "";
const count = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
        ? value
        : 0;

function readPlayers(value: unknown): MatchPlayer[] {
    const out: MatchPlayer[] = [];
    if (!Array.isArray(value)) return out;
    for (const entry of value.slice(0, 8)) {
        const id = text(entry?.id, 64);
        if (!id || out.some((m) => m.id === id)) continue;
        out.push({
            id,
            session: text(entry?.session, 64),
            name: text(entry?.name, 24).trim() || "Player",
            pfp: text(entry?.pfp, 2048),
            avatarUrl: text(entry?.avatarUrl, 2048),
            state: entry?.state === "away" ? "away" : "here",
            order: count(entry?.order),
        });
    }
    return out.sort((a, b) => a.order - b.order);
}

/** How soon an unanswered first question is asked again, and the slowest. */
const SYNC_RETRY_MS = 1000;
const SYNC_RETRY_MAX_MS = 4000;

const IDLE: MatchmakerState = {
    phase: "idle",
    online: false,
    table: "",
    members: [],
    self: "",
    host: "",
    isHost: false,
    min: 2,
    max: 8,
    seed: 0,
    startsAt: 0,
    open: false,
    startedAt: 0,
    waiting: null,
    playing: 0,
    busy: false,
};

/** The page around the game, over `postMessage`. */
export function pageTables(scope: Window = window): TableTransport | null {
    const page = scope.parent;
    if (page === scope) return null;
    const origin = pageOrigin(scope.location);
    return {
        send(kind, data) {
            page.postMessage(
                { type: GAME_MESSAGE_PREFIX + kind, ...data },
                origin
            );
        },
        listen(handler) {
            const receive = (event: MessageEvent) => {
                if (event.source !== page || event.origin !== origin) return;
                const data = event.data ?? {};
                if (
                    typeof data.type === "string" &&
                    data.type.startsWith(GAME_MESSAGE_PREFIX)
                )
                    handler(data.type.slice(GAME_MESSAGE_PREFIX.length), data);
            };
            scope.addEventListener("message", receive);
            return () => scope.removeEventListener("message", receive);
        },
    };
}

/**
 * A room in memory that keeps the server's rules: for a game outside a
 * page, and for tests of two or more players. Each `connect` is one
 * player's transport.
 *
 *     const room = createLocalTables();
 *     const a = createMatchmaker({ transport: room.connect("Ada") });
 *     const b = createMatchmaker({ transport: room.connect("Bo") });
 */
export function createLocalTables(now: () => number = () => Date.now()) {
    const tables = new MatchTables();
    const ends = new Map<
        string,
        Set<(kind: string, data: Record<string, unknown>) => void>
    >();
    const sessions = new Map<TableTransport, string>();
    let next = 0;
    // A start handler can immediately display the opening position. Finish
    // delivering the current room update first, as the socket would.
    const batches: TableMail[] = [];
    const post = (mail: TableMail) => {
        if (!mail.length || batches.push(mail) > 1) return;
        try {
            for (const batch of batches)
                for (const [session, state] of batch)
                    for (const handler of [...(ends.get(session) ?? [])])
                        handler("table", { state });
        } finally {
            batches.length = 0;
        }
    };
    const tick = () =>
        post(tables.announce(tables.tick(now()), ends.keys(), now()));
    return {
        tables,
        /** Countdowns and drops; every matchmaker's `update` calls it. */
        tick,
        /** One player's end of the room. `id` keeps a seat across a drop. */
        connect(name = "Player", id = ""): TableTransport {
            const session = `local-${++next}`;
            ends.set(session, new Set());
            post(
                tables.announce(
                    tables.enter(session, id, { name, pfp: "", avatarUrl: "" }),
                    ends.keys(),
                    now()
                )
            );
            const transport: TableTransport = {
                tick,
                send(kind, data) {
                    if (!ends.has(session)) return;
                    if (kind === "table")
                        return post(
                            tables.request(session, data, ends.keys(), now())
                        );
                    const route = tables.recipients(session, text(data.to, 64));
                    if (!route || !Array.isArray(data.data)) return;
                    for (const to of route.sessions)
                        for (const handler of [...(ends.get(to) ?? [])])
                            handler("table-data", {
                                from: route.from,
                                data: data.data,
                            });
                },
                listen(handler) {
                    ends.get(session)?.add(handler);
                    return () => ends.get(session)?.delete(handler);
                },
            };
            sessions.set(transport, session);
            return transport;
        },
        /** A player's connection drops, or they leave the room on purpose. */
        disconnect(transport: TableTransport, consented = false) {
            const session = sessions.get(transport);
            if (!session || !ends.has(session)) return;
            sessions.delete(transport);
            ends.delete(session);
            post(
                tables.announce(
                    tables.exit(session, consented, now()),
                    ends.keys(),
                    now()
                )
            );
        },
    };
}

export function createMatchmaker(
    options: MatchmakerOptions = {},
    scope: Window | undefined = typeof window === "undefined"
        ? undefined
        : window
) {
    const now = options.now ?? (() => performance.now());
    const asked = readTableOptions(options) ?? readTableOptions({})!;
    const request = {
        activity: asked.activity,
        min: asked.min,
        max: asked.max,
        countdown: asked.countdownMs / 1000,
        parallel: asked.parallel,
        ...(asked.open ? { open: true } : {}),
    };
    const patience = options.patience ?? 2500;
    const paged =
        options.transport ?? (scope ? pageTables(scope) : null) ?? null;
    // Outside a page the same rules run here, for a table of one.
    const transport = paged ?? createLocalTables().connect("You");
    const listeners: { [K in keyof Handlers]?: Handlers[K][] } = {};
    const fire = <K extends keyof Handlers>(
        type: K,
        ...args: Parameters<Handlers[K]>
    ) => {
        for (const handler of [...(listeners[type] ?? [])])
            (handler as (...a: unknown[]) => void)(...args);
    };
    const channel = createMatchChannel({
        now,
        post: (packet, to) =>
            transport.send(
                "table-data",
                to ? { data: packet, to } : { data: packet }
            ),
    });
    let state: MatchmakerState = { ...IDLE, min: asked.min, max: asked.max };
    // When a join was asked and nothing has answered it yet.
    let askedAt: number | null = null;
    // Got up and the room has not yet said so: until it does, news of the
    // table left behind is not this player's, and a new join waits.
    let leaving = false;
    let rejoin = false;
    let parallel = asked.parallel;
    let disposed = false;
    // Until the room answers once, the first question is asked again: a
    // page still loading may not have been listening for it.
    let answered = false;
    let syncAt = now();
    let syncEvery = SYNC_RETRY_MS;

    function set(next: MatchmakerState) {
        const previous = state;
        state = next;
        if (JSON.stringify(previous) !== JSON.stringify(next))
            fire("change", next);
        if (options.voice) {
            const was = previous.phase === "playing",
                is = next.phase === "playing";
            if (is && (!was || previous.table !== next.table))
                transport.send("voice-group", {
                    id: `table:${asked.activity || "game"}:${next.table}`
                        .replace(/[^\w:.-]/g, "-")
                        .slice(0, 64),
                    mode: options.voice,
                });
            else if (was && !is) transport.send("voice-group", { id: null });
        }
        if (previous.phase !== "playing" && next.phase === "playing")
            fire("start", next);
    }

    function receive(kind: string, data: Record<string, any>) {
        if (kind === "table-data") {
            if (state.phase === "idle") return;
            const packet = channel.receive(data.from, data.data);
            if (packet && state.members.some((m) => m.id === packet.from))
                fire("data", packet);
            return;
        }
        if (kind === "table-limit") return channel.limited(data.dropped);
        if (kind !== "table") return;
        const message = data.state;
        if (!message || text(message.activity, 32) !== asked.activity) return;
        const time = now();
        // "No room yet" answers for the page, not for the room: keep
        // asking, slowly, until the room itself says where things stand.
        // The page asks again too when the room connects, but the room
        // drops requests past its rate, and nothing else would retry.
        if (message.offline !== true) answered = true;
        else if (answered || syncEvery < SYNC_RETRY_MAX_MS) {
            answered = false;
            syncAt = time;
            syncEvery = SYNC_RETRY_MAX_MS;
        }
        if (message.offline === true) {
            const was = state;
            set({ ...IDLE, min: asked.min, max: asked.max });
            if (was.phase !== "idle" || askedAt !== null) {
                askedAt = null;
                fire("end", {
                    why: "offline",
                    result: null,
                    members: was.members,
                });
            }
            return;
        }
        const members = readPlayers(message.members);
        const self = text(message.self, 64);
        if (message.phase === "gathering" || message.phase === "playing") {
            if (leaving) return;
            parallel = message.parallel === true || asked.parallel;
            askedAt = null;
            const before = state.members;
            // A returning player's packets start again from a low sequence.
            for (const member of members) {
                const old = before.find((m) => m.id === member.id);
                if (!old || (old.state === "away" && member.state === "here"))
                    channel.forget(member.id);
            }
            const playing = message.phase === "playing";
            const startedAt = time - count(message.elapsed);
            set({
                phase: message.phase,
                online: true,
                table: text(message.table, 32),
                members,
                self,
                host: text(message.host, 64),
                isHost: !!self && self === message.host,
                min: count(message.min) || asked.min,
                max: count(message.max) || asked.max,
                seed: playing ? count(message.seed) : 0,
                startsAt:
                    playing || message.open === true
                        ? 0
                        : time + count(message.startsIn),
                open: !playing && message.open === true,
                // Keep the first reading: later states only repeat it.
                startedAt: !playing
                    ? 0
                    : state.phase === "playing" && state.table === message.table
                    ? state.startedAt
                    : startedAt,
                waiting: null,
                playing: 0,
                busy: false,
            });
            return;
        }
        if (message.phase === "ended") {
            if (leaving) return;
            askedAt = null;
            const was = state;
            set({ ...IDLE, online: true, min: asked.min, max: asked.max });
            const reasons = ["finished", "alone", "timeout", "empty"];
            fire("end", {
                why: reasons.includes(message.why) ? message.why : "finished",
                result: message.result ?? null,
                members: members.length ? members : was.members,
            });
            return;
        }
        // "idle": what the rest of the room is doing with this activity.
        if (leaving) {
            leaving = false;
            if (rejoin) {
                rejoin = false;
                transport.send("table", { op: "join", ...request });
            }
        }
        const waiting = message.waiting;
        if (state.phase !== "idle" && !message.why) {
            // We believed we were seated and the room says otherwise.
            const was = state;
            set({ ...IDLE, online: true, min: asked.min, max: asked.max });
            fire("end", { why: "empty", result: null, members: was.members });
        }
        const display =
            message.phase === "idle" &&
            message.busy === true &&
            count(message.playing)
                ? readTableDisplay(message.display)
                : null;
        set({
            ...IDLE,
            online: true,
            min: asked.min,
            max: asked.max,
            ...(display ? { display } : {}),
            waiting:
                waiting && count(waiting.count) > 0
                    ? {
                          count: count(waiting.count),
                          max: count(waiting.max),
                          names: Array.isArray(waiting.names)
                              ? waiting.names
                                    .slice(0, 8)
                                    .map((n: unknown) => text(n, 24))
                              : [],
                          startsAt:
                              waiting.open === true
                                  ? 0
                                  : time + count(waiting.startsIn),
                          open: waiting.open === true,
                      }
                    : null,
            playing: count(message.playing),
            busy: message.busy === true,
        });
        const refusals = ["busy", "full", "limit", "invalid", "seated"];
        if (refusals.includes(message.why) && askedAt !== null) {
            askedAt = null;
            fire("refused", { why: message.why });
        }
    }

    const stop = transport.listen(receive);
    transport.send("table", { op: "sync", activity: asked.activity });

    return {
        get state() {
            return state;
        },
        /** True when a page (or a room passed in) carries the requests. */
        hosted: !!paged,
        channel,
        /** Whole seconds left on the countdown, own table or the one waiting. */
        secondsLeft() {
            const at =
                state.phase === "gathering"
                    ? state.startsAt
                    : state.waiting?.startsAt ?? 0;
            return at ? Math.max(0, Math.ceil((at - now()) / 1000)) : 0;
        },
        /** Milliseconds since the match started, on this player's clock. */
        elapsed() {
            return state.phase === "playing" ? now() - state.startedAt : 0;
        },
        on<K extends keyof Handlers>(type: K, handler: Handlers[K]) {
            (listeners[type] ??= [] as never).push(handler);
            return () => {
                const list = listeners[type] as Handlers[K][] | undefined;
                const at = list?.indexOf(handler) ?? -1;
                if (at >= 0) list!.splice(at, 1);
            };
        },
        /** Sit at the table gathering for this activity, or open one. */
        join() {
            if (state.phase !== "idle") return;
            askedAt = now();
            if (leaving) rejoin = true;
            else transport.send("table", { op: "join", ...request });
        },
        /** Get up: before the start, or out of a running match. */
        leave() {
            const asking = askedAt !== null;
            askedAt = null;
            rejoin = false;
            if (leaving || (state.phase === "idle" && !asking)) return;
            // Last words reach the table before the seat is given up.
            if (state.phase === "playing") channel.flush();
            leaving = true;
            set({
                ...IDLE,
                online: state.online,
                min: asked.min,
                max: asked.max,
            });
            transport.send("table", { op: "leave" });
        },
        /** The host starts now, once `min` players are in. */
        start() {
            if (state.phase === "gathering" && state.isHost)
                transport.send("table", { op: "start" });
        },
        /**
         * Publish only what everyone in the room may see. Call on a change
         * to a non-parallel table. True means sent, not acknowledged.
         */
        display(value: string) {
            if (
                disposed ||
                parallel ||
                !state.isHost ||
                state.phase !== "playing"
            )
                return false;
            const snapshot = readTableDisplay({ table: state.table, value });
            if (!snapshot) return false;
            transport.send("table", {
                op: "display",
                activity: asked.activity,
                ...snapshot,
            });
            return true;
        },
        /** The host ends the match for everyone with a small result. */
        end(result?: unknown) {
            if (state.phase !== "playing" || !state.isHost) return;
            // What the host said this frame goes out first: the room
            // carries nothing for a table that has ended.
            channel.flush();
            transport.send("table", { op: "end", result });
        },
        /** Call once per frame: paces the channel and keeps time. */
        update() {
            transport.tick?.();
            if (state.phase !== "idle") channel.pump();
            if (!answered && now() - syncAt >= syncEvery) {
                syncAt = now();
                syncEvery = Math.min(syncEvery * 2, SYNC_RETRY_MAX_MS);
                transport.send("table", {
                    op: "sync",
                    activity: asked.activity,
                });
            }
            // A page or room that never answers: play on alone.
            if (askedAt !== null && now() - askedAt > patience) {
                askedAt = null;
                const was = state;
                set({ ...IDLE, min: asked.min, max: asked.max });
                fire("end", {
                    why: "offline",
                    result: null,
                    members: was.members,
                });
            }
        },
        dispose() {
            disposed = true;
            if (state.phase === "playing") channel.flush();
            if (state.phase !== "idle")
                transport.send("table", { op: "leave" });
            stop();
        },
    };
}
export type Matchmaker = ReturnType<typeof createMatchmaker>;
