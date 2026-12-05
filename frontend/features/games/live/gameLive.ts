/**
 * Live editing on a deployed site (docs/games/live.md): the shapes and
 * limits both ends share. A developer's tool pushes a draft of a game's
 * code (`gameLive.push`, signed in as them); their open game page with
 * `?live` pulls it (`gameLive.pull`, the same account) and hands it to the
 * frame, which swaps it in through the lifecycle (games/runtime/src/live.ts).
 * The page then says how the swap went (`gameLive.report`), so the tool
 * that pushed can tell its person, or its agent, without looking.
 *
 * A draft is only ever its pusher's: nobody else's page is sent it.
 */
import { devFramesAllowed } from "../publish/gameRelease";

/** The largest draft kept, in characters: one Firestore document. */
export const LIVE_DRAFT_MAX = 900_000;

/** How often an open live page asks for a newer draft. */
export const LIVE_PULL_MS = 1000;

/** What a draft may say about itself: a note, and the files it changed. */
export const LIVE_NOTE_MAX = 280;
export const LIVE_FILES_MAX = 30;
export const LIVE_FILE_MAX = 200;
/** The error a page reports, at most. */
export const LIVE_ERROR_MAX = 2000;
/** How many of the draft's own stack frames a report names. */
export const LIVE_WHERE_FRAMES = 6;

/**
 * Where live editing runs: the same sites as dev frames (development and
 * preview deployments), never production, where a game's frame runs only
 * the checked files of a release.
 */
export const liveEditingAllowed = devFramesAllowed;

/** How the open page's swap of a draft went (runtime live.ts `LiveSwap`). */
export interface LiveStatus {
    version: number;
    state: "applied" | "failed" | "rolled-back";
    /** How long the swap took, ms. */
    ms: number;
    error?: string;
    /**
     * Where in the draft's module the error was thrown, innermost first:
     * `[line, column, line, column, ...]`. The tool that pushed the draft
     * has its source map and says the file and line (`oncyber live`).
     */
    where?: number[];
    /** When the page said so, ms since the epoch. */
    at: number;
}

export interface LiveDraft {
    /** Counts up from 1 with each push. */
    version: number;
    /** When it was pushed, ms since the epoch. */
    at: number;
    /** What changed, in the pusher's words (`oncyber live --note`). */
    note?: string;
    /** The game's files that changed since the draft before. */
    files?: string[];
    /** The draft bundle: a module whose default export is the game's factory. */
    code?: string;
    /** For the page: where its frame loads the draft (liveToken.ts). */
    url?: string;
    /** How the open page's swap of this draft went, once one said. */
    status?: LiveStatus;
}

const clean = (text: string, max: number) =>
    text
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);

/** A draft's note as kept: one line, plain text, within the limit. */
export function liveNote(note: unknown): string | undefined {
    if (typeof note !== "string") return undefined;
    return clean(note, LIVE_NOTE_MAX) || undefined;
}

/** A draft's changed files as kept: relative paths, a few, no repeats. */
export function liveFiles(files: unknown): string[] | undefined {
    if (!Array.isArray(files)) return undefined;
    const kept = [
        ...new Set(
            files
                .filter((file): file is string => typeof file === "string")
                .map((file) => clean(file, LIVE_FILE_MAX))
                .filter(
                    (file) =>
                        file &&
                        !file.startsWith("/") &&
                        !file.split("/").includes("..")
                )
        ),
    ].slice(0, LIVE_FILES_MAX);
    return kept.length ? kept : undefined;
}

/** Places in a draft as kept: whole pairs of a line and a column. */
export function liveWhere(where: unknown): number[] | undefined {
    if (!Array.isArray(where)) return undefined;
    const kept: number[] = [];
    for (let i = 0; i + 1 < where.length; i += 2) {
        const [line, column] = [where[i], where[i + 1]];
        if (
            !Number.isInteger(line) ||
            !Number.isInteger(column) ||
            line < 1 ||
            column < 0 ||
            line > 9_999_999 ||
            column > 9_999_999
        )
            break;
        kept.push(line, column);
        if (kept.length >= LIVE_WHERE_FRAMES * 2) break;
    }
    return kept.length ? kept : undefined;
}

/** A page's report of a swap as kept. */
export function liveStatus(
    report: {
        version: number;
        state: string;
        ms?: number;
        error?: string;
        where?: unknown;
    },
    at = Date.now()
): LiveStatus {
    const state =
        report.state === "applied" || report.state === "rolled-back"
            ? report.state
            : "failed";
    const error =
        state === "applied" || typeof report.error !== "string"
            ? undefined
            : report.error.slice(0, LIVE_ERROR_MAX);
    const where = state === "applied" ? undefined : liveWhere(report.where);
    return {
        version: report.version,
        state,
        ms: Math.max(0, Math.round(Number(report.ms) || 0)),
        ...(error ? { error } : {}),
        ...(where ? { where } : {}),
        at,
    };
}
