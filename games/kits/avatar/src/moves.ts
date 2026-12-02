/**
 * Moves on demand. A game says what its avatars must be able to do, in
 * words ("bowl underhand, the ball in the right hand"); the library
 * answers with the closest move anyone has made before, at once, and a
 * move made for this game replaces it when one is ready. Every move made
 * is kept, so each game makes the next one start faster.
 *
 * This file is the matching and the bookkeeping. It makes no network call
 * of its own: the game (or the page) gives it the catalogue, a way to
 * fetch a move's file and, optionally, a way to ask for a new one.
 */
import type { ClipData } from "./rig.ts";
import {
    checkKimodo,
    kimodoClip,
    kimodoMoments,
    readNpz,
    type KimodoBeat,
    type KimodoContacts,
    type KimodoMoment,
    type KimodoMomentSpec,
    type KimodoPin,
    type KimodoSwing,
} from "./kimodo.ts";

/** What a game asks for. */
export interface MoveRequest {
    /** The name the game plays it by (`motion.emote = name`). */
    name: string;
    /** The move in plain words, as a mocap label would put it. */
    prompt: string;
    /** Seconds, when it matters. */
    duration?: number;
    /** Where hands and feet must be, and when (the move's own space). */
    pins?: KimodoPin[];
    /**
     * What makes it this move and not another: where a hand or foot must
     * pass, in order ("right hand behind the hips", then "low and ahead").
     * Words alone are often not followed; a made move that misses a beat
     * is refused.
     */
    beats?: KimodoBeat[];
    /** Stretches between beats that must be one motion, with no pause. */
    swings?: KimodoSwing[];
    /**
     * Points in the move the game acts on (let go of the ball at
     * "release"). Each comes back with its time and the hand's velocity.
     */
    moments?: KimodoMomentSpec[];
    /**
     * A move is one action from a standing start; the walk up to it is the
     * walker's. A made move is refused when its first beat comes later than
     * `leadIn` seconds (default 1) or the body travels more than `travel`
     * metres (default 1.5). Raise `travel` for a move that is meant to
     * cover ground (a vault, a running leap).
     */
    leadIn?: number;
    travel?: number;
    /** The kind of game or setting: "bowling", "sports", "traversal". */
    tags?: string[];
}

/** One move in the library. */
export interface MoveEntry {
    id: string;
    prompt: string;
    tags?: string[];
    /** The move's file (a Kimodo .npz), relative to the catalogue. */
    file: string;
    duration: number;
    /** Games that kept it. A well-used move wins a close call. */
    uses?: number;
    /** The prompt's embedding, when the library was built with one. */
    vector?: number[];
}

export interface MoveCatalogue {
    version: 1;
    moves: MoveEntry[];
}

export interface MoveMatch {
    entry: MoveEntry;
    /** 0 nothing alike .. 1 the same request. */
    score: number;
}

// Words that say nothing about the motion.
const FILLER = new Set(
    "a an the of to and then with in on at by for from into onto their his her its it is are person someone avatar player character while as up".split(
        " "
    )
);
// Different words for one motion, folded to one.
const SAME: Record<string, string> = {
    throws: "throw",
    throwing: "throw",
    toss: "throw",
    tosses: "throw",
    lob: "throw",
    bowls: "bowl",
    bowling: "bowl",
    runs: "run",
    running: "run",
    sprint: "run",
    sprints: "run",
    jog: "run",
    walks: "walk",
    walking: "walk",
    steps: "step",
    jumps: "jump",
    jumping: "jump",
    leap: "jump",
    leaps: "jump",
    hop: "jump",
    climbs: "climb",
    climbing: "climb",
    mantle: "climb",
    mantles: "climb",
    vaults: "vault",
    hurdle: "vault",
    swings: "swing",
    swinging: "swing",
    hits: "hit",
    hitting: "hit",
    strike: "hit",
    strikes: "hit",
    smash: "hit",
    kicks: "kick",
    kicking: "kick",
    picks: "pick",
    grab: "pick",
    grabs: "pick",
    lifts: "lift",
    cheer: "celebrate",
    cheers: "celebrate",
    celebrates: "celebrate",
    celebrating: "celebrate",
    victory: "celebrate",
    sad: "disappointed",
    slump: "disappointed",
    slumps: "disappointed",
    serves: "serve",
    serving: "serve",
    hangs: "hang",
    hanging: "hang",
    sits: "sit",
    sitting: "sit",
    waves: "wave",
    waving: "wave",
    dances: "dance",
    dancing: "dance",
    hands: "hand",
    feet: "foot",
    arms: "arm",
    legs: "leg",
    forwards: "forward",
    backwards: "backward",
    back: "backward",
};

/** A request's words, reduced to the ones that carry the motion. */
export function moveWords(text: string): string[] {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w && !FILLER.has(w))
        .map((w) => SAME[w] ?? w);
}

function cosine(a: number[], b: number[]) {
    let dot = 0,
        la = 0,
        lb = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        la += a[i] * a[i];
        lb += b[i] * b[i];
    }
    return la && lb ? dot / Math.sqrt(la * lb) : 0;
}

/**
 * The library's moves closest to a request, best first. With embeddings
 * on both sides the match is by meaning; without, by the words that carry
 * the motion, so the kit works offline and in a test.
 */
export function matchMoves(
    request: MoveRequest & { vector?: number[] },
    catalogue: MoveCatalogue,
    limit = 3
): MoveMatch[] {
    const want = new Set(moveWords(request.prompt));
    const wantTags = new Set((request.tags ?? []).map((t) => t.toLowerCase()));
    const scored = catalogue.moves.map((entry) => {
        let score: number;
        if (request.vector && entry.vector?.length === request.vector.length)
            score = Math.max(0, cosine(request.vector, entry.vector));
        else {
            const have = new Set(moveWords(entry.prompt));
            let shared = 0;
            for (const w of want) if (have.has(w)) shared++;
            const all = new Set([...want, ...have]).size;
            score = all ? shared / all : 0;
        }
        // The same kind of game is a small push; a well-used move wins a tie.
        if ((entry.tags ?? []).some((t) => wantTags.has(t.toLowerCase())))
            score = Math.min(1, score + 0.08);
        if (
            request.duration &&
            Math.abs(entry.duration - request.duration) > request.duration
        )
            score *= 0.8;
        score += Math.min(entry.uses ?? 0, 50) * 0.0002;
        return { entry, score: Math.min(1, score) };
    });
    return scored
        .filter((m) => m.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
}

/** A move ready to play. */
export interface LoadedMove {
    name: string;
    clip: ClipData;
    contacts: KimodoContacts;
    /** The request's moments, found in this clip, by name. */
    moments: Record<string, KimodoMoment>;
    /** The library move it came from. */
    id: string;
    /** How close it was to what the game asked for (1 when made for it). */
    score: number;
    /** True when it was made for this request, not borrowed. */
    exact: boolean;
}

export interface MovesOptions {
    catalogue: MoveCatalogue;
    /** Fetch a move's file. */
    load(file: string): Promise<ArrayBuffer | Uint8Array>;
    /**
     * Ask for a new move (the page's generation service). Resolves with
     * the new library entry once it is made and has passed its checks, or
     * null when the service has none to give.
     */
    generate?(request: MoveRequest): Promise<MoveEntry | null>;
    /** At or over this, a library move is taken as the move itself. Default 0.8. */
    goodEnough?: number;
    /** Each move as it becomes playable: give it to `avatar.addClips`. */
    onMove(move: LoadedMove): void;
}

export interface Moves {
    /**
     * Ask for a game's moves. Resolves once each has something to play
     * (the closest library move); a better one made for the request
     * arrives later through `onMove`, under the same name.
     */
    need(requests: MoveRequest[]): Promise<LoadedMove[]>;
    /** Resolves when every asked-for move has settled on its final clip. */
    settled(): Promise<void>;
    /** Moves the library could not answer at all. */
    readonly missing: string[];
}

export function createMoves(options: MovesOptions): Moves {
    const goodEnough = options.goodEnough ?? 0.8;
    const files = new Map<string, Promise<ArrayBuffer | Uint8Array>>();
    const pending: Promise<unknown>[] = [];
    const missing: string[] = [];

    async function read(
        entry: MoveEntry,
        request: MoveRequest,
        score: number,
        exact: boolean,
        fresh = false
    ): Promise<LoadedMove | null> {
        let bytes = files.get(entry.file);
        if (!bytes) files.set(entry.file, (bytes = options.load(entry.file)));
        const npz = readNpz(await bytes);
        // A library move was checked when it was made; one made for these
        // pins is checked against them here, and refused if it misses.
        const report = checkKimodo(npz, {
            pins: exact ? request.pins : undefined,
            beats: fresh ? request.beats : undefined,
            swings: fresh ? request.swings : undefined,
            limits: fresh
                ? {
                      leadIn: request.leadIn ?? 1,
                      travel: request.travel ?? 1.5,
                  }
                : undefined,
        });
        if (!report.ok) {
            console.warn(`Move ${entry.id}: ${report.problems.join(" ")}`);
            return null;
        }
        const made = kimodoClip(npz, { name: request.name });
        return {
            name: request.name,
            clip: made.clip,
            contacts: made.contacts,
            moments: Object.fromEntries(
                kimodoMoments(npz, request.moments ?? [], made.fps).map((m) => [
                    m.name,
                    m,
                ])
            ),
            id: entry.id,
            score,
            exact,
        };
    }

    return {
        missing,
        async need(requests) {
            const first = await Promise.all(
                requests.map(async (request) => {
                    const best = matchMoves(request, options.catalogue, 3);
                    let now: LoadedMove | null = null;
                    for (const match of best) {
                        now = await read(
                            match.entry,
                            request,
                            match.score,
                            match.score >= goodEnough && !request.pins?.length
                        ).catch(() => null);
                        if (now) break;
                    }
                    if (now) options.onMove(now);
                    else missing.push(request.name);
                    // Close enough is the move; otherwise ask for one.
                    if (options.generate && (!now || now.score < goodEnough)) {
                        pending.push(
                            options
                                .generate(request)
                                .then(async (entry) => {
                                    if (!entry) return;
                                    const made = await read(
                                        entry,
                                        request,
                                        1,
                                        true,
                                        true
                                    );
                                    if (!made) return;
                                    const at = missing.indexOf(request.name);
                                    if (at >= 0) missing.splice(at, 1);
                                    options.onMove(made);
                                })
                                .catch((error) =>
                                    console.warn(
                                        `Move ${request.name} was not made:`,
                                        error
                                    )
                                )
                        );
                    }
                    return now;
                })
            );
            return first.filter((m): m is LoadedMove => !!m);
        },
        async settled() {
            while (pending.length) await pending.shift();
        },
    };
}

/** One stretch of a move and how fast to play it. */
export interface MovePace {
    /**
     * Where the stretch ends: one of the move's moments by name
     * ("release"), or seconds into the move. Leave it out on the last
     * stretch: it runs to the end.
     */
    to?: string | number;
    /** 1 as made, 2 twice as fast, 0.5 half speed. */
    speed: number;
}

export interface PacedMove {
    clip: ClipData;
    contacts: KimodoContacts;
    /** The moments at their new times, velocities scaled by the pace there. */
    moments: Record<string, KimodoMoment>;
    /** A time in the move as made, in the paced move. */
    at(time: number): number;
}

/**
 * The same move at the pace the game needs: a hard bowl swings through
 * faster than a soft one, a big serve takes longer to wind up and then
 * whips. Each stretch plays at its own speed, the speed easing from one
 * to the next (over `blend` seconds, default 0.12) so the body never
 * jolts. The moments move with it: let go at `moments.release.time`, with
 * its `velocity`, and a faster swing throws a faster ball.
 */
export function paceMove(
    move: Pick<LoadedMove, "clip" | "contacts" | "moments">,
    paces: MovePace[],
    options: { name?: string; blend?: number } = {}
): PacedMove {
    const duration = move.clip.duration;
    const blend = Math.max(0, options.blend ?? 0.12);
    // Stretch ends in the move's own time, in order.
    const ends: number[] = [];
    const speeds: number[] = [];
    for (const pace of paces) {
        let end = duration;
        if (typeof pace.to === "number") end = pace.to;
        else if (typeof pace.to === "string") {
            const moment = move.moments[pace.to];
            if (!moment)
                throw new Error(`paceMove: the move has no "${pace.to}".`);
            end = moment.time;
        }
        end = Math.min(duration, Math.max(ends.at(-1) ?? 0, end));
        ends.push(end);
        speeds.push(Math.min(8, Math.max(0.1, pace.speed || 1)));
    }
    if (!ends.length || ends.at(-1)! < duration) {
        ends.push(duration);
        speeds.push(1);
    }
    const speedAt = (t: number) => {
        let i = 0;
        while (i < ends.length - 1 && t >= ends[i]) i++;
        let speed = speeds[i];
        // Ease across the nearer boundary, half the blend on each side.
        const half = blend / 2;
        if (half > 0) {
            if (i > 0 && t - ends[i - 1] < half) {
                const k = 0.5 + (t - ends[i - 1]) / blend;
                speed = speeds[i - 1] + (speeds[i] - speeds[i - 1]) * k;
            } else if (i < ends.length - 1 && ends[i] - t < half) {
                const k = 0.5 - (ends[i] - t) / blend;
                speed = speeds[i] + (speeds[i + 1] - speeds[i]) * k;
            }
        }
        return speed;
    };
    // New time = the time spent getting there: the sum of dt / speed.
    const STEP = 1 / 240;
    const count = Math.max(1, Math.ceil(duration / STEP));
    const dt = duration / count;
    const table = new Float64Array(count + 1);
    for (let i = 0; i < count; i++)
        table[i + 1] = table[i] + dt / speedAt((i + 0.5) * dt);
    const at = (time: number) => {
        const x = Math.min(count, Math.max(0, time / dt));
        const i = Math.min(count - 1, Math.floor(x));
        return table[i] + (table[i + 1] - table[i]) * (x - i);
    };
    const moments: Record<string, KimodoMoment> = {};
    for (const [name, m] of Object.entries(move.moments)) {
        const speed = speedAt(m.time);
        moments[name] = {
            ...m,
            time: at(m.time),
            velocity: [
                m.velocity[0] * speed,
                m.velocity[1] * speed,
                m.velocity[2] * speed,
            ],
        };
    }
    // Contacts are shares of the move (0 its start .. 1 its end).
    const share = (x: number) => at(x * duration) / table[count];
    const ranges = (list: Array<[number, number]>) =>
        list.map(([a, b]) => [share(a), share(b)] as [number, number]);
    return {
        clip: {
            name: options.name ?? move.clip.name,
            duration: table[count],
            tracks: move.clip.tracks.map((track) => ({
                name: track.name,
                times: track.times.map(at),
                values: track.values,
            })),
        },
        contacts: {
            left: ranges(move.contacts.left),
            right: ranges(move.contacts.right),
        },
        moments,
        at,
    };
}
