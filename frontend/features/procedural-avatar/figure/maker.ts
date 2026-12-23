import type { CharacterHair, FigureCharacter, HairLevelData } from "./cast";
import {
    createFigureMakerWorker,
    figureMakerVersion,
} from "./figureMakerWorkerFactory";
import {
    shapeKeyOf,
    styleFile,
    takeCharacter,
    takeHair,
    type MadeCharacter,
    type MadeHair,
} from "./make";
import type { MakeRequest } from "./makeWorker";
import type { FigureStyle } from "./style";

/**
 * Characters made to order, off the page's own thread. A maker is given a
 * figure's file once; asked for the character a style describes, it has
 * a worker make it (several at once, the most pressing first), and gives
 * the same character to everyone who asks for the same shape. What it
 * makes it keeps for the next visit, where the browser lets it and the
 * making has not changed since.
 *
 * A character's hair comes whole at first. Its coarser levels are made
 * when a cast first draws it that small; until one arrives, the nearest
 * level there is stands in for it.
 */
export interface FigureMakerOptions {
    /** How many workers at most: by the machine, if left out. */
    workers?: number;
    /**
     * Whether to keep what is made between visits: yes if left out,
     * wherever the making's version is known.
     */
    keep?: boolean;
}

export interface MakeOptions {
    /** The lower, the sooner: a distance, say. 0 if left out. */
    priority?: number;
}

/** What a maker has done: for showing, and for checking it. */
export interface FigureMakerCounts {
    /** Characters made, and of those how many came from an earlier visit. */
    made: number;
    kept: number;
    /** Milliseconds of making, on whichever thread. */
    ms: number;
    waiting: number;
}

export interface FigureMaker {
    /** The character a style describes: the same one for the same shape. */
    make(style: FigureStyle, options?: MakeOptions): Promise<FigureCharacter>;
    counts: FigureMakerCounts;
    dispose(): void;
}

/** A short name for a run of bytes: the same for the same bytes. */
function nameOf(bytes: Uint8Array) {
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (let i = 0; i < bytes.length; i++) {
        a = Math.imul(a ^ bytes[i], 0x01000193);
        b = Math.imul(b + bytes[i], 0x85ebca6b) ^ (b >>> 13);
    }
    return (a >>> 0).toString(16) + (b >>> 0).toString(16);
}

const STORE = "characters";
/** The most characters kept between visits: the oldest go first. */
const KEEP_MOST = 96;

/** What is kept between visits, or nothing where nothing can be. */
function openKept(): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
        try {
            if (typeof indexedDB === "undefined") return resolve(null);
            const opening = indexedDB.open("figure-characters", 1);
            opening.onupgradeneeded = () => {
                opening.result
                    .createObjectStore(STORE, { keyPath: "key" })
                    .createIndex("used", "used");
            };
            opening.onsuccess = () => resolve(opening.result);
            opening.onerror = () => resolve(null);
            opening.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

export function createFigureMaker(
    file: ArrayBuffer | Promise<ArrayBuffer>,
    options: FigureMakerOptions = {}
): FigureMaker {
    const counts: FigureMakerCounts = { made: 0, kept: 0, ms: 0, waiting: 0 };
    let most = Math.max(
        1,
        options.workers ??
            Math.min(
                4,
                (typeof navigator !== "undefined" &&
                    navigator.hardwareConcurrency) ||
                    2
            ) - 1
    );
    const bytes = Promise.resolve(file);
    let disposed = false;

    // --- Between visits: only where what was made then is what would be
    // made now, by the same making from the same file.
    const version = figureMakerVersion();
    const kept: Promise<{ db: IDBDatabase; under: string } | null> =
        options.keep === false || !version
            ? Promise.resolve(null)
            : Promise.all([openKept(), bytes]).then(([db, data]) =>
                  db
                      ? {
                            db,
                            under: `${nameOf(
                                new Uint8Array(data)
                            )} ${version} `,
                        }
                      : null
              );
    const recall = async (key: string): Promise<MadeCharacter | null> => {
        const store = await kept;
        if (!store) return null;
        return new Promise((resolve) => {
            try {
                const at = store.db
                    .transaction(STORE, "readwrite")
                    .objectStore(STORE);
                const asking = at.get(store.under + key);
                asking.onsuccess = () => {
                    const found = asking.result;
                    if (found) at.put({ ...found, used: Date.now() });
                    resolve(found ? (found.made as MadeCharacter) : null);
                };
                asking.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    };
    const remember = async (key: string, made: MadeCharacter) => {
        const store = await kept;
        if (!store) return;
        try {
            const at = store.db
                .transaction(STORE, "readwrite")
                .objectStore(STORE);
            at.put({ key: store.under + key, used: Date.now(), made });
            const counting = at.count();
            counting.onsuccess = () => {
                let over = counting.result - KEEP_MOST;
                if (over <= 0) return;
                const oldest = at.index("used").openCursor();
                oldest.onsuccess = () => {
                    const cursor = oldest.result;
                    if (!cursor || over-- <= 0) return;
                    cursor.delete();
                    cursor.continue();
                };
            };
        } catch {
            // Not kept: it will be made again.
        }
    };

    // --- The making: workers where there are any, the page itself where
    // there are none.
    interface Job {
        request: Omit<MakeRequest, "id">;
        priority: number;
        resolve: (made: MadeCharacter | { hair: MadeHair | null }) => void;
        reject: (error: Error) => void;
    }
    const waiting: Job[] = [];
    interface Hand {
        worker: Worker;
        job: Job | null;
        ready: Promise<void>;
    }
    const hands: Hand[] = [];
    let serial = 0;
    let inline: Promise<unknown> | null = null;
    const next = () =>
        waiting.length
            ? waiting.splice(
                  waiting.reduce(
                      (best, job, at) =>
                          job.priority < waiting[best].priority ? at : best,
                      0
                  ),
                  1
              )[0]
            : null;
    const give = (hand: Hand) => {
        if (hand.job || disposed) return;
        const job = next();
        counts.waiting = waiting.length;
        if (!job) return;
        hand.job = job;
        hand.ready.then(() =>
            hand.worker.postMessage({ id: ++serial, ...job.request })
        );
    };
    const hire = (): Hand | null => {
        let worker: Worker | null = null;
        try {
            worker = createFigureMakerWorker();
        } catch {
            worker = null;
        }
        if (!worker) return null;
        const hand: Hand = {
            worker,
            job: null,
            ready: bytes.then((data) => worker.postMessage({ file: data })),
        };
        const done = (answer: {
            made?: MadeCharacter;
            error?: string;
            ms?: number;
        }) => {
            const { job } = hand;
            hand.job = null;
            counts.ms += answer.ms ?? 0;
            if (job)
                if (answer.made) job.resolve(answer.made);
                else job.reject(new Error(answer.error || "Making failed"));
            give(hand);
        };
        worker.onmessage = (event) => done(event.data);
        // A worker that fails (its script would not load, or broke) is
        // not asked again, and no other is hired: the page makes what it
        // had been given, and what comes after once the rest are gone.
        worker.onerror = () => {
            const { job } = hand;
            hand.job = null;
            hands.splice(hands.indexOf(hand), 1);
            worker.terminate();
            most = 0;
            if (job) waiting.unshift(job);
            counts.waiting = waiting.length;
            if (!hands.length) here();
        };
        hands.push(hand);
        return hand;
    };
    /** Make on the page itself, one at a time. */
    const here = () => {
        if (inline) return;
        const job = next();
        counts.waiting = waiting.length;
        if (!job) return;
        inline = (async () => {
            const began = performance.now();
            try {
                const { figure } = await styleFile(
                    await bytes,
                    job.request.style
                );
                job.resolve(
                    job.request.hair
                        ? { hair: takeHair(figure, job.request.hair) }
                        : takeCharacter(figure, job.request.levels)
                );
            } catch (error) {
                job.reject(error as Error);
            }
            counts.ms += performance.now() - began;
            inline = null;
            here();
        })();
    };
    const ask = (request: Omit<MakeRequest, "id">, priority: number) =>
        new Promise<MadeCharacter | { hair: MadeHair | null }>(
            (resolve, reject) => {
                waiting.push({ request, priority, resolve, reject });
                counts.waiting = waiting.length;
                const free = hands.find((hand) => !hand.job);
                if (free) return give(free);
                if (hands.length < most) {
                    const hired = hire();
                    if (hired) return give(hired);
                }
                // With no worker to be had, the page makes it.
                if (!hands.length) here();
            }
        );

    // --- A character's hair: what was made of it, and more when asked.
    const hairOf = (
        key: string,
        style: FigureStyle,
        whole: MadeCharacter
    ): CharacterHair => {
        const made = whole.hair;
        const levels = new Map<number, HairLevelData>();
        const asked = new Set<number>();
        const take = (more: MadeHair | null) => {
            for (const [level, mesh] of more?.levels ?? [])
                levels.set(level, more.meshes[mesh]);
        };
        take(made);
        /** What has come since is kept with the rest, for the next visit. */
        const keep = (more: MadeHair | null) => {
            if (!more) return;
            for (const [level, mesh] of more.levels) {
                if (made.levels.some(([have]) => have === level)) continue;
                made.levels.push([
                    level,
                    made.meshes.push(more.meshes[mesh]) - 1,
                ]);
            }
            void remember(key, whole);
        };
        return {
            key: made.key,
            level(level) {
                const there = levels.get(level);
                if (there) return there;
                if (!asked.has(level) && !disposed) {
                    asked.add(level);
                    ask({ key, style, hair: [level] }, 0)
                        .then((more) => {
                            take(more.hair);
                            keep(more.hair);
                        })
                        .catch(() => asked.delete(level));
                }
                // Until it comes, the nearest there is.
                let nearest = 0;
                for (const have of levels.keys())
                    if (Math.abs(have - level) < Math.abs(nearest - level))
                        nearest = have;
                return levels.get(nearest);
            },
        };
    };

    const making = new Map<string, Promise<FigureCharacter>>();
    return {
        counts,
        make(style, { priority = 0 } = {}) {
            if (disposed)
                return Promise.reject(new Error("This maker is done with"));
            const key = shapeKeyOf(style);
            let pending = making.get(key);
            if (!pending) {
                pending = (async () => {
                    let made = await recall(key);
                    if (made) counts.kept++;
                    else {
                        made = (await ask(
                            { key, style, levels: [] },
                            priority
                        )) as MadeCharacter;
                        void remember(key, made);
                    }
                    counts.made++;
                    const { hair, ...rest } = made;
                    return {
                        ...rest,
                        hair: hair && hairOf(key, style, made),
                    };
                })();
                making.set(key, pending);
                pending.catch(() => making.delete(key));
            }
            return pending;
        },
        dispose() {
            disposed = true;
            for (const hand of hands) hand.worker.terminate();
            for (const job of waiting.splice(0))
                job.reject(new Error("This maker is done with"));
            void kept.then((store) => store?.db.close());
        },
    };
}
