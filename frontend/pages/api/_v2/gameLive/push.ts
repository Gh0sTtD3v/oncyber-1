import { z } from "zod";
import { proc, NoApi } from "@utils/rpc/server";
import { gamesPreviewEnabled } from "@features/games/catalog";
import { mayLiveEdit } from "@features/games/live/liveGames";
import {
    LIVE_DRAFT_MAX,
    LIVE_FILES_MAX,
    LIVE_FILE_MAX,
    LIVE_NOTE_MAX,
    liveEditingAllowed,
    liveFiles,
    liveNote,
} from "@features/games/live/gameLive";
import { pushLiveDraft } from "@utils/firestore/gameLive";

/**
 * Keep a draft of a game's code for the signed-in account: what its open
 * `/games/<id>?live` pages swap in next (docs/games/live.md), with what
 * changed: a note in the pusher's words and the files changed since the
 * draft before, which the page shows as the draft lands. Only on sites
 * where live editing runs, and only for a catalogued game or a published
 * one the account owns (liveGames.ts).
 */
export const push = proc({
    auth: true,

    schema: z.object({
        game: z.string().min(1).max(63),
        code: z.string().min(1).max(LIVE_DRAFT_MAX),
        // Generous on the way in; liveNote and liveFiles trim to the limits.
        note: z
            .string()
            .max(LIVE_NOTE_MAX * 4)
            .optional(),
        files: z
            .array(z.string().max(LIVE_FILE_MAX * 2))
            .max(LIVE_FILES_MAX * 4)
            .optional(),
    }),

    async handler({ game, code, note, files }) {
        if (!this.userId) throw new Error("Unauthorized");
        if (!liveEditingAllowed() || !gamesPreviewEnabled())
            throw new Error("Live editing is not on for this site");
        if (!(await mayLiveEdit(game, this.userId)))
            throw new Error(
                "Unknown game: live drafts are for a game this account has published (oncyber publish), or a game in the site's catalog"
            );
        return pushLiveDraft(game, this.userId, code, {
            note: liveNote(note),
            files: liveFiles(files),
        });
    },
});

export default NoApi;
