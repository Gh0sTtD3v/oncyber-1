/**
 * Live editing on a deployed site (docs/games/live.md): the shapes and
 * limits both ends share. A developer's tool pushes a draft of a game's
 * code (`gameLive.push`, signed in as them); their open game page with
 * `?live` pulls it (`gameLive.pull`, the same account) and hands it to the
 * frame, which swaps it in through the lifecycle (games/runtime/src/live.ts).
 *
 * A draft is only ever its pusher's: nobody else's page is sent it.
 */
import { devFramesAllowed } from "../publish/gameRelease";

/** The largest draft kept, in characters: one Firestore document. */
export const LIVE_DRAFT_MAX = 900_000;

/** How often an open live page asks for a newer draft. */
export const LIVE_PULL_MS = 1000;

/**
 * Where live editing runs: the same sites as dev frames (development and
 * preview deployments), never production, where a game's frame runs only
 * the checked files of a release.
 */
export const liveEditingAllowed = devFramesAllowed;

export interface LiveDraft {
    /** Counts up from 1 with each push. */
    version: number;
    /** When it was pushed, ms since the epoch. */
    at: number;
    /** The draft bundle: a module whose default export is the game's factory. */
    code?: string;
    /** For the page: where its frame loads the draft (liveToken.ts). */
    url?: string;
}
