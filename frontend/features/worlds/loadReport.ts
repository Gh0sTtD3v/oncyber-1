/**
 * What a framed world fetched and where its thread was held while it
 * loaded, summed up in a few lines. On a preview build
 * (NEXT_PUBLIC_LOAD_STAGES=1) the world sends them to the page, which says
 * them in its console beside its own load stages: the world's console is
 * another document's, and the page's is the one a visitor reports from.
 *
 * It answers two questions: was anything fetched twice, and what held the
 * world's thread longest.
 */
export interface FetchedEntry {
    name: string;
    transferSize?: number;
    encodedBodySize?: number;
    duration: number;
    startTime: number;
    initiatorType?: string;
}
export interface HeldEntry {
    startTime: number;
    duration: number;
    /** What ran, for a long animation frame: its scripts' names. */
    what?: string;
}

/** A URL without its query and fragment: the same file however asked for. */
const fileOf = (url: string) => url.split(/[?#]/)[0];
const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
const short = (url: string) => {
    const file = fileOf(url);
    return file.length > 90 ? `…${file.slice(-89)}` : file;
};

export function loadReport(
    fetched: FetchedEntry[],
    held: HeldEntry[],
    top = 8,
    /** Frames the world waited long for, held by its thread or not. */
    gaps: HeldEntry[] = [],
    /** What the world did when (performance marks named world:...). */
    marks: { name: string; startTime: number }[] = []
): string[] {
    const lines: string[] = [];
    const downloaded = (entry: FetchedEntry) => entry.transferSize || 0;
    const total = fetched.reduce((sum, entry) => sum + downloaded(entry), 0);
    const cached = fetched.filter(
        (entry) => entry.transferSize === 0 && (entry.encodedBodySize || 0) > 0
    ).length;
    lines.push(
        `fetched ${fetched.length} files, ${kb(
            total
        )} over the network, ${cached} from the cache`
    );

    // The same file more than once, where a later one was not a cache hit.
    const byFile = new Map<string, FetchedEntry[]>();
    for (const entry of fetched) {
        const file = fileOf(entry.name);
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file)!.push(entry);
    }
    const twice = [...byFile.entries()]
        .filter(([, entries]) => entries.length > 1)
        .map(([file, entries]) => ({
            file,
            times: entries.length,
            again: entries
                .slice(1)
                .reduce((sum, entry) => sum + downloaded(entry), 0),
        }))
        .sort((a, b) => b.again - a.again);
    if (!twice.length) lines.push("fetched twice: nothing");
    for (const { file, times, again } of twice.slice(0, top))
        lines.push(
            `fetched twice: ${short(file)} ×${times}, ${kb(
                again
            )} again over the network`
        );

    for (const entry of [...fetched]
        .sort((a, b) => downloaded(b) - downloaded(a))
        .slice(0, top)
        .filter((entry) => downloaded(entry) > 0))
        lines.push(
            `largest: ${short(entry.name)} ${kb(
                downloaded(entry)
            )} in ${Math.round(entry.duration)} ms (at ${Math.round(
                entry.startTime
            )} ms)`
        );

    const longest = [...held]
        .sort((a, b) => b.duration - a.duration)
        .slice(0, top);
    // A frame that came late with no script holding the thread waited on
    // the GPU or the compositor: work another document shares.
    for (const gap of [...gaps]
        .sort((a, b) => b.duration - a.duration)
        .slice(0, top))
        lines.push(
            `frame waited ${Math.round(gap.duration)} ms at ${Math.round(
                gap.startTime
            )} ms`
        );
    for (const mark of marks.slice(0, 50))
        lines.push(`mark ${mark.name} at ${Math.round(mark.startTime)} ms`);
    if (!longest.length) lines.push("thread held: nothing over 100 ms");
    for (const entry of longest)
        lines.push(
            `thread held ${Math.round(entry.duration)} ms at ${Math.round(
                entry.startTime
            )} ms${entry.what ? `: ${entry.what}` : ""}`
        );
    return lines;
}

/** Long animation frames (or long tasks) over 100 ms, from load on. */
export function watchHeld(win: Window): () => HeldEntry[] {
    const held: HeldEntry[] = [];
    const Observer = (win as any).PerformanceObserver as
        | typeof PerformanceObserver
        | undefined;
    if (!Observer) return () => held;
    const types = (Observer.supportedEntryTypes || []) as readonly string[];
    const type = types.includes("long-animation-frame")
        ? "long-animation-frame"
        : types.includes("longtask")
        ? "longtask"
        : null;
    if (!type) return () => held;
    try {
        new Observer((list) => {
            for (const entry of list.getEntries() as any[]) {
                if (entry.duration < 100) continue;
                const scripts: any[] = entry.scripts || [];
                held.push({
                    startTime: entry.startTime,
                    duration: entry.duration,
                    what: scripts
                        .sort((a, b) => b.duration - a.duration)
                        .slice(0, 2)
                        .map(
                            (script) =>
                                `${
                                    (script.sourceURL || "")
                                        .split("/")
                                        .pop()
                                        ?.split("?")[0] || "?"
                                } ${
                                    script.sourceFunctionName ||
                                    script.invokerType ||
                                    ""
                                } ${Math.round(script.duration)} ms`
                        )
                        .join(", "),
                });
            }
        }).observe({ type, buffered: true });
    } catch {
        // Not observable here: the report says only what was fetched.
    }
    return () => held;
}

/** Frames over 100 ms apart, by the world's own animation frames. */
export function watchGaps(win: Window): { read(): HeldEntry[]; stop(): void } {
    const gaps: HeldEntry[] = [];
    let last = 0;
    let frame = 0;
    let stopped = false;
    const tick = (time: number) => {
        if (stopped) return;
        if (last && time - last > 100 && !win.document.hidden)
            gaps.push({ startTime: last, duration: time - last });
        last = time;
        frame = win.requestAnimationFrame(tick);
    };
    frame = win.requestAnimationFrame(tick);
    return {
        read: () => gaps,
        stop() {
            stopped = true;
            win.cancelAnimationFrame(frame);
        },
    };
}
