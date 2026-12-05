/**
 * What the live page's notice says (docs/games/live.md, "What the page
 * shows"): which draft runs, what changed in it (the pusher's note and the
 * files), and how the swap went. Pure, so the words are tested here and the
 * component only draws them.
 *
 * The title is the chip's one line, always on the page. The rest is the
 * card that opens under it: on its own when a draft lands (`opens`), and
 * whenever the chip is pressed. A state with nothing to report says in the
 * card what to do next (`hint`), so the chip always opens onto something.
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
    /** What to do next, when there is nothing else to say. */
    hint?: string;
    tone: "waiting" | "good" | "bad";
}

/** What the card says when no draft has come yet. */
export const HINT_NO_DRAFT =
    "Run `npx oncyber live` in the game's folder. Each save lands here in about a second.";
/** What the card says under a problem reaching the drafts. */
export const HINT_PROBLEM =
    "Drafts are per account: this page shows the ones pushed by the account signed in here.";
/** What the card says for a draft sent with no note and no files. */
export const HINT_NO_NOTE =
    'Sent without a note. `npx oncyber live --note "what changed"` says it here.';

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
    if (problem) return { title: problem, hint: HINT_PROBLEM, tone: "bad" };
    if (!draft)
        return {
            title: "Live: waiting for a draft",
            hint: HINT_NO_DRAFT,
            tone: "waiting",
        };
    const files = filesLine(draft.files);
    const about = {
        ...(draft.note ? { note: draft.note } : {}),
        ...(files ? { files } : {}),
        ...(!draft.note && !files ? { hint: HINT_NO_NOTE } : {}),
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

/**
 * True when the notice has news of a draft, so its card opens on its own:
 * what changed, or why it did not run. A hint waits to be asked for.
 */
export const noticeOpens = (notice: LiveNotice) =>
    !!(notice.note || notice.files || notice.error);

/** How long a draft that ran keeps its card open before it folds. */
export const NOTICE_OPEN_MS = 8000;
/**
 * How long any other card stays (a draft that failed, one still arriving):
 * long enough to read an error, and then the game is in view again. The
 * chip keeps saying it, and opens the card again when pressed.
 */
export const NOTICE_ATTENTION_MS = 20000;

/** How long this notice's card stays open by itself. */
export const noticeOpenMs = (notice: LiveNotice) =>
    notice.tone === "good" ? NOTICE_OPEN_MS : NOTICE_ATTENTION_MS;
