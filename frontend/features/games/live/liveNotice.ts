/**
 * What the live page's notice says (docs/games/live.md, "What the page
 * shows"): which draft runs, what changed in it (the pusher's note and the
 * files), and how the swap went. Pure, so the words are tested here and the
 * component only draws them.
 */

/** What the page knows of the newest draft (gameLive.pull). */
export interface NoticeDraft {
    version: number;
    at: number;
    note?: string;
    files?: string[];
}

/** What the frame said about a swap (runtime live.ts `LiveSwap`). */
export interface NoticeSwap {
    version: string;
    state: "applied" | "failed" | "rolled-back";
    ms: number;
    error?: string;
}

export interface LiveNotice {
    /** One line, always shown. */
    title: string;
    /** The note, in the pusher's words. */
    note?: string;
    /** The changed files, said in one line. */
    files?: string;
    /** Why a draft did not run. */
    error?: string;
    tone: "waiting" | "good" | "bad";
}

/** How many files are named before "and N more". */
export const FILES_NAMED = 3;

/** The changed files in one line: a few by name, then how many more. */
export function filesLine(files: string[] | undefined): string | undefined {
    if (!files?.length) return undefined;
    const named = files.slice(0, FILES_NAMED).join(", ");
    const more = files.length - FILES_NAMED;
    return more > 0 ? `${named} and ${more} more` : named;
}

export function liveNotice({
    draft,
    swap,
    problem,
}: {
    draft: NoticeDraft | null;
    swap: NoticeSwap | null;
    problem?: string;
}): LiveNotice {
    if (problem) return { title: problem, tone: "bad" };
    if (!draft)
        return {
            title: "Live: waiting for a draft (oncyber live)",
            tone: "waiting",
        };
    const about = {
        ...(draft.note ? { note: draft.note } : {}),
        ...(filesLine(draft.files) ? { files: filesLine(draft.files) } : {}),
    };
    const mine = swap && swap.version === String(draft.version) ? swap : null;
    if (!mine)
        return {
            title: `Draft ${draft.version} arriving`,
            ...about,
            tone: "waiting",
        };
    if (mine.state === "applied")
        return {
            title: `Draft ${draft.version} is live (${mine.ms} ms)`,
            ...about,
            tone: "good",
        };
    return {
        title: `Draft ${draft.version} ${
            mine.state === "rolled-back" ? "was rolled back" : "failed"
        }: the last good one runs`,
        ...about,
        ...(mine.error ? { error: mine.error } : {}),
        tone: "bad",
    };
}

/** How long a draft that ran keeps its whole notice before it folds. */
export const NOTICE_OPEN_MS = 8000;
